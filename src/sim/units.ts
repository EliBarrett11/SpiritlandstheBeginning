/**
 * Step 7b: units on the planet. Only the Kin exist so far. Pure integer rules at the 10 Hz clock.
 *
 * Positions are integer points on the sphere of radius SPHERE_UNITS (about 1,722 units per metre; the ground's height
 * is not part of a unit's position: the renderer puts it on the drawn ground). A unit moves in the tangent plane and
 * is put back on the sphere with an integer square root. Headings are tangent vectors of length Q.
 *
 * Steering (each tick, in index order):
 *  - a wish: towards the unit's target (slowing in the last metre) or nothing when idle;
 *  - pushed aside by nearby units (a unit carrying a load pushes others harder and is pushed less, so people step
 *    aside for a carrier) and by trees, boulders and Hut walls (circles);
 *  - the heading turns towards the wish by at most TURN_DEG a tick, the speed changes by at most ACCEL a tick, and a
 *    sharp turn slows the unit down (it turns almost on the spot);
 *  - uphill is slower, from the integer slope between grid points along the heading;
 *  - it never steps onto water (below WATER_CM).
 * After everyone has moved, overlaps are pushed apart (twice), so no two bodies and no body and obstacle overlap.
 *
 * Lookups: every grid point of the cube (shared edge and corner points counted once) has an id, its sphere position
 * and its 8 neighbours. A unit keeps the id of its nearest point (found by walking downhill in distance from the last
 * one). Units are bucketed by that id each tick; points are about 3 m apart, so everyone within 3 m of a unit is in its
 * point's 3 x 3 neighbourhood. Obstacles are registered on every point near them, so a unit checks only its own point.
 */
import { cubePos, FACES, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { GRID_N, MATCH_SCALE, PLANET_RADIUS_M } from './planetConstants';
import { Rng } from './rng';
import type { Terrain } from './terrain';
import type { TreeList } from './trees';
import type { BoulderList } from './boulders';
import { DESTROYED, type Buildings } from './buildings';

const N = GRID_N;
const R = SPHERE_UNITS;
/** Sphere units from centimetres (floor). */
export const unitsFromCm = (cm: number): number => Math.floor((cm * R) / (PLANET_RADIUS_M * 100));

export const KIN = 0;
export const UNIT_TYPE_NAMES = ['Kin'] as const;

/** What a unit's body is doing (the renderer picks clips from this, the speed and `carrying`). */
export const IDLE = 0;
export const WALKING = 1;
export const RUNNING = 2;
export const ACTION_NAMES = ['idle', 'walking', 'running'] as const;

/** What a unit is told to do. */
export const ORDER_NONE = 0;
export const ORDER_MOVE = 1;
export const ORDER_WANDER = 2;

/** Length of heading vectors. */
export const Q = 1024;

export const UNIT_RULES = {
  /** Kin walk 2.5 m/s (MATCH_SCALE), run 4 m/s; units per tick. */
  walk: unitsFromCm(MATCH_SCALE.kinWalkCmPerTick),
  run: unitsFromCm(40),
  /** Body radius 0.3 m. */
  bodyR: unitsFromCm(30),
  /** Speed change per tick (full walking speed in 0.4 s). */
  accel: unitsFromCm(7),
  /** Most the heading turns in a tick: 30 degrees (180 degrees in about 0.6 s). cos, sin x Q. */
  turnCos: 887,
  turnSin: 512,
  /** Extra room kept round other bodies, and round obstacles, when steering. */
  personalSpace: unitsFromCm(30),
  obstacleSpace: unitsFromCm(35),
  /** Arrival: within this of the target, or within `arriveNear` and not getting closer for `stuckTicks`. */
  arrive: unitsFromCm(25),
  arriveNear: unitsFromCm(250),
  stuckTicks: 20,
  /** Slows down over the last metre. */
  slowWithin: unitsFromCm(100),
  /** Never onto ground lower than this (the sea and lake shallows). */
  waterCm: 15,
  /** Uphill: speed x (1000 - grade x uphillK / 1000) per mille, grade in per mille, never below minUphill. */
  uphillK: 700,
  minUphill: 450,
  /** Wandering: targets within this of home; a pause of 2-8 s between walks. */
  wanderRadius: unitsFromCm(3800),
  wanderPauseMin: 20,
  wanderPauseMax: 80,
  /** Spacing of a group's places round its target (a loose cluster), and the jitter on each place. */
  groupSpacing: unitsFromCm(90),
  groupJitter: unitsFromCm(18),
  /** Hut footprint cells block walking as circles of this radius round each cell's centre. */
  hutCellR: unitsFromCm(175),
  /** A trunk blocks this radius. */
  trunkR: unitsFromCm(28),
} as const;

export type UnitCommand =
  /** Spawns `count` Kin round a village (debug; later they are born in Huts). wander: start wandering. */
  | { readonly kind: 'spawnKin'; readonly village: number; readonly count: number; readonly wander?: boolean }
  /** Sends units to a point (integer sphere position); they arrive as a loose cluster round it. */
  | { readonly kind: 'moveUnits'; readonly ids: readonly number[]; readonly target: readonly [number, number, number] }
  /** Toggles carrying (debug: a log bundle on the shoulder). */
  | { readonly kind: 'toggleCarry'; readonly ids: readonly number[] }
  /** Toggles running for moves. */
  | { readonly kind: 'toggleRun'; readonly ids: readonly number[] }
  /** Wander mode on or off. */
  | { readonly kind: 'wander'; readonly ids: readonly number[]; readonly on: boolean };

export const UNIT_COMMAND_KINDS: ReadonlySet<string> = new Set(['spawnKin', 'moveUnits', 'toggleCarry', 'toggleRun', 'wander']);

export interface Unit {
  readonly id: number;
  readonly type: number;
  readonly tribe: number;
  /** Seeds the look (body, skin, hair, beard, necklace, tunic tint): the same person for life, also once trained. */
  readonly appearance: number;
  /** Integer sphere position (on the sphere of radius SPHERE_UNITS). */
  readonly p: [number, number, number];
  /** Heading, tangent, length about Q. */
  readonly h: [number, number, number];
  /** Units per tick. */
  speed: number;
  action: number;
  carrying: boolean;
  running: boolean;
  order: number;
  /** Where it is going (sphere position), for ORDER_MOVE and ORDER_WANDER. */
  readonly target: [number, number, number];
  /** Wandering: home centre, and ticks left to wait before the next walk. */
  readonly home: [number, number, number];
  wait: number;
  /** Nearest grid point id. */
  point: number;
  /** Closest it has been to its target, and ticks since that improved. */
  best: number;
  stuck: number;
}

// ---------------------------------------------------------------- small integer vector helpers
type V = [number, number, number];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: readonly number[]): number => isqrt(dot(a, a));
/** a scaled to length l (a zero vector stays zero). */
function scaleTo(a: readonly number[], l: number): V {
  const n = len(a);
  if (n === 0) return [0, 0, 0];
  return [Math.round((a[0] * l) / n), Math.round((a[1] * l) / n), Math.round((a[2] * l) / n)];
}
/** The part of v along the sphere's surface at p (|p| about R). */
function tangent(v: readonly number[], p: readonly number[]): V {
  const s = Math.trunc(dot(v, p) / R);
  return [v[0] - Math.trunc((p[0] * s) / R), v[1] - Math.trunc((p[1] * s) / R), v[2] - Math.trunc((p[2] * s) / R)];
}
/** Puts a point back on the sphere. */
function onSphere(p: readonly number[]): V {
  return scaleTo(p, R);
}
/** Cross product scaled down by R (for a tangent perpendicular to h at p: cross(p, h) / R has h's length). */
function crossR(a: readonly number[], b: readonly number[]): V {
  return [Math.trunc((a[1] * b[2] - a[2] * b[1]) / R), Math.trunc((a[2] * b[0] - a[0] * b[2]) / R), Math.trunc((a[0] * b[1] - a[1] * b[0]) / R)];
}
const dist2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};

// ---------------------------------------------------------------- the point graph
/** Every grid point once, with its sphere position, a face/index to read its height, and its neighbours. */
export class PointGraph {
  readonly count: number;
  readonly pos: Int32Array;
  readonly face: Uint8Array;
  readonly idx: Int32Array;
  /** Neighbour lists (CSR). */
  readonly nStart: Int32Array;
  readonly nList: Int32Array;
  /** Per face, (N+1)^2: point id. */
  readonly idOf: Int32Array[];

  constructor() {
    const S = 2 * N + 1;
    const keyOf = (c: readonly number[]): number => ((c[0] + N) * S + (c[1] + N)) * S + (c[2] + N);
    const ids = new Map<number, number>();
    this.idOf = [];
    const face: number[] = [], idx: number[] = [], pos: number[] = [];
    for (let f = 0; f < 6; f++) {
      const t = new Int32Array((N + 1) * (N + 1));
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          const c = cubePos(f, i, j);
          const k = keyOf(c);
          let id = ids.get(k);
          if (id === undefined) {
            id = face.length;
            ids.set(k, id);
            face.push(f);
            idx.push(pointIndex(i, j));
            pos.push(...spherifyInt(c));
          }
          t[pointIndex(i, j)] = id;
        }
      this.idOf.push(t);
    }
    this.count = face.length;
    this.face = Uint8Array.from(face);
    this.idx = Int32Array.from(idx);
    this.pos = Int32Array.from(pos);
    // Neighbours: the 8 round each copy of the point, in every face it lies on.
    const lists: number[][] = Array.from({ length: this.count }, () => []);
    for (let f = 0; f < 6; f++)
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          const id = this.idOf[f][pointIndex(i, j)];
          const l = lists[id];
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              if (!di && !dj) continue;
              const ii = i + di, jj = j + dj;
              if (ii < 0 || jj < 0 || ii > N || jj > N) continue;
              const nb = this.idOf[f][pointIndex(ii, jj)];
              if (!l.includes(nb)) l.push(nb);
            }
        }
    this.nStart = new Int32Array(this.count + 1);
    for (let k = 0; k < this.count; k++) this.nStart[k + 1] = this.nStart[k] + lists[k].length;
    this.nList = new Int32Array(this.nStart[this.count]);
    for (let k = 0; k < this.count; k++) this.nList.set(lists[k], this.nStart[k]);
  }

  /** The nearest point to sphere position p, walking from `start`. */
  nearest(p: readonly number[], start: number): number {
    let cur = start;
    let best = this.d2(cur, p);
    for (;;) {
      let next = cur;
      for (let k = this.nStart[cur]; k < this.nStart[cur + 1]; k++) {
        const nb = this.nList[k];
        const d = this.d2(nb, p);
        if (d < best) {
          best = d;
          next = nb;
        }
      }
      if (next === cur) return cur;
      cur = next;
    }
  }

  /** Nearest point from scratch: the face the position points into, then the walk. */
  locate(p: readonly number[]): number {
    let f = 0, bestDot = -Infinity;
    for (let k = 0; k < 6; k++) {
      const d = dot(p, FACES[k].n);
      if (d > bestDot) {
        bestDot = d;
        f = k;
      }
    }
    return this.nearest(p, this.idOf[f][pointIndex(N >> 1, N >> 1)]);
  }

  d2(id: number, p: readonly number[]): number {
    const x = this.pos[id * 3] - p[0], y = this.pos[id * 3 + 1] - p[1], z = this.pos[id * 3 + 2] - p[2];
    return x * x + y * y + z * z;
  }
}

/** Circles that block walking, registered on every point close enough to matter. */
class ObstacleMap {
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly z: number[] = [];
  readonly r: number[] = [];
  private readonly at = new Map<number, number[]>();

  constructor(private readonly g: PointGraph) {}

  clear(): void {
    this.x.length = this.y.length = this.z.length = this.r.length = 0;
    this.at.clear();
  }

  /** Adds a circle at sphere position c (radius r): on every point whose 3 m cell it could reach. */
  add(c: readonly number[], r: number, startPoint: number): void {
    const id = this.x.length;
    this.x.push(c[0]);
    this.y.push(c[1]);
    this.z.push(c[2]);
    this.r.push(r);
    // Points within r + a body + steering room + half a cell's diagonal.
    const reach = r + UNIT_RULES.bodyR + UNIT_RULES.obstacleSpace + unitsFromCm(230);
    const reach2 = reach * reach;
    const first = this.g.nearest(c, startPoint);
    const seen = new Set<number>([first]);
    const queue = [first];
    while (queue.length) {
      const p = queue.pop() as number;
      let l = this.at.get(p);
      if (!l) this.at.set(p, (l = []));
      l.push(id);
      for (let k = this.g.nStart[p]; k < this.g.nStart[p + 1]; k++) {
        const nb = this.g.nList[k];
        if (seen.has(nb)) continue;
        seen.add(nb);
        if (this.g.d2(nb, c) <= reach2) queue.push(nb);
      }
    }
  }

  near(point: number): readonly number[] {
    return this.at.get(point) ?? EMPTY;
  }
}
const EMPTY: readonly number[] = [];

// ---------------------------------------------------------------- the units
export class Units {
  readonly list: Unit[] = [];
  readonly graph = new PointGraph();
  private readonly rng: Rng;
  private readonly fixed: ObstacleMap;
  private readonly huts: ObstacleMap;
  private hutVersion = -1;
  private nextId = 1;
  /** Unit buckets by point (index into list, -1 ends), rebuilt each tick. */
  private readonly head: Int32Array;
  private readonly next: number[] = [];
  /** Ticks of steering and moving, for the budget overlay (counted by the caller). */
  version = 0;

  constructor(
    private readonly terrain: Terrain,
    trees: TreeList,
    boulders: BoulderList,
    private readonly buildings: Buildings,
    seed: number,
  ) {
    this.rng = new Rng((seed ^ 0x4b1e7) | 0);
    this.head = new Int32Array(this.graph.count).fill(-1);
    this.fixed = new ObstacleMap(this.graph);
    this.huts = new ObstacleMap(this.graph);
    const g = this.graph;
    for (let k = 0; k < trees.count; k++) {
      const c = [trees.pos[k * 3], trees.pos[k * 3 + 1], trees.pos[k * 3 + 2]];
      this.fixed.add(c, UNIT_RULES.trunkR, g.idOf[trees.face[k]][pointIndex(trees.i[k], trees.j[k])]);
    }
    for (let k = 0; k < boulders.count; k++) {
      const c = [boulders.pos[k * 3], boulders.pos[k * 3 + 1], boulders.pos[k * 3 + 2]];
      // The part above ground is a little narrower than the stone (it is sunk).
      this.fixed.add(c, unitsFromCm(Math.floor((boulders.diamCm[k] * 42) / 100)), g.idOf[boulders.face[k]][pointIndex(boulders.i[k], boulders.j[k])]);
    }
  }

  byId(id: number): Unit | undefined {
    for (const u of this.list) if (u.id === id) return u;
    return undefined;
  }

  /** Ground height (cm) at a point id. */
  private heightAt(point: number): number {
    return this.terrain.heights[this.graph.face[point]][this.graph.idx[point]];
  }

  /** Sphere position of a village centre. */
  villagePos(village: number): V {
    const v: CubePoint = this.terrain.villages[village % this.terrain.villages.length];
    return spherifyInt(cubePos(v.face, v.i, v.j));
  }

  /** Two tangent directions at p (length Q). */
  private basis(p: readonly number[]): [V, V] {
    const ax: V = Math.abs(p[1]) < (R * 9) / 10 ? [0, R, 0] : [R, 0, 0];
    const e1 = scaleTo(crossR(p, ax), Q);
    const e2 = scaleTo(crossR(p, e1), Q);
    return [e1, e2];
  }

  /** p moved by (a, b) units along the tangent basis, back on the sphere. */
  private offset(p: readonly number[], e: [V, V], a: number, b: number): V {
    return onSphere([
      p[0] + Math.trunc((e[0][0] * a + e[1][0] * b) / Q),
      p[1] + Math.trunc((e[0][1] * a + e[1][1] * b) / Q),
      p[2] + Math.trunc((e[0][2] * a + e[1][2] * b) / Q),
    ]);
  }

  /** Whether a body could stand at p (dry ground, clear of obstacles). */
  private free(p: readonly number[], point: number, margin: number): boolean {
    if (this.heightAt(point) < UNIT_RULES.waterCm) return false;
    for (const map of [this.fixed, this.huts])
      for (const o of map.near(point)) {
        const rr = map.r[o] + UNIT_RULES.bodyR + margin;
        if (dist2(p, [map.x[o], map.y[o], map.z[o]]) < rr * rr) return false;
      }
    return true;
  }

  /** Places in a hex pattern round a centre, nearest first (a, b offsets in units along the basis). */
  private static hexSlots(count: number, spacing: number): [number, number][] {
    const out: [number, number, number][] = [];
    const ring = 2 + isqrt(count) * 2;
    for (let b = -ring; b <= ring; b++)
      for (let a = -ring; a <= ring; a++) {
        const x = Math.trunc(((2 * a + b) * spacing) / 2);
        const y = Math.trunc((b * spacing * 866) / 1000);
        out.push([x, y, x * x + y * y]);
      }
    out.sort((p, q) => p[2] - q[2] || p[1] - q[1] || p[0] - q[0]);
    return out.map(([x, y]) => [x, y]);
  }

  apply(cmd: UnitCommand): void {
    switch (cmd.kind) {
      case 'spawnKin': {
        const centre = this.villagePos(cmd.village);
        const e = this.basis(centre);
        const slots = Units.hexSlots(cmd.count * 3 + 30, unitsFromCm(110));
        let made = 0;
        let start = this.graph.locate(centre);
        for (const [a, b] of slots) {
          if (made >= cmd.count) break;
          const p = this.offset(centre, e, a + this.jitter(unitsFromCm(20)), b + this.jitter(unitsFromCm(20)));
          const point = this.graph.nearest(p, start);
          start = point;
          if (!this.free(p, point, unitsFromCm(10)) || this.crowded(p)) continue;
          const h = scaleTo(tangent([e[0][0] * 3 + e[1][0] * this.jitter(4), e[0][1] * 3 + e[1][1] * this.jitter(4), e[0][2] * 3 + e[1][2] * this.jitter(4)], p), Q);
          const u: Unit = {
            id: this.nextId++,
            type: KIN,
            tribe: cmd.village % 4,
            appearance: this.rng.nextInt(0x40000000),
            p, h, speed: 0, action: IDLE, carrying: false, running: false,
            order: cmd.wander ? ORDER_WANDER : ORDER_NONE,
            target: [p[0], p[1], p[2]],
            home: [centre[0], centre[1], centre[2]],
            wait: cmd.wander ? this.rng.nextInt(UNIT_RULES.wanderPauseMax) : 0,
            point, best: 0, stuck: 0,
          };
          this.list.push(u);
          made++;
        }
        break;
      }
      case 'moveUnits': {
        const t = onSphere(cmd.target);
        const us = cmd.ids.map((id) => this.byId(id)).filter((u): u is Unit => !!u);
        // Nearest unit takes the nearest place (fewer crossings), ties by id.
        us.sort((a, b) => dist2(a.p, t) - dist2(b.p, t) || a.id - b.id);
        const e = this.basis(t);
        const slots = Units.hexSlots(us.length * 2 + 12, UNIT_RULES.groupSpacing);
        let start = this.graph.locate(t);
        let s = 0;
        for (const u of us) {
          let p: V = t;
          while (s < slots.length) {
            const [a, b] = slots[s++];
            const q = this.offset(t, e, a + this.jitter(UNIT_RULES.groupJitter), b + this.jitter(UNIT_RULES.groupJitter));
            const point = this.graph.nearest(q, start);
            start = point;
            if (this.free(q, point, 0)) {
              p = q;
              break;
            }
          }
          this.setTarget(u, p);
          u.order = ORDER_MOVE;
        }
        break;
      }
      case 'toggleCarry':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (u) u.carrying = !u.carrying;
        }
        break;
      case 'toggleRun':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (u) u.running = !u.running;
        }
        break;
      case 'wander':
        for (const id of cmd.ids) {
          const u = this.byId(id);
          if (!u) continue;
          u.order = cmd.on ? ORDER_WANDER : ORDER_NONE;
          if (cmd.on) {
            u.home[0] = u.p[0]; u.home[1] = u.p[1]; u.home[2] = u.p[2];
            u.wait = 0;
          }
        }
        break;
    }
  }

  private jitter(r: number): number {
    return this.rng.nextInt(2 * r + 1) - r;
  }

  private crowded(p: readonly number[]): boolean {
    const r2 = (2 * UNIT_RULES.bodyR + unitsFromCm(10)) ** 2;
    for (const u of this.list) if (dist2(u.p, p) < r2) return true;
    return false;
  }

  private setTarget(u: Unit, t: readonly number[]): void {
    u.target[0] = t[0]; u.target[1] = t[1]; u.target[2] = t[2];
    u.best = isqrt(dist2(u.p, t));
    u.stuck = 0;
  }

  /** A wanderer's next target: a free spot within wanderRadius of home, or none after a few tries. */
  private pickWander(u: Unit): boolean {
    const e = this.basis(u.home);
    const r = UNIT_RULES.wanderRadius;
    for (let tries = 0; tries < 6; tries++) {
      const a = this.rng.nextInt(2 * r + 1) - r, b = this.rng.nextInt(2 * r + 1) - r;
      if (a * a + b * b > r * r) continue;
      const t = this.offset(u.home, e, a, b);
      const point = this.graph.nearest(t, this.graph.locate(t));
      if (!this.free(t, point, unitsFromCm(20))) continue;
      this.setTarget(u, t);
      return true;
    }
    return false;
  }

  private refreshHuts(): void {
    if (this.hutVersion === this.buildings.version) return;
    this.hutVersion = this.buildings.version;
    this.huts.clear();
    for (const b of this.buildings.list) {
      if (b.state === DESTROYED) continue;
      const ids = this.graph.idOf[b.face];
      for (let k = 0; k < b.cells.length; k += 2) {
        const i = b.cells[k], j = b.cells[k + 1];
        const c: V = [0, 0, 0];
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const id = ids[pointIndex(i + di, j + dj)];
          c[0] += this.graph.pos[id * 3]; c[1] += this.graph.pos[id * 3 + 1]; c[2] += this.graph.pos[id * 3 + 2];
        }
        this.huts.add(onSphere(c), UNIT_RULES.hutCellR, ids[pointIndex(i, j)]);
      }
    }
  }

  private bucket(): void {
    for (const u of this.list) this.head[u.point] = -1;
    this.next.length = this.list.length;
    for (let k = 0; k < this.list.length; k++) {
      const u = this.list[k];
      this.next[k] = this.head[u.point];
      this.head[u.point] = k;
    }
  }

  /** Calls fn(index) for every unit on point `point` and its neighbours. */
  private forNear(point: number, fn: (k: number) => void): void {
    const g = this.graph;
    for (let k = this.head[point]; k >= 0; k = this.next[k]) fn(k);
    for (let n = g.nStart[point]; n < g.nStart[point + 1]; n++) for (let k = this.head[g.nList[n]]; k >= 0; k = this.next[k]) fn(k);
  }

  step(): void {
    this.refreshHuts();
    this.bucket();
    const RU = UNIT_RULES;
    const list = this.list;
    // ---- decide and move
    for (let k = 0; k < list.length; k++) {
      const u = list[k];
      let goal: V = [0, 0, 0];
      let want = 0;
      if (u.order === ORDER_WANDER && u.wait > 0) {
        u.wait--;
        if (u.wait === 0 && !this.pickWander(u)) u.wait = RU.wanderPauseMin;
      }
      const moving = u.order === ORDER_MOVE || (u.order === ORDER_WANDER && u.wait === 0);
      if (moving) {
        const to = tangent([u.target[0] - u.p[0], u.target[1] - u.p[1], u.target[2] - u.p[2]], u.p);
        const d = len(to);
        if (d + unitsFromCm(5) < u.best) {
          u.best = d;
          u.stuck = 0;
        } else u.stuck++;
        if (d <= RU.arrive || (d <= RU.arriveNear && u.stuck > RU.stuckTicks) || u.stuck > RU.stuckTicks * 6) {
          // Arrived (or as close as the crowd lets it).
          if (u.order === ORDER_MOVE) u.order = ORDER_NONE;
          else u.wait = RU.wanderPauseMin + this.rng.nextInt(RU.wanderPauseMax - RU.wanderPauseMin);
        } else {
          goal = scaleTo(to, Q);
          const top = u.running && u.order === ORDER_MOVE ? RU.run : RU.walk;
          want = d < RU.slowWithin ? Math.max(Math.trunc(top / 4), Math.trunc((top * d) / RU.slowWithin)) : top;
        }
      }
      // Avoidance: other bodies and obstacles push the wish aside.
      const push: V = [0, 0, 0];
      const reach = 2 * RU.bodyR + RU.personalSpace;
      this.forNear(u.point, (o) => {
        if (o === k) return;
        const w = list[o];
        const dx = u.p[0] - w.p[0], dy = u.p[1] - w.p[1], dz = u.p[2] - w.p[2];
        const d2v = dx * dx + dy * dy + dz * dz;
        if (d2v >= reach * reach) return;
        const d = isqrt(d2v);
        // Strength 0..Q as the gap closes; a carrier pushes twice as hard, and is pushed at a third.
        let s = Math.trunc(((reach - d) * Q) / reach);
        if (w.carrying && !u.carrying) s *= 2;
        if (u.carrying && !w.carrying) s = Math.trunc(s / 3);
        // A unit that is just standing gives way to one that is walking.
        if (!moving && w.speed > 0) s = Math.trunc((s * 3) / 2);
        if (d === 0) {
          push[0] += o < k ? s : -s;
          return;
        }
        push[0] += Math.trunc((dx * s) / d);
        push[1] += Math.trunc((dy * s) / d);
        push[2] += Math.trunc((dz * s) / d);
      });
      // Obstacles: pushed out, and steered round one that lies ahead.
      const ahead: V = [u.p[0] + Math.trunc((u.h[0] * RU.bodyR * 3) / Q), u.p[1] + Math.trunc((u.h[1] * RU.bodyR * 3) / Q), u.p[2] + Math.trunc((u.h[2] * RU.bodyR * 3) / Q)];
      for (const map of [this.fixed, this.huts])
        for (const o of map.near(u.point)) {
          const c = [map.x[o], map.y[o], map.z[o]];
          const reachO = map.r[o] + RU.bodyR + RU.obstacleSpace;
          for (const [q, wgt] of [[u.p, 2], [ahead, 1]] as const) {
            const dx = q[0] - c[0], dy = q[1] - c[1], dz = q[2] - c[2];
            const d2v = dx * dx + dy * dy + dz * dz;
            if (d2v >= reachO * reachO) continue;
            const d = Math.max(1, isqrt(d2v));
            const s = Math.trunc(((reachO - d) * Q * 2 * wgt) / reachO);
            push[0] += Math.trunc((dx * s) / d);
            push[1] += Math.trunc((dy * s) / d);
            push[2] += Math.trunc((dz * s) / d);
          }
        }
      const pushT = tangent(push, u.p);
      const pushL = len(pushT);
      let wish: V = [goal[0] + pushT[0], goal[1] + pushT[1], goal[2] + pushT[2]];
      if (want === 0 && pushL > Q / 3) {
        // Standing, but crowded: shuffle aside slowly.
        want = Math.min(Math.trunc(RU.walk / 3), Math.trunc((RU.walk * pushL) / (Q * 3)));
        wish = pushT;
      }
      // Turn towards the wish (at most TURN a tick).
      if (want > 0 && len(wish) > 0) {
        const w = scaleTo(wish, Q);
        const c = dot(u.h, w);
        if (c >= RU.turnCos * Q) {
          u.h[0] = w[0]; u.h[1] = w[1]; u.h[2] = w[2];
        } else {
          let perp = tangent([w[0] - Math.trunc((u.h[0] * c) / (Q * Q)), w[1] - Math.trunc((u.h[1] * c) / (Q * Q)), w[2] - Math.trunc((u.h[2] * c) / (Q * Q))], u.p);
          if (len(perp) < 8) perp = crossR(u.p, u.h);
          perp = scaleTo(perp, Q);
          const nh = scaleTo(tangent([u.h[0] * RU.turnCos + perp[0] * RU.turnSin, u.h[1] * RU.turnCos + perp[1] * RU.turnSin, u.h[2] * RU.turnCos + perp[2] * RU.turnSin], u.p), Q);
          u.h[0] = nh[0]; u.h[1] = nh[1]; u.h[2] = nh[2];
          // A sharp turn slows it right down (people turn on the spot, they don't drive round in circles).
          want = c < 0 ? Math.trunc(want / 5) : Math.trunc((want * (Q + Math.trunc(c / Q))) / (2 * Q));
        }
      }
      // Uphill is slower.
      if (want > 0) {
        const g = this.graph;
        let bestNb = -1, bestDot = 0;
        for (let n = g.nStart[u.point]; n < g.nStart[u.point + 1]; n++) {
          const nb = g.nList[n];
          const dd = (g.pos[nb * 3] - g.pos[u.point * 3]) * u.h[0] + (g.pos[nb * 3 + 1] - g.pos[u.point * 3 + 1]) * u.h[1] + (g.pos[nb * 3 + 2] - g.pos[u.point * 3 + 2]) * u.h[2];
          if (dd > bestDot) {
            bestDot = dd;
            bestNb = nb;
          }
        }
        if (bestNb >= 0) {
          const distCm = Math.max(1, Math.trunc((isqrt(dist2([g.pos[bestNb * 3], g.pos[bestNb * 3 + 1], g.pos[bestNb * 3 + 2]], [g.pos[u.point * 3], g.pos[u.point * 3 + 1], g.pos[u.point * 3 + 2]])) * PLANET_RADIUS_M * 100) / R));
          const grade = Math.trunc(((this.heightAt(bestNb) - this.heightAt(u.point)) * 1000) / distCm);
          if (grade > 0) want = Math.trunc((want * Math.max(RU.minUphill, 1000 - Math.trunc((grade * RU.uphillK) / 1000))) / 1000);
        }
      }
      // Speed changes smoothly.
      if (u.speed < want) u.speed = Math.min(want, u.speed + RU.accel);
      else u.speed = Math.max(want, u.speed - Math.trunc((RU.accel * 3) / 2));
      if (u.speed > 0) {
        const np = onSphere([u.p[0] + Math.trunc((u.h[0] * u.speed) / Q), u.p[1] + Math.trunc((u.h[1] * u.speed) / Q), u.p[2] + Math.trunc((u.h[2] * u.speed) / Q)]);
        const point = this.graph.nearest(np, u.point);
        if (this.heightAt(point) < RU.waterCm) {
          // Never into the water: stop; a wanderer picks somewhere else.
          u.speed = 0;
          if (u.order === ORDER_WANDER) u.wait = RU.wanderPauseMin;
        } else {
          u.p[0] = np[0]; u.p[1] = np[1]; u.p[2] = np[2];
          u.point = point;
        }
      }
      u.action = u.speed === 0 ? IDLE : u.speed > Math.trunc((RU.walk * 23) / 20) ? RUNNING : WALKING;
    }
    // ---- push overlaps apart. Each pass: out of obstacles first (those units are pinned), then bodies apart (a
    // pinned body does not move; a carrier moves a quarter as much as the other). Up to eight passes untangle a jam (most ticks need one or two).
    const minD = 2 * RU.bodyR;
    const pinned = new Uint8Array(list.length);
    for (let pass = 0; pass < 8; pass++) {
      for (let k = 0; k < list.length; k++) {
        const u = list[k];
        pinned[k] = 0;
        for (const map of [this.fixed, this.huts])
          for (const o of map.near(u.point)) {
            const c = [map.x[o], map.y[o], map.z[o]];
            const rr = map.r[o] + RU.bodyR;
            const dx = u.p[0] - c[0], dy = u.p[1] - c[1], dz = u.p[2] - c[2];
            const d2v = dx * dx + dy * dy + dz * dz;
            if (d2v >= (rr + 4) * (rr + 4)) continue;
            pinned[k] = 1;
            if (d2v >= rr * rr) continue;
            const d = Math.max(1, isqrt(d2v));
            const out = rr - d + 2;
            const np = onSphere([u.p[0] + Math.trunc((dx * out) / d), u.p[1] + Math.trunc((dy * out) / d), u.p[2] + Math.trunc((dz * out) / d)]);
            u.p[0] = np[0]; u.p[1] = np[1]; u.p[2] = np[2];
          }
        u.point = this.graph.nearest(u.p, u.point);
      }
      this.bucket();
      let moved = 0;
      for (let k = 0; k < list.length; k++) {
        const u = list[k];
        this.forNear(u.point, (o) => {
          if (o <= k) return;
          const w = list[o];
          const dx = w.p[0] - u.p[0], dy = w.p[1] - u.p[1], dz = w.p[2] - u.p[2];
          const d2v = dx * dx + dy * dy + dz * dz;
          if (d2v >= minD * minD) return;
          let d = isqrt(d2v);
          let n: V = [dx, dy, dz];
          if (d === 0) {
            n = scaleTo(crossR(u.p, u.h), Q);
            d = Q;
            if (len(n) === 0) n = [Q, 0, 0];
          }
          const over = minD - isqrt(d2v) + 2;
          // Share of the push that u takes, in quarters.
          let shareU = u.carrying === w.carrying ? 2 : u.carrying ? 1 : 3;
          if (pinned[k] && !pinned[o]) shareU = 0;
          else if (pinned[o] && !pinned[k]) shareU = 4;
          const mu = Math.trunc((over * shareU) / 4), mw = over - mu;
          if (mu) {
            const um = onSphere([u.p[0] - Math.trunc((n[0] * mu) / d), u.p[1] - Math.trunc((n[1] * mu) / d), u.p[2] - Math.trunc((n[2] * mu) / d)]);
            u.p[0] = um[0]; u.p[1] = um[1]; u.p[2] = um[2];
          }
          if (mw) {
            const wm = onSphere([w.p[0] + Math.trunc((n[0] * mw) / d), w.p[1] + Math.trunc((n[1] * mw) / d), w.p[2] + Math.trunc((n[2] * mw) / d)]);
            w.p[0] = wm[0]; w.p[1] = wm[1]; w.p[2] = wm[2];
          }
          moved++;
        });
      }
      for (const u of list) u.point = this.graph.nearest(u.p, u.point);
      if (!moved) break;
      this.bucket();
    }
    this.version++;
  }

  /** The closest two bodies come (centre distance, units), and the deepest any body is inside an obstacle (units). For tests. */
  overlapReport(): { minPair: number; worstObstacle: number } {
    let minPair = Infinity, worstObstacle = 0;
    this.bucket();
    for (let k = 0; k < this.list.length; k++) {
      const u = this.list[k];
      this.forNear(u.point, (o) => {
        if (o > k) minPair = Math.min(minPair, isqrt(dist2(u.p, this.list[o].p)));
      });
      for (const map of [this.fixed, this.huts])
        for (const o of map.near(u.point)) {
          const d = isqrt(dist2(u.p, [map.x[o], map.y[o], map.z[o]]));
          worstObstacle = Math.max(worstObstacle, map.r[o] + UNIT_RULES.bodyR - d);
        }
    }
    return { minPair, worstObstacle };
  }

  checksum(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h = Math.imul(h ^ (v | 0), 0x01000193);
    };
    mix(this.list.length);
    for (const u of this.list) {
      mix(u.id); mix(u.p[0]); mix(u.p[1]); mix(u.p[2]); mix(u.h[0]); mix(u.h[1]); mix(u.h[2]);
      mix(u.speed); mix(u.action); mix(u.order); mix(u.wait); mix(u.carrying ? 1 : 0); mix(u.running ? 1 : 0); mix(u.appearance);
    }
    mix(this.rng.getState());
    return h >>> 0;
  }
}

