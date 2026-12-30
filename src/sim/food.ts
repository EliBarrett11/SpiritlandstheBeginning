/**
 * Food (Elliott, https://claude.ai/artifact/331ieNuqeKXMKsTNi5fGBo). Pure, integer-only and deterministic, like the rest of
 * src/sim.
 *
 * Food is no stock and nobody carries it in: a Food Source (src/sim/web.ts) takes one building, a Storehouse, and whoever
 * holds it may build homes in the land nearest to it, its region. Storehouses of one tribe at linked sources join by
 * themselves: a trade route runs between them. What that allows is worked out in units.ts.
 */
import { FOOD } from './economy';
import { Herds } from './herds';
import { woodUnits } from './wood';

type V = [number, number, number];
const d2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};
const sq = (cm: number): number => woodUnits(cm) * woodUnits(cm);

/** One plant of a berry source: where it stands and where its picker stands (sphere positions). */
export interface Plant {
  readonly p: V;
  readonly stand: V;
}

/** A Food Source. */
export interface Grove {
  readonly id: number;
  /** The village it was placed for, or -1. */
  readonly owner: number;
  /** Its middle (the middle of the Storehouse's plot there), and that plot's grid point and facing. */
  readonly p: V;
  readonly point: number;
  readonly face: number;
  readonly i: number;
  readonly j: number;
  readonly facing: number;
  /** BERRIES, HUNTING or FISHING (web.ts). */
  readonly kind: number;
  /** The terrain it lies in (planetSettings GREENWOOD ..): what kind of plant or animal it is. */
  readonly terrain: number;
  readonly plants: readonly Plant[];
  /** The sources it is linked to (ids). */
  readonly links: readonly number[];
  /** Under water (a land spell): nothing to eat until it is dry land again. */
  bare: boolean;
}

/** Step 148: a heap's number where a source's is asked for: this and its id. */
export const HEAP_ID = 1000;

/** What a Kin works at for a store. */
export const CARRY_WOOD = 2;

/** Step 148: logs lying on the ground where a store fell, anyone's to take (their ids in the woods). */
export interface Heap {
  readonly id: number;
  readonly p: V;
  readonly point: number;
  readonly logs: number[];
  /** The tick what is left of it is gone. */
  until: number;
}

/** A trade route between two Storehouses of a village (building ids) at linked sources. */
export interface Route {
  readonly id: number;
  readonly village: number;
  readonly from: number;
  readonly to: number;
  /** The way between them (sphere positions, `from`'s door first), how far along it each lies (sphere units), and whether that place is on the water. */
  pts: readonly V[];
  at: readonly number[];
  wet: readonly boolean[];
  metres: number;
  /** No way for now (the land was changed). */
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
  readonly wet: readonly boolean[];
  /** How worn it is, 0 .. TRADE.trailMax. */
  wear: number;
}

/** Two linked sources' number, the same whichever is named first. */
export const linkKey = (a: number, b: number): number => (a < b ? a * 256 + b : b * 256 + a);

export class Food {
  /** Step 203: the trade routes' trails. */
  readonly trails: Trail[] = [];
  nextTrail = 1;
  /** Step 146: the herds. */
  readonly herds = new Herds();
  /** The Food Sources (`groves` since step 144). */
  readonly groves: Grove[] = [];
  /** Whose region each grid point lies in (a source's id). */
  region: Uint8Array = new Uint8Array(0);
  /** Links whose route goes over water (linkKey). */
  readonly overWater = new Set<number>();
  readonly heaps: Heap[] = [];
  private nextHeap = 1;
  /** The routes there are now, by linkKey of their sources. */
  readonly routes = new Map<number, Route>();
  /** The building (id) that holds each Food Source. */
  readonly held = new Map<number, number>();
  /** Bumped when a source is taken or left, or a route changes. */
  links = 0;
  /** The villages food is played by: the match's sides. */
  sides: number[] = [];
  /** Bumped on every change the renderer shows. */
  version = 0;
  /** Whether this match has food at all (matches started without it play as before). */
  on = false;

  /** The Food Source a building holds, or 0. */
  sourceOf(building: number): number {
    for (const [s, id] of this.held) if (id === building) return s;
    return 0;
  }

  grove(id: number): Grove | undefined {
    return id > 0 ? this.groves[id - 1] : undefined;
  }

  /** The match's sources, their regions and links. */
  begin(sides: readonly number[], groves: readonly Grove[], region: Uint8Array): void {
    this.on = true;
    this.sides = [...sides];
    this.groves.length = 0;
    this.groves.push(...groves);
    this.region = region;
    this.held.clear();
    this.routes.clear();
    this.version++;
  }

  /** The routes a building is at. */
  routesAt(building: number): Route[] {
    const out: Route[] = [];
    for (const r of this.routes.values()) if (r.from === building || r.to === building) out.push(r);
    return out;
  }

  /** Once a second: a source whose ground went under water has nothing until it is dry again. */
  step(alive: (g: Grove) => boolean): void {
    for (const g of this.groves) {
      const bare = !alive(g);
      if (bare === g.bare) continue;
      g.bare = bare;
      this.version++;
    }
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
    for (const g of this.groves) { mix(g.point); mix(g.kind); mix(g.bare ? 1 : 0); }
    for (const [k, n] of this.held) { mix(k); mix(n); }
    for (const h of this.heaps) { mix(h.id); mix(h.point); mix(h.until); mix(h.logs.length); }
    for (const r of this.routes.values()) { mix(r.from); mix(r.to); mix(r.cut ? 1 : 0); mix(r.pts.length); }
    for (const t of this.trails) { mix(t.a); mix(t.b); mix(t.wear); mix(t.pts.length); }
    this.herds.checksum(mix);
  }
}
