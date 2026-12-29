/**
 * Step 80 (Elliott): wild men in matches. Small nomad bands of grey Wanderers (no tribe) live out in the land from the
 * start. Only Call of Kin brings them into a tribe (never past its population limit); nobody fights them, though
 * spells still hurt them (friendly fire is on).
 *
 * Step 209 (Elliott): they are the way to grow early on.
 * - At the start every side gets the same camps at the same distances from its Spirit Circle (homeCm: 60, 90 and 120 m),
 *   homeSize people each, nearer to it than to any other side. They stay put for holdTicks. Larger bands (midMin to
 *   midMax) camp between two sides, about as far from both (spreadPct).
 * - For the first earlyTicks, every earlyEvery ticks a new camp comes to each side that has fewer than at the start
 *   (it called some); after that one band at a time, every arriveEvery ticks while there are fewer than at the start,
 *   near the side with the fewest people (taking turns when no side is behind).
 * - The smoke of a resting camp is seen from smokeCm away (smokeFrom): that is how a tribe finds it.
 * - A band rests at its camp (most of it sitting round the middle, which stays free for the fire), then walks a short
 *   hop together to a new camp, on gentle ground and clear of every building (buildingCm); it runs from fights and from being hurt, and a
 *   camp that is built up to (crowdCm) moves off.
 * - Catch-up: every driftEvery ticks, when one side has driftPct % or less of the biggest side's people, the bands'
 *   hops lean towards it (they stop at the edge of its land, never walking in by themselves).
 *
 * Pure and deterministic: integers, its own seeded Rng, run from World.step after the units move.
 */
import { isqrt, pointIndex, SPHERE_UNITS } from './cube';
import { PLANET_RADIUS_M } from './planetConstants';
import { DESTROYED, type Buildings } from './buildings';
import type { Match } from './match';
import { WILD_NONE } from './matchOptions';
import { Rng } from './rng';
import { ALIVE, DEAD, DROWNED, onSphere, ROLE_WANDERER, unitsFromCm, WILD_FIRE_CM, type Units, type V } from './units';

/** Wild men amounts in the match setup. */
export { WILD_FEW, WILD_LEVEL_NAMES, WILD_MANY, WILD_NONE, WILD_NORMAL } from './matchOptions';

export const WILD = {
  /** Each side's own camps by level: this far from its Spirit Circle (cm), in the order they are dealt out. */
  homeCm: [[], [6000, 9000], [6000, 9000, 12000], [6000, 9000, 12000, 10500]] as readonly (readonly number[])[],
  /** ... give or take (cm: the first of these that finds a place), and further from every other side by aheadCm. */
  homeOffCm: [400, 900, 1800] as const,
  aheadCm: 4000,
  /** The walk there is at most this much longer than the straight way (%; let go when no place is found). */
  detourPct: 150,
  homeSize: 5,
  /** Large bands between the sides (each between two of them, in turn), by level (rows) and tribes in the match 2, 3, 4 (columns), and their size. */
  mid: [[0, 0, 0], [1, 3, 4], [2, 3, 4], [4, 6, 8]] as readonly (readonly number[])[],
  midMin: 8,
  midMax: 10,
  /** Bands that walk in later. */
  sizeMin: 4,
  sizeMax: 6,
  /** Home camps stay where they are this long from the start (ticks: 10 minutes), a new one at least holdNewTicks. */
  holdTicks: 6000,
  holdNewTicks: 3000,
  /** A home camp starts at least this far from any building, and moves off when one goes up within crowdCm. */
  homeClearCm: 3000,
  crowdCm: 1800,
  /** Nobody sits or stands this near the middle of a camp (cm): the fire's place. */
  fireCm: WILD_FIRE_CM,
  /** How far the smoke of a resting camp is seen (cm). */
  smokeCm: 10000,
  /** ... at least this far from every Spirit Circle, distances to the two sides within spreadPct of each other. */
  midMinCm: 10000,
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
  /** New camps early on: until earlyTicks, every earlyEvery ticks, earlyCm from the side they come to. */
  earlyTicks: 6000,
  earlyEvery: 1200,
  earlyCm: [7000, 11000] as const,
  /** New bands after that: every arriveEvery ticks (up to the start count), arriveCm from the side they come to help. */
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
  /** Step 209: the side whose own camp it is (village), -1 for the others; it stays put until the tick `hold`. */
  readonly home: number;
  readonly hold: number;
  /** It stopped short of its new camp and is gathering again where it is. */
  gather: boolean;
}

const d2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};
const sq = (cm: number): number => {
  const u = unitsFromCm(cm);
  return u * u;
};
const cmFromUnits = (u: number): number => Math.trunc((u * PLANET_RADIUS_M * 100) / SPHERE_UNITS);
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

  /** Bands at the start for a level and a number of sides (each side's own, and the large ones between them). */
  static bandsFor(level: number, sides: number): number {
    const l = Math.max(0, Math.min(3, level | 0));
    return WILD.homeCm[l].length * sides + WILD.mid[l][Math.max(0, Math.min(2, sides - 2))];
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
    const walks = sides.map((v) => {
      const c = units.villagePos(v);
      const r = units.paths.walkFrom(g.nearest(c, g.locate(c)));
      for (let p = 0; p < g.count; p++) if (r[p] >= 0) reach[p] = 1;
      return r;
    });
    this.reach = reach;
    const centres = sides.map((v) => units.villagePos(v));
    const camps: V[] = [];
    const at = (p: number): V => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
    const ok = (p: number, cm: number): boolean => reach[p] === 1 && units.wildSpotOk(at(p)) && this.clearOfBuildings(at(p), units, buildings, cm);
    // Distances (units) from every grid point to every side.
    const dist: Int32Array[] = centres.map((c) => {
      const out = new Int32Array(g.count);
      for (let p = 0; p < g.count; p++) out[p] = isqrt(d2(at(p), c));
      return out;
    });
    // 1. The sides' own camps: ring by ring, every side at the same distance, spread round it.
    const homes: number[] = [];
    const ahead = unitsFromCm(WILD.aheadCm), spread = unitsFromCm(WILD.apartCm);
    for (const ringCm of WILD.homeCm[this.level])
      for (let k = 0; k < sides.length; k++) {
        const mid = unitsFromCm(ringCm);
        let spot = -1;
        for (const [n, offCm] of WILD.homeOffCm.entries()) {
          const off = unitsFromCm(offCm), last = n === WILD.homeOffCm.length - 1;
          const cand: [number, number][] = [];
          for (let p = 0; p < g.count; p++) {
            const dk = dist[k][p], step = Math.abs(dk - mid);
            if (step > off || walks[k][p] < 0) continue;
            if (!last && walks[k][p] * 100 > cmFromUnits(dk) * WILD.detourPct) continue;
            let other = 1 << 30;
            for (let j = 0; j < sides.length; j++) if (j !== k) other = Math.min(other, dist[j][p]);
            if (other < dk + (last ? 0 : ahead)) continue;
            // (Away from the camps there already, then away from the other sides.)
            let near = spread * 2;
            const q = at(p);
            for (const c of camps) near = Math.min(near, isqrt(d2(q, c)));
            if (near < spread >> 1) continue;
            cand.push([p, near * 4 + other - step]);
          }
          cand.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
          for (const [p] of cand) if (ok(p, WILD.homeClearCm)) { spot = p; break; }
          if (spot >= 0) break;
        }
        if (spot < 0) continue;
        camps.push(at(spot));
        homes.push(sides[k]);
      }
    // 2. The large bands, each between two sides: about as far from both, as near as there is a place, no nearer to a
    //    third. The pairs take turns round the table, so every side has as many beside it.
    const minD = unitsFromCm(WILD.midMinCm), apart = sq(WILD.apartCm), n = sides.length;
    for (let m = 0; m < WILD.mid[this.level][Math.min(2, n - 2)]; m++) {
      const a = m % n, b = (m + 1) % n;
      let spot = -1;
      for (const pct of WILD.spreadPct) {
        const cand: [number, number][] = [];
        for (let p = 0; p < g.count; p++) {
          const da = dist[a][p], db = dist[b][p], mn = Math.min(da, db), mx = Math.max(da, db);
          if (walks[a][p] < 0 && walks[b][p] < 0) continue;
          if (mn < minD || (mx - mn) * 100 > mx * pct || dist.some((d) => d[p] < mn)) continue;
          cand.push([p, mx]);
        }
        cand.sort((x, y) => x[1] - y[1] || x[0] - y[0]);
        for (const [p] of cand) {
          const q = at(p);
          if (camps.every((c) => d2(c, q) >= apart) && ok(p, WILD.buildingCm)) { spot = p; break; }
        }
        if (spot >= 0) break;
      }
      if (spot >= 0) camps.push(at(spot));
    }
    camps.forEach((c, k) => {
      if (k < homes.length) this.addBand(c, units, sides[0], 0, WILD.homeSize, homes[k], WILD.holdTicks);
      else this.addBand(c, units, sides[0], 0, this.between([WILD.midMin, WILD.midMax]));
    });
    this.startCount = this.bands.length;
  }

  /** Each tick (after the units move). */
  step(tick: number, units: Units, match: Match, buildings: Buildings): void {
    if (!this.level || match.sides.length < 2) return;
    if (tick % WILD.driftEvery === 0) this.pickDrift(units, match);
    if (tick <= WILD.earlyTicks) {
      if (tick % WILD.earlyEvery === 0) this.arriveEarly(tick, units, match, buildings);
    } else if (tick % WILD.arriveEvery === 0 && this.bands.length < this.startCount) this.arrive(tick, units, match, buildings);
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
      // There (the middle free for the fire); stopped short, they gather once more round where they are.
      const mid = this.middle(us);
      if (d2(mid, band.camp) > sq(400)) {
        band.camp = mid;
        // (On good ground close by, if it is steep there.)
        const to = band.gather ? null : units.wildSpotOk(mid) ? mid : this.pickCamp(mid, units, buildings, 600, 2000, null, WILD.homeClearCm);
        if (to) {
          this.walk(band, us, to, false, tick, units);
          band.gather = true;
          return;
        }
      }
      band.state = REST;
      band.run = band.gather = false;
      band.until = this.restUntil(tick, band.hold);
      const sit = Math.max(1, Math.trunc((us.length * WILD.sitPct) / 100));
      us.forEach((u, i) => units.wildRest(u, i < sit, band.camp));
      return;
    }
    if (tick < band.until) {
      // A home camp stays put, unless someone builds right up to it.
      if (tick >= band.hold || tick % 100 !== 3 || this.clearOfBuildings(band.camp, units, buildings, WILD.crowdCm)) return;
      const out = this.pickCamp(band.camp, units, buildings, WILD.hopCm[0], WILD.hopCm[1], this.awayFrom(band.camp, units.villagePos(band.home)), WILD.homeClearCm);
      if (out) this.walk(band, us, out, false, tick, units);
      return;
    }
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
  private pickCamp(from: V, units: Units, buildings: Buildings, loCm: number, hiCm: number, toward: V | null, clearCm: number = WILD.buildingCm, good?: (p: V) => boolean): V | null {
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
      if (!units.wildSpotOk(p) || !this.clearOfBuildings(p, units, buildings, clearCm) || (good && !good(p))) continue;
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

  /**
   * Step 209: early on, a new camp for every side that has fewer of its own than at the start: nearer to it than to
   * the others, and not on top of another camp.
   */
  private arriveEarly(tick: number, units: Units, match: Match, buildings: Buildings): void {
    match.sides.forEach((v, k) => {
      if (match.outAt[k] >= 0 || this.bands.filter((b) => b.home === v).length >= WILD.homeCm[this.level].length) return;
      const c = units.villagePos(v), others = match.sides.filter((o) => o !== v).map((o) => units.villagePos(o)), apart = sq(WILD.apartCm >> 1);
      const good = (p: V): boolean => others.every((o) => d2(p, o) > d2(p, c)) && this.bands.every((b) => d2(b.camp, p) >= apart);
      let to: V | null = null;
      for (let t = 0; t < 8 && !to; t++) to = this.pickCamp(c, units, buildings, WILD.earlyCm[0], WILD.earlyCm[1], null, WILD.homeClearCm, good);
      if (!to) return;
      this.arrivals++;
      this.addBand(to, units, match.sides[0], tick, WILD.homeSize, v, Math.max(WILD.holdTicks, tick + WILD.holdNewTicks));
    });
  }

  /** Step 209: the resting camps whose smoke is seen from p. */
  smokeFrom(p: readonly number[]): WildBand[] {
    const r = sq(WILD.smokeCm);
    return this.bands.filter((b) => b.state === REST && d2(b.camp, p) <= r);
  }

  /** A new band walks in near the side that is behind (or the next side in turn). */
  private arrive(tick: number, units: Units, match: Match, buildings: Buildings): void {
    const live = match.sides.filter((_, k) => match.outAt[k] < 0);
    if (!live.length) return;
    const v = this.drift >= 0 ? this.drift : live[this.arrivals % live.length];
    const c = units.villagePos(v);
    let to: V | null = null;
    for (let t = 0; t < 8 && !to; t++) to = this.pickCamp(c, units, buildings, WILD.arriveCm[0], WILD.arriveCm[1], null);
    if (!to) return;
    this.arrivals++;
    this.addBand(to, units, match.sides[0], tick, this.between([WILD.sizeMin, WILD.sizeMax]));
  }

  private addBand(camp: V, units: Units, village: number, tick: number, n: number, home = -1, hold = 0): void {
    const ids = units.wildSpawn(village, camp, n);
    if (!ids.length) return;
    const band: WildBand = { id: this.nextId++, ids, camp, state: REST, until: this.restUntil(tick, hold), run: false, home, hold, gather: false };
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

  /** When a camp breaks up: after a rest, a home camp not before its hold is over (nor all of them at once). */
  private restUntil(tick: number, hold: number): number {
    const rest = this.between(WILD.restTicks);
    return Math.max(tick, hold) + rest;
  }

  private between([a, b]: readonly [number, number]): number {
    return a + this.rng.nextInt(b - a + 1);
  }

  checksum(mix: (v: number) => void): void {
    if (!this.level) return;
    mix(this.level); mix(this.bands.length); mix(this.drift); mix(this.arrivals); mix(this.startCount); mix(this.rng.getState());
    for (const b of this.bands) {
      mix(b.id); mix(b.home); mix(b.hold); mix(b.gather ? 1 : 0); mix(b.state); mix(b.until); mix(b.camp[0]); mix(b.camp[1]); mix(b.camp[2]);
      for (const id of b.ids) mix(id);
    }
  }
}
