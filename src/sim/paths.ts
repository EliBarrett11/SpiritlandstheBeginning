/**
 * Step 9a: pathfinding on the rules' grid points (about 3 m apart). Pure, integer-only, deterministic.
 *
 * A search runs backwards from its goal (Dijkstra with an A* bound towards the starts), so one search serves a whole
 * group: every start it reaches can read its path by following each point's step towards the goal. Searches share a
 * per-tick budget of point expansions (PATHING.budget), served first come first served, so many orders in one tick
 * are spread over the next ticks instead of making one slow tick.
 *
 * What cannot be walked:
 *  - points in deep water (below -PATHING.deepCm);
 *  - points of a building's footprint (Huts, the Campfire, the Spirit Circle, the woodpile): every corner of every
 *    footprint cell, so no path step crosses a footprint;
 *  - points a trunk or a boulder stands on (its circle plus a body covers the point);
 *  - steps steeper than PATHING.maxGradePerMille (35 degrees), either way.
 * What a step costs (step 168) is the time it takes: more where walking is slower (wading, snow, sand, mud, undergrowth),
 * plus a little beside deep water (PATHING.shoreCostPct), so the way is the fastest one that keeps clear of it.
 * A blocked start or goal is still allowed as an end of a path (someone standing in a doorway can walk out).
 */
import { foldPoint, isqrt, pointIndex, SPHERE_UNITS } from './cube';
import { GRID_N, PLANET_RADIUS_M } from './planetConstants';

/** Step 10b: a cell's key in a face's occupied set (j * CELLS_ROW + i). */
const CELLS_ROW = GRID_N + 2;
import { PATHING } from './economy';

/** What the pathfinder needs of the point graph (units.ts PointGraph). */
export interface Graph {
  readonly count: number;
  readonly pos: Int32Array;
  readonly face: Uint8Array;
  readonly idx: Int32Array;
  readonly nStart: Int32Array;
  readonly nList: Int32Array;
  readonly idOf: Int32Array[];
}

/** A search in progress or done. Read `done`, then `pathFrom(start)`. */
export class Search {
  done = false;
  /** Points expanded so far (for the budget report). */
  spent = 0;
  /** Step 230: past PATHING.maxPoints and still going (starts it has reached can have their path already). */
  slow = false;
  /** Step 168: a group of more than 8: one of its points, and a circle round it that holds them all (sphere units). */
  mid = 0;
  midR = 0;
  constructor(
    readonly id: number,
    readonly goal: number,
    /** Start points still to reach (a search ends early once all are reached). */
    readonly starts: number[],
    readonly maxPoints: number,
    readonly ws: Workspace,
  ) {}

  /** Whether the search reached point p. */
  reached(p: number): boolean {
    return this.ws.stamp[p] === this.ws.gen && this.ws.closed[p] === 1;
  }

  /** The path from start to the goal (point ids, the start left out, the goal last), or null if not reached. */
  pathFrom(start: number): number[] | null {
    if (!this.reached(start)) return null;
    const out: number[] = [];
    let p = start;
    for (let n = 0; p !== this.goal && n < 4096; n++) {
      p = this.ws.next[p];
      out.push(p);
    }
    return out;
  }
}

/** Search memory (reused: a stamp per point says whether its entries belong to the current search). */
class Workspace {
  gen = 0;
  readonly stamp: Int32Array;
  readonly cost: Int32Array;
  readonly next: Int32Array;
  readonly closed: Uint8Array;
  heapKey: Int32Array;
  heapPt: Int32Array;
  heapN = 0;
  busy = false;
  constructor(count: number) {
    this.stamp = new Int32Array(count).fill(-1);
    this.cost = new Int32Array(count);
    this.next = new Int32Array(count);
    this.closed = new Uint8Array(count);
    this.heapKey = new Int32Array(1024);
    this.heapPt = new Int32Array(1024);
  }
  push(key: number, pt: number): void {
    if (this.heapN === this.heapKey.length) {
      const k = new Int32Array(this.heapN * 2), p = new Int32Array(this.heapN * 2);
      k.set(this.heapKey);
      p.set(this.heapPt);
      this.heapKey = k;
      this.heapPt = p;
    }
    let i = this.heapN++;
    const K = this.heapKey, P = this.heapPt;
    while (i > 0) {
      const up = (i - 1) >> 1;
      // Ties by point id: the same order on every machine.
      if (K[up] < key || (K[up] === key && P[up] <= pt)) break;
      K[i] = K[up];
      P[i] = P[up];
      i = up;
    }
    K[i] = key;
    P[i] = pt;
  }
  /** Pops the smallest; returns the point (its key in popKey). */
  popKey = 0;
  pop(): number {
    const K = this.heapKey, P = this.heapPt;
    const top = P[0];
    this.popKey = K[0];
    const n = --this.heapN;
    if (n > 0) {
      const key = K[n], pt = P[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && (K[c + 1] < K[c] || (K[c + 1] === K[c] && P[c + 1] < P[c]))) c++;
        if (key < K[c] || (key === K[c] && pt <= P[c])) break;
        K[i] = K[c];
        P[i] = P[c];
        i = c;
      }
      K[i] = key;
      P[i] = pt;
    }
    return top;
  }
}

const UNITS_PER_CM = SPHERE_UNITS / (PLANET_RADIUS_M * 100);

export class PathFinder {
  /** 1 on points that cannot be walked. */
  readonly blocked: Uint8Array;
  /** Per neighbour entry (graph.nList): the step's length in sphere units, and in cm. */
  private readonly stepLen: Int32Array;
  private readonly stepCm: Int32Array;
  private readonly pool: Workspace[] = [];
  private readonly queue: Search[] = [];
  /** Step 230: long searches, served after the others. */
  private readonly long: Search[] = [];
  private nextId = 1;
  /** Expansions spent this tick and the most in any tick (the budget report). */
  spentTick = 0;
  worstTick = 0;
  /** Searches finished, and points expanded in all. */
  searches = 0;
  expanded = 0;

  constructor(
    private readonly g: Graph,
    private readonly heightAt: (pt: number) => number,
    /** Step 65: height above the water (the sea, or a hill lake's level): deep water and wading go by this. */
    private readonly wetAt: (pt: number) => number = heightAt,
    /** Step 168: walking speed on a point's dry ground (% of the usual), and whether someone standing on it wades. */
    private readonly speedAt: (pt: number) => number = () => 100,
    private readonly wadesAt: (pt: number) => boolean = (pt) => wetAt(pt) < 0,
    /** Step 230: whether someone wading straight from one point to the next would be out of their depth between them. */
    private readonly sinks: (a: number, b: number) => boolean = () => false,
  ) {
    this.costPct = new Uint16Array(g.count).fill(100);
    this.blocked = new Uint8Array(g.count);
    this.blockedBy = new Int32Array(g.count);
    this.footBlocked = new Uint8Array(g.count);
    this.hot = new Uint8Array(g.count);
    this.stepLen = new Int32Array(g.nList.length);
    this.stepCm = new Int32Array(g.nList.length);
    this.edgeBlocked = new Uint8Array(g.nList.length);
    for (let a = 0; a < g.count; a++)
      for (let k = g.nStart[a]; k < g.nStart[a + 1]; k++) {
        const b = g.nList[k];
        const x = g.pos[a * 3] - g.pos[b * 3], y = g.pos[a * 3 + 1] - g.pos[b * 3 + 1], z = g.pos[a * 3 + 2] - g.pos[b * 3 + 2];
        const l = isqrt(x * x + y * y + z * z);
        this.stepLen[k] = l;
        this.stepCm[k] = Math.max(1, Math.trunc((l * PLANET_RADIUS_M * 100) / SPHERE_UNITS));
      }
  }

  /**
   * Redoes the blocked points: deep water, footprints (cells as i, j pairs per face), and circles (sphere position,
   * radius in sphere units) that cover a point.
   */
  setBlocked(footprints: readonly { face: number; cells: readonly number[] }[], circles: { near: (pt: number) => readonly number[]; x: readonly number[]; y: readonly number[]; z: readonly number[]; r: readonly number[] }, bodyR: number): void {
    const g = this.g;
    const B = this.blocked;
    // Step 10a: the water and the circles (tree trunks) are worked out once and kept (what blocks each point: -2
    // water, the circle's index, -1 nothing). Circles only ever go away (a dug-out trunk's radius becomes 0), so later
    // calls redo just the points such a circle blocked; then the footprints go on top. Same result, a fraction of the
    // time (the whole planet's points were redone on every building change).
    const by = this.blockedBy;
    if (this.baseFor !== circles || this.baseBodyR !== bodyR) {
      this.baseFor = circles;
      this.baseBodyR = bodyR;
      for (let p = 0; p < g.count; p++) by[p] = this.blockerOf(p, circles, bodyR);
      for (let p = 0; p < g.count; p++) this.costPct[p] = this.costOf(p);
    } else {
      for (let p = 0; p < g.count; p++) {
        const o = by[p];
        if (o >= 0 && circles.r[o] === 0) by[p] = this.blockerOf(p, circles, bodyR);
      }
    }
    for (let p = 0; p < g.count; p++) B[p] = by[p] === -1 && !this.hot[p] ? 0 : 1;
    const FB = this.footBlocked;
    FB.fill(0);
    // Step 10b: a footprint blocks the points inside it (corners shared by three or four of its cells) and the steps
    // that cut across one of its cells or run between two of them. Its outer corners stay walkable: before, every
    // corner was blocked, so a one-cell walkway between two buildings had no walkable point and paths could not
    // get through a built-up village.
    const E = this.edgeBlocked;
    for (const k of this.edgeSet) E[k] = 0;
    this.edgeSet.length = 0;
    const occ = new Map<number, Set<number>>();
    // Step 242: a plot on or across a join of the planet's faces: worked out by itself, its cells counted on past the edge.
    const byEdge = (f: { cells: readonly number[] }): boolean => f.cells.some((c) => c <= 0 || c >= GRID_N - 1);
    for (const f of footprints) if (byEdge(f)) this.blockAcross(f.face, f.cells);
    for (const f of footprints) {
      if (byEdge(f)) continue;
      let set = occ.get(f.face);
      if (!set) occ.set(f.face, (set = new Set()));
      for (let k = 0; k < f.cells.length; k += 2) set.add(f.cells[k + 1] * CELLS_ROW + f.cells[k]);
    }
    const has = (set: Set<number>, i: number, j: number): boolean => i >= 0 && j >= 0 && set.has(j * CELLS_ROW + i);
    const ij = (pt: number): [number, number] => [g.idx[pt] % (GRID_N + 1), Math.trunc(g.idx[pt] / (GRID_N + 1))];
    for (const f of footprints) {
      if (byEdge(f)) continue;
      const ids = g.idOf[f.face];
      const set = occ.get(f.face) as Set<number>;
      for (let k = 0; k < f.cells.length; k += 2)
        for (let dj = 0; dj <= 1; dj++)
          for (let di = 0; di <= 1; di++) {
            const i = f.cells[k] + di, j = f.cells[k + 1] + dj;
            const a = ids[pointIndex(i, j)];
            const n = (has(set, i, j) ? 1 : 0) + (has(set, i - 1, j) ? 1 : 0) + (has(set, i, j - 1) ? 1 : 0) + (has(set, i - 1, j - 1) ? 1 : 0);
            if (n >= 3) {
              B[a] = 1;
              FB[a] = 1;
            }
            if (g.face[a] !== f.face) continue;
            for (let e = g.nStart[a]; e < g.nStart[a + 1]; e++) {
              const b = g.nList[e];
              if (g.face[b] !== f.face || E[e]) continue;
              const [ai, aj] = ij(a), [bi, bj] = ij(b);
              const mi = Math.min(ai, bi), mj = Math.min(aj, bj);
              const cut = ai !== bi && aj !== bj ? has(set, mi, mj) : aj === bj ? has(set, mi, aj - 1) && has(set, mi, aj) : has(set, ai - 1, mj) && has(set, ai, mj);
              if (cut) {
                E[e] = 1;
                this.edgeSet.push(e);
              }
            }
          }
    }
  }

  /** Step 242: setBlocked's rules for one plot that lies on or across a join: its inner points, and the steps across its cells. */
  private blockAcross(face: number, cells: readonly number[]): void {
    const g = this.g, key = (i: number, j: number): number => (j + 64) * 4096 + i + 64;
    const own = new Set<number>(), at = new Map<number, [number, number]>();
    for (let k = 0; k < cells.length; k += 2) own.add(key(cells[k], cells[k + 1]));
    const has = (i: number, j: number): boolean => own.has(key(i, j));
    for (let k = 0; k < cells.length; k += 2)
      for (let dj = 0; dj <= 1; dj++)
        for (let di = 0; di <= 1; di++) {
          const i = cells[k] + di, j = cells[k + 1] + dj, p = foldPoint(face, i, j);
          at.set(g.idOf[p.face][pointIndex(p.i, p.j)], [i, j]);
        }
    for (const [a, [ai, aj]] of at) {
      if ((has(ai, aj) ? 1 : 0) + (has(ai - 1, aj) ? 1 : 0) + (has(ai, aj - 1) ? 1 : 0) + (has(ai - 1, aj - 1) ? 1 : 0) >= 3) this.blocked[a] = this.footBlocked[a] = 1;
      for (let e = g.nStart[a]; e < g.nStart[a + 1]; e++) {
        const to = at.get(g.nList[e]);
        if (!to || this.edgeBlocked[e]) continue;
        const [bi, bj] = to, mi = Math.min(ai, bi), mj = Math.min(aj, bj);
        if (ai !== bi && aj !== bj ? has(mi, mj) : aj === bj ? has(mi, aj - 1) && has(mi, aj) : has(ai - 1, mj) && has(ai, mj)) {
          this.edgeBlocked[e] = 1;
          this.edgeSet.push(e);
        }
      }
    }
  }

  /**
   * Step 12a: the ground changed on these points (a land spell): water is worked out again for them alone (the trunk
   * circles and footprints stay as they were).
   */
  refreshPoints(pts: readonly number[]): void {
    const circles = this.baseFor as Parameters<PathFinder['setBlocked']>[1] | null;
    if (!circles) return;
    for (const p of pts) {
      this.blockedBy[p] = this.blockerOf(p, circles, this.baseBodyR);
      this.blocked[p] = this.blockedBy[p] === -1 && !this.hot[p] && !this.footBlocked[p] ? 0 : 1;
    }
    // Step 168: a point's cost goes by the water up to two points away.
    const g = this.g, near = new Set<number>(pts);
    for (let ring = 0; ring < 2; ring++) for (const p of [...near]) for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) near.add(g.nList[k]);
    for (const p of near) this.costPct[p] = this.costOf(p);
  }

  /** Step 168: what a step onto each point costs (% of a plain dry one; see PATHING.shoreCostPct). */
  readonly costPct: Uint16Array;
  private costOf(p: number): number {
    const g = this.g, deep = -PATHING.deepCm;
    if (this.wetAt(p) < deep) return PATHING.wadeCostPct;
    let c = this.wadesAt(p) ? PATHING.wadeCostPct : Math.max(100, Math.trunc(10000 / this.speedAt(p)));
    let ring = 2;
    for (let k = g.nStart[p]; k < g.nStart[p + 1] && ring; k++) {
      const q = g.nList[k];
      if (this.wetAt(q) < deep) ring = 0;
      else if (ring === 2) for (let m = g.nStart[q]; m < g.nStart[q + 1]; m++) if (this.wetAt(g.nList[m]) < deep) { ring = 1; break; }
    }
    if (ring < 2) c += PATHING.shoreCostPct[ring];
    return c;
  }

  /** Step 12a: hot lava blocks a point until it cools. */
  setHot(p: number, on: boolean): void {
    this.hot[p] = on ? 1 : 0;
    this.blocked[p] = this.blockedBy[p] === -1 && !this.hot[p] && !this.footBlocked[p] ? 0 : 1;
  }

  /** Step 12a: points a footprint blocks (kept for refreshPoints and setHot), and points hot lava blocks. */
  private readonly footBlocked: Uint8Array;
  private readonly hot: Uint8Array;

  /** Step 10b: steps (neighbour entries) a footprint cuts, and the ones set (cleared on the next call). */
  private readonly edgeBlocked: Uint8Array;
  private readonly edgeSet: number[] = [];

  /** Step 10a: what blocks point p for the cached base (see setBlocked). */
  private readonly blockedBy: Int32Array = new Int32Array(0);
  private baseFor: object | null = null;
  private baseBodyR = -1;
  private blockerOf(p: number, circles: { near: (pt: number) => readonly number[]; x: readonly number[]; y: readonly number[]; z: readonly number[]; r: readonly number[] }, bodyR: number): number {
    const g = this.g;
    if (this.wetAt(p) < -PATHING.deepCm) return -2;
    for (const o of circles.near(p)) {
      if (circles.r[o] === 0) continue;
      const rr = circles.r[o] + bodyR;
      const x = g.pos[p * 3] - circles.x[o], y = g.pos[p * 3 + 1] - circles.y[o], z = g.pos[p * 3 + 2] - circles.z[o];
      if (x * x + y * y + z * z < rr * rr) return o;
    }
    return -1;
  }

  /** Step 80: every point a walker can get to from `start` over the land (no deep water or too-steep steps; trees and
   * buildings are walked round, so they don't cut the land); 1 = reachable. */
  reachFrom(start: number): Uint8Array {
    const g = this.g;
    const seen = new Uint8Array(g.count);
    const q = new Int32Array(g.count);
    let head = 0, tail = 0;
    q[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const p = q[head++];
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k];
        if (seen[n] || this.wetAt(n) < -PATHING.deepCm || this.steep(p, n, k)) continue;
        seen[n] = 1;
        q[tail++] = n;
      }
    }
    return seen;
  }

  private land: Int32Array | null = null;
  private landAt = -1;
  /** The land each point lies on (a number for each stretch of ground people can walk all over; -1: deep water); kept until `version` changes. */
  lands(version: number): Int32Array {
    if (this.land && this.landAt === version) return this.land;
    const g = this.g, out = (this.land ??= new Int32Array(g.count)).fill(-1), q = new Int32Array(g.count);
    this.landAt = version;
    for (let s = 0, id = 0; s < g.count; s++) {
      if (out[s] >= 0 || this.wetAt(s) < -PATHING.deepCm) continue;
      let head = 0, tail = 0;
      q[tail++] = s;
      out[s] = id;
      while (head < tail) {
        const p = q[head++];
        for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
          const n = g.nList[k];
          if (out[n] >= 0 || this.wetAt(n) < -PATHING.deepCm || this.steep(p, n, k)) continue;
          out[n] = id;
          q[tail++] = n;
        }
      }
      id++;
    }
    return out;
  }

  /** Step 209: as reachFrom, with how long the walk is (cm, along the grid's lines; -1: no way there). */
  walkFrom(start: number): Int32Array {
    const g = this.g;
    const cm = new Int32Array(g.count).fill(-1);
    const q: number[] = [start], waiting = new Uint8Array(g.count);
    cm[start] = 0;
    // (A point whose way gets shorter is looked at again.)
    for (let head = 0; head < q.length; head++) {
      const p = q[head];
      waiting[p] = 0;
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k], d = cm[p] + this.stepCm[k];
        if ((cm[n] >= 0 && cm[n] <= d) || this.wetAt(n) < -PATHING.deepCm || this.steep(p, n, k)) continue;
        cm[n] = d;
        if (!waiting[n]) { waiting[n] = 1; q.push(n); }
      }
    }
    return cm;
  }

  private outOfDepth(a: number, b: number): boolean {
    return (this.wetAt(a) < 0 || this.wetAt(b) < 0) && this.sinks(a, b);
  }

  /** Step 146: whether a point's neighbour can be stepped to: not too steep. */
  canStep(a: number, b: number): boolean {
    for (let k = this.g.nStart[a]; k < this.g.nStart[a + 1]; k++) if (this.g.nList[k] === b) return !this.steep(a, b, k);
    return false;
  }

  /** Step 246: whether a walker can take a step (neighbour entry k, from a), as a search counts it. */
  walkableStep(a: number, k: number): boolean {
    const b = this.g.nList[k];
    return !this.blocked[b] && !this.edgeBlocked[k] && !this.steep(a, b, k) && !this.outOfDepth(a, b);
  }
  /** Step 246: whether a point is land, not water of any depth. */
  isDry(p: number): boolean {
    return this.wetAt(p) >= 0;
  }

  /** Whether a point is water too deep to walk in. */
  afloat(p: number): boolean {
    return this.wetAt(p) < -PATHING.deepCm;
  }

  /**
   * The shortest way between two points for a trader, who may paddle: a step on deep water counts waterCost times one on
   * land. In and out of the water only where the bank is low. Null if there is none. (Outside the tick's budget.)
   */
  mixedWay(from: number, to: number, waterCost: number): number[] | null {
    const g = this.g, best = new Map<number, number>([[from, 0]]), back = new Map<number, number>(), done = new Set<number>();
    // (A heap of [cost, point]; ties go to the lower point.)
    const hp: [number, number][] = [[0, from]];
    const less = (x: [number, number], y: [number, number]): boolean => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
    const put = (e: [number, number]): void => {
      let k = hp.push(e) - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (!less(hp[k], hp[up])) break;
        [hp[k], hp[up]] = [hp[up], hp[k]];
        k = up;
      }
    };
    const pop = (): [number, number] => {
      const top = hp[0], end = hp.pop()!;
      if (hp.length) {
        hp[0] = end;
        for (let k = 0; ;) {
          let c = 2 * k + 1;
          if (c >= hp.length) break;
          if (c + 1 < hp.length && less(hp[c + 1], hp[c])) c++;
          if (!less(hp[c], hp[k])) break;
          [hp[k], hp[c]] = [hp[c], hp[k]];
          k = c;
        }
      }
      return top;
    };
    while (hp.length) {
      const [cost, p] = pop();
      if (done.has(p)) continue;
      done.add(p);
      if (p === to) {
        const out = [to];
        for (let q = to; q !== from;) out.push((q = back.get(q)!));
        return out.reverse();
      }
      const wet = this.afloat(p);
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const n = g.nList[k];
        if (done.has(n)) continue;
        const wetN = this.afloat(n);
        if (!wet && !wetN) { if (n !== to && !this.walkableStep(p, k)) continue; }
        else if (wet !== wetN && (this.wetAt(wet ? n : p) > 250 || (wet && this.blocked[n]))) continue;
        // (Clear of trees and deep-water edges where the walkers' own ways are.)
        const c = cost + (wetN || wet ? this.stepCm[k] * waterCost : Math.trunc((this.stepCm[k] * this.costPct[n]) / 100));
        const old = best.get(n);
        if (old !== undefined && old <= c) continue;
        best.set(n, c);
        back.set(n, p);
        put([c, n]);
      }
    }
    return null;
  }

  /** Whether a step (neighbour entry k, from a to b) is too steep. */
  private steep(a: number, b: number, k: number): boolean {
    const dh = this.heightAt(b) - this.heightAt(a);
    return (dh < 0 ? -dh : dh) * 1000 > PATHING.maxGradePerMille * this.stepCm[k];
  }

  /**
   * Step 17a: whether a straight walk from point a to point b stays on walkable ground: a greedy walk over the grid
   * (each step to the neighbour nearest b) that meets no blocked point, cut step, too-steep step or wading (a straight
   * cut never wades where the path kept dry) or passes next to deep water, and gets there within maxSteps. Used to
   * straighten paths. Step 168: nor may it cross ground costlier than maxCost (the costliest the path itself crosses).
   */
  clearLine(a: number, b: number, maxSteps: number, partial = false, maxCost = 65535): boolean {
    const g = this.g, P = g.pos, B = this.blocked;
    const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    let p = a;
    for (let n = 0; n < maxSteps; n++) {
      if (p === b) return true;
      let best = -1, bk = -1, bd = Infinity;
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const q = g.nList[k];
        const x = P[q * 3] - bx, y = P[q * 3 + 1] - by, z = P[q * 3 + 2] - bz;
        const d = x * x + y * y + z * z;
        if (d < bd || (d === bd && q < best)) {
          bd = d;
          best = q;
          bk = k;
        }
      }
      if (best < 0) return false;
      if ((B[best] && best !== b) || this.edgeBlocked[bk] || this.steep(p, best, bk)) return false;
      if (this.wetAt(best) < 0 && this.wetAt(p) >= 0) return false;
      if (this.costPct[best] > maxCost) return false;
      // Near deep water a walker keeps to the path itself (single file along a shore or to a pier: a crowd cutting
      // in from all sides there shoves people under).
      for (let k = g.nStart[best]; k < g.nStart[best + 1]; k++) if (this.wetAt(g.nList[k]) < -PATHING.deepCm) return false;
      p = best;
    }
    // partial: only the first maxSteps steps need to be clear (the way ahead is open).
    return p === b || partial;
  }

  /** A search from `starts` to `goal` (both point ids), served over the next ticks. */
  request(goal: number, starts: readonly number[], maxPoints: number = PATHING.maxPoints): Search {
    const s = new Search(this.nextId++, goal, Array.from(new Set(starts)).sort((a, b) => a - b), maxPoints, null as unknown as Workspace);
    this.queue.push(s);
    return s;
  }

  /**
   * Step 251: a whole search at once, outside the tick's budget and with memory of its own: the way between an Outpost and
   * its Storehouse. With no starts it finds the way from everywhere to the goal. It leaves nothing behind in the rules'
   * state, so the interface may ask too. `ws`: the memory of an earlier one, used again.
   */
  survey(goal: number, starts: readonly number[], maxPoints: number, old?: Search): Search {
    const s = new Search(0, goal, Array.from(new Set(starts)).sort((a, b) => a - b), maxPoints, old?.ws ?? new Workspace(this.g.count));
    const n = this.searches;
    this.begin(s);
    while (!s.done) this.run(s, maxPoints);
    this.searches = n;
    return s;
  }

  /** Drops a search that is no longer wanted (its memory goes back to the pool). */
  release(s: Search | null): void {
    if (!s) return;
    const q = this.queue.indexOf(s);
    if (q >= 0) this.queue.splice(q, 1);
    const l = this.long.indexOf(s);
    if (l >= 0) this.long.splice(l, 1);
    if (s.ws) s.ws.busy = false;
  }

  /** Runs queued searches within the tick's budget. Call once per rules tick. */
  step(): void {
    const least = this.long.length ? PATHING.longLeast : 0;
    let left = PATHING.budget - least;
    this.spentTick = 0;
    while (left > 0 && this.queue.length) {
      const s = this.queue[0];
      if (!s.ws) {
        let ws = this.pool.find((w) => !w.busy);
        if (!ws) {
          ws = new Workspace(this.g.count);
          this.pool.push(ws);
        }
        ws.busy = true;
        (s as { ws: Workspace }).ws = ws;
        this.begin(s);
      }
      const used = this.run(s, left);
      left -= used;
      this.spentTick += used;
      if (s.done) this.queue.shift();
      else if (s.slow) this.long.push(this.queue.shift()!);
    }
    left += least;
    while (left > 0 && this.long.length) {
      const used = this.run(this.long[0], left);
      left -= used;
      this.spentTick += used;
      if (this.long[0].done) this.long.shift();
    }
    this.expanded += this.spentTick;
    if (this.spentTick > this.worstTick) this.worstTick = this.spentTick;
  }

  /** Searches waiting or running. */
  get pending(): number {
    return this.queue.length + this.long.length;
  }


  private begin(s: Search): void {
    const ws = s.ws;
    ws.gen++;
    ws.heapN = 0;
    // Step 168: a big group's bound: no start is nearer than this circle round them.
    if (s.starts.length > 8) {
      const c = s.starts[s.starts.length >> 1];
      let far = 0;
      for (const q of s.starts) far = Math.max(far, this.chord(c, q));
      s.mid = c;
      s.midR = far + 2;
    }
    ws.stamp[s.goal] = ws.gen;
    ws.cost[s.goal] = 0;
    ws.next[s.goal] = s.goal;
    ws.closed[s.goal] = 0;
    ws.push(this.bound(s, s.goal, 0), s.goal);
  }

  /** The A* key: cost so far plus a lower bound on the rest (the chord to the nearest start), sphere units. */
  private bound(s: Search, p: number, cost: number): number {
    if (!s.starts.length) return cost;
    const g = this.g;
    // Up to 8 starts are checked exactly; a bigger group by the circle round it (step 168; it had no bound at all, so
    // its searches ran out of points sooner). The search only ends once every start is reached.
    const n = s.starts.length;
    if (n > 8) return cost + Math.max(0, this.chord(p, s.mid) - s.midR);
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const q = s.starts[i];
      const x = g.pos[p * 3] - g.pos[q * 3], y = g.pos[p * 3 + 1] - g.pos[q * 3 + 1], z = g.pos[p * 3 + 2] - g.pos[q * 3 + 2];
      const d = x * x + y * y + z * z;
      if (d < best) best = d;
    }
    return cost + isqrt(best);
  }

  /** The straight distance between two points (sphere units). */
  private chord(p: number, q: number): number {
    const P = this.g.pos;
    const x = P[p * 3] - P[q * 3], y = P[p * 3 + 1] - P[q * 3 + 1], z = P[p * 3 + 2] - P[q * 3 + 2];
    return isqrt(x * x + y * y + z * z);
  }

  /**
   * Step 230: the goal is shut in (inside a building, among trunks): the search goes on from the open ground nearest it,
   * from where one walks straight up to the walls. Never over a steep step or deep water. False: no open ground near.
   */
  private openUp(s: Search): boolean {
    const g = this.g, ws = s.ws, seen = new Set<number>([s.goal]);
    let ring = [s.goal], found = false;
    for (let r = 0; r < PATHING.shutRings && !found; r++) {
      const next: number[] = [];
      for (const p of ring)
        for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
          const q = g.nList[k];
          if (seen.has(q) || this.blockedBy[q] === -2 || this.steep(p, q, k)) continue;
          seen.add(q);
          next.push(q);
          if (this.blocked[q] || s.reached(q)) continue;
          ws.stamp[q] = ws.gen;
          ws.closed[q] = 0;
          ws.cost[q] = this.chord(q, s.goal);
          ws.next[q] = s.goal;
          ws.push(this.bound(s, q, ws.cost[q]), q);
          found = true;
        }
      ring = next;
    }
    return found;
  }

  /** Expands up to `budget` points of s; returns how many it used. */
  private run(s: Search, budget: number): number {
    const ws = s.ws, g = this.g, B = this.blocked;
    let used = 0;
    const startSet = s.starts;
    // (Step 251: a survey with no starts goes everywhere.)
    let remaining = s.id === 0 && !startSet.length ? 1 : 0;
    for (const p of startSet) if (!(ws.stamp[p] === ws.gen && ws.closed[p])) remaining++;
    while (used < budget) {
      if (!ws.heapN && remaining && startSet.length && s.spent < PATHING.shutPoints && this.openUp(s)) continue;
      if (!s.slow && remaining && ws.heapN && startSet.length && s.maxPoints === PATHING.maxPoints && s.spent >= s.maxPoints) {
        s.slow = true;
        break;
      }
      if (!ws.heapN || remaining === 0 || (!s.slow && s.spent >= s.maxPoints)) {
        s.done = true;
        ws.busy = true; // kept: its paths are read from this memory until it is released
        this.searches++;
        break;
      }
      const p = ws.pop();
      if (ws.closed[p] || ws.popKey > this.bound(s, p, ws.cost[p])) continue;
      ws.closed[p] = 1;
      used++;
      s.spent++;
      if (startSet.length && binHas(startSet, p)) remaining--;
      // A blocked point is a dead end unless it is the goal (walking out of a doorway).
      if (B[p] && p !== s.goal) continue;
      const pct = this.costPct[p];
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
        const q = g.nList[k];
        if (ws.stamp[q] === ws.gen && ws.closed[q]) continue;
        if (B[q] && !(startSet.length && binHas(startSet, q))) continue;
        if (this.edgeBlocked[k] || this.steep(p, q, k) || this.outOfDepth(p, q)) continue;
        // Walking q -> p costs the step, more where p is slow going or beside deep water (the cost of entering p).
        const c = ws.cost[p] + (pct === 100 ? this.stepLen[k] : Math.trunc((this.stepLen[k] * pct) / 100));
        if (ws.stamp[q] !== ws.gen) {
          ws.stamp[q] = ws.gen;
          ws.closed[q] = 0;
        } else if (c >= ws.cost[q]) continue;
        ws.cost[q] = c;
        ws.next[q] = p;
        ws.push(this.bound(s, q, c), q);
      }
    }
    return used;
  }
}

function binHas(sorted: readonly number[], v: number): boolean {
  let lo = 0, hi = sorted.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (sorted[m] === v) return true;
    if (sorted[m] < v) lo = m + 1;
    else hi = m - 1;
  }
  return false;
}

export { UNITS_PER_CM };
