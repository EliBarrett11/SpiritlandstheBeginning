/**
 * Step 144 (Elliott): food. Pure, integer-only and deterministic, like the rest of src/sim.
 *
 * Food comes from groves: fruiting plants of the terrain they stand in, found in the land the way the wild men's bands
 * are placed. Every tribe has one of its own at the same distance from its Spirit Circle; the richer ones lie about as
 * far from every tribe. Kin pick a basket at a time and carry it to the nearest Storehouse, which keeps wood too.
 *
 * - A grove holds so many baskets and grows them back. Picked bare, it grows at half speed until a quarter full again.
 * - Each plant has a place for one picker.
 * - A Storehouse keeps at most FOOD.storeMax baskets. What is stored counts for the whole tribe, wherever it lies.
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

/** How a village's Kin gather food on their own: not at all, enough to stay content, or as much as keeps everyone well fed. */
export const GATHER_NONE = 0;
export const GATHER_ENOUGH = 1;
export const GATHER_PLENTY = 2;
export const GATHER_NAMES = ['None', 'Enough', 'Plenty'] as const;

/** Step 145: how a tribe is fed. */
export const FED_HUNGRY = 0;
export const FED_CONTENT = 1;
export const FED_WELL = 2;
export const FED_NAMES = ['Hungry', 'Content', 'Well fed'] as const;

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
  /** The most baskets it holds, and the ticks one basket takes to grow. */
  readonly max: number;
  readonly growTicks: number;
  readonly plants: readonly Plant[];
  /** Per plant: its picker (unit id, 0 free). */
  readonly pickers: number[];
  /** Baskets on it now, growth towards the next (half ticks), and whether it was picked bare. */
  food: number;
  grow: number;
  bare: boolean;
}

/** What placing the groves needs to know about the world (the units' rules give it). */
export interface GroveGround {
  readonly graph: { readonly count: number; readonly pos: ArrayLike<number>; nearest(p: readonly number[], near: number): number; locate(p: readonly number[]): number };
  /** Where each village's Spirit Circle area is centred. */
  villagePos(v: number): V;
  /** Points a walker can get to from a point. */
  reachFrom(point: number): Uint8Array;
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

/** Step 146: a herd's number where a grove's is asked for: this and its id. */
export const HERD_ID = 100;
/** Step 148: and a heap's of goods on the ground, and a carriers' route's (by the building id it starts from). */
export const HEAP_ID = 1000;
export const ROUTE_ID = 1000000;

/** Step 203: the work plan's share of wood that means: idle Kin fill whichever store is lower, food or wood, until both are full. */
export const STOCK_BOTH = 101;

/** What a route carries (bits). */
export const CARRY_FOOD = 1;
export const CARRY_WOOD = 2;

/** Step 148: goods lying on the ground, anyone's to take: baskets, and logs of the woods (their ids). */
export interface Heap {
  readonly id: number;
  readonly p: V;
  readonly point: number;
  food: number;
  readonly logs: number[];
  /** The tick what is left of it is gone. */
  until: number;
}

/** Step 148: idle Kin of `village` carry goods from one of its stores to another (building ids). */
export interface Route {
  readonly village: number;
  readonly from: number;
  readonly to: number;
  readonly what: number;
  /** Step 201: the tribe set it up by itself (trade()); it ends when the stores are even. */
  readonly auto?: boolean;
}

/** Step 203: the way carriers walk between two stores (building ids, the lower first), worn into the ground by their loads. */
export interface Trail {
  readonly village: number;
  readonly a: number;
  readonly b: number;
  /** Where the first carrier walked, from one store to the other (sphere positions). */
  readonly pts: readonly V[];
  /** How worn it is, 0 .. FOOD.trailMax. */
  wear: number;
}

export class Food {
  /** Step 203: trade trails. */
  readonly trails: Trail[] = [];
  /** Step 146: the herds. */
  readonly herds = new Herds();
  readonly groves: Grove[] = [];
  readonly heaps: Heap[] = [];
  private nextHeap = 1;
  /** Carriers' routes, by the store they start from. */
  readonly routes = new Map<number, Route>();
  /** Step 201: Storehouses the player told to send nothing by themselves. */
  readonly keeps = new Set<number>();
  /** Baskets by Storehouse (building id). */
  readonly stock = new Map<number, number>();
  /** Baskets ever picked, per village (the interface, the tools). */
  readonly picked = [0, 0, 0, 0, 0, 0, 0, 0];
  /** Step 145, per village: how it is fed (FED_*), what is left of the last basket (ticks for one person; below 0: what
   *  those who eat have gone without), and baskets eaten. */
  readonly fed = [1, 1, 1, 1, 1, 1, 1, 1];
  readonly meal = [0, 0, 0, 0, 0, 0, 0, 0];
  readonly eaten = [0, 0, 0, 0, 0, 0, 0, 0];
  /** The villages that eat: the match's sides. */
  eaters: number[] = [];
  /** Bumped on every change the renderer shows. */
  version = 0;
  /** Whether this match has food at all (matches started without it play as before). */
  on = false;

  grove(id: number): Grove | undefined {
    return id > 0 ? this.groves[id - 1] : undefined;
  }

  /** Puts the groves down at the start of a match: one per side, the rest shared. */
  place(sides: readonly number[], w: GroveGround): void {
    this.on = true;
    this.groves.length = 0;
    this.stock.clear();
    this.eaters = [...sides];
    const g = w.graph;
    const at = (p: number): V => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
    const centres = sides.map((v) => w.villagePos(v));
    // Only where every side can walk to; an own grove, where its side can.
    const reach = centres.map((c) => w.reachFrom(g.nearest(c, g.locate(c))));
    const dist = centres.map((c) => {
      const out = new Int32Array(g.count);
      for (let p = 0; p < g.count; p++) out[p] = isqrt(d2(at(p), c));
      return out;
    });
    const apart = (p: V, cm: number): boolean => this.groves.every((o) => d2(o.p, p) >= sq(cm));
    // 1. Every side's own.
    const bare = new Set<number>(); // (Points tried in vain: no need to ease the ground there again.)
    const own = (v: number, k: number, rows: readonly (readonly [number, number, number])[]): void => {
      // (Step 204: with room for an outpost beside it if there is such a place, before the next best distance.)
      for (const [lo, hi, ahead, room] of rows.flatMap((r) => FOOD.roomPct.map((x) => [...r, x]))) {
        const l = woodUnits(lo), h = woodUnits(hi), mid = (l + h) >> 1, a = woodUnits(ahead);
        const cand: [number, number][] = [];
        for (let p = 0; p < g.count; p++) {
          const d = dist[k][p];
          if (d < l || d > h || !reach[k][p] || w.roomAt(p) < room) continue;
          let other = 1 << 30;
          for (let j = 0; j < sides.length; j++) if (j !== k) other = Math.min(other, dist[j][p]);
          if (other < d + a) continue;
          // (The nearer to the middle of the band the better; then on the side away from the rivals.)
          cand.push([p, Math.min(other, d * 3) - 3 * Math.abs(d - mid)]);
        }
        cand.sort((x, y) => y[1] - x[1] || x[0] - y[0]);
        for (const [p] of cand) {
          if (bare.has(p) || !apart(at(p), FOOD.apartCm)) continue;
          if (this.easePut(p, at(p), v, w)) return;
          bare.add(p);
        }
      }
    };
    sides.forEach((v, k) => own(v, k, FOOD.ownCm));
    // 2. The shared ones: about as far from every side, each as far from the others as can be.
    const total = this.groves.length + (FOOD.shared[Math.max(0, Math.min(FOOD.shared.length - 1, sides.length - 2))] ?? 0);
    const minD = woodUnits(FOOD.sharedMinCm);
    let side = Infinity;
    centres.forEach((a, k) => { for (const b of centres.slice(0, k)) side = Math.min(side, isqrt(d2(a, b))); });
    for (const [pct, far, room] of [FOOD.sharedFarPct, 1000].flatMap((f) => FOOD.roomPct.flatMap((r) => FOOD.spreadPct.filter((x) => !r || x <= FOOD.fairPct).map((x) => [x, f, r])))) {
      if (this.groves.length >= total || sides.length < 2) break;
      const cand: number[] = [];
      for (let p = 0; p < g.count; p++) {
        let mn = 1 << 30, mx = 0, all = 1;
        for (let k = 0; k < sides.length; k++) {
          all &= reach[k][p];
          mn = Math.min(mn, dist[k][p]);
          mx = Math.max(mx, dist[k][p]);
        }
        if (!all || mn < minD || (mx - mn) * 100 > mx * pct || mx * 100 > side * far || w.roomAt(p) < room) continue;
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
    if (sides.length > 1 && this.groves.every((g) => g.owner >= 0)) for (let n = 0; n < FOOD.alone; n++) sides.forEach((v, k) => own(v, k, FOOD.aloneCm));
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
      max: owner >= 0 ? FOOD.groveMax : FOOD.sharedMax,
      growTicks: owner >= 0 ? FOOD.growTicks : FOOD.sharedGrowTicks,
      plants, pickers: plants.map(() => 0),
      food: owner >= 0 ? FOOD.groveMax : FOOD.sharedMax, grow: 0, bare: false,
    });
    return true;
  }

  /** Each tick: the groves grow. `alive` tells whether a grove's ground is still dry land. */
  step(alive: (g: Grove) => boolean): void {
    for (const g of this.groves) {
      if (g.food >= g.max) continue;
      g.grow += g.bare ? 1 : 2;
      if (g.grow < g.growTicks * 2) continue;
      g.grow = 0;
      if (!alive(g)) {
        // Under water (a land spell): nothing grows until it is land again.
        g.food = 0;
        g.bare = true;
        continue;
      }
      g.food++;
      if (g.bare && g.food * 100 >= g.max * FOOD.bareUntilPct) g.bare = false;
      this.version++;
    }
  }

  /** Pickers at or on their way to a grove. */
  busy(g: Grove): number {
    let n = 0;
    for (const id of g.pickers) if (id) n++;
    return n;
  }

  /** Whether there is a basket and a place for one more picker. */
  room(g: Grove): boolean {
    const n = this.busy(g);
    return n < g.pickers.length && n < g.food;
  }

  /** Takes the free place nearest to p for a picker: its number, or -1. */
  claim(g: Grove, id: number, p: readonly number[]): number {
    const have = g.pickers.indexOf(id);
    if (have >= 0) return have;
    if (!this.room(g)) return -1;
    let best = -1, bd = Infinity;
    for (let k = 0; k < g.plants.length; k++) {
      if (g.pickers[k]) continue;
      const d = d2(g.plants[k].stand, p);
      if (d < bd) { bd = d; best = k; }
    }
    if (best >= 0) g.pickers[best] = id;
    return best;
  }

  release(grove: number, id: number): void {
    const g = this.grove(grove);
    if (!g) return;
    const k = g.pickers.indexOf(id);
    if (k >= 0) g.pickers[k] = 0;
  }

  /** A basket picked: false if there is none left. */
  pick(g: Grove, village: number): boolean {
    if (g.food <= 0) return false;
    g.food--;
    if (g.food === 0) {
      g.bare = true;
      g.grow = 0;
    }
    if (village >= 0 && village < this.picked.length) this.picked[village]++;
    this.version++;
    return true;
  }

  heap(id: number): Heap | undefined {
    return this.heaps.find((h) => h.id === id);
  }

  /** Goods put on the ground at p (its grid point given), on a heap lying there already if there is one. */
  spill(p: readonly number[], point: number, food: number, logs: readonly number[], tick: number): void {
    if (food <= 0 && !logs.length) return;
    let h = this.heaps.find((x) => d2(x.p, p) <= sq(FOOD.heapCm));
    if (!h) {
      h = { id: this.nextHeap++, p: [p[0], p[1], p[2]], point, food: 0, logs: [], until: 0 };
      this.heaps.push(h);
    }
    h.food += food;
    h.logs.push(...logs);
    h.until = tick + FOOD.heapTicks;
    this.version++;
  }

  /** Up to n baskets off a heap: how many. */
  takeHeap(h: Heap, n: number): number {
    const k = Math.min(n, h.food);
    h.food -= k;
    if (k) this.version++;
    return k;
  }

  stored(store: number): number {
    return this.stock.get(store) ?? 0;
  }

  /** A basket put into a Storehouse: false if it is full. */
  put1(store: number): boolean {
    const n = this.stored(store);
    if (n >= FOOD.storeMax) return false;
    this.stock.set(store, n + 1);
    this.version++;
    return true;
  }

  /** Step 145: a basket out of a Storehouse: false if it has none. */
  take1(store: number): boolean {
    const n = this.stored(store);
    if (n <= 0) return false;
    this.stock.set(store, n - 1);
    this.version++;
    return true;
  }

  /**
   * Step 145, each tick: a village's meal. `mouths` of its `people` eat; `next` is the Storehouse to eat from (0: no food
   * anywhere) and `stored` what they hold together.
   */
  eat(v: number, people: number, mouths: number, stored: number, next: number): void {
    const was = this.fed[v];
    let left = this.meal[v] - mouths, have = stored;
    if (mouths > 0 && left <= 0 && this.take1(next)) {
      left += FOOD.basketTicks;
      this.eaten[v]++;
      have--;
    }
    // What they went without counts up to the point where they are hungry, so a tribe that finds food soon recovers.
    const least = -mouths * FOOD.hungryTicks;
    this.meal[v] = Math.max(least, left);
    let now = was;
    if (was === FED_HUNGRY) {
      if (!mouths || left > 0) now = FED_CONTENT;
    } else if (mouths > 0 && left <= least) now = FED_HUNGRY;
    else if (was === FED_WELL) {
      if (have * 100 < people * FOOD.wellEndPct) now = FED_CONTENT;
    } else if (people > 0 && have * 100 >= people * FOOD.wellPct) now = FED_WELL;
    this.fed[v] = now;
  }

  checksum(mix: (v: number) => void): void {
    if (!this.on) return;
    for (const v of this.eaters) { mix(this.fed[v]); mix(this.meal[v]); }
    mix(this.groves.length);
    for (const g of this.groves) {
      mix(g.point); mix(g.food); mix(g.grow); mix(g.bare ? 1 : 0);
      for (const id of g.pickers) mix(id);
    }
    for (const [k, n] of this.stock) { mix(k); mix(n); }
    for (const h of this.heaps) { mix(h.id); mix(h.point); mix(h.food); mix(h.until); mix(h.logs.length); }
    for (const r of this.routes.values()) { mix(r.from); mix(r.to); mix(r.what); }
    for (const id of this.keeps) mix(id);
    for (const t of this.trails) { mix(t.a); mix(t.b); mix(t.wear); mix(t.pts.length); }
    this.herds.checksum(mix);
  }
}
