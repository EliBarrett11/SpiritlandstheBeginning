/**
 * Step 246 (Elliott 2026-12-29: "an Auto-Scout button ... explore logically starting with areas closest to the Stone Circle and
 * working outwards"): where a Shade that scouts by itself goes next. A Survey is the land it can walk to, worked out a
 * piece at a time (all of it at once would cost a whole tick), with how far each point of it is from the tribe's Spirit
 * Circle. The next place is the unexplored land nearest the Circle and the Shade together. The moving is in units.ts
 * (exploreTick). Pure, whole numbers.
 */
import { isqrt, SPHERE_UNITS } from './cube';
import { PLANET_RADIUS_M } from './planetConstants';
import type { PathFinder } from './paths';

const units = (cm: number): number => Math.floor((cm * SPHERE_UNITS) / (PLANET_RADIUS_M * 100));

export const EXPLORE = {
  /** Points of the land looked at a tick while a Survey is being made (a planet has some 50,000). */
  floodTick: 1000,
  /** Once the place it is going to has been seen, it walks on until it has come this far (cm) before it picks another. */
  legCm: 1800,
  /** The walk there counts this many times as much as the place's distance from the Circle: less, and it runs to and fro. */
  walk: 2,
  /** How often it looks whether to pick another (ticks). */
  every: 5,
  /** A place this near where another of the tribe's scouts is going counts as this much further off (cm). */
  apartCm: 6000,
  apartCostCm: 8000,
  /** On its way, not this far on (cm) after so many ticks: held up. */
  heldCm: 200,
  heldTicks: 40,
  /** A place it could not get to, in this many tries, is left alone, and the points round it (rings of about 3 m). */
  tries: 3,
  badRings: 2,
  /** With nothing left to see, a Survey older than this is made again first (ticks): land may have been raised. */
  freshTicks: 100,
} as const;

/** What a Survey needs of the point graph (units.ts PointGraph). */
interface Points {
  readonly count: number;
  readonly pos: Int32Array;
  readonly nStart: Int32Array;
  readonly nList: Int32Array;
}

export class Survey {
  /** 1: land this Survey has reached. */
  readonly seen: Uint8Array;
  private readonly order: Int32Array;
  /** By place in `order`: how far from the Circle (sphere units). */
  private readonly far: Int32Array;
  /** 1: nobody gets there. */
  private readonly bad: Uint8Array;
  private head = 0;
  private tail = 0;
  /** Everything before this in `order` has been explored (or is water, or can't be reached): it never comes back. */
  private from = 0;

  constructor(private readonly g: Points, private readonly paths: PathFinder, readonly village: number, start: number, private readonly circle: readonly number[], readonly born: number) {
    this.seen = new Uint8Array(g.count);
    this.order = new Int32Array(g.count);
    this.far = new Int32Array(g.count);
    this.bad = new Uint8Array(g.count);
    this.add(start);
  }

  private add(p: number): void {
    this.seen[p] = 1;
    this.far[this.tail] = isqrt(this.d2(p, this.circle));
    this.order[this.tail++] = p;
  }

  private d2(p: number, q: readonly number[]): number {
    const P = this.g.pos, x = P[p * 3] - q[0], y = P[p * 3 + 1] - q[1], z = P[p * 3 + 2] - q[2];
    return x * x + y * y + z * z;
  }

  /** All the land there is has been looked at. */
  get done(): boolean {
    return this.head >= this.tail;
  }

  /** The next piece of the land. */
  step(budget: number = EXPLORE.floodTick): void {
    const g = this.g;
    for (let n = 0; n < budget && this.head < this.tail; n++) {
      const p = this.order[this.head++];
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (!this.seen[g.nList[k]] && this.paths.walkableStep(p, k)) this.add(g.nList[k]);
    }
  }

  /** Whether a point is worth walking to: dry, open, and reached before now if anyone tried. */
  private open(p: number): boolean {
    return !this.bad[p] && this.paths.isDry(p);
  }

  /** The unexplored point to go to from p (others: where the tribe's other scouts are going), or -1: none left in what it has looked at. */
  next(p: readonly number[], explored: Uint8Array, others: readonly (readonly number[])[]): number {
    const { order, far, tail } = this, blocked = this.paths.blocked;
    while (this.from < tail && (explored[order[this.from]] || !this.open(order[this.from]))) this.from++;
    const near = units(EXPLORE.apartCm), near2 = near * near, cost = units(EXPLORE.apartCostCm), walk = EXPLORE.walk;
    let best = -1, bs = 0x7fffffff;
    for (let k = this.from; k < tail; k++) {
      // (How far off it may at most be to beat the best so far: only those that do have their distance worked out.)
      const most = (bs - far[k]) / walk;
      if (most <= 0) continue;
      const q = order[k];
      if (explored[q]) continue;
      const d2 = this.d2(q, p);
      if (d2 >= most * most || blocked[q] || !this.open(q)) continue;
      let s = far[k] + walk * isqrt(d2);
      for (const o of others) if (this.d2(q, o) < near2) s += cost;
      if (s < bs) {
        bs = s;
        best = q;
      }
    }
    return best;
  }

  /** Nobody gets to p: it and the points round it are left alone. */
  giveUp(p: number): void {
    const g = this.g;
    let ring = [p];
    this.bad[p] = 1;
    for (let r = 0; r < EXPLORE.badRings; r++) {
      const out: number[] = [];
      for (const a of ring) for (let k = g.nStart[a]; k < g.nStart[a + 1]; k++) {
        const b = g.nList[k];
        if (this.bad[b]) continue;
        this.bad[b] = 1;
        out.push(b);
      }
      ring = out;
    }
  }
}
