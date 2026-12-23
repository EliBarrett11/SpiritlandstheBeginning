import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { SALTSHORE, type PlanetSettings } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { classifyWater, gridGeometry, OCEAN } from './water';

/**
 * Terrain types, step 98: Saltshore, the sandy beaches. Pure, integer-only and seeded (own random stream).
 *  - Every village on every planet but the Classic one gets a village beach (VILLAGE_BEACH): about 50 m of sand the
 *    same walk from every village centre, a natural ramp down to it where the coast is high, and in its middle a boat
 *    cove whose bed drops steeply, so a Dock always fits. Where the sea is further off than that, a bay comes in to
 *    meet it; where it is nearer, the sand runs out to it.
 *  - Saltshore itself is a strip along the coast, not a patch (SHORE): the Saltshore slider sets how much of the coast
 *    it takes. Wide gentle beaches, a line of low dunes with gaps behind them, wadeable shallows with a boat cove here
 *    and there, and low rock shelves where a beach ends. The terrain behind carries on as it was.
 */
export const VILLAGE_BEACH = {
  /** The water's edge is this far from the village centre (m) in the middle of the beach. */
  shoreM: 80,
  /** Half its width: full out to halfM, gone by fadeM. */
  halfM: 25,
  fadeM: 38,
  /** The ramp from the village floor to the sand starts here (m from the centre); the flat sand is sandM deep. */
  rampM: 50,
  sandM: 11,
  /** The boat cove: half its width, and where the wide shallows start beside it (m). */
  coveM: 9,
  coveOutM: 14,
};
export const SHORE = {
  /** Strip: this far inland (m), and this far out over the shallows. */
  inlandM: 40,
  seaM: 45,
  /** Percent of the coast each step of the slider turns to beach, and the most (the rest stays rocky). */
  perStepPct: 8,
  maxPct: 80,
  /** Size of the stretches of beach (m). */
  cellM: 85,
  /** Village 0 keeps its rocky headland: only its own village beach within this many metres. */
  headlandM: 105,
  /** Dunes: where the line runs (m inland), and the crest's height over the beach (cm); gaps by a noise this size. */
  duneM: [15, 22, 31] as const,
  duneCm: [130, 320] as const,
  duneCellM: 26,
  /** Boat coves along the beaches: where a winding noise is near zero (cell in metres, noise band). */
  coveCellM: 95,
  cove: [1300, 2600] as const,
  noCoveM: 95,
};
/** Step 98: Saltshore's twists: firm damp sand is quick going, loose dune sand slow; people see further on open beach. */
export const SHORE_RULES = {
  firmPct: 110,
  loosePct: 85,
  sightPct: 120,
  /** Damp sand: up to this high (cm); dune sand: above this. */
  firmCm: 60,
  looseCm: 165,
  /** Percent of the woods' trees. */
  treePct: 50,
  treeMinCm: 100,
  villageM: 48,
};

const N = GRID_N;
const S = N + 1;
const P = FACE_POINTS;
const TOTAL = 6 * P;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
/** Sphere units to cm. */
const toCm = (u: number): number => Math.floor((u * PLANET_RADIUS_M * 100) / SPHERE_UNITS);
/** Smoothstep in integers: 0..1024 as x goes a..b. */
const smoothI = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1024, Math.floor(((x - a) * 1024) / (b - a))));
  return Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
};
const mixI = (a: number, b: number, t: number): number => a + Math.floor(((b - a) * t) / 1024);
/** A line through points (x, y), x rising; flat past its ends. */
function line(pts: readonly (readonly [number, number])[], x: number): number {
  if (x <= pts[0][0]) return pts[0][1];
  for (let q = 1; q < pts.length; q++)
    if (x <= pts[q][0]) return pts[q - 1][1] + Math.floor(((pts[q][1] - pts[q - 1][1]) * (x - pts[q - 1][0])) / (pts[q][0] - pts[q - 1][0]));
  return pts[pts.length - 1][1];
}

/** Sea beds by distance from the water's edge (cm out, cm deep): the steep cove, and the wide wadeable shallows. */
const COVE_BED: readonly (readonly [number, number])[] = [[0, 0], [150, -40], [300, -85], [600, -170], [1200, -270], [3000, -520], [6000, -900]];
const SHALLOW_BED: readonly (readonly [number, number])[] = [[0, 0], [300, -14], [1000, -42], [2200, -78], [2700, -125], [3600, -300], [6000, -800]];

export interface VillageBeach {
  /** The grid point at the water's edge, and the way out to sea. */
  face: number;
  ci: number;
  cj: number;
  village: number;
  /** Unit vector out to sea on the village's tangent plane (4096 = 1). */
  out: Vec3i;
  /** How far out from the village its bay is dug (cm), to open deep water. */
  bayCm: number;
}

/** What Saltshore made, for the game and the look. */
export interface ShoreShapes {
  beaches: VillageBeach[];
  /** Strip weight 0..1024 per point (face * points + k), before the distance from the sea (0 with the slider at 0). */
  strip: Int32Array | null;
  /** Distance to the coast per point, cm, positive on land (beyond about 60 m: +-FAR). */
  coastCm: Int32Array;
}

const FAR = 1_000_000;

/** The grid steps from point g, over the face edges too (its copies' steps are its own). */
function around(g: number, copies: Int32Array, out: number[]): number {
  let n = 0;
  for (let c = -1; c < 3; c++) {
    const q = c < 0 ? g : copies[g * 3 + c];
    if (q < 0 || (c >= 0 && q === g)) continue;
    const k = q % P, i = k % S, j = Math.floor(k / S);
    if (i > 0) out[n++] = q - 1;
    if (i < N) out[n++] = q + 1;
    if (j > 0) out[n++] = q - S;
    if (j < N) out[n++] = q + S;
  }
  return n;
}

/** Signed distance to the open sea's shoreline, cm (land positive), smoothed so the edge runs in curves. */
export function coastDistance(heights: readonly Int32Array[]): Int32Array {
  const { pos, copies } = gridGeometry();
  const kind = classifyWater(heights as Int32Array[]).kind;
  const sea = (g: number): boolean => kind[Math.floor(g / P)][g % P] === OCEAN;
  const H = (g: number): number => heights[Math.floor(g / P)][g % P];
  const sx = new Int32Array(TOTAL), sy = new Int32Array(TOTAL), sz = new Int32Array(TOTAL);
  const best = new Float64Array(TOTAL).fill(Infinity);
  let queue: number[] = [];
  const nb: number[] = [];
  const offer = (g: number, x: number, y: number, z: number): void => {
    const d = (pos[g * 3] - x) ** 2 + (pos[g * 3 + 1] - y) ** 2 + (pos[g * 3 + 2] - z) ** 2;
    if (d >= best[g]) return;
    for (let c = -1; c < 3; c++) {
      const q = c < 0 ? g : copies[g * 3 + c];
      if (q < 0) continue;
      best[q] = d;
      sx[q] = x; sy[q] = y; sz[q] = z;
    }
    queue.push(g);
  };
  // The shoreline: where each grid step from land to sea crosses sea level.
  for (let g = 0; g < TOTAL; g++) {
    if (!sea(g)) continue;
    const n = around(g, copies, nb);
    for (let q = 0; q < n; q++) {
      const b = nb[q];
      if (H(b) <= 0) continue;
      const a = Math.min(400, -H(g)), t = Math.floor((a * 1024) / (a + Math.min(400, H(b))));
      const x = pos[g * 3] + Math.floor(((pos[b * 3] - pos[g * 3]) * t) / 1024);
      const y = pos[g * 3 + 1] + Math.floor(((pos[b * 3 + 1] - pos[g * 3 + 1]) * t) / 1024);
      const z = pos[g * 3 + 2] + Math.floor(((pos[b * 3 + 2] - pos[g * 3 + 2]) * t) / 1024);
      offer(g, x, y, z);
      offer(b, x, y, z);
    }
  }
  const reach = um(62) ** 2;
  while (queue.length) {
    const now = queue;
    queue = [];
    for (const g of now) {
      if (best[g] > reach) continue;
      const x = sx[g], y = sy[g], z = sz[g];
      const n = around(g, copies, nb);
      for (let q = 0; q < n; q++) offer(nb[q], x, y, z);
    }
  }
  let a = new Int32Array(TOTAL);
  for (let g = 0; g < TOTAL; g++) {
    const d = best[g] > reach ? FAR : toCm(isqrt(best[g]));
    a[g] = sea(g) ? -d : d;
  }
  for (let pass = 0; pass < 2; pass++) {
    const b = a.slice();
    for (let g = 0; g < TOTAL; g++) {
      if (a[g] > 5500 || a[g] < -5500) continue;
      const n = around(g, copies, nb);
      let sum = a[g] * n;
      for (let q = 0; q < n; q++) sum += Math.max(-6000, Math.min(6000, a[nb[q]]));
      b[g] = Math.floor(sum / (2 * n));
    }
    a = b;
  }
  return a;
}

const big = (a: Vec3i, b: Vec3i): Vec3i => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3i): Vec3i => {
  const v: Vec3i = [Math.trunc(a[0] / 256), Math.trunc(a[1] / 256), Math.trunc(a[2] / 256)];
  const l = Math.max(1, isqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]));
  return [Math.trunc((v[0] * 4096) / l), Math.trunc((v[1] * 4096) / l), Math.trunc((v[2] * 4096) / l)];
};
const dot = (a: Vec3i, x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z;

/** Points near a village on its tangent plane: a = along e1, b = along e2 (cm over the ground, straight from the centre). */
interface Local { g: number; a: number; b: number }
function localPoints(v: CubePoint, reachM: number): { e1: Vec3i; e2: Vec3i; pts: Local[] } {
  const { pos } = gridGeometry();
  const c = spherifyInt(cubePos(v.face, v.i, v.j));
  // (Along the village's own grid lines, so a beach straight out from it faces along the grid, as Docks do.)
  const o = spherifyInt(cubePos(v.face, v.i < N ? v.i + 1 : v.i - 1, v.j));
  const n = unit(c);
  const raw: Vec3i = [o[0] - c[0], o[1] - c[1], o[2] - c[2]];
  const e2 = unit(big([n[0] * 16, n[1] * 16, n[2] * 16], raw));
  const e1 = unit(big([e2[0] * 16, e2[1] * 16, e2[2] * 16], [n[0] * 16, n[1] * 16, n[2] * 16]));
  const reach = um(reachM);
  const pts: Local[] = [];
  for (let g = 0; g < TOTAL; g++) {
    const x = pos[g * 3] - c[0], y = pos[g * 3 + 1] - c[1], z = pos[g * 3 + 2] - c[2];
    const d2 = x * x + y * y + z * z;
    if (d2 > reach * reach) continue;
    const ta = Math.trunc(dot(e1, x, y, z) / 4096), tb = Math.trunc(dot(e2, x, y, z) / 4096);
    const l = Math.max(1, isqrt(ta * ta + tb * tb)), d = toCm(isqrt(d2));
    pts.push({ g, a: Math.trunc((ta * d) / l), b: Math.trunc((tb * d) / l) });
  }
  return { e1, e2, pts };
}

const DIRS = 48;
/** Unit vectors (1024 = 1) round the circle, from a walk round a square's edge. */
const DIR: readonly (readonly [number, number])[] = Array.from({ length: DIRS }, (_, q) => {
  const side = Math.floor((q * 4) / DIRS), t = (q * 4 - side * DIRS) * 2 - DIRS;
  const [x, y] = side === 0 ? [DIRS, t] : side === 1 ? [-t, DIRS] : side === 2 ? [-DIRS, -t] : [t, -DIRS];
  const l = isqrt((x * x + y * y) * 65536);
  return [Math.trunc((x * 1024 * 256) / l), Math.trunc((y * 1024 * 256) / l)] as const;
});

/**
 * Where each village's beach goes: the side where the sea is nearest to the right distance, straight along the grid if
 * it can be (Docks stand straight), and not across a face edge.
 */
export function siteBeaches(heights: readonly Int32Array[], villages: readonly CubePoint[]): VillageBeach[] {
  const kind = classifyWater(heights as Int32Array[]).kind;
  const B = VILLAGE_BEACH;
  return villages.map((v, village) => {
    const { e1, e2, pts } = localPoints(v, 240);
    let best: VillageBeach | null = null, bestCost = Infinity;
    for (const [dx, dy] of DIR) {
      // The nearest open, deep sea out this way, and the point nearest the middle of the water's edge.
      let sea = 24000, edge = -1, ed = Infinity, high = 0;
      for (const q of pts) {
        const x = Math.trunc((q.a * dx + q.b * dy) / 1024);
        if (x < 3000) continue;
        const y = Math.trunc((q.b * dx - q.a * dy) / 1024);
        if (y > 1400 || y < -1400) continue;
        const f = Math.floor(q.g / P), h = heights[f][q.g % P];
        if (x < sea && h < -220 && kind[f][q.g % P] === OCEAN) sea = x;
        const e = (x - B.shoreM * 100) ** 2 + y * y;
        if (e < ed) { ed = e; edge = q.g; }
        if (x > 7000 && x < 10000 && h > high) high = h;
      }
      if (edge < 0) continue;
      const face = Math.floor(edge / P), k = edge % P, ci = k % S, cj = Math.floor(k / S);
      const rim = Math.min(ci, cj, N - ci, N - cj);
      const straight = Math.min(Math.abs(dx), Math.abs(dy));
      const off = sea - B.shoreM * 100;
      const cost = (off < 0 ? -off * 2 : off) + straight * 5 + Math.max(0, 9 - rim) * 1200 + Math.floor(high / 2);
      if (cost < bestCost) {
        bestCost = cost;
        const out = unit([
          (e1[0] * dx + e2[0] * dy) * 4, (e1[1] * dx + e2[1] * dy) * 4, (e1[2] * dx + e2[2] * dy) * 4,
        ]);
        best = { face, ci, cj, village, out, bayCm: Math.max(sea, B.shoreM * 100) + 1500 };
      }
    }
    return best as VillageBeach;
  });
}

/**
 * The strip: how much each point is Saltshore (0..1024), by a slow noise along the coast; the slider's share of the
 * coast is taken by the noise's own spread, so every planet gets as much beach as its slider says. Paints the map.
 */
export function paintShore(map: TerrainMap, heights: readonly Int32Array[], seed: number, villages: readonly CubePoint[], beaches: VillageBeach[], planet: PlanetSettings): ShoreShapes {
  const coastCm = coastDistance(heights);
  const share = planet.mix[SALTSHORE] ?? 0;
  if (share <= 0) return { beaches, strip: null, coastCm };
  const R = SHORE;
  const { pos } = gridGeometry();
  const salt = new Rng((seed ^ 0x73616c74) | 0).nextU32() | 0;
  const cell = um(R.cellM);
  const field = new Int32Array(TOTAL);
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const v0 = vs[0];
  const head = um(R.headlandM);
  const spread: number[] = [];
  for (let g = 0; g < TOTAL; g++) {
    const c = coastCm[g];
    if (c < -R.seaM * 100 || c > R.inlandM * 100) continue;
    field[g] = gradNoise(pos[g * 3], pos[g * 3 + 1], pos[g * 3 + 2], cell, salt);
    if (c > -300 && c < 300) spread.push(field[g]);
  }
  spread.sort((a, b) => a - b);
  const pct = Math.min(R.maxPct, share * R.perStepPct);
  const cut = spread.length ? spread[Math.min(spread.length - 1, Math.floor((spread.length * (100 - pct)) / 100))] : 0;
  const strip = new Int32Array(TOTAL);
  const paint = (g: number): void => { map.kind[Math.floor(g / P)][g % P] = SALTSHORE; };
  for (let g = 0; g < TOTAL; g++) {
    const c = coastCm[g];
    if (c < -R.seaM * 100 || c > R.inlandM * 100) continue;
    const near = (pos[g * 3] - v0[0]) ** 2 + (pos[g * 3 + 1] - v0[1]) ** 2 + (pos[g * 3 + 2] - v0[2]) ** 2;
    if (near < head * head) continue;
    strip[g] = Math.max(0, Math.min(1024, Math.floor((field[g] - cut) / 3)));
    // Hard by a village the shore stays as it is, so no tribe gets a nearer Dock than its village beach.
    if (strip[g] > 0) {
      let d = Infinity;
      for (const v of vs) d = Math.min(d, (pos[g * 3] - v[0]) ** 2 + (pos[g * 3 + 1] - v[1]) ** 2 + (pos[g * 3 + 2] - v[2]) ** 2);
      if (d < um(88) ** 2) strip[g] = Math.floor((strip[g] * smoothI(um(72), um(88), isqrt(d))) / 1024);
    }
    // The back edge of the sand wanders.
    const back = R.inlandM * 100 - 500 + Math.floor((gradNoise(pos[g * 3], pos[g * 3 + 1], pos[g * 3 + 2], um(18), salt + 7) * 600) / 32768);
    if (strip[g] > 120 && c < back) paint(g);
  }
  // Every village beach is Saltshore too.
  for (const b of beaches) for (const q of beachPoints(b, villages[b.village])) if (q.w > 400 && q.t > -2300 && q.t < R.seaM * 100) paint(q.g);
  return { beaches, strip, coastCm };
}

/** The points of a village beach: t = cm out to sea from its curved water's edge, y = cm along it, w = 0..1024 of it. */
function beachPoints(b: VillageBeach, v: CubePoint): { g: number; x: number; t: number; y: number; w: number }[] {
  const B = VILLAGE_BEACH;
  const { e1, e2, pts } = localPoints(v, Math.floor(b.bayCm / 100) + 25);
  const dx = Math.trunc(dot(e1, b.out[0], b.out[1], b.out[2]) / 16384), dy = Math.trunc(dot(e2, b.out[0], b.out[1], b.out[2]) / 16384);
  const out: { g: number; x: number; t: number; y: number; w: number }[] = [];
  for (const q of pts) {
    const x = Math.trunc((q.a * dx + q.b * dy) / 1024), y = Math.trunc((q.b * dx - q.a * dy) / 1024);
    if (x < B.rampM * 100 - 400 || x > b.bayCm) continue;
    // A bay: the sand curves out to sea at both ends. (A dug bay opens wider the further out it goes.)
    const t = x - B.shoreM * 100 - Math.floor((y * y) / 11000);
    const wide = Math.max(0, Math.floor((x - B.shoreM * 100) / 3));
    const w = 1024 - smoothI(B.halfM * 100 + wide, B.fadeM * 100 + wide, Math.abs(y));
    if (w > 0) out.push({ g: q.g, x, t, y, w });
  }
  return out;
}

/** Shapes the strip's beaches, dunes, shallows and coves, then the village beaches over everything. */
export function shapeShore(heights: Int32Array[], seed: number, shapes: ShoreShapes, villages: readonly CubePoint[]): void {
  const { pos } = gridGeometry();
  const rng = new Rng((seed ^ 0x64756e65) | 0);
  const saltD = rng.nextU32() | 0, saltG = rng.nextU32() | 0, saltC = rng.nextU32() | 0, saltR = rng.nextU32() | 0;
  const R = SHORE;
  const noise = (g: number, m: number, salt: number): number => gradNoise(pos[g * 3], pos[g * 3 + 1], pos[g * 3 + 2], um(m), salt);
  const { strip, coastCm } = shapes;
  // (No boat coves of the strip's own close to a village: every tribe's nearest one is its village beach's.)
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const near = um(R.noCoveM);
  if (strip)
    for (let g = 0; g < TOTAL; g++) {
      if (strip[g] <= 0) continue;
      const hs = heights[Math.floor(g / P)], k = g % P;
      const nat = hs[k], c = coastCm[g];
      const w = smoothI(0, 700, strip[g]);
      // The ends of a beach: a low shelf of rock, nearly flat, breaking off into the water.
      const shelf = Math.max(0, 1024 - Math.floor((Math.abs(strip[g] - 330) * 1024) / 260));
      let h: number;
      if (c >= 0) {
        h = line([[0, 0], [300, 28], [1000, 105], [1500, 150], [4000, 210]], c);
        const [d0, d1, d2] = R.duneM;
        const ridge = c < d1 * 100 ? smoothI(d0 * 100, d1 * 100, c) : 1024 - smoothI(d1 * 100, d2 * 100, c);
        // Crests of uneven height with gaps blown through them.
        const gap = smoothI(-5200, 1500, noise(g, R.duneCellM, saltG));
        const tall = R.duneCm[0] + Math.floor(((R.duneCm[1] - R.duneCm[0]) * smoothI(-9000, 9000, noise(g, 41, saltD))) / 1024);
        h += Math.floor((Math.floor((tall * ridge) / 1024) * gap) / 1024);
        const ledge = 55 + Math.floor((noise(g, 7, saltR) * 30) / 20000);
        if (c < 1100) h = mixI(h, Math.max(h, ledge), shelf);
        // Behind the dunes the terrain carries on.
        h = mixI(h, nat, smoothI(2300, R.inlandM * 100, c));
      } else {
        const n = noise(g, R.coveCellM, saltC);
        const close = vs.some((v) => (v[0] - pos[g * 3]) ** 2 + (v[1] - pos[g * 3 + 1]) ** 2 + (v[2] - pos[g * 3 + 2]) ** 2 < near * near);
        const cove = close ? 0 : 1024 - smoothI(R.cove[0], R.cove[1], n < 0 ? -n : n);
        h = mixI(line(SHALLOW_BED, -c), line(COVE_BED, -c), cove);
        // Far enough out the sea floor is its own again (never shallower than it was).
        const own = c < -2200 ? Math.min(nat, h) : h;
        h = mixI(h, own, smoothI(2200, 3000, -c));
        h = mixI(h, Math.min(h, nat), smoothI(2200, 3400, -c));
      }
      hs[k] = mixI(nat, h, w);
    }
  const B = VILLAGE_BEACH;
  for (const b of shapes.beaches) {
    const v = villages[b.village];
    const floor = heights[v.face][pointIndex(v.i, v.j)];
    for (const q of beachPoints(b, v)) {
      const hs = heights[Math.floor(q.g / P)], k = q.g % P;
      const nat = hs[k];
      let h: number;
      if (q.t <= 0) {
        // Up from the water: flat sand, then an even ramp to the village floor.
        const sand = line([[0, 0], [300, 32], [B.sandM * 100, 130]], -q.t);
        const foot = (B.shoreM - B.sandM) * 100 + Math.floor((q.y * q.y) / 11000);
        h = q.x >= foot ? sand : 130 + Math.floor(((floor - 130) * (foot - q.x)) / (foot - B.rampM * 100));
        if (q.x < B.rampM * 100) h = nat;
      } else {
        const cove = 1024 - smoothI(B.coveM * 100, B.coveOutM * 100, Math.abs(q.y));
        h = mixI(line(SHALLOW_BED, q.t), line(COVE_BED, q.t), cove);
        h = mixI(h, Math.min(h, nat), smoothI(1800, 2800, q.t));
      }
      hs[k] = mixI(nat, h, q.w);
      // (The coast runs along the new water's edge now.)
      coastCm[q.g] = mixI(Math.max(-6000, Math.min(6000, coastCm[q.g])), -q.t, q.w);
    }
  }
}

/** Village beaches as landmarks to keep clear of (grid circles), for everything carved after them. */
export function beachMarks(shapes: ShoreShapes | null): { face: number; ci: number; cj: number; r: number }[] {
  return shapes ? shapes.beaches.map((b) => ({ face: b.face, ci: b.ci, cj: b.cj, r: 14 })) : [];
}

/** True in a village beach's boat cove and on the sand right behind it: no trees or boulders there (Docks go there). */
export function beachClear(shapes: ShoreShapes | null, f: number, i: number, j: number): boolean {
  if (!shapes) return false;
  return shapes.beaches.some((b) => b.face === f && (b.ci - i) ** 2 + (b.cj - j) ** 2 <= 36);
}

/** Per walking-graph point: 1 firm damp sand (quick), 2 loose dune sand (slow), 3 dry open beach; 0 elsewhere. */
export function shorePoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], heights: readonly Int32Array[], villages: readonly CubePoint[]): Uint8Array {
  const out = new Uint8Array(count);
  if (!kind.some((f) => f.includes(SALTSHORE))) return out;
  const { pos } = gridGeometry();
  const R = SHORE_RULES;
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clear = um(R.villageM);
  for (let p = 0; p < count; p++) {
    const f = face[p], k = idx[p], h = heights[f][k];
    if (kind[f][k] !== SALTSHORE || h <= 0) continue;
    const g = f * P + k;
    if (vs.some((v) => (v[0] - pos[g * 3]) ** 2 + (v[1] - pos[g * 3 + 1]) ** 2 + (v[2] - pos[g * 3 + 2]) ** 2 < clear * clear)) continue;
    out[p] = h <= R.firmCm ? 1 : h > R.looseCm ? 2 : 3;
  }
  return out;
}
