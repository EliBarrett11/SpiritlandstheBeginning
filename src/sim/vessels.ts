import { isqrt, SPHERE_UNITS } from './cube';
import { PLANET_RADIUS_M } from './planetConstants';
import { PATHING } from './economy';

/**
 * Step 16a: canoes and balloons. Pure, integer-only and deterministic (the 10 Hz rules).
 *
 * A canoe has five seats in a row, a balloon's square basket two. Kin make them at a finished Dock (canoes) or Balloon Hut (balloons); the maker
 * takes it to a free place near by and leaves it there. Anyone may climb into an empty vessel, which then belongs to
 * their tribe (stealing). A canoe needs someone aboard to move; it moves over water only, along a path of grid points
 * deep enough to float it, and its passengers step out when it lies at the shore. A balloon rises to its flying height,
 * flies straight to where it is sent and hovers there; it lands on dry ground to let its passengers out, and an empty
 * balloon stays on the ground. A vessel left empty for decayTicks falls apart, but never by its tribe's own yard (step 212).
 *
 * This file keeps the vessels and moves them. The units' rules (units.ts) seat and unseat people, make vessels, and
 * decide what happens when one arrives (its `then`).
 */

export const BOAT = 0;
export const BALLOON = 1;
export const VESSEL_NAMES = ['Canoe', 'Balloon'] as const;

/** What happens when a vessel gets where it was sent. */
export const THEN_NONE = 0;
/** Its passengers step out and walk to `ashore` (a canoe at the shore; a balloon after landing). */
export const THEN_ASHORE = 1;
/** A balloon lands (and its passengers step out next to it). */
export const THEN_LAND = 2;
/** The maker leaves it here (a new vessel's first trip) and goes back to village life. */
export const THEN_LAUNCH = 3;

const cm = (c: number): number => Math.floor((c * SPHERE_UNITS) / (PLANET_RADIUS_M * 100));

export const VESSEL = {
  /** Seats: a canoe five in a row, a balloon's square basket two (Elliott). */
  seats: [5, 2] as const,
  /** Seats are this far apart along the vessel (cm): the canoe's in a row, the basket's side by side front and back. */
  seatGapCm: [105, 60] as const,
  /** Top speed (cm a tick): canoe 4.5 m/s, balloon 5 m/s (step 152, was 3; people walk 3.3); they reach it over about 2 s. */
  speedCm: [45, 50] as const,
  accelCm: 3,
  /** A canoe floats where the ground is lower than this (cm, below sea level). */
  floatCm: 45,
  /** A balloon flies this high above the ground (or the sea), climbing and sinking this much a tick. */
  flyCm: 2400,
  climbCm: 35,
  /** A canoe lies at the shore when ground that can be walked on (waded) is within this of its middle. */
  shoreCm: 450,
  /** A unit this close to where it climbs in gets in. */
  boardCm: 200,
  /** Making one at its building (ticks of one Kin's work): canoe 25 s, balloon 35 s. */
  craftTicks: [250, 350] as const,
  /** Step 152: the wood one takes (canoe, balloon), out of the tribe's stores as it is finished. */
  wood: [4, 3] as const,
  /** Empty this long (ticks) away from home, it falls apart: 3 minutes. */
  decayTicks: 1800,
  /** Step 212 (Elliott): home is within this (cm) of its tribe's own Dock (canoes) or Balloon Hut (balloons). */
  homeCm: 4000,
  /** Step 187: at most this many being made at one Dock or Balloon Hut at a time (each by its own Kin). */
  yardMost: 5,
  /** Step 187: with no wood in store for them, up to this many Kin of a tribe cut some at a time. */
  cutters: 4,
  /** At most this many vessels a tribe. */
  perTribe: 8,
  /** Vessels left at the shore, or sent to the same place (step 152), keep this far apart (cm). */
  mooringGapCm: 650,
  /** Step 152: people climb out where it is at least this much (cm) shallower than the depth that drowns them. */
  wadeCm: 25,
  /** Step 238: a canoe lands people only on ground no higher than this over the water (a beach, not a cliff's top)... */
  landCm: 250,
  /** ...that is part of at least this many grid points one can walk to (not a ledge)... */
  landRoom: 5,
  /** ...a step further to walk counts as this many for the canoe... */
  landWalk: 4,
  /** ...and looks at most this many points round the place that was clicked for one. */
  landLook: 24000,
  /** Step 152: a canoe on its way may come this much nearer (cm) to a shallow grid point than to the floating one it is on. */
  brushCm: 60,
  /** Searches over the water reach at most this many points (about the whole sea of the 200 m planet). */
  searchMax: 40000,
  /** A balloon can carry no further than this from where it lands (the passengers then walk). */
  landSearch: 60,
  /** A fireball hits only bodies within this height (cm) of where it was aimed (a balloon's basket, or the ground). */
  hitCm: 300,
  /** A destroyed vessel's wreck stays this long (ticks) for the renderer, then the record goes. */
  wreckTicks: 80,
  /** Walking to a Dock or a vessel (which can be well away from the village) searches up to this many points. */
  walkSearch: 30000,
} as const;

type V = [number, number, number];

export interface Vessel {
  readonly id: number;
  readonly kind: number;
  /** The village (and tribe, village % 4) it belongs to: the last to climb into it empty. */
  village: number;
  /** Integer sphere position of its middle, and its heading (tangent, length Q). */
  readonly p: V;
  readonly h: V;
  point: number;
  /** Units a tick (eased towards its top speed). */
  speed: number;
  /** Height of its floor (cm against sea level): a canoe 0 (it floats), a balloon's basket when flying, the ground's when landed. */
  altCm: number;
  /** A balloon on the ground (a canoe: false). */
  grounded: boolean;
  /** Who sits on each seat (unit ids, 0 empty), front to back. */
  readonly seats: number[];
  /** Where it is going (null: it stays), its path over the water (grid points; null for a balloon or when there). */
  target: V | null;
  path: number[] | null;
  pathI: number;
  /** What happens when it gets there (THEN_*), and where passengers go ashore to. */
  then: number;
  readonly ashore: V;
  /** It got there this tick (the units' rules act on `then`, then clear it). */
  arrived: boolean;
  /** The tick it was last left empty (-1: someone is aboard). */
  emptySince: number;
  /** The building it was made at (id), and whether anyone has climbed in since its maker left it (step 212). */
  readonly home: number;
  used: boolean;
  /** The tick it fell apart (-1 whole). */
  gone: number;
}

const Q = 1024;
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: readonly number[]): number => isqrt(dot(a, a));
function scaleTo(a: readonly number[], l: number): V {
  const n = len(a);
  if (n === 0) return [0, 0, 0];
  return [Math.round((a[0] * l) / n), Math.round((a[1] * l) / n), Math.round((a[2] * l) / n)];
}
function tangent(v: readonly number[], p: readonly number[]): V {
  const R = SPHERE_UNITS;
  const s = Math.trunc(dot(v, p) / R);
  return [v[0] - Math.trunc((p[0] * s) / R), v[1] - Math.trunc((p[1] * s) / R), v[2] - Math.trunc((p[2] * s) / R)];
}
const onSphere = (p: readonly number[]): V => scaleTo(p, SPHERE_UNITS);
const dist2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};

/** What the vessels need of the point graph (units.ts's PointGraph). */
export interface VesselGraph {
  readonly count: number;
  readonly pos: Int32Array;
  readonly nStart: Int32Array;
  readonly nList: Int32Array;
  nearest(p: readonly number[], start: number): number;
  d2(id: number, p: readonly number[]): number;
}

export class Vessels {
  readonly list: Vessel[] = [];
  private nextId = 1;
  /** Bumped whenever a vessel is made, changes hands or goes (the renderer's and interface's cue). */
  version = 0;
  private readonly seen: Int32Array;
  private stamp = 0;

  /**
   * blocked: points people can't stand on (building footprints; from the paths). A canoe's boarding point and a
   * mooring's shore must be clear of them, or no one could walk there (a canoe at a Dock's pier end).
   * reef (step 64j): points by the Needle Stacks' pillars, where no canoe can go (1).
   */
  constructor(
    private readonly graph: VesselGraph,
    private readonly heightAt: (pt: number) => number,
    private readonly blocked: (pt: number) => boolean = () => false,
    private readonly reef: Uint8Array | null = null,
    /** Step 238: someone put on this point stands: neither deep water round it nor a building on it. */
    private readonly stands: (pt: number) => boolean = (pt) => this.walkable(pt) && !this.blocked(pt),
    /** Step 238: every point one can walk to from here (1), over ground that is not too steep. */
    private readonly reach: (pt: number) => Uint8Array | null = () => null,
  ) {
    this.seen = new Int32Array(graph.count);
  }

  byId(id: number): Vessel | undefined {
    for (const v of this.list) if (v.id === id) return v;
    return undefined;
  }

  /** Deep enough to float a canoe. */
  floats(pt: number): boolean {
    return this.heightAt(pt) < -VESSEL.floatCm && !this.reef?.[pt];
  }

  /** Ground a person can stand or wade on (not deep water). */
  walkable(pt: number): boolean {
    return this.heightAt(pt) >= -PATHING.deepCm;
  }

  /** Step 238: where people can step out of a canoe, or into one: low ground by the water that they can stand on. */
  foothold(pt: number): boolean {
    return this.heightAt(pt) <= VESSEL.landCm && this.stands(pt);
  }

  /** Dry land (a balloon lands only there). */
  dry(pt: number): boolean {
    return this.heightAt(pt) >= 20;
  }

  posOf(pt: number): V {
    const g = this.graph.pos;
    return [g[pt * 3], g[pt * 3 + 1], g[pt * 3 + 2]];
  }

  /** Vessels of a village that are still whole. */
  countOf(village: number): number {
    let n = 0;
    for (const v of this.list) if (v.gone < 0 && v.village % 4 === village % 4) n++;
    return n;
  }

  /** A new vessel at p (heading h), empty. */
  make(kind: number, village: number, p: readonly number[], h: readonly number[], point: number, home: number, tick: number): Vessel {
    const ground = Math.max(0, this.heightAt(point));
    const v: Vessel = {
      id: this.nextId++, kind, village, p: [p[0], p[1], p[2]], h: [h[0], h[1], h[2]], point, speed: 0,
      altCm: kind === BALLOON ? ground : 0, grounded: kind === BALLOON,
      seats: new Array(VESSEL.seats[kind === BALLOON ? 1 : 0]).fill(0), target: null, path: null, pathI: 0, then: THEN_NONE, ashore: [0, 0, 0],
      arrived: false, emptySince: tick, home, used: false, gone: -1,
    };
    this.list.push(v);
    this.version++;
    return v;
  }

  /** Seat k's place (sphere position): seats run along the heading, the middle one at the vessel's middle. */
  seatPos(v: Vessel, k: number): V {
    const n = v.seats.length;
    // Seat k's offset from the middle, front (k = 0) to back: (n - 1) / 2 - k gaps (in half gaps, to stay integer).
    const off = Math.trunc((cm(VESSEL.seatGapCm[v.kind === BALLOON ? 1 : 0]) * (n - 1 - 2 * k)) / 2);
    return onSphere([v.p[0] + Math.trunc((v.h[0] * off) / Q), v.p[1] + Math.trunc((v.h[1] * off) / Q), v.p[2] + Math.trunc((v.h[2] * off) / Q)]);
  }

  aboard(v: Vessel): number {
    let n = 0;
    for (const s of v.seats) if (s) n++;
    return n;
  }

  /**
   * Breadth-first search over the grid from `from`: the first point (nearest in steps) passing `goal`, through points
   * passing `through` (the start always counts), at most `max` points looked at. Returns the path (from's next point
   * .. the goal), [] if from itself is the goal, or null.
   */
  search(from: number, goal: (pt: number) => boolean, through: (pt: number) => boolean, max: number): number[] | null {
    if (goal(from)) return [];
    const g = this.graph;
    const stamp = ++this.stamp;
    const prev = new Map<number, number>();
    const q: number[] = [from];
    this.seen[from] = stamp;
    for (let n = 0; n < q.length && n < max; n++) {
      const p = q[n];
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        if (this.seen[nb] === stamp) continue;
        this.seen[nb] = stamp;
        prev.set(nb, p);
        if (goal(nb)) {
          const path = [nb];
          let c = p;
          while (c !== from) {
            path.push(c);
            c = prev.get(c) as number;
          }
          return path.reverse();
        }
        if (through(nb)) q.push(nb);
      }
    }
    return null;
  }

  /** The nearest foothold within shoreCm of a canoe (-1 none): where its passengers step out and others climb in. */
  shorePoint(v: Vessel): number {
    const r2 = cm(VESSEL.shoreCm) * cm(VESSEL.shoreCm);
    const g = this.graph;
    let best = -1, bd = Infinity;
    // (Step 238: a point right beside the canoe's counts however far apart the grid's points are there.)
    const look = (pt: number, beside: boolean): void => {
      const d = g.d2(pt, v.p);
      if ((d <= r2 || beside) && (d < bd || (d === bd && pt < best)) && this.foothold(pt)) {
        bd = d;
        best = pt;
      }
    };
    look(v.point, true);
    for (let k = g.nStart[v.point]; k < g.nStart[v.point + 1]; k++) {
      const nb = g.nList[k];
      look(nb, true);
      for (let j = g.nStart[nb]; j < g.nStart[nb + 1]; j++) look(g.nList[j], false);
    }
    return best;
  }

  /** Where a unit climbs in: a canoe's shore point, a landed balloon's side (-1: it can't be reached now). */
  boardPoint(v: Vessel): number {
    if (v.gone >= 0) return -1;
    if (v.kind === BALLOON) return v.grounded ? v.point : -1;
    return this.shorePoint(v);
  }

  /** Step 152: no other vessel of its kind (self: any kind) lies here or is on its way here. */
  private clear(pt: number, self: Vessel | null): boolean {
    const gap2 = cm(VESSEL.mooringGapCm) * cm(VESSEL.mooringGapCm);
    for (const o of this.list) if (o !== self && o.gone < 0 && (!self || o.kind === self.kind) && this.graph.d2(pt, o.target ?? o.p) < gap2) return false;
    return true;
  }

  /**
   * Step 152: sends a vessel where its player pointed, beside any other of its kind already there or on its way there,
   * so that a fleet does not end in one heap. A canoe sent to land goes to the shore and its people walk on to `t`.
   */
  sail(v: Vessel, t: readonly number[]): boolean {
    const tp = this.graph.nearest(t, v.point);
    if (v.kind === BOAT && !this.floats(tp)) {
      const l = this.landfall(v, t);
      if (l) return this.send(v, this.posOf(l.water), THEN_ASHORE, l.walkTo);
      // No shore there that anyone could climb: it lies off it, and they stay aboard.
      const by = this.waterBy(tp);
      return by >= 0 && this.send(v, this.besides(v, by) ?? this.posOf(by), THEN_NONE);
    }
    return this.send(v, this.besides(v, tp) ?? t, THEN_NONE);
  }

  /** Step 152: the nearest place to a point that is clear of other vessels (null: the point itself is, or there is none). */
  private besides(v: Vessel, goal: number): V | null {
    if (this.clear(goal, v)) return null;
    const ok = (pt: number): boolean => v.kind !== BOAT || this.floats(pt);
    const path = this.search(goal, (pt) => ok(pt) && this.clear(pt, v), ok, 4000);
    return path && path.length ? this.posOf(path[path.length - 1]) : null;
  }

  /**
   * Step 238 (Elliott: people sent ashore at a cliff drowned at once): where a canoe sent to a place on land puts its
   * people ashore: the nearest water it can get to that lies by a foothold from which they can walk to that place. A
   * place nobody can walk to (a cliff's face) stands for the nearest one that somebody can. Null: there is no such shore.
   */
  landfall(v: Vessel, t: readonly number[]): { water: number; walkTo: V } | null {
    const tp = this.graph.nearest(t, v.point);
    let land: Uint8Array | null = null;
    const roomy = (pt: number): boolean => {
      if (!this.stands(pt)) return false;
      const r = this.reach(pt);
      if (!r) return true;
      let n = 0;
      for (let k = 0; k < r.length && n < VESSEL.landRoom; k++) n += r[k];
      if (n < VESSEL.landRoom) return false;
      land = r;
      return true;
    };
    const near = this.search(tp, roomy, () => true, 60);
    if (!near) return null;
    const goal = near.length ? near[near.length - 1] : tp;
    const start = this.floats(v.point) ? v.point : this.floatNear(v.point);
    if (start < 0) return null;
    // The shore nearest that place, but not one the canoe gets to only by a long way round (all in the grid's steps).
    const water = this.flood(start), g = this.graph;
    const q = [goal], steps = new Map<number, number>([[goal, 0]]);
    let best = -1, bestCost = Infinity;
    for (let n = 0; n < q.length && n < VESSEL.landLook; n++) {
      const pt = q[n], d = steps.get(pt) as number;
      if (d * VESSEL.landWalk >= bestCost) break;
      const cost = d * VESSEL.landWalk + water[pt] - 1;
      if (water[pt] && cost < bestCost && this.atShore(pt, land)) {
        // (Beside another canoe lying there, if there is no room of its own.)
        const c = this.clear(pt, v) ? cost : cost + VESSEL.landLook;
        if (c < bestCost) {
          best = pt;
          bestCost = c;
        }
      }
      for (let k = g.nStart[pt]; k < g.nStart[pt + 1]; k++) {
        const nb = g.nList[k];
        if (steps.has(nb)) continue;
        steps.set(nb, d + 1);
        q.push(nb);
      }
    }
    return best < 0 ? null : { water: best, walkTo: goal === tp ? [t[0], t[1], t[2]] : this.posOf(goal) };
  }

  /** Whether a place on land lies right by water a canoe floats on, with no foothold beside that water: a cliff's edge or face. */
  cliffAt(pt: number): boolean {
    const g = this.graph;
    let water = false;
    const ring = [pt];
    for (let k = g.nStart[pt]; k < g.nStart[pt + 1]; k++) ring.push(g.nList[k]);
    for (const p of ring)
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const nb = g.nList[k];
        if (!this.floats(nb)) continue;
        water = true;
        if (this.atShore(nb)) return false;
      }
    return water;
  }

  /** Every point a canoe can get to over the water from here: its steps there plus 1 (0: no way). */
  private flood(start: number): Int32Array {
    const g = this.graph, seen = new Int32Array(g.count), q = new Int32Array(g.count);
    q[0] = start;
    seen[start] = 1;
    for (let n = 0, end = 1; n < end; n++)
      for (let k = g.nStart[q[n]]; k < g.nStart[q[n] + 1]; k++) {
        const nb = g.nList[k];
        if (seen[nb] || !this.floats(nb)) continue;
        seen[nb] = seen[q[n]] + 1;
        q[end++] = nb;
      }
    return seen;
  }

  /** Whether water lies next to a foothold (on this land, when given). */
  private atShore(pt: number, land: Uint8Array | null = null): boolean {
    const g = this.graph;
    for (let k = g.nStart[pt]; k < g.nStart[pt + 1]; k++) if (this.foothold(g.nList[k]) && (!land || land[g.nList[k]])) return true;
    return false;
  }

  /** The floating point nearest a point on land, in steps (-1 none). */
  private waterBy(pt: number): number {
    const path = this.search(pt, (q) => this.floats(q), () => true, 3000);
    if (!path) return -1;
    return path.length ? path[path.length - 1] : pt;
  }

  /** A floating point next to a foothold, near `near` (in steps over the water), clear of other vessels. -1 none. */
  mooring(near: number, self: Vessel | null): number {
    const path = this.search(near, (pt) => this.floats(pt) && this.atShore(pt) && this.clear(pt, self), (pt) => this.floats(pt) || pt === near, 4000);
    if (!path) return -1;
    return path.length ? path[path.length - 1] : near;
  }

  /** A canoe's start: the floating point nearest `p` (its Dock's tip), -1 none within a few steps. */
  floatNear(pt: number): number {
    const path = this.search(pt, (q) => this.floats(q), () => true, 200);
    if (!path) return -1;
    return path.length ? path[path.length - 1] : pt;
  }

  /**
   * Sends a vessel to a point. A canoe goes by water to the floating point nearest the target (it must be reachable
   * over the water); a balloon flies straight there. then: what happens there (THEN_*); ashore: where passengers
   * walk to. False if a canoe can't get anywhere near.
   */
  send(v: Vessel, target: readonly number[], then: number, ashore: readonly number[] | null = null): boolean {
    if (v.gone >= 0) return false;
    const tp = this.graph.nearest(target, v.point);
    if (v.kind === BOAT) {
      // The goal: a floating point; for a target on land, the floating point nearest it in steps.
      let goalPt = tp;
      if (!this.floats(tp)) {
        goalPt = this.waterBy(tp);
        if (goalPt < 0) return false;
      }
      const start = this.floats(v.point) ? v.point : this.floatNear(v.point);
      if (start < 0) return false;
      const path = this.search(start, (q) => q === goalPt, (q) => this.floats(q), VESSEL.searchMax);
      if (!path) return false;
      v.path = start !== v.point ? [start, ...path] : path;
      v.pathI = 0;
      v.target = this.floats(tp) ? [target[0], target[1], target[2]] : this.posOf(goalPt);
    } else {
      v.path = null;
      v.target = [target[0], target[1], target[2]];
      if (then === THEN_LAND || then === THEN_ASHORE || then === THEN_LAUNCH) {
        // It lands on dry ground: the nearest dry point to the target.
        const toDry = this.search(tp, (q) => this.dry(q), () => true, VESSEL.landSearch * 40);
        if (!toDry) return false;
        const dp = toDry.length ? toDry[toDry.length - 1] : tp;
        if (dp !== tp) v.target = this.posOf(dp);
      }
    }
    v.then = then;
    if (ashore) {
      v.ashore[0] = ashore[0]; v.ashore[1] = ashore[1]; v.ashore[2] = ashore[2];
    }
    v.arrived = false;
    return true;
  }

  /** Stops where it is (a balloon hovers or stays landed). */
  halt(v: Vessel): void {
    v.target = null;
    v.path = null;
    v.then = THEN_NONE;
  }

  /** It falls apart (empty too long; the rules' callers unseat anyone first). */
  wreck(v: Vessel, tick: number): void {
    if (v.gone >= 0) return;
    v.gone = tick;
    this.halt(v);
    v.speed = 0;
    this.version++;
  }

  /** One tick: every vessel moves (only with someone aboard, or a balloon sinking to land); wrecks go. */
  step(tick: number): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const v = this.list[k];
      if (v.gone >= 0) {
        if (tick - v.gone >= VESSEL.wreckTicks) {
          this.list.splice(k, 1);
          this.version++;
        }
        continue;
      }
      v.arrived = false;
      const crew = this.aboard(v) > 0;
      if (v.kind === BOAT) this.stepBoat(v, crew);
      else this.stepBalloon(v, crew);
    }
  }

  /** beside: aim is the next grid point of its way, right beside the one it is on. */
  private steer(v: Vessel, aim: readonly number[], top: number, slowAt: number, beside = false): number {
    const to = tangent([aim[0] - v.p[0], aim[1] - v.p[1], aim[2] - v.p[2]], v.p);
    const d = len(to);
    const want = d < slowAt ? Math.max(cm(40), Math.trunc((top * d) / Math.max(1, slowAt))) : top;
    v.speed = v.speed < want ? Math.min(want, v.speed + cm(VESSEL.accelCm)) : Math.max(want, v.speed - cm(VESSEL.accelCm) * 2);
    if (d > 0) {
      const w = scaleTo(to, Q);
      // Turn the heading towards the way it goes (at most about 25 degrees a tick).
      const nh = scaleTo([v.h[0] * 2 + w[0], v.h[1] * 2 + w[1], v.h[2] * 2 + w[2]], Q);
      const t = scaleTo(tangent(dot(nh, w) > 0 ? nh : w, v.p), Q);
      if (len(t)) {
        v.h[0] = t[0]; v.h[1] = t[1]; v.h[2] = t[2];
      }
      const step = Math.min(v.speed, d);
      const np = onSphere([v.p[0] + Math.trunc((w[0] * step) / Q), v.p[1] + Math.trunc((w[1] * step) / Q), v.p[2] + Math.trunc((w[2] * step) / Q)]);
      return this.moveTo(v, np, beside) ? d - step : d;
    }
    return 0;
  }

  private moveTo(v: Vessel, np: V, beside: boolean): boolean {
    const pt = this.graph.nearest(np, v.point);
    // A canoe never runs aground: it stays on floating points (or the one it started from).
    if (v.kind === BOAT && !this.floats(pt) && pt !== v.point) {
      // (Step 152: it may brush a shallow corner between two floating points, so tight turns don't stop it.)
      // (Step 238: always when both lie side by side, or it swung to and fro before such a corner for ever.)
      if (!beside && isqrt(this.graph.d2(v.point, np)) - isqrt(this.graph.d2(pt, np)) > cm(VESSEL.brushCm)) return false;
      v.p[0] = np[0]; v.p[1] = np[1]; v.p[2] = np[2];
      return true;
    }
    v.p[0] = np[0]; v.p[1] = np[1]; v.p[2] = np[2];
    v.point = pt;
    return true;
  }

  private nextTo(a: number, b: number): boolean {
    for (let k = this.graph.nStart[a]; k < this.graph.nStart[a + 1]; k++) if (this.graph.nList[k] === b) return true;
    return false;
  }

  /**
   * Step 152: a canoe the shore stops (it cut a corner) pulls back to the middle of the water it is on, then looks for
   * its way again from there. False: it is as near as it can get.
   */
  private pullOff(v: Vessel): boolean {
    const c = this.posOf(v.point);
    const step = cm(VESSEL.speedCm[BOAT] >> 1);
    if (dist2(v.p, c) > step * step) {
      const d = scaleTo([c[0] - v.p[0], c[1] - v.p[1], c[2] - v.p[2]], step);
      const p = onSphere([v.p[0] + d[0], v.p[1] + d[1], v.p[2] + d[2]]);
      v.p[0] = p[0]; v.p[1] = p[1]; v.p[2] = p[2];
      return true;
    }
    v.p[0] = c[0]; v.p[1] = c[1]; v.p[2] = c[2];
    if (!v.path || !v.path.length) return false;
    const goal = v.path[v.path.length - 1];
    const path = v.point === goal ? null : this.search(v.point, (q) => q === goal, (q) => this.floats(q), VESSEL.searchMax);
    if (!path || !path.length) return false;
    v.path = path;
    v.pathI = 0;
    return true;
  }

  private stepBoat(v: Vessel, crew: boolean): void {
    if (!v.target || !crew) {
      v.speed = 0;
      return;
    }
    const top = cm(VESSEL.speedCm[BOAT]);
    const x = v.p[0], y = v.p[1], z = v.p[2];
    const stopped = (d: number): boolean => d > cm(40) && v.p[0] === x && v.p[1] === y && v.p[2] === z;
    const pass = cm(PATHING.passCm);
    if (v.path && v.pathI < v.path.length) {
      const pt = v.path[v.pathI];
      const last = v.pathI === v.path.length - 1;
      const aim = last ? v.target : this.posOf(pt);
      const d = this.steer(v, aim, top, last ? cm(300) : 0, this.nextTo(v.point, pt));
      if (stopped(d) && this.pullOff(v)) return;
      if (d <= (last ? cm(40) : pass) || (!last && this.graph.d2(pt, v.p) <= pass * pass)) v.pathI++;
      if (v.pathI < v.path.length) return;
    } else {
      const d = this.steer(v, v.target, top, cm(300));
      if (d > cm(40) && (!stopped(d) || this.pullOff(v))) return;
    }
    v.path = null;
    v.target = null;
    v.speed = 0;
    v.arrived = true;
  }

  private stepBalloon(v: Vessel, crew: boolean): void {
    const ground = Math.max(0, this.heightAt(v.point));
    const climb = VESSEL.climbCm;
    if (!crew || (!v.target && v.grounded)) {
      // Empty: it sinks to the ground and stays there.
      v.speed = 0;
      if (!v.grounded) {
        v.altCm = Math.max(ground, v.altCm - climb);
        if (v.altCm <= ground) v.grounded = true;
      } else v.altCm = ground;
      return;
    }
    const landing = (v.then === THEN_LAND || v.then === THEN_ASHORE || v.then === THEN_LAUNCH) && !!v.target;
    if (!v.target) {
      // Hovering: keep the flying height over the ground below.
      this.toHeight(v, ground + VESSEL.flyCm, climb);
      v.speed = 0;
      return;
    }
    const d2 = dist2(v.p, v.target);
    const near = d2 <= cm(60) * cm(60);
    if (!near) {
      // Up to its flying height first, then across.
      v.grounded = false;
      this.toHeight(v, ground + VESSEL.flyCm, climb);
      if (v.altCm < ground + (VESSEL.flyCm >> 1)) return;
      this.steer(v, v.target, cm(VESSEL.speedCm[BALLOON]), cm(500));
      return;
    }
    v.speed = 0;
    if (!landing) {
      this.toHeight(v, ground + VESSEL.flyCm, climb);
      v.target = null;
      v.arrived = true;
      return;
    }
    // Down to land.
    v.altCm = Math.max(ground, v.altCm - climb);
    if (v.altCm <= ground) {
      v.altCm = ground;
      v.grounded = true;
      v.target = null;
      v.arrived = true;
    }
  }

  private toHeight(v: Vessel, want: number, climb: number): void {
    if (v.altCm < want) v.altCm = Math.min(want, v.altCm + climb);
    else if (v.altCm > want) v.altCm = Math.max(want, v.altCm - climb);
  }

  checksum(mix: (v: number) => void): void {
    mix(this.nextId);
    for (const v of this.list) {
      mix(v.id); mix(v.kind); mix(v.village); mix(v.p[0]); mix(v.p[1]); mix(v.p[2]); mix(v.h[0]); mix(v.h[1]); mix(v.h[2]);
      mix(v.speed); mix(v.altCm); mix(v.grounded ? 1 : 0); for (const s of v.seats) mix(s);
      mix(v.target ? v.target[0] : 0); mix(v.path ? v.path.length - v.pathI : -1); mix(v.then); mix(v.emptySince); mix(v.gone); if (v.used) mix(1);
    }
  }
}
