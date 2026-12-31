/**
 * The Food web (Elliott, https://claude.ai/artifact/331ieNuqeKXMKsTNi5fGBo). Pure, integer-only and deterministic.
 *
 * Food Sources lie evenly over the planet's land, about WEB.apartCm apart, one beside every side's Spirit Circle. Each is
 * linked to about three neighbours, so that they make one web. The land nearest to a source, on foot, is its region.
 */
import { isqrt, SPHERE_UNITS } from './cube';
import { WEB } from './economy';
import { woodUnits } from './wood';

type V = [number, number, number];
const d2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};

/** What there is to eat at a source. All three work the same. */
export const BERRIES = 0;
export const HUNTING = 1;
export const FISHING = 2;

/** What the web needs to know about the world (the units' rules give it). */
export interface WebGround {
  readonly graph: { readonly count: number; readonly pos: ArrayLike<number>; readonly nStart: ArrayLike<number>; readonly nList: ArrayLike<number>; nearest(p: readonly number[], near: number): number; locate(p: readonly number[]): number };
  villagePos(v: number): V;
  /** How long the walk to each point is from one (cm; -1: no way there). */
  walkFrom(point: number): Int32Array;
  /** Whether a Storehouse could stand with its middle here. */
  siteAt(point: number): boolean;
  dry(point: number): boolean;
  /** The way a Storehouse here must face to have its back to the water (0-7), or -1: no water close behind it. */
  shoreFacing(point: number): number;
  /** Shapes the shore there for a fishing one: false if it does not fit (nothing is changed then). */
  cove(point: number): boolean;
  /** Trees within so many cm. */
  trees(p: readonly number[], cm: number): number;
  /** Step 204: how much of the land round a point can be built on (per cent of the Hut plots there). */
  roomAt(point: number): number;
  /** Eases the slopes round a source, if a Storehouse still fits there afterwards. */
  ease(point: number): void;
}

export interface WebSource {
  readonly point: number;
  /** The village it was placed for, or -1. */
  readonly owner: number;
  kind: number;
}
export interface WebLink {
  readonly a: number;
  readonly b: number;
  /** Whether its trade route crosses water. */
  readonly water: boolean;
}
export interface Web {
  readonly sources: WebSource[];
  /** Links between sources (their places in `sources`). */
  readonly links: WebLink[];
  /** Whose region each grid point lies in (a source's place in `sources`). */
  readonly region: Int16Array;
}

const NONE = 2 ** 31 - 1;

export function makeWeb(sides: readonly number[], w: WebGround): Web {
  const g = w.graph, n = g.count;
  const at = (p: number): V => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  const near2 = (p: number, q: readonly number[]): number => {
    const x = g.pos[p * 3] - q[0], y = g.pos[p * 3 + 1] - q[1], z = g.pos[p * 3 + 2] - q[2];
    return x * x + y * y + z * z;
  };
  const u = woodUnits, sq = (cm: number): number => u(cm) * u(cm);
  const land: number[] = [], cand: number[] = [];
  for (let p = 0; p < n; p++) {
    if (!w.dry(p)) continue;
    land.push(p);
    if (w.siteAt(p)) cand.push(p);
  }
  // 1. One for every side, close to its Spirit Circle, on the side away from the others, where there is room.
  const centres = sides.map((v) => w.villagePos(v)), src: number[] = [], owner: number[] = [];
  sides.forEach((v, k) => {
    const c = centres[k], foot = w.walkFrom(g.nearest(c, g.locate(c)));
    for (const [lo, hi] of WEB.startCm) {
      let best = -1, bs = -Infinity;
      for (const p of cand) {
        const d = near2(p, c);
        if (d < sq(lo) || d > sq(hi) || foot[p] < 0 || foot[p] > hi * 2) continue;
        let other = u(30000);
        for (let j = 0; j < centres.length; j++) if (j !== k) other = Math.min(other, isqrt(near2(p, centres[j])));
        const s = w.roomAt(p) * u(60) + Math.trunc(other / 2) - isqrt(d);
        if (s > bs) { bs = s; best = p; }
      }
      if (best < 0) continue;
      src.push(best);
      owner.push(v);
      return;
    }
  });
  const own = src.length;
  // 2. The rest: always where there is the most room between those there are.
  const near = new Float64Array(cand.length).fill(Number.MAX_SAFE_INTEGER);
  const add = (q: number): void => {
    const c = at(q);
    for (let i = 0; i < cand.length; i++) near[i] = Math.min(near[i], near2(cand[i], c));
  };
  src.forEach(add);
  const least = sq(Math.trunc((WEB.apartCm * WEB.leastPct) / 100));
  while (src.length < WEB.most) {
    let b = -1, bd = least;
    for (let i = 0; i < cand.length; i++) if (near[i] > bd) { bd = near[i]; b = i; }
    if (b < 0) break;
    src.push(cand[b]);
    owner.push(-1);
    add(cand[b]);
  }
  // Evened out: each to the middle of the land nearest to it (those beside a start stay).
  const some = land.filter((_, k) => k % 5 === 0);
  for (let round = 0; round < WEB.rounds; round++) {
    const sum = src.map(() => [0, 0, 0, 0]), P = src.map(at);
    for (const p of some) {
      let b = 0, bd = Infinity;
      for (let k = 0; k < P.length; k++) {
        const d = near2(p, P[k]);
        if (d < bd) { bd = d; b = k; }
      }
      const s = sum[b];
      s[0] += g.pos[p * 3]; s[1] += g.pos[p * 3 + 1]; s[2] += g.pos[p * 3 + 2]; s[3]++;
    }
    for (let k = own; k < src.length; k++) {
      const s = sum[k];
      if (!s[3]) continue;
      const m = [Math.trunc(s[0] / s[3]), Math.trunc(s[1] / s[3]), Math.trunc(s[2] / s[3])], l = Math.max(1, isqrt(d2(m, [0, 0, 0])));
      const c = m.map((x) => Math.trunc((x * SPHERE_UNITS) / l));
      let b = src[k], bd = Infinity;
      // (On broken ground rather where homes find room, a little to the side.)
      for (const p of cand) {
        const d = near2(p, c);
        if (d < bd) { bd = d; b = p; }
      }
      const reach = isqrt(bd) + u(WEB.asideCm);
      let score = -Infinity;
      for (const p of cand) {
        const d = near2(p, c);
        if (d > reach * reach) continue;
        const s2 = Math.min(WEB.roomPct, w.roomAt(p)) * u(100) - isqrt(d);
        if (s2 > score) { score = s2; b = p; }
      }
      src[k] = b;
    }
  }
  // 3. A third of them to the shore, where there is one near.
  const face = new Map<number, number>(), facing = (p: number): number => {
    let f = face.get(p);
    if (f === undefined) face.set(p, (f = w.shoreFacing(p)));
    return f;
  };
  const kind = src.map(() => -1), moves: { d: number; k: number; p: number }[] = [], shore = land.filter((p) => facing(p) >= 0);
  for (let k = own; k < src.length; k++) {
    let b = -1, bd = sq(WEB.shoreCm);
    const c = at(src[k]);
    for (const p of shore) {
      const d = near2(p, c);
      if (d < bd) { bd = d; b = p; }
    }
    if (b >= 0) moves.push({ d: bd, k, p: b });
  }
  moves.sort((a, b) => a.d - b.d || a.k - b.k);
  let fish = Math.trunc((src.length * WEB.fishPct) / 100);
  for (let k = 0; k < own; k++) if (facing(src[k]) >= 0 && w.cove(src[k])) { kind[k] = FISHING; fish--; }
  const gap = sq(Math.trunc((WEB.apartCm * WEB.shoreGapPct) / 100));
  for (const m of moves) {
    if (fish <= 0) break;
    const c = at(m.p);
    if (src.some((q, j) => j !== m.k && near2(q, c) < gap) || !w.cove(m.p)) continue;
    src[m.k] = m.p;
    kind[m.k] = FISHING;
    fish--;
  }
  // The rest: hunting where the woods are, berries in the open.
  const trees = src.map((p) => w.trees(at(p), WEB.woodsCm));
  const dry = src.map((_, k) => k).filter((k) => kind[k] < 0).sort((a, b) => trees[b] - trees[a] || a - b);
  dry.forEach((k, i) => { kind[k] = i < dry.length >> 1 && trees[k] >= WEB.woods ? HUNTING : BERRIES; });
  src.forEach((p, k) => { if (kind[k] !== FISHING) w.ease(p); });
  // 4. Regions: the nearest source on foot; where nobody can walk, the nearest in a straight line.
  const foot = src.map((p) => w.walkFrom(p)), P = src.map(at), region = new Int16Array(n);
  for (let p = 0; p < n; p++) {
    let b = -1, bd = NONE;
    for (let k = 0; k < src.length; k++) if (foot[k][p] >= 0 && foot[k][p] < bd) { bd = foot[k][p]; b = k; }
    if (b < 0) {
      let far = Infinity;
      for (let k = 0; k < src.length; k++) {
        const d = near2(p, P[k]);
        if (d < far) { far = d; b = k; }
      }
    }
    region[p] = b;
  }
  // 5. Links between neighbours: no third source between the two. By land where the walk is not much longer than the straight
  // way; else over water, if there is water between them.
  interface Edge { a: number; b: number; len: number; cost: number; water: boolean; far: boolean; on: boolean }
  const E: Edge[] = [], cm = (units: number): number => Math.trunc((units * 1000) / u(1000));
  for (let a = 0; a < src.length; a++)
    for (let b = 0; b < a; b++) {
      const dd = d2(P[a], P[b]);
      if (dd > sq(WEB.apartCm * 3)) continue;
      const m = [P[a][0] + P[b][0], P[a][1] + P[b][1], P[a][2] + P[b][2]], l = Math.max(1, isqrt(d2(m, [0, 0, 0])));
      const mid = m.map((x) => Math.trunc((x * SPHERE_UNITS) / l)), r = Math.trunc((d2(P[a], mid) * 96) / 100);
      if (P.some((q, k) => k !== a && k !== b && d2(q, mid) < r)) continue;
      const walk = foot[a][src[b]], long = cm(isqrt(dd)), byLand = walk >= 0 && walk * 10 < long * 18 + 15000;
      let wet = 0;
      for (let t = 1; t < 40; t++) {
        const q = [0, 1, 2].map((k) => Math.trunc((P[a][k] * (40 - t) + P[b][k] * t) / 40)), ql = Math.max(1, isqrt(d2(q, [0, 0, 0])));
        const s = q.map((x) => Math.trunc((x * SPHERE_UNITS) / ql));
        if (!w.dry(g.nearest(s, g.locate(s)))) wet++;
      }
      const water = !byLand && (wet >= 10 || walk < 0);
      const len = byLand || !water ? walk : long;
      E.push({ a, b, len, cost: len + (water ? 2500 : 0), water, far: !byLand && !water, on: false });
    }
  E.sort((x, y) => x.cost - y.cost || x.a - y.a || x.b - y.b);
  const deg = src.map(() => 0), up = src.map((_, k) => k), links: WebLink[] = [];
  const root = (k: number): number => { while (up[k] !== k) k = up[k]; return k; };
  const take = (e: Edge): void => {
    e.on = true;
    links.push({ a: e.b, b: e.a, water: e.water });
    deg[e.a]++;
    deg[e.b]++;
    up[root(e.a)] = root(e.b);
  };
  const most = WEB.links;
  for (const e of E) if (e.b < own && !e.far && !e.water && e.len < WEB.apartCm * 1.6 && deg[e.a] < 2 && deg[e.b] < most && root(e.a) !== root(e.b)) take(e);
  for (const e of E) if (!e.on && root(e.a) !== root(e.b) && deg[e.a] < most && deg[e.b] < most) take(e);
  for (const e of E) if (!e.on && deg[e.a] < most && deg[e.b] < most && !e.far) take(e);
  // (A part of the web that found no neighbour of its own: joined to its nearest over the water.)
  for (let guard = 0; guard < src.length; guard++) {
    let best: [number, number] | null = null, bd = Infinity;
    for (let a = 0; a < src.length; a++) for (let b = 0; b < a; b++) if (root(a) !== root(b)) {
      const d = d2(P[a], P[b]);
      if (d < bd) { bd = d; best = [a, b]; }
    }
    if (!best) break;
    const [a, b] = best;
    take({ a, b, len: 0, cost: 0, water: foot[a][src[b]] < 0, far: false, on: false });
  }
  return { sources: src.map((point, k) => ({ point, owner: owner[k], kind: kind[k] })), links, region };
}
