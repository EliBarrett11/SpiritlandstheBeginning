/**
 * Step 144 (Elliott): food. Pure, integer-only and deterministic, like the rest of src/sim.
 *
 * Food comes from groves: fruiting plants of the terrain they stand in, found in the land the way the wild men's bands
 * are placed. Every tribe has one of its own at the same distance from its Spirit Circle; the richer ones lie about as
 * far from every tribe. A grove never runs dry (only while its ground lies under water).
 *
 * Step 254 (Elliott, https://claude.ai/artifact/73pLXjjmFA166fgwZp7c7B): Food is no stock. A source (a grove, or a herd)
 * takes one building, a Storehouse or an Outpost, and feeds FOOD.homes homes while enough Kin gather there; an Outpost's
 * traders carry it to the Storehouse it is linked to. Who feeds which homes is worked out in units.ts.
 */
import { isqrt } from './cube';
import { FOOD } from './economy';
import { Herds } from './herds';
import { woodUnits } from './wood';

type V = [number, number, number];
const d2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};
const sq = (cm: number): number => woodUnits(cm) * woodUnits(cm);

/** One plant of a grove: where it stands and where its picker stands (sphere positions). */
export interface Plant {
  readonly p: V;
  readonly stand: V;
}

export interface Grove {
  readonly id: number;
  /** The village it was placed for, or -1 (shared). */
  readonly owner: number;
  /** Its middle, and that middle's grid point. */
  readonly p: V;
  readonly point: number;
  /** The terrain it grows in (planetSettings GREENWOOD ..): what kind of plant it is. */
  readonly terrain: number;
  readonly plants: readonly Plant[];
  /** Per plant: its picker (unit id, 0 free) and that one's village. */
  readonly pickers: number[];
  readonly sides: number[];
  /** Under water (a land spell): nothing to pick until it is dry land again. */
  bare: boolean;
}

/** What placing the groves needs to know about the world (the units' rules give it). */
export interface GroveGround {
  readonly graph: { readonly count: number; readonly pos: ArrayLike<number>; nearest(p: readonly number[], near: number): number; locate(p: readonly number[]): number };
  /** Where each village's Spirit Circle area is centred. */
  villagePos(v: number): V;
  /** How long the walk to each point is from one (cm; -1: no way there). */
  walkFrom(point: number): Int32Array;
  /** Whether a plant and its picker can stand here (dry, no tree or rock in the way, walkable). */
  spotOk(p: readonly number[], roomCm: number): boolean;
  /** Whether p is at least cm from every standing building. */
  clearOfBuildings(p: readonly number[], cm: number): boolean;
  /** The point r cm from c at angle a (in sixtieths of a turn). */
  around(c: readonly number[], rCm: number, a: number): V;
  /** Step 204: how much of the land round a point can be built on (per cent of the Hut plots there). */
  roomAt(point: number): number;
  /** Step 204: eases the slopes round a point; put back as they were if `stays` says no. */
  ease(c: readonly number[], stays: () => boolean): boolean;
  /** Whether a Storehouse could stand near by (FOOD.siteCm away). */
  storeSite(p: readonly number[]): boolean;
  terrainAt(point: number): number;
  heightAt(point: number): number;
}

/** Further than any walk (sphere units). */
export const NO_WAY = 1 << 30;

/** Step 146: a herd's number where a grove's is asked for: this and its id. */
export const HERD_ID = 100;
/** Step 148: and a heap's of goods on the ground, and a route's (by the id of the Outpost it starts from). */
export const HEAP_ID = 1000;
export const ROUTE_ID = 1000000;

/** The two kinds of goods. */
export const CARRY_FOOD = 1;
export const CARRY_WOOD = 2;
/** Step 254: and the work of an Outpost's traders. */
export const CARRY_TRADE = 3;

/** Step 148: logs lying on the ground where a store fell, anyone's to take (their ids in the woods). */
export interface Heap {
  readonly id: number;
  readonly p: V;
  readonly point: number;
  readonly logs: number[];
  /** The tick what is left of it is gone. */
  until: number;
}

/** Step 251: an Outpost's route (building ids): traders of `village` carry its Food to its Storehouse. */
export interface Route {
  readonly village: number;
  readonly from: number;
  /** 0: its Storehouse is gone; the Outpost waits until it is given another. */
  to: number;
  /** The way between them (sphere positions), its length, and whether the land has cut it. */
  pts: readonly V[];
  metres: number;
  cut: boolean;
  /** The state of the land and the buildings that way was found on. */
  seen: string;
}

/** Step 203: the trail along a route, worn deeper by the loads that come by it. */
export interface Trail {
  readonly id: number;
  readonly village: number;
  readonly a: number;
  readonly b: number;
  readonly pts: readonly V[];
  /** How worn it is, 0 .. TRADE.trailMax. */
  wear: number;
}

export class Food {
  /** Step 203: trade trails. */
  readonly trails: Trail[] = [];
  nextTrail = 1;
  /** Step 146: the herds. */
  readonly herds = new Herds();
  readonly groves: Grove[] = [];
  readonly heaps: Heap[] = [];
  private nextHeap = 1;
  /** Step 251: the routes, by the Outpost they start from. */
  readonly routes = new Map<number, Route>();
  /** Step 254: the building (id) that holds each Food source (a grove's number, or HERD_ID and a herd's)... */
  readonly held = new Map<number, number>();
  /** ... and how many homes that building's source feeds now, and since when (units.ts feedTick). */
  readonly fed = new Map<number, { n: number; at: number }>();
  /** Bumped when a source is taken or left, or a route changes. */
  links = 0;
  /** Baskets ever picked, per village (the interface, the tools). */
  readonly picked = [0, 0, 0, 0, 0, 0, 0, 0];
  /** The villages food is played by: the match's sides. */
  sides: number[] = [];
  /** Bumped on every change the renderer shows. */
  version = 0;
  /** Whether this match has food at all (matches started without it play as before). */
  on = false;

  /** Step 254: plants a gatherer could not get to (the grove's number * 64 + the plant's), and the tick until which nobody tries. */
  readonly hard = new Map<number, number>();

  /** The Food source a building holds, or 0. */
  sourceOf(building: number): number {
    for (const [s, id] of this.held) if (id === building) return s;
    return 0;
  }

  grove(id: number): Grove | undefined {
    return id > 0 ? this.groves[id - 1] : undefined;
  }

  /** Puts the groves down at the start of a match: each side's own (one beside its start, more a short walk off), the rest shared. */
  place(sides: readonly number[], w: GroveGround): void {
    this.on = true;
    this.groves.length = 0;
    this.held.clear();
    this.fed.clear();
    this.sides = [...sides];
    const g = w.graph;
    const at = (p: number): V => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
    const centres = sides.map((v) => w.villagePos(v));
    // Only where every side can walk to; an own grove, where its side can.
    // (Step 251: by the way on foot, not across the water or a cliff.)
    const foot = centres.map((c) => w.walkFrom(g.nearest(c, g.locate(c))).map((cm) => (cm < 0 ? NO_WAY : woodUnits(cm))));
    const dist = centres.map((c) => {
      const out = new Int32Array(g.count);
      for (let p = 0; p < g.count; p++) out[p] = isqrt(d2(at(p), c));
      return out;
    });
    const apart = (p: V, cm: number): boolean => this.groves.every((o) => d2(o.p, p) >= sq(cm));
    // 1. Every side's own.
    const bare = new Set<number>(); // (Points tried in vain: no need to ease the ground there again.)
    const own = (v: number, k: number, rows: readonly (readonly [number, number, number])[], dist: readonly Int32Array[], apartCm: number = FOOD.apartCm): boolean => {
      // (Step 204: with room for an outpost beside it if there is such a place, before the next best distance.)
      for (const [lo, hi, ahead, room] of rows.flatMap((r) => FOOD.roomPct.map((x) => [...r, x]))) {
        const l = woodUnits(lo), h = woodUnits(hi), mid = (l + h) >> 1, a = woodUnits(ahead);
        const cand: [number, number][] = [];
        for (let p = 0; p < g.count; p++) {
          const d = dist[k][p];
          if (d < l || d > h || foot[k][p] === NO_WAY || w.roomAt(p) < room) continue;
          let other = 1 << 30;
          for (let j = 0; j < sides.length; j++) if (j !== k) other = Math.min(other, dist[j][p]);
          if (other < d + a) continue;
          // (The nearer to the middle of the band the better; then on the side away from the rivals.)
          cand.push([p, Math.min(other, d * 3) - 3 * Math.abs(d - mid)]);
        }
        cand.sort((x, y) => y[1] - x[1] || x[0] - y[0]);
        for (const [p] of cand) {
          if (bare.has(p) || !apart(at(p), apartCm)) continue;
          if (this.easePut(p, at(p), v, w)) return true;
          bare.add(p);
        }
      }
      return false;
    };
    sides.forEach((v, k) => own(v, k, FOOD.ownCm, dist));
    // Step 251 (Elliott: more food should be easy to find nearby): two more for each side, a short walk off, each another way
    // from the start if there is such a place.
    for (const rows of FOOD.nearCm) sides.forEach((v, k) => own(v, k, rows, foot, FOOD.nearApartCm) || own(v, k, rows, foot));
    const mine = this.groves.length;
    // 2. The shared ones: about as far from every side, each as far from the others as can be.
    const total = this.groves.length + (FOOD.shared[Math.max(0, Math.min(FOOD.shared.length - 1, sides.length - 2))] ?? 0);
    const minD = woodUnits(FOOD.sharedMinCm);
    let side = Infinity;
    centres.forEach((c, k) => { for (let j = 0; j < k; j++) side = Math.min(side, foot[j][g.nearest(c, g.locate(c))]); });
    for (const [pct, far, room] of [FOOD.sharedFarPct, 1000].flatMap((f) => FOOD.roomPct.flatMap((r) => FOOD.spreadPct.filter((x) => !r || x <= FOOD.fairPct).map((x) => [x, f, r])))) {
      if (this.groves.length >= total || sides.length < 2) break;
      const cand: number[] = [];
      for (let p = 0; p < g.count; p++) {
        let mn = NO_WAY, mx = 0;
        for (let k = 0; k < sides.length; k++) {
          mn = Math.min(mn, foot[k][p]);
          mx = Math.max(mx, foot[k][p]);
        }
        if (mx === NO_WAY || mn < minD || (mx - mn) * 100 > mx * pct || mx * 100 > side * far || w.roomAt(p) < room) continue;
        cand.push(p);
      }
      const near = new Float64Array(g.count).fill(Number.MAX_SAFE_INTEGER);
      const seen = new Set<Grove>();
      const bad = new Uint8Array(g.count);
      while (this.groves.length < total) {
        for (const o of this.groves) {
          if (seen.has(o)) continue;
          seen.add(o);
          for (const p of cand) near[p] = Math.min(near[p], d2(at(p), o.p));
        }
        let best = -1, bd = sq(FOOD.sharedApartCm);
        for (const p of cand) if (!bad[p] && near[p] > bd) { best = p; bd = near[p]; }
        if (best < 0) break;
        bad[best] = 1;
        this.easePut(best, at(best), -1, w);
      }
    }
    // 3. On islands of their own: more for each, where it can walk.
    if (sides.length > 1 && this.groves.length === mine) for (let n = 0; n < FOOD.alone; n++) sides.forEach((v, k) => own(v, k, FOOD.aloneCm, dist));
    this.version++;
  }

  /** Step 204: eases the slopes round a point and puts a grove there; the ground stays as it was if there is no room. */
  private easePut(point: number, c: V, owner: number, w: GroveGround): boolean {
    if (w.heightAt(point) < FOOD.minHeightCm || !w.clearOfBuildings(c, FOOD.buildingCm)) return false;
    return w.ease(c, () => this.put(point, c, owner, w));
  }

  /** A grove at grid point `point`, if enough of its plants find room round it. */
  private put(point: number, c: V, owner: number, w: GroveGround): boolean {
    if (w.heightAt(point) < FOOD.minHeightCm || !w.clearOfBuildings(c, FOOD.buildingCm) || !w.spotOk(c, 60) || !w.storeSite(c)) return false;
    const want = owner >= 0 ? FOOD.plants : FOOD.sharedPlants;
    const plants: Plant[] = [];
    // Rings round the middle; every plant keeps apartPlantCm from the others and has room for its picker outside it.
    for (const r of FOOD.ringsCm)
      for (let a = 0; a < 60 && plants.length < want; a += FOOD.ringStep) {
        const turn = (a + point * 7) % 60;
        const p = w.around(c, r, turn);
        if (!plants.every((q) => d2(q.p, p) >= sq(FOOD.apartPlantCm)) || !w.spotOk(p, FOOD.plantRoomCm)) continue;
        const stand = w.around(c, r + FOOD.standCm, turn);
        if (!w.spotOk(stand, 10)) continue;
        plants.push({ p, stand });
      }
    if (plants.length < want) return false;
    this.groves.push({
      id: this.groves.length + 1, owner, p: c, point, terrain: w.terrainAt(point),
      plants, pickers: plants.map(() => 0), sides: plants.map(() => -1), bare: false,
    });
    return true;
  }

  /** Once a second: a grove whose ground went under water has nothing to pick until it is dry again. */
  step(alive: (g: Grove) => boolean): void {
    for (const g of this.groves) {
      const bare = !alive(g);
      if (bare === g.bare) continue;
      g.bare = bare;
      this.version++;
    }
  }

  /** Pickers at or on their way to a grove (`v`: a village's only). */
  busy(g: Grove, v = -1): number {
    let n = 0;
    for (let k = 0; k < g.pickers.length; k++) if (g.pickers[k] && (v < 0 || g.sides[k] === v)) n++;
    return n;
  }

  /** Whether there is a place for one more picker of village v. */
  room(g: Grove, v: number): boolean {
    return !g.bare && this.busy(g) < g.pickers.length && this.busy(g, v) < FOOD.gatherers;
  }

  /** Takes the free place nearest to p for a picker of village v: its number, or -1. */
  claim(g: Grove, id: number, p: readonly number[], v: number, tick = 0): number {
    const have = g.pickers.indexOf(id);
    if (have >= 0) return have;
    if (!this.room(g, v)) return -1;
    let best = -1, bd = Infinity;
    for (let k = 0; k < g.plants.length; k++) {
      if (g.pickers[k] || (this.hard.get(g.id * 64 + k) ?? 0) > tick) continue;
      const d = d2(g.plants[k].stand, p);
      if (d < bd) { bd = d; best = k; }
    }
    if (best >= 0) {
      g.pickers[best] = id;
      g.sides[best] = v;
    }
    return best;
  }

  release(grove: number, id: number): void {
    const g = this.grove(grove);
    if (!g) return;
    const k = g.pickers.indexOf(id);
    if (k >= 0) g.pickers[k] = 0;
  }

  /** A basket picked: false if its ground went under water. */
  pick(g: Grove, village: number): boolean {
    if (g.bare) return false;
    if (village >= 0 && village < this.picked.length) this.picked[village]++;
    return true;
  }

  heap(id: number): Heap | undefined {
    return this.heaps.find((h) => h.id === id);
  }

  /** Goods put on the ground at p (its grid point given), on a heap lying there already if there is one. */
  spill(p: readonly number[], point: number, logs: readonly number[], tick: number): void {
    if (!logs.length) return;
    let h = this.heaps.find((x) => d2(x.p, p) <= sq(FOOD.heapCm));
    if (!h) {
      h = { id: this.nextHeap++, p: [p[0], p[1], p[2]], point, logs: [], until: 0 };
      this.heaps.push(h);
    }
    h.logs.push(...logs);
    h.until = tick + FOOD.heapTicks;
    this.version++;
  }

  checksum(mix: (v: number) => void): void {
    if (!this.on) return;
    mix(this.groves.length);
    for (const g of this.groves) {
      mix(g.point); mix(g.bare ? 1 : 0);
      for (const id of g.pickers) mix(id);
    }
    for (const [k, n] of this.held) { mix(k); mix(n); }
    for (const [k, f] of this.fed) { mix(k); mix(f.n); }
    for (const h of this.heaps) { mix(h.id); mix(h.point); mix(h.until); mix(h.logs.length); }
    for (const r of this.routes.values()) { mix(r.from); mix(r.to); mix(r.cut ? 1 : 0); mix(r.pts.length); }
    for (const t of this.trails) { mix(t.a); mix(t.b); mix(t.wear); mix(t.pts.length); }
    this.herds.checksum(mix);
  }
}
