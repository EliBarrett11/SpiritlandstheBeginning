/**
 * Step 80 (Elliott): wild men in matches. Small nomad bands of grey Wanderers (no tribe) live out in the land from the
 * start. Only Call of Kin brings them into a tribe (never past its population limit); nobody fights them, though
 * spells still hurt them (friendly fire is on).
 *
 * - At the start every side gets one band at the same distance from its Spirit Circle (ownCm), on the side away from
 *   its rivals; the rest are dealt out where they are about as far from every side (spreadPct), spread apart.
 * - A band rests at its camp (most of it sitting), then walks a short hop together to a new camp; it keeps clear of
 *   every building (buildingCm) and runs from fights and from being hurt.
 * - Catch-up: every driftEvery ticks, when one side has driftPct % or less of the biggest side's people, the bands'
 *   hops lean towards it (they stop at the edge of its land, never walking in by themselves).
 * - Every arriveEvery ticks a new band walks in from the wilds when there are fewer than at the start, near the side
 *   with the fewest people (taking turns when no side is behind).
 *
 * Pure and deterministic: integers, its own seeded Rng, run from World.step after the units move.
 */
import { isqrt, pointIndex } from './cube';
import { DESTROYED, type Buildings } from './buildings';
import type { Match } from './match';
import { Rng } from './rng';
import { ALIVE, DEAD, DROWNED, onSphere, ROLE_WANDERER, unitsFromCm, type Units, type V } from './units';

/** Wild men amounts in the match setup. */
export const WILD_NONE = 0;
export const WILD_FEW = 1;
export const WILD_NORMAL = 2;
export const WILD_MANY = 3;
export const WILD_LEVEL_NAMES = ['None', 'Few', 'Normal', 'Many'] as const;

export const WILD = {
  /** Bands at the start by level (rows) and tribes in the match 2, 3, 4 (columns). */
  bands: [[0, 0, 0], [3, 4, 5], [6, 8, 10], [9, 12, 15]] as readonly (readonly number[])[],
  /** Wild men in a band. */
  sizeMin: 3,
  sizeMax: 5,
  /** Each side's own band: this far from its Spirit Circle (cm), and further from every other side by aheadCm. */
  ownCm: [7000, 9000] as const,
  aheadCm: 4000,
  /** Shared bands: at least this far from every Spirit Circle, distances to the sides within spreadPct of each other. */
  sharedMinCm: 10000,
  spreadPct: [10, 20, 35] as const,
  /** Bands at the start at least this far apart. */
  apartCm: 5000,
  /** Rest at a camp (ticks), then a hop of hopCm to the next. */
  restTicks: [600, 1200] as const,
  hopCm: [2000, 4000] as const,
  /** A camp keeps this far from any building. */
  buildingCm: 5000,
  /** Of a resting band, this share sits round the camp. */
  sitPct: 60,
  /** A walk ends anyway after this long (blocked). */
  walkMaxTicks: 900,
  /** Fights within fleeCm of a band, or one of it hurt in the last hurtTicks: it runs fleeHopCm away. */
  fleeCm: 2500,
  fleeHopCm: 4500,
  hurtTicks: 30,
  /** Catch-up: checked every driftEvery ticks; a side at driftPct % or less of the biggest is helped. */
  driftEvery: 1200,
  driftPct: 80,
  /** New bands: every arriveEvery ticks (up to the start count), arriveCm from the side they come to help. */
  arriveEvery: 2400,
  arriveCm: [10000, 13000] as const,
  /** How often bands think (ticks). */
  thinkEvery: 10,
} as const;

const REST = 0;
const WALK = 1;

export interface WildBand {
  readonly id: number;
  /** Its wild men (ids), still wild. */
  ids: number[];
  /** Where it camps (sphere position). */
  camp: V;
  state: number;
  /** REST: the tick it moves on; WALK: the tick the walk gives up. */
  until: number;
  /** Running away (a flee is not started again while it runs). */
  run: boolean;
}

const d2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};
const sq = (cm: number): number => {
  const u = unitsFromCm(cm);
  return u * u;
};
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export class Wild {
  /** 0 none (no wild men: tools, tests, the Spell Test Range), else WILD_FEW .. WILD_MANY. */
  level = WILD_NONE;
  readonly bands: WildBand[] = [];
  /** Bands at the start (new ones walk in while there are fewer). */
  startCount = 0;
  /** The side the bands lean towards (village), or -1. */
  drift = -1;
  /** New bands so far (takes turns between sides when none is behind). */
  arrivals = 0;
  private nextId = 1;
  private readonly rng: Rng;
  /** The game's timer for the budget overlay (wraps step; a plain call in the rules and tests). */
  measure: (fn: () => void) => void = (fn) => fn();
  /** Points a band can walk to from some side's village (1). */
  private reach: Uint8Array | null = null;

  constructor(seed: number) {
    this.rng = new Rng((seed ^ 0x5a17d00d) | 0);
  }

  /** Bands at the start for a level and a number of sides. */
  static bandsFor(level: number, sides: number): number {
    const row = WILD.bands[Math.max(0, Math.min(3, level | 0))];
    return row[Math.max(0, Math.min(2, sides - 2))];
  }

  /** Puts the bands down at the start of a match (after Match.start). */
  start(level: number, units: Units, match: Match, buildings: Buildings): void {
    this.level = Math.max(0, Math.min(3, level | 0));
    this.bands.length = 0;
    this.drift = -1;
    this.arrivals = 0;
    const sides = match.sides;
    units.wildCap = this.level > 0;
    if (!this.level || sides.length < 2) return;
    const g = units.graph;
    // Where a walker can go from any side's village.
    const reach = new Uint8Array(g.count);
    for (const v of sides) {
      const c = units.villagePos(v);
      const r = units.paths.reachFrom(g.nearest(c, g.locate(c)));
      for (let p = 0; p < g.count; p++) reach[p] |= r[p];
    }
    this.reach = reach;
    const centres = sides.map((v) => units.villagePos(v));
    const total = Wild.bandsFor(this.level, sides.length);
    const camps: V[] = [];
    const at = (p: number): V => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
    const ok = (p: number): boolean => reach[p] === 1 && units.wildSpotOk(at(p)) && this.clearOfBuildings(at(p), units, buildings, WILD.buildingCm);
    // Distances (units) from every grid point to every side.
    const dist: Int32Array[] = centres.map((c) => {
      const out = new Int32Array(g.count);
      for (let p = 0; p < g.count; p++) out[p] = isqrt(d2(at(p), c));
      return out;
    });
    // 1. One band per side, the same distance out, away from its rivals.
    const lo = unitsFromCm(WILD.ownCm[0]), hi = unitsFromCm(WILD.ownCm[1]), mid = (lo + hi) >> 1, ahead = unitsFromCm(WILD.aheadCm);
    for (let k = 0; k < sides.length && camps.length < total; k++) {
      const cand: [number, number][] = [];
      for (let p = 0; p < g.count; p++) {
        const dk = dist[k][p];
        if (dk < lo || dk > hi || !reach[p]) continue;
        let other = 1 << 30;
        for (let j = 0; j < sides.length; j++) if (j !== k) other = Math.min(other, dist[j][p]);
        if (other < dk + ahead) continue;
        cand.push([p, other - 2 * Math.abs(dk - mid)]);
      }
      cand.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      for (const [p] of cand) if (ok(p)) { camps.push(at(p)); break; }
    }
    // 2. The rest where they are about as far from every side, spread out (each as far from the others as can be).
    const minD = unitsFromCm(WILD.sharedMinCm), apart = sq(WILD.apartCm);
    for (const pct of WILD.spreadPct) {
      if (camps.length >= total) break;
      const cand: number[] = [];
      for (let p = 0; p < g.count; p++) {
        if (!reach[p]) continue;
        let mn = 1 << 30, mx = 0;
        for (let k = 0; k < sides.length; k++) { mn = Math.min(mn, dist[k][p]); mx = Math.max(mx, dist[k][p]); }
        if (mn < minD || (mx - mn) * 100 > mx * pct) continue;
        cand.push(p);
      }
      const bad = new Uint8Array(g.count);
      while (camps.length < total) {
        let best = -1, bestD = -1;
        for (const p of cand) {
          if (bad[p]) continue;
          let near = Number.MAX_SAFE_INTEGER;
          const q = at(p);
          for (const c of camps) near = Math.min(near, d2(q, c));
          if (camps.length && near < apart) continue;
          if (!camps.length) near = 0;
          if (near > bestD || (near === bestD && p < best)) { best = p; bestD = near; }
        }
        if (best < 0) break;
        if (ok(best)) camps.push(at(best));
        else bad[best] = 1;
      }
    }
    for (const c of camps) this.addBand(c, units, sides[0], 0);
    this.startCount = this.bands.length;
  }

  /** Each tick (after the units move). */
  step(tick: number, units: Units, match: Match, buildings: Buildings): void {
    if (!this.level || match.sides.length < 2) return;
    if (tick % WILD.driftEvery === 0) this.pickDrift(units, match);
    if (tick % WILD.arriveEvery === 0 && this.bands.length < this.startCount) this.arrive(tick, units, match, buildings);
    if (tick % WILD.thinkEvery !== 3) return;
    for (let b = this.bands.length - 1; b >= 0; b--) {
      const band = this.bands[b];
      band.ids = band.ids.filter((id) => {
        const u = units.byId(id);
        return !!u && u.state !== DEAD && u.state !== DROWNED && u.role === ROLE_WANDERER;
      });
      if (!band.ids.length) {
        this.bands.splice(b, 1);
        continue;
      }
      this.think(band, tick, units, buildings);
    }
  }

  private think(band: WildBand, tick: number, units: Units, buildings: Buildings): void {
    const us = band.ids.map((id) => units.byId(id)!).filter((u) => u.state === ALIVE && !u.callT && !u.vessel);
    if (!us.length) return;
    // Danger: one of it hurt just now, or a fight close by: run away from it.
    let threat: V | null = null;
    for (const u of us) if (u.hurt >= 0 && tick - u.hurt < WILD.hurtTicks) { threat = [u.p[0], u.p[1], u.p[2]]; break; }
    if (!threat) {
      const r = sq(WILD.fleeCm);
      for (const f of units.list) {
        if (f.state !== ALIVE || f.role === ROLE_WANDERER || (!f.foeU && !f.foeB) || d2(f.p, band.camp) > r) continue;
        threat = [f.p[0], f.p[1], f.p[2]];
        break;
      }
    }
    if (threat && !(band.state === WALK && band.run)) {
      const mid = this.middle(us);
      const away = this.awayFrom(mid, threat);
      const to = this.pickCamp(mid, units, buildings, WILD.fleeHopCm, WILD.fleeHopCm, away);
      if (to) {
        this.walk(band, us, to, true, tick, units);
        return;
      }
    }
    if (band.state === WALK) {
      if (tick < band.until && us.some((u) => u.walking || u.order !== 0)) return;
      band.camp = this.middle(us);
      band.state = REST;
      band.run = false;
      band.until = tick + this.between(WILD.restTicks);
      const sit = Math.max(1, Math.trunc((us.length * WILD.sitPct) / 100));
      us.forEach((u, i) => units.wildRest(u, i < sit, band.camp));
      return;
    }
    if (tick < band.until) return;
    // Move on: a hop, leaning towards the side that is behind.
    const lean = this.drift >= 0 ? units.villagePos(this.drift) : null;
    const to = this.pickCamp(band.camp, units, buildings, WILD.hopCm[0], WILD.hopCm[1], lean);
    if (to) this.walk(band, us, to, false, tick, units);
    else band.until = tick + this.between(WILD.restTicks);
  }

  private walk(band: WildBand, us: { id: number }[], to: V, run: boolean, tick: number, units: Units): void {
    units.wildWalk(us.map((u) => u.id), to, run);
    band.camp = to;
    band.run = run;
    band.state = WALK;
    band.until = tick + WILD.walkMaxTicks;
  }

  /**
   * A new camp lo..hi cm from `from`: dry, walkable, clear of buildings. With `toward`, the try that gets nearest to
   * it (and nearer than now); else the first good try.
   */
  private pickCamp(from: V, units: Units, buildings: Buildings, loCm: number, hiCm: number, toward: V | null): V | null {
    const g = units.graph;
    let best: V | null = null, bestD = toward ? d2(from, toward) : 0;
    for (let t = 0; t < 12; t++) {
      const d = unitsFromCm(loCm + (hiCm > loCm ? this.rng.nextInt(hiCm - loCm + 1) : 0));
      // A random direction along the ground at `from`.
      const r: V = [this.rng.nextInt(2001) - 1000, this.rng.nextInt(2001) - 1000, this.rng.nextInt(2001) - 1000];
      const R2 = dot(from, from);
      const s = dot(r, from);
      const tdir: V = [r[0] - Math.trunc((from[0] * s) / R2), r[1] - Math.trunc((from[1] * s) / R2), r[2] - Math.trunc((from[2] * s) / R2)];
      const tl = isqrt(dot(tdir, tdir));
      if (!tl) continue;
      let p = onSphere([from[0] + Math.trunc((tdir[0] * d) / tl), from[1] + Math.trunc((tdir[1] * d) / tl), from[2] + Math.trunc((tdir[2] * d) / tl)]);
      if (toward && t < 6) {
        // Half the tries aim straight at it.
        const a: V = [toward[0] - from[0], toward[1] - from[1], toward[2] - from[2]];
        const al = isqrt(dot(a, a));
        if (al > d) p = onSphere([from[0] + Math.trunc((a[0] * d) / al) + Math.trunc((tdir[0] * d) / (tl * 3)), from[1] + Math.trunc((a[1] * d) / al) + Math.trunc((tdir[1] * d) / (tl * 3)), from[2] + Math.trunc((a[2] * d) / al) + Math.trunc((tdir[2] * d) / (tl * 3))]);
      }
      const pt = g.nearest(p, g.locate(p));
      if (this.reach && !this.reach[pt]) continue;
      if (!units.wildSpotOk(p) || !this.clearOfBuildings(p, units, buildings, WILD.buildingCm)) continue;
      if (!toward) return p;
      const dd = d2(p, toward);
      if (dd < bestD) { best = p; bestD = dd; }
    }
    return best;
  }

  /** Whether p is at least cm from every standing building (any tribe's). */
  private clearOfBuildings(p: readonly number[], units: Units, buildings: Buildings, cm: number): boolean {
    const g = units.graph, r = sq(cm);
    for (const b of buildings.list) {
      if (b.state === DESTROYED) continue;
      const pt = g.idOf[b.face][pointIndex(b.i, b.j)];
      if (pt < 0) continue;
      if (d2(p, [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]]) < r) return false;
    }
    return true;
  }

  /** Which side the bands lean towards (the one with the fewest people, when it is far enough behind). */
  private pickDrift(units: Units, match: Match): void {
    let lowV = -1, low = 0, high = 0;
    match.sides.forEach((v, k) => {
      if (match.outAt[k] >= 0) return;
      const n = units.population[v] ?? 0;
      if (lowV < 0 || n < low) { lowV = v; low = n; }
      high = Math.max(high, n);
    });
    this.drift = lowV >= 0 && high > 0 && low * 100 <= high * WILD.driftPct ? lowV : -1;
  }

  /** A new band walks in near the side that is behind (or the next side in turn). */
  private arrive(tick: number, units: Units, match: Match, buildings: Buildings): void {
    const live = match.sides.filter((_, k) => match.outAt[k] < 0);
    if (!live.length) return;
    const v = this.drift >= 0 ? this.drift : live[this.arrivals % live.length];
    const c = units.villagePos(v);
    const to = this.pickCamp(c, units, buildings, WILD.arriveCm[0], WILD.arriveCm[1], null);
    if (!to) return;
    this.arrivals++;
    this.addBand(to, units, match.sides[0], tick);
  }

  private addBand(camp: V, units: Units, village: number, tick: number): void {
    const n = WILD.sizeMin + this.rng.nextInt(WILD.sizeMax - WILD.sizeMin + 1);
    const ids = units.wildSpawn(village, camp, n);
    if (!ids.length) return;
    const band: WildBand = { id: this.nextId++, ids, camp, state: REST, until: tick + this.between(WILD.restTicks), run: false };
    this.bands.push(band);
    const sit = Math.max(1, Math.trunc((ids.length * WILD.sitPct) / 100));
    ids.forEach((id, i) => {
      const u = units.byId(id);
      if (u) units.wildRest(u, i < sit, camp);
    });
  }

  private middle(us: readonly { p: readonly number[] }[]): V {
    let x = 0, y = 0, z = 0;
    for (const u of us) { x += u.p[0]; y += u.p[1]; z += u.p[2]; }
    return onSphere([Math.trunc(x / us.length), Math.trunc(y / us.length), Math.trunc(z / us.length)]);
  }

  /** A point straight away from `threat`, beyond `from` (pickCamp then aims at it). */
  private awayFrom(from: V, threat: V): V {
    return onSphere([from[0] * 2 - threat[0], from[1] * 2 - threat[1], from[2] * 2 - threat[2]]);
  }

  private between([a, b]: readonly [number, number]): number {
    return a + this.rng.nextInt(b - a + 1);
  }

  checksum(mix: (v: number) => void): void {
    if (!this.level) return;
    mix(this.level); mix(this.bands.length); mix(this.drift); mix(this.arrivals); mix(this.startCount); mix(this.rng.getState());
    for (const b of this.bands) {
      mix(b.id); mix(b.state); mix(b.until); mix(b.camp[0]); mix(b.camp[1]); mix(b.camp[2]);
      for (const id of b.ids) mix(id);
    }
  }
}
