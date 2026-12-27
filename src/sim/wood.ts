/**
 * Step 9a: trees as wood. Pure, integer-only, deterministic. The tree list itself (where each tree stands) never
 * changes; this is each tree's state on top of it, the logs on the ground and the woodpiles' counts.
 *
 * A full tree holds ECONOMY.logsPerTree logs. Up to two Kin chop it from opposite sides; the first log cut fells it
 * (away from that chopper, leaning downhill) and the trunk lies where it fell, a short obstacle, while the rest of
 * its logs are cut from it. When the last log is cut a stump stays; a sapling grows there after saplingTicks and it
 * is a full tree again regrowTicks after the stump. Only a full tree can be chopped.
 *
 * Wood is conserved: every log cut is carried by a Kin, lies on the ground (dropped) or is on a woodpile.
 */
import { isqrt, pointIndex } from './cube';
import { ECONOMY } from './economy';
import { PLANET_RADIUS_M } from './planetConstants';
import { SPHERE_UNITS } from './cube';
import { BOTTLE, CHARRED, CROWN, DROWNED, PARASOL, GIANT, OLD_GIANT, type TreeList } from './trees';
import { MIRE_RULES } from './mire';
import { ASH_RULES } from './ash';
import { JUNGLE_RULES } from './jungle';
import { SAVANNA_RULES } from './savanna';
import type { Graph } from './paths';

export const T_FULL = 0;
export const T_FALLEN = 1;
export const T_STUMP = 2;
export const T_SAPLING = 3;
/** Step 9b: dug out for a Hut plot (never grows back). */
export const T_GONE = 4;
export const TREE_STATE_NAMES = ['full', 'fallen', 'stump', 'sapling', 'gone'] as const;

const R = SPHERE_UNITS;
const Q = 1024;
export const woodUnits = (cm: number): number => Math.floor((cm * R) / (PLANET_RADIUS_M * 100));

type V = [number, number, number];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: readonly number[]): number => isqrt(dot(a, a));
function scaleTo(a: readonly number[], l: number): V {
  const n = len(a);
  if (n === 0) return [0, 0, 0];
  return [Math.round((a[0] * l) / n), Math.round((a[1] * l) / n), Math.round((a[2] * l) / n)];
}
function tangent(v: readonly number[], p: readonly number[]): V {
  const s = Math.trunc(dot(v, p) / R);
  return [v[0] - Math.trunc((p[0] * s) / R), v[1] - Math.trunc((p[1] * s) / R), v[2] - Math.trunc((p[2] * s) / R)];
}
export const onSphereW = (p: readonly number[]): V => scaleTo(p, R);
/** p moved d sphere units along the tangent direction t (length Q), back on the sphere. */
export function along(p: readonly number[], t: readonly number[], d: number): V {
  return onSphereW([p[0] + Math.trunc((t[0] * d) / Q), p[1] + Math.trunc((t[1] * d) / Q), p[2] + Math.trunc((t[2] * d) / Q)]);
}
/** The tangent at p a quarter turn left of t (both length Q). */
export function leftOf(p: readonly number[], t: readonly number[]): V {
  return scaleTo([Math.trunc((p[1] * t[2] - p[2] * t[1]) / R), Math.trunc((p[2] * t[0] - p[0] * t[2]) / R), Math.trunc((p[0] * t[1] - p[1] * t[0]) / R)], Q);
}
const d2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};

/** A log someone dropped (they were sent back to village life, or thrown, while carrying it). */
export interface GroundLog {
  readonly id: number;
  readonly p: V;
  readonly species: number;
  /** The Kin on its way to pick it up (0 none). */
  claim: number;
}

export class Woods {
  readonly count: number;
  /** T_* per tree, logs left in it, and the tick its state last changed (felled, stump, sapling). */
  readonly state: Uint8Array;
  readonly logs: Uint8Array;
  readonly since: Int32Array;
  /** Standing tree being chopped: the side of its first chopper (tangent, length Q); 0 = none yet. */
  readonly side: Int32Array;
  /** A fallen tree's direction (tangent at the trunk, length Q). */
  readonly fall: Int32Array;
  /** The two chopping places' Kin (unit ids, 0 free). */
  readonly chopper: Int32Array;
  /** Trees that are not full (fallen, stumps, saplings) or are being chopped: what the rules step and the renderer reads. */
  readonly active: number[] = [];
  private readonly isActive: Uint8Array;
  /** Bumped when a fallen trunk changes (the walking obstacles follow), and on any change the renderer shows. */
  version = 0;
  trunkVersion = 0;
  /** Logs cut, ever; logs per tribe on its woodpiles; each woodpile's count (by building id). */
  cutTotal = 0;
  /** Step 9b: logs a village started with (the match start), and logs built into Huts of a finished size. */
  startWood = 0;
  builtIn = 0;
  /** Step 144: logs lost with destroyed Storehouses. */
  lostWood = 0;
  /** Step 9b: trees marked by a Hut plot (1): they never grow back, and their stump is dug out when it is levelled. */
  readonly cleared: Uint8Array;
  /** Step 12a: 1 uprooted by a land spell, 2 burnt by lava (it topples with no logs, then is gone). */
  readonly uprooted: Uint8Array;
  readonly wood = [0, 0, 0, 0];
  readonly pile = new Map<number, number>();
  readonly ground: GroundLog[] = [];
  private nextGround = 1;
  /** Trees by grid point (for nearby searches): first tree per point, next tree. */
  private readonly head: Int32Array;
  private readonly nextT: Int32Array;
  /** Each tree's grid point. */
  readonly point: Int32Array;
  /** Spell book: the first spare place (Wildwood), and trees grown in spare places not yet seen by the renderer. */
  readonly wildFrom: number;
  readonly grown: number[] = [];
  /** Per spare place: on a point's list now. */
  private readonly linked: Uint8Array;

  constructor(
    readonly trees: TreeList,
    private readonly g: Graph,
    private readonly heightAt: (pt: number) => number,
  ) {
    const n = (this.count = trees.count);
    this.state = new Uint8Array(n);
    this.logs = new Uint8Array(n).fill(ECONOMY.logsPerTree);
    // Step 83: Crowntrees hold more.
    for (let t = 0; t < n; t++) if (trees.species[t] === CROWN) this.logs[t] = JUNGLE_RULES.crownLogs;
    // Step 85: a Bottle tree holds more.
    for (let t = 0; t < n; t++) if (trees.species[t] === BOTTLE) this.logs[t] = SAVANNA_RULES.bottleLogs;
    for (let t = 0; t < n; t++) if (trees.species[t] === PARASOL) this.logs[t] = SAVANNA_RULES.parasolLogs;
    for (let t = 0; t < n; t++) if (trees.species[t] === DROWNED) this.logs[t] = MIRE_RULES.drownedLogs;
    // Step 92: a charred snag is mostly ash.
    for (let t = 0; t < n; t++) if (trees.species[t] === CHARRED) this.logs[t] = ASH_RULES.charredLogs;
    this.since = new Int32Array(n);
    this.side = new Int32Array(n * 3);
    this.fall = new Int32Array(n * 3);
    this.chopper = new Int32Array(n * 2);
    this.isActive = new Uint8Array(n);
    this.cleared = new Uint8Array(n);
    this.uprooted = new Uint8Array(n);
    this.head = new Int32Array(g.count).fill(-1);
    this.nextT = new Int32Array(n).fill(-1);
    this.point = new Int32Array(n);
    this.linked = new Uint8Array(trees.wild);
    // Spell book: spare places (Wildwood) are no tree yet: gone, never regrowing, on no point.
    this.wildFrom = n - trees.wild;
    for (let t = this.wildFrom; t < n; t++) {
      this.state[t] = T_GONE;
      this.logs[t] = 0;
      this.cleared[t] = 1;
    }
    for (let t = 0; t < this.wildFrom; t++) {
      // The cell's nearest corner (u, v are the sub-cell offset, 0..255).
      const i = trees.i[t] + (trees.u[t] >= 128 ? 1 : 0), j = trees.j[t] + (trees.v[t] >= 128 ? 1 : 0);
      const pt = g.idOf[trees.face[t]][pointIndex(i, j)];
      this.point[t] = pt;
      this.nextT[t] = this.head[pt];
      this.head[pt] = t;
    }
    // Step 64b: the fallen giants lie where they fell long ago (no fall to see), full of logs.
    for (let t = 0; t < this.wildFrom; t++) {
      const gd = trees.giant[t];
      if (!gd) continue;
      const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]][gd - 1];
      const ids = g.idOf[trees.face[t]];
      const a = ids[pointIndex(trees.i[t], trees.j[t])], b = ids[pointIndex(trees.i[t] + D[0], trees.j[t] + D[1])];
      const c = this.pos(t);
      const f = scaleTo(tangent([g.pos[b * 3] - g.pos[a * 3], g.pos[b * 3 + 1] - g.pos[a * 3 + 1], g.pos[b * 3 + 2] - g.pos[a * 3 + 2]], c), Q);
      this.fall[t * 3] = f[0]; this.fall[t * 3 + 1] = f[1]; this.fall[t * 3 + 2] = f[2];
      this.state[t] = T_FALLEN;
      this.logs[t] = this.logMax(t);
      this.since[t] = -1000000;
      this.activate(t);
      this.trunkVersion++;
    }
  }

  /** Logs in a whole tree: a fallen giant holds GIANT.logs (step 64b), any other ECONOMY.logsPerTree. */
  logMax(t: number): number {
    return this.trees.giant[t] ? GIANT.logs : this.trees.species[t] === CROWN ? JUNGLE_RULES.crownLogs : this.trees.species[t] === BOTTLE ? SAVANNA_RULES.bottleLogs : this.trees.species[t] === PARASOL ? SAVANNA_RULES.parasolLogs : this.trees.species[t] === DROWNED ? MIRE_RULES.drownedLogs : this.trees.species[t] === CHARRED ? ASH_RULES.charredLogs : ECONOMY.logsPerTree;
  }

  /** Length of one log along the trunk (cm): a giant's logs are cut along its whole length. */
  private logLen(t: number): number {
    return this.trees.giant[t] ? Math.trunc(GIANT.lengthCm / GIANT.logs) : ECONOMY.logCm;
  }

  /** Trunk position (sphere). */
  pos(t: number): V {
    return [this.trees.pos[t * 3], this.trees.pos[t * 3 + 1], this.trees.pos[t * 3 + 2]];
  }

  /** Logs can still be cut from it (a full tree, or a fallen trunk with logs left). */
  hasWork(t: number): boolean {
    return t >= 0 && t < this.count && t !== this.trees.old && (this.state[t] === T_FULL || (this.state[t] === T_FALLEN && this.logs[t] > 0));
  }

  choppers(t: number): number {
    return (this.chopper[t * 2] ? 1 : 0) + (this.chopper[t * 2 + 1] ? 1 : 0);
  }

  /** Has work and a free chopping place (or `id` already holds one). */
  room(t: number, id = 0): boolean {
    if (!this.hasWork(t)) return false;
    if (id && (this.chopper[t * 2] === id || this.chopper[t * 2 + 1] === id)) return true;
    return this.choppers(t) < ECONOMY.maxPerTree;
  }

  private activate(t: number): void {
    if (this.isActive[t]) return;
    this.isActive[t] = 1;
    this.active.push(t);
  }

  /** Takes a chopping place for unit `id` standing at p: returns the place (0 or 1) or -1. */
  claim(t: number, id: number, p: readonly number[]): number {
    if (this.chopper[t * 2] === id) return 0;
    if (this.chopper[t * 2 + 1] === id) return 1;
    if (!this.room(t)) return -1;
    if (this.state[t] === T_FULL && !this.side[t * 3] && !this.side[t * 3 + 1] && !this.side[t * 3 + 2]) {
      // The first chopper's side: from the trunk towards where it comes from.
      const c = this.pos(t);
      let s = scaleTo(tangent([p[0] - c[0], p[1] - c[1], p[2] - c[2]], c), Q);
      if (!len(s)) s = scaleTo(tangent([R, 0, 0], c), Q);
      this.side[t * 3] = s[0]; this.side[t * 3 + 1] = s[1]; this.side[t * 3 + 2] = s[2];
    }
    // The nearer free place.
    let best = -1, bd = Infinity;
    for (let k = 0; k < 2; k++) {
      if (this.chopper[t * 2 + k]) continue;
      const d = d2(this.place(t, k), p);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    if (best < 0) return -1;
    this.chopper[t * 2 + best] = id;
    this.activate(t);
    this.version++;
    return best;
  }

  release(t: number, id: number): void {
    if (t < 0 || t >= this.count) return;
    for (let k = 0; k < 2; k++) if (this.chopper[t * 2 + k] === id) {
      this.chopper[t * 2 + k] = 0;
      this.version++;
    }
  }

  /** The place a chopper (0 or 1) stands: either side of a standing trunk, or either side of a fallen one at its next cut. */
  place(t: number, k: number): V {
    const c = this.pos(t);
    if (this.state[t] === T_FALLEN) {
      const f: V = [this.fall[t * 3], this.fall[t * 3 + 1], this.fall[t * 3 + 2]];
      const at = this.cutPoint(t);
      const l = leftOf(at, f);
      return along(at, l, (k ? -1 : 1) * woodUnits(ECONOMY.buckStandCm));
    }
    const s: V = [this.side[t * 3], this.side[t * 3 + 1], this.side[t * 3 + 2]];
    return along(c, s, (k ? -1 : 1) * woodUnits(ECONOMY.chopStandCm));
  }

  /** Where the next log is cut: the trunk itself, or the fallen trunk at the next cut (stump + logs cut so far). */
  cutPoint(t: number): V {
    const c = this.pos(t);
    if (this.state[t] !== T_FALLEN) return c;
    const f: V = [this.fall[t * 3], this.fall[t * 3 + 1], this.fall[t * 3 + 2]];
    const done = this.logMax(t) - this.logs[t];
    return along(c, f, woodUnits(ECONOMY.stumpCm + Math.trunc(((done - 1) * 2 + 1) * this.logLen(t) / 2)));
  }

  /**
   * Cuts one log (the chopper stands at p). A full tree falls: away from the chopper, leaning towards the downhill
   * side. Returns the log's species.
   */
  cut(t: number, p: readonly number[], tick: number): number {
    const c = this.pos(t);
    if (this.state[t] === T_FULL) {
      let away = scaleTo(tangent([c[0] - p[0], c[1] - p[1], c[2] - p[2]], c), Q);
      if (!len(away)) away = scaleTo(tangent([0, R, 0], c), Q);
      const down = this.downhill(t);
      const k = ECONOMY.fallDownhill;
      let f = scaleTo(tangent([away[0] * (4 - k) + down[0] * k, away[1] * (4 - k) + down[1] * k, away[2] * (4 - k) + down[2] * k], c), Q);
      if (!len(f)) f = away;
      this.fall[t * 3] = f[0]; this.fall[t * 3 + 1] = f[1]; this.fall[t * 3 + 2] = f[2];
      this.state[t] = T_FALLEN;
      this.since[t] = tick;
      this.trunkVersion++;
    }
    this.logs[t]--;
    this.cutTotal++;
    if (this.logs[t] === 0) {
      this.state[t] = T_STUMP;
      this.since[t] = tick;
      this.chopper[t * 2] = this.chopper[t * 2 + 1] = 0;
    }
    this.trunkVersion++;
    this.version++;
    this.activate(t);
    return this.trees.species[t];
  }

  /** The downhill direction at a tree (tangent, length Q scaled by the slope, 0 on flat ground; capped at Q). */
  private downhill(t: number): V {
    const g = this.g;
    const f = this.trees.face[t], i = this.trees.i[t], j = this.trees.j[t];
    const ids = g.idOf[f];
    const P = (a: number, b: number): V => {
      const id = ids[pointIndex(a, b)];
      return [g.pos[id * 3], g.pos[id * 3 + 1], g.pos[id * 3 + 2]];
    };
    const H = (a: number, b: number): number => this.heightAt(ids[pointIndex(a, b)]);
    const gi = H(i + 1, j) + H(i + 1, j + 1) - H(i, j) - H(i, j + 1); // cm rise along +i (x2)
    const gj = H(i, j + 1) + H(i + 1, j + 1) - H(i, j) - H(i + 1, j);
    const ei = scaleTo(tangent(sub(P(i + 1, j), P(i, j)), P(i, j)), Q);
    const ej = scaleTo(tangent(sub(P(i, j + 1), P(i, j)), P(i, j)), Q);
    // Rise per cell (cm) against the cell (~302 cm): full lean from a 1 in 3 slope.
    const v: V = [-(ei[0] * gi + ej[0] * gj), -(ei[1] * gi + ej[1] * gj), -(ei[2] * gi + ej[2] * gj)];
    const l = len(v);
    if (l === 0) return [0, 0, 0];
    const mag = Math.min(Q, Math.trunc((l * 3) / 2 / 302));
    return scaleTo(v, mag);
  }

  /** Step 64h: logs the Old Giant dropped that still lie on the ground (ids). */
  readonly oldDrops: number[] = [];

  /** Step 64h: every OLD_GIANT.dropTicks the Old Giant drops a log by its roots (up to maxLoose lying there). */
  private oldGiantStep(tick: number): void {
    const t = this.trees.old;
    const O = OLD_GIANT;
    if (t < 0 || tick <= 0 || tick % O.dropTicks !== 0) return;
    let w = 0;
    for (const id of this.oldDrops) if (this.ground.some((g) => g.id === id)) this.oldDrops[w++] = id;
    this.oldDrops.length = w;
    if (w >= O.maxLoose) return;
    const c = this.pos(t);
    // Round its trunk, a different side each time: 8 directions from a tangent frame at the trunk.
    let e = scaleTo(tangent([0, R, 0], c), Q);
    if (!len(e)) e = scaleTo(tangent([R, 0, 0], c), Q);
    const l = leftOf(c, e);
    const k = Math.floor(tick / O.dropTicks) * 3 + t;
    const D: [number, number][] = [[1024, 0], [724, 724], [0, 1024], [-724, 724], [-1024, 0], [-724, -724], [0, -1024], [724, -724]];
    const [a, b] = D[k & 7];
    const dir = scaleTo([Math.trunc((e[0] * a + l[0] * b) / Q), Math.trunc((e[1] * a + l[1] * b) / Q), Math.trunc((e[2] * a + l[2] * b) / Q)], Q);
    this.oldDrops.push(this.nextGround);
    this.cutTotal++;
    this.drop(along(c, dir, woodUnits(O.dropCm)), this.trees.species[t]);
  }

  /** Each tick: stumps sprout, saplings grow into full trees; the Old Giant drops a log now and then. */
  step(tick: number): void {
    this.oldGiantStep(tick);
    let w = 0;
    for (let n = 0; n < this.active.length; n++) {
      const t = this.active[n];
      const s = this.state[t];
      if (s === T_GONE || (this.cleared[t] && s !== T_FULL)) {
        this.active[w++] = t;
        continue;
      }
      // Step 64b: a fallen giant, once cut up, leaves its stump for good.
      if (s === T_STUMP && this.trees.giant[t]) {
        this.active[w++] = t;
        continue;
      }
      if (s === T_STUMP && tick - this.since[t] >= ECONOMY.saplingTicks) {
        this.state[t] = T_SAPLING;
        this.version++;
      } else if (s === T_SAPLING && tick - this.since[t] >= ECONOMY.regrowTicks) {
        this.state[t] = T_FULL;
        this.logs[t] = this.logMax(t);
        this.side[t * 3] = this.side[t * 3 + 1] = this.side[t * 3 + 2] = 0;
        this.version++;
      }
      // A full tree nobody is chopping leaves the active list.
      if (this.state[t] === T_FULL && !this.chopper[t * 2] && !this.chopper[t * 2 + 1]) {
        this.isActive[t] = 0;
        if (this.side[t * 3] || this.side[t * 3 + 1] || this.side[t * 3 + 2]) {
          this.side[t * 3] = this.side[t * 3 + 1] = this.side[t * 3 + 2] = 0;
        }
        continue;
      }
      this.active[w++] = t;
    }
    this.active.length = w;
  }

  /** Calls fn for every tree within r (sphere units) of p, searching the grid points round `point`. */
  forNear(point: number, p: readonly number[], r: number, fn: (t: number, d2: number) => void): void {
    const g = this.g;
    const reach = r + woodUnits(320);
    const seen = new Set<number>([point]);
    const q = [point];
    for (let n = 0; n < q.length; n++) {
      const pt = q[n];
      for (let t = this.head[pt]; t >= 0; t = this.nextT[t]) {
        const d = d2(this.pos(t), p);
        if (d <= r * r) fn(t, d);
      }
      for (let k = g.nStart[pt]; k < g.nStart[pt + 1]; k++) {
        const nb = g.nList[k];
        if (seen.has(nb)) continue;
        seen.add(nb);
        const x = g.pos[nb * 3] - p[0], y = g.pos[nb * 3 + 1] - p[1], z = g.pos[nb * 3 + 2] - p[2];
        if (x * x + y * y + z * z <= reach * reach) q.push(nb);
      }
    }
  }

  /** The nearest tree with room within r of tree `from` (itself included), ties by id; -1 if none. */
  nearestWithRoom(from: number, r: number, id = 0): number {
    let best = -1, bd = Infinity;
    const c = this.pos(from);
    this.forNear(this.point[from], c, r, (t, d) => {
      if (!this.room(t, id)) return;
      if (d < bd || (d === bd && t < best)) {
        bd = d;
        best = t;
      }
    });
    return best;
  }

  /** Trees with work within r of tree `from`, nearest first (ties by id). */
  workNear(from: number, r: number): number[] {
    const c = this.pos(from);
    const out: [number, number][] = [];
    this.forNear(this.point[from], c, r, (t, d) => {
      if (this.hasWork(t)) out.push([d, t]);
    });
    out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return out.map(([, t]) => t);
  }

  /** The fallen trunks' blocking circles (centre, radius in sphere units), uncut part only. */
  trunkCircles(fn: (c: V, r: number, point: number) => void): void {
    const E = ECONOMY;
    for (const t of this.active) {
      if (this.state[t] !== T_FALLEN || this.logs[t] === 0) continue;
      const c = this.pos(t);
      const f: V = [this.fall[t * 3], this.fall[t * 3 + 1], this.fall[t * 3 + 2]];
      const done = this.logMax(t) - this.logs[t];
      const giant = this.trees.giant[t] > 0;
      const L = this.logLen(t);
      const r = giant ? GIANT.blockCm : E.trunkBlockCm;
      // From just past the next cut (the cutters stand beside it) along the uncut length (a giant: all of it).
      const from = E.stumpCm + (done - 1) * L + Math.trunc(L / 2) + r;
      const to = giant ? E.stumpCm + GIANT.lengthCm : from + E.trunkBlockLenCm;
      for (let a = from; a <= to; a += E.trunkStepCm) fn(along(c, f, woodUnits(a)), woodUnits(r), this.point[t]);
    }
  }

  /**
   * Step 12a: a land spell (or lava, burn) uproots a tree: it topples (away from `from`, else downhill) as a trunk
   * with no logs to cut; the caller removes it a few seconds later (remove()).
   */
  uproot(t: number, tick: number, from: readonly number[] | null, burn: boolean): void {
    if (this.state[t] === T_GONE || t === this.trees.old) return;
    const c = this.pos(t);
    if (this.state[t] === T_FULL) {
      let f: V = from ? scaleTo(tangent([c[0] - from[0], c[1] - from[1], c[2] - from[2]], c), Q) : [0, 0, 0];
      if (!len(f)) f = scaleTo(this.downhill(t), Q);
      if (!len(f)) f = scaleTo(tangent([0, R, 0], c), Q);
      this.fall[t * 3] = f[0]; this.fall[t * 3 + 1] = f[1]; this.fall[t * 3 + 2] = f[2];
      this.state[t] = T_FALLEN;
    } else this.state[t] = T_GONE;
    this.since[t] = tick;
    this.logs[t] = 0;
    this.chopper[t * 2] = this.chopper[t * 2 + 1] = 0;
    this.uprooted[t] = burn ? 2 : 1;
    this.activate(t);
    this.trunkVersion++;
    this.version++;
  }

  /** Step 9b: a Hut plot marks a tree (it will be felled and dug out), or lets it go again (the plot was cancelled). */
  mark(t: number, on: boolean): void {
    this.cleared[t] = on ? 1 : 0;
    if (on) this.activate(t);
    this.version++;
  }

  /** Step 9b: a marked tree's stump (or sapling) is dug out when its plot is levelled. */
  remove(t: number, tick: number): void {
    this.state[t] = T_GONE;
    this.logs[t] = 0;
    this.since[t] = tick;
    this.chopper[t * 2] = this.chopper[t * 2 + 1] = 0;
    this.activate(t);
    this.trunkVersion++;
    this.version++;
  }

  /**
   * Spell book, Wildwood: a spare place becomes a young full tree at grid point pt (its spot in the tree list was set
   * by the caller). If the place held a tree before, it leaves its old point's list first.
   */
  grow(t: number, pt: number, tick: number): void {
    if (t < this.wildFrom) return;
    const old = this.point[t];
    if (this.linked[t - this.wildFrom]) {
      if (this.head[old] === t) this.head[old] = this.nextT[t];
      else
        for (let q = this.head[old]; q >= 0; q = this.nextT[q])
          if (this.nextT[q] === t) {
            this.nextT[q] = this.nextT[t];
            break;
          }
    }
    this.linked[t - this.wildFrom] = 1;
    this.point[t] = pt;
    this.nextT[t] = this.head[pt];
    this.head[pt] = t;
    this.state[t] = T_FULL;
    this.logs[t] = this.logMax(t);
    this.since[t] = tick;
    this.cleared[t] = 0;
    this.uprooted[t] = 0;
    this.side[t * 3] = this.side[t * 3 + 1] = this.side[t * 3 + 2] = 0;
    this.fall[t * 3] = this.fall[t * 3 + 1] = this.fall[t * 3 + 2] = 0;
    this.chopper[t * 2] = this.chopper[t * 2 + 1] = 0;
    this.grown.push(t);
    this.trunkVersion++;
    this.version++;
  }

  /** Spell book: a spare place free for Wildwood (no tree there now), from `from` on; -1 if none. */
  spare(from: number): number {
    for (let t = Math.max(from, this.wildFrom); t < this.count; t++) if (this.state[t] === T_GONE) return t;
    for (let t = this.wildFrom; t < Math.min(from, this.count); t++) if (this.state[t] === T_GONE) return t;
    return -1;
  }

  /** Step 9b: the match start's logs on a woodpile. */
  addStart(pileId: number, tribe: number, n: number): void {
    this.pile.set(pileId, (this.pile.get(pileId) ?? 0) + n);
    this.wood[tribe & 3] += n;
    this.startWood += n;
    this.version++;
  }

  /** Step 9b: a log taken off a woodpile (a builder fetching wood): false if it is empty. */
  take(pileId: number, tribe: number): boolean {
    const n = this.pile.get(pileId) ?? 0;
    if (n <= 0) return false;
    this.pile.set(pileId, n - 1);
    this.wood[tribe & 3]--;
    this.version++;
    return true;
  }

  /** A log is put on a woodpile (building id) of a tribe. */
  deliver(pileId: number, tribe: number): void {
    this.pile.set(pileId, (this.pile.get(pileId) ?? 0) + 1);
    this.wood[tribe & 3]++;
    this.version++;
  }

  /** Step 194: everything on one store is another's from now on (the starting Storehouse takes the woodpile's place). */
  moveStore(from: number, to: number): void {
    this.pile.set(to, (this.pile.get(to) ?? 0) + (this.pile.get(from) ?? 0));
    this.pile.delete(from);
    this.version++;
  }

  /** Step 144: a store is gone (a Storehouse destroyed): its logs leave the tribe's count. Returns how many there were. */
  lose(pileId: number, tribe: number): number {
    const n = this.pile.get(pileId) ?? 0;
    this.pile.delete(pileId);
    this.wood[tribe & 3] -= n;
    this.version++;
    return n;
  }

  drop(p: readonly number[], species: number): void {
    this.ground.push({ id: this.nextGround++, p: [p[0], p[1], p[2]], species, claim: 0 });
    this.version++;
  }

  /** Takes a ground log (by id) off the ground: its species, or -1. */
  pickUp(id: number): number {
    const k = this.ground.findIndex((g) => g.id === id);
    if (k < 0) return -1;
    const s = this.ground[k].species;
    this.ground.splice(k, 1);
    this.version++;
    return s;
  }

  checksum(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h = Math.imul(h ^ (v | 0), 0x01000193);
    };
    mix(this.cutTotal);
    mix(this.startWood);
    mix(this.builtIn);
    if (this.lostWood) mix(this.lostWood);
    for (const w of this.wood) mix(w);
    mix(this.active.length);
    for (const t of this.active) {
      mix(t); mix(this.state[t]); mix(this.logs[t]); mix(this.since[t]); mix(this.uprooted[t]);
      mix(this.chopper[t * 2]); mix(this.chopper[t * 2 + 1]);
      mix(this.fall[t * 3]); mix(this.fall[t * 3 + 1]); mix(this.fall[t * 3 + 2]);
    }
    for (const [k, v] of this.pile) {
      mix(k);
      mix(v);
    }
    mix(this.ground.length);
    for (const g of this.ground) {
      mix(g.id); mix(g.p[0]); mix(g.p[1]); mix(g.p[2]); mix(g.claim);
    }
    return h >>> 0;
  }
}

function sub(a: readonly number[], b: readonly number[]): V {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export { d2 as woodDist2 };
