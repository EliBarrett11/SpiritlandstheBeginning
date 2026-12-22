import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { bigLandmarks, CLASSIC, GREENWILD, landmarkCount, type PlanetSettings } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';
import type { LakeSet } from './lakes';

/**
 * Terrain types, step 82: the shape of the Greenwild (the jungle), carved into the heights where the terrain map says
 * Greenwild. Pure, integer-only and seeded (own random stream), so a planet without jungle is untouched.
 *  - Stone towers: a few steep round rock pillars, 10-20 m tall, standing out of the forest (their tops out of reach).
 *  - Swamp shallows: the jungle's low land near the sea sinks into a maze of shallow water (wadeable: never deeper than
 *    SWAMPS.deepestCm, well above the drowning depth) with muddy hummocks between the pools.
 */
export const TOWERS = {
  count: 5,
  /** Radius, cells (about 3 m each), and height above the highest ground under it, cm. */
  radiusCells: [2, 3] as const,
  riseCm: [1000, 2000] as const,
  /** Clear of village sites, metres. */
  villageM: 85,
};
export const SWAMPS = {
  /** Jungle land this low (cm above the sea) sinks into swamp, fading out up to topCm. */
  fullCm: 180,
  topCm: 420,
  /** Swamp patches: noise field size (metres) and the share of low land they cover (noise threshold). */
  fieldM: 45,
  /** The water's floor between hummocks and the hummocks' tops, cm (wading depth stays above -90 cm). */
  deepestCm: -60,
  hummockCm: 35,
};

/**
 * Step 83: the jungle's twists. Undergrowth covers jungle ground outside the village floors and the water: walking
 * through it is slower, people in it see less far, and an enemy in it is unseen from further than hideM (until it
 * attacks). Trees: about 1.5 times the woods' (densityPct) and Crowntrees hold crownLogs logs.
 */
export const JUNGLE_RULES = {
  walkPct: 85,
  sightPct: 80,
  hideM: 9,
  /** Undergrowth starts this far from a village site (the village floor is kept clear). */
  villageM: 48,
  /** Ground lower than this (cm) is swamp water or mud, not undergrowth. */
  minCm: 30,
  densityPct: 115,
  crownLogs: 8,
  /** Mangroves grow down into the swamp shallows to this depth, cm. */
  mangroveMinCm: -50,
};

/** Per walking-graph point: 1 when it is jungle undergrowth (for the twists above). */
export function junglePoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], heights: readonly Int32Array[], villages: readonly CubePoint[]): Uint8Array {
  const out = new Uint8Array(count);
  if (!kind.some((f) => f.includes(GREENWILD))) return out;
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clear = um(JUNGLE_RULES.villageM);
  for (let p = 0; p < count; p++) {
    const f = face[p], k = idx[p];
    if (kind[f][k] !== GREENWILD || heights[f][k] < JUNGLE_RULES.minCm) continue;
    const pos = spherifyInt(cubePos(f, k % (N + 1), Math.floor(k / (N + 1))));
    if (vs.some((v) => d2(v, pos) < clear * clear)) continue;
    out[p] = 1;
  }
  return out;
}

/** Village floors: no jungle shapes within this many metres of a village site, fading in over the next 25 m. */
const VILLAGE_CLEAR_M = 72;

const N = GRID_N;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** Smoothstep in integers: 0..1024 as x goes a..b. */
const smoothI = (a: number, b: number, x: number): number => {
  if (b === a) return x < a ? 0 : 1024;
  const t = Math.max(0, Math.min(1024, Math.floor(((x - a) * 1024) / (b - a))));
  return Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
};

/** Cheap integer hash, 0..1023. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x1b873593, 0x9e3779b1) ^ Math.imul(b ^ 0x7feb352d, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

/** What the jungle carved, for the game and the look. */
export interface JungleShapes {
  towers: { face: number; ci: number; cj: number; rCells: number; topCm: number }[];
  /** Grid points sunk into swamp water (below the sea's level), all faces, and the lowest swamp floor made, cm. */
  swampPoints: number;
  swampFloorCm: number;
  /** Step 87: the Green Spires (three rock spires close together, falls pouring between them; null if none fit). */
  spires: { face: number; ci: number; cj: number; parts: { ci: number; cj: number; rCells: number; topCm: number }[] } | null;
  /** Step 87: the Strangler Fig's middle (its hollow; null if none fit) and which slot of its root wall is open (the way
   * in; 0..figPieces-1, at 45-degree steps from +i toward +j). */
  fig: { face: number; ci: number; cj: number; door: number } | null;
  /** Step 87, small landmarks: mossy fallen trunks (from a point, cells steps of (di, dj)), root arches (feet one
   * step either side of the middle) and giant stinking flowers. */
  logs: { face: number; ci: number; cj: number; di: number; dj: number; cells: number }[];
  roots: { face: number; ci: number; cj: number; di: number; dj: number }[];
  flowers: { face: number; ci: number; cj: number }[];
}

/** Per face, per point: Greenwild weight 0..256 (softened), or null when the planet has no jungle. */
export function jungleWeights(map: TerrainMap): Uint16Array[] | null {
  return terrainWeights(map, GREENWILD);
}

/** Swamp shallows (before the lakes and rivers). Returns null on a planet with no jungle. */
export function shapeJungle(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[]): JungleShapes | null {
  const jw = jungleWeights(map);
  if (!jw) return null;
  const rng = new Rng((seed ^ 0x6a756e67) | 0);
  const salt = rng.nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clearIn = um(VILLAGE_CLEAR_M), clearOut = um(VILLAGE_CLEAR_M + 25);
  const villageFade = (s: Vec3i): number => {
    let best = Infinity;
    for (const v of vpos) best = Math.min(best, d2(s, v));
    return best >= clearOut * clearOut ? 1024 : smoothI(clearIn, clearOut, isqrt(best));
  };
  const shapes: JungleShapes = { towers: [], swampPoints: 0, swampFloorCm: 0, spires: null, fig: null, logs: [], roots: [], flowers: [] };

  // 1. Swamp shallows: low jungle land in patches sinks to just under the sea, pools between muddy hummocks.
  const field = um(SWAMPS.fieldM), lump = um(7);
  for (let f = 0; f < 6; f++) {
    const hs = heights[f], w = jw[f];
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = pointIndex(i, j);
        const h = hs[k];
        if (w[k] === 0 || h <= 0 || h >= SWAMPS.topCm) continue;
        const s = spherifyInt(cubePos(f, i, j));
        const fade = villageFade(s);
        if (fade === 0) continue;
        // Patchy: about half the low land (noise above a soft threshold).
        const patch = smoothI(-3000, 5000, gradNoise(s[0], s[1], s[2], field, salt));
        if (patch === 0) continue;
        const low = 1024 - smoothI(SWAMPS.fullCm, SWAMPS.topCm, h);
        let wt = Math.floor((patch * low) / 1024);
        wt = Math.floor((wt * w[k]) / 256);
        wt = Math.floor((wt * fade) / 1024);
        if (wt === 0) continue;
        // Pools and hummocks: small-scale noise between the floor and the hummock tops.
        const n = smoothI(-9000, 9000, gradNoise(s[0], s[1], s[2], lump, salt ^ 0x3c3c));
        const target = SWAMPS.deepestCm + Math.floor(((SWAMPS.hummockCm - SWAMPS.deepestCm) * n) / 1024);
        hs[k] = h + Math.floor(((target - h) * wt) / 1024);
        if (hs[k] < 0) {
          shapes.swampPoints++;
          shapes.swampFloorCm = Math.min(shapes.swampFloorCm, hs[k]);
        }
      }
  }

  return shapes;
}

/**
 * Stone towers (last of all, so no later carving cuts them): deep in the jungle, on dry land, clear of villages, every
 * lake and river, the other landmarks (avoid) and each other. Adds them to shapes.
 */
export function raiseTowers(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: JungleShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[]): void {
  const jw = jungleWeights(map);
  if (!jw) return;
  const rng = new Rng((seed ^ 0x746f7772) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const cands: { f: number; i: number; j: number }[] = [];
  const pad = TOWERS.radiusCells[1] + 3;
  const farV = um(TOWERS.villageM);
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 3)
      for (let i = pad; i <= N - pad; i += 3) {
        const k = pointIndex(i, j);
        if (jw[f][k] < 256 || heights[f][k] < 250) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < farV * farV)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + pad + 2) ** 2)) continue;
        cands.push({ f, i, j });
      }
  for (let tries = 0; tries < 400 && shapes.towers.length < TOWERS.count && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const r = TOWERS.radiusCells[0] + rng.nextInt(TOWERS.radiusCells[1] - TOWERS.radiusCells[0] + 1);
    const rise = TOWERS.riseCm[0] + rng.nextInt(TOWERS.riseCm[1] - TOWERS.riseCm[0] + 1);
    const ms = rng.nextInt(1 << 20);
    if (shapes.towers.some((m) => m.face === c.f && (m.ci - c.i) ** 2 + (m.cj - c.j) ** 2 < 14 * 14)) continue;
    const hs = heights[c.f];
    let lo = Infinity, hi = -Infinity;
    for (let dj = -r - 2; dj <= r + 2; dj++)
      for (let di = -r - 2; di <= r + 2; di++) {
        if (di * di + dj * dj > (r + 2) * (r + 2)) continue;
        const h = hs[pointIndex(c.i + di, c.j + dj)];
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (lo < 150 || hi - lo > 800) continue;
    // Dry footing: no lake or river water within two cells of the foot.
    let wet = false;
    for (let dj = -r - 4; dj <= r + 4 && !wet; dj++)
      for (let di = -r - 4; di <= r + 4; di++)
        if (water.level[c.f][pointIndex(c.i + di, c.j + dj)] > 0) { wet = true; break; }
    if (wet) continue;
    const top = hi + rise;
    raisePillar(hs, c.i, c.j, r, top, ms);
    shapes.towers.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, topCm: top });
  }
}

/** A round, slightly lumpy rock pillar: a gently domed top at top (cm), sheer sides, one cell of tumbled rock at its foot. */
function raisePillar(hs: Int32Array, ci: number, cj: number, r: number, top: number, ms: number): void {
  for (let dj = -r - 2; dj <= r + 2; dj++)
    for (let di = -r - 2; di <= r + 2; di++) {
      const q = di * di + dj * dj;
      const d = isqrt(q * 65536); // cells x 256
      const ux = q ? Math.round((di * 4 * 256) / d) : 0, uy = q ? Math.round((dj * 4 * 256) / d) : 0;
      const edge = (r << 8) + Math.trunc(((hash(ux, uy, ms) - 512) * 160) / 1024);
      const k = pointIndex(ci + di, cj + dj);
      if (d <= edge) {
        const dome = Math.trunc((120 * (edge - d)) / Math.max(1, edge));
        hs[k] = Math.max(hs[k], top - 120 + dome - Math.trunc((hash(ci + di, cj + dj, ms) * 30) / 1024));
      } else if (d <= edge + 256) {
        const foot = Math.trunc(((top - hs[k]) * (256 - (d - edge))) / (256 * 5));
        hs[k] = Math.max(hs[k], hs[k] + foot);
      }
    }
}

/**
 * Step 87 (terrain types P9): the jungle's own landmarks. Large: the Green Spires, three tall rock spires close
 * together with falls pouring off them into the gap between (whose spray hides people, like a waterfall's), and the
 * Strangler Fig, a giant hollow fig on a small clearing that people walk into through a gap in its roots and hide in.
 * Small: mossy fallen trunks (too rotten for wood; a wall), root arches (walked under) and giant stinking flowers.
 */
export const JUNGLE_MARKS = {
  /** The Green Spires: their offsets from the middle (cells), radius (cells) and rise above the highest ground (cm). */
  spireAt: [[5, 0], [-3, 4], [-3, -4]] as readonly (readonly [number, number])[],
  spireCells: 2,
  spireRiseCm: [1700, 2300] as readonly [number, number],
  spireVillageM: 95,
  /** The fall's spray hides people within this many cells of the middle. */
  sprayCells: 1,
  /** The Strangler Fig: far from villages (m), its clearing (cells, no trees), and its wall of roots: pieces round a
   * circle this wide (cm, radius), each this thick (cm; it blocks 42% of it), one slot left open as the way in. */
  figVillageM: 90,
  figClearCells: 3,
  figWallCm: 450,
  figPieces: 8,
  figPieceCm: 420,
  /** Small ones: how many, how far from villages (m), mossy trunk length (cells). */
  logs: 4,
  logCells: 5,
  roots: 3,
  flowers: 8,
  smallVillageM: 55,
} as const;

/** Places the jungle's landmarks (after the towers: own stream, clear of the towers, lakes, rivers and avoid). */
export function placeJungleLandmarks(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: JungleShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[], planet: PlanetSettings = CLASSIC): void {
  const jw = jungleWeights(map);
  if (!jw) return;
  const J = JUNGLE_MARKS;
  const rng = new Rng((seed ^ 0x6669676b) | 0);
  const salt = rng.nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const taken: { face: number; ci: number; cj: number; r: number }[] = [...avoid, ...shapes.towers.map((t) => ({ face: t.face, ci: t.ci, cj: t.cj, r: t.rCells + 3 }))];
  const farFrom = (f: number, i: number, j: number, m: number): boolean => {
    const s = spherifyInt(cubePos(f, i, j));
    const u = um(m);
    return !vpos.some((v) => d2(s, v) < u * u);
  };
  const free = (f: number, i: number, j: number, r: number): boolean => !taken.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r) ** 2);
  // Ground check: every point within r cells is deep jungle, dry (no lake/river water within r + 1), at least minCm
  // high, and spans no more than rough cm.
  const ground = (f: number, i: number, j: number, r: number, minCm: number, rough: number): { lo: number; hi: number } | null => {
    if (i - r - 1 < 1 || j - r - 1 < 1 || i + r + 1 > N - 1 || j + r + 1 > N - 1) return null;
    const hs = heights[f];
    let lo = Infinity, hi = -Infinity;
    for (let b = j - r - 1; b <= j + r + 1; b++)
      for (let a = i - r - 1; a <= i + r + 1; a++) {
        const k = pointIndex(a, b);
        if (water.level[f][k] > 0) return null;
        if ((a - i) ** 2 + (b - j) ** 2 > r * r) continue;
        if (jw[f][k] < 256 || hs[k] < minCm) return null;
        lo = Math.min(lo, hs[k]);
        hi = Math.max(hi, hs[k]);
      }
    return hi - lo <= rough ? { lo, hi } : null;
  };
  // Candidates: deep jungle points, tried in a seeded order.
  const cand: { f: number; i: number; j: number; h: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = 3; j <= N - 3; j++)
      for (let i = 3; i <= N - 3; i++) if (jw[f][pointIndex(i, j)] === 256 && heights[f][pointIndex(i, j)] >= 150) cand.push({ f, i, j, h: hash(i, j, f ^ salt) * 1024 + hash(j, f, i ^ salt) });
  cand.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);

  // (The Landmarks setting: the large ones at Normal and Many; the small ones scaled like every other landmark.)
  const big = bigLandmarks(planet);
  // 1. The Green Spires.
  const span = J.spireAt.reduce((m, [a, b]) => Math.max(m, Math.abs(a), Math.abs(b)), 0) + J.spireCells + 2;
  for (const c of big ? cand : []) {
    if (!farFrom(c.f, c.i, c.j, J.spireVillageM) || !free(c.f, c.i, c.j, span + 2)) continue;
    const g = ground(c.f, c.i, c.j, span, 200, 900);
    if (!g) continue;
    const ms = rng.nextInt(1 << 20);
    const parts = J.spireAt.map(([a, b], n) => {
      const top = g.hi + J.spireRiseCm[0] + ((hash(c.i + n, c.j, ms) * (J.spireRiseCm[1] - J.spireRiseCm[0])) >> 10);
      return { ci: c.i + a, cj: c.j + b, rCells: J.spireCells, topCm: top };
    });
    for (const p of parts) raisePillar(heights[c.f], p.ci, p.cj, p.rCells, p.topCm, ms ^ p.ci);
    shapes.spires = { face: c.f, ci: c.i, cj: c.j, parts };
    taken.push({ face: c.f, ci: c.i, cj: c.j, r: span + 4 });
    break;
  }
  // 2. The Strangler Fig.
  for (const c of big ? cand : []) {
    if (!farFrom(c.f, c.i, c.j, J.figVillageM) || !free(c.f, c.i, c.j, J.figClearCells + 6)) continue;
    if (!ground(c.f, c.i, c.j, J.figClearCells, 200, 160)) continue;
    shapes.fig = { face: c.f, ci: c.i, cj: c.j, door: hash(c.i, c.j, c.f ^ salt) % J.figPieces };
    taken.push({ face: c.f, ci: c.i, cj: c.j, r: J.figClearCells + 6 });
    break;
  }
  // 3. Mossy trunks along a grid line, root arches across one, flowers anywhere: each on gentle dry ground.
  const AX: readonly (readonly [number, number])[] = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (const c of cand) {
    if (shapes.logs.length >= landmarkCount(planet, J.logs)) break;
    if (!farFrom(c.f, c.i, c.j, J.smallVillageM) || !free(c.f, c.i, c.j, 6)) continue;
    const [di, dj] = AX[c.h & 3];
    const L = J.logCells;
    const ei = c.i + di * L, ej = c.j + dj * L;
    if (ei < 3 || ej < 3 || ei > N - 3 || ej > N - 3) continue;
    let ok = true;
    for (let t = 0; t <= L && ok; t++) if (!ground(c.f, c.i + di * t, c.j + dj * t, 1, 100, 160)) ok = false;
    if (!ok) continue;
    shapes.logs.push({ face: c.f, ci: c.i, cj: c.j, di, dj, cells: L });
    taken.push({ face: c.f, ci: c.i + ((di * L) >> 1), cj: c.j + ((dj * L) >> 1), r: 10 });
  }
  for (const c of cand) {
    if (shapes.roots.length >= landmarkCount(planet, J.roots)) break;
    if (!farFrom(c.f, c.i, c.j, J.smallVillageM) || !free(c.f, c.i, c.j, 6)) continue;
    const [di, dj] = AX[(c.h >> 2) & 3];
    if (!ground(c.f, c.i, c.j, 2, 100, 150)) continue;
    shapes.roots.push({ face: c.f, ci: c.i, cj: c.j, di, dj });
    taken.push({ face: c.f, ci: c.i, cj: c.j, r: 10 });
  }
  for (const c of cand) {
    if (shapes.flowers.length >= landmarkCount(planet, J.flowers)) break;
    if (!farFrom(c.f, c.i, c.j, J.smallVillageM) || !free(c.f, c.i, c.j, 4)) continue;
    if (!ground(c.f, c.i, c.j, 1, 60, 120)) continue;
    shapes.flowers.push({ face: c.f, ci: c.i, cj: c.j });
    taken.push({ face: c.f, ci: c.i, cj: c.j, r: 8 });
  }
}

/** Step 87: whether a tree may not grow at this point: the fig's clearing, on or beside a mossy trunk or a root arch,
 * on a flower, or on the Green Spires' ground. */
export function jungleMarkClear(shapes: JungleShapes | null, f: number, i: number, j: number): boolean {
  if (!shapes) return false;
  const J = JUNGLE_MARKS;
  const fg = shapes.fig;
  if (fg && fg.face === f && (fg.ci - i) ** 2 + (fg.cj - j) ** 2 <= J.figClearCells * J.figClearCells) return true;
  const sp = shapes.spires;
  if (sp && sp.face === f && (sp.ci - i) ** 2 + (sp.cj - j) ** 2 <= 64) return true;
  for (const l of shapes.logs) {
    if (l.face !== f) continue;
    for (let t = 0; t <= l.cells; t++) if (Math.abs(l.ci + l.di * t - i) <= 1 && Math.abs(l.cj + l.dj * t - j) <= 1) return true;
  }
  for (const r of shapes.roots) if (r.face === f && Math.abs(r.ci - i) <= 2 && Math.abs(r.cj - j) <= 2) return true;
  for (const fl of shapes.flowers) if (fl.face === f && Math.abs(fl.ci - i) <= 1 && Math.abs(fl.cj - j) <= 1) return true;
  return false;
}

/** Step 87: grid points (face, point index) in the Green Spires' spray (cover, like a waterfall's) and the Strangler
 * Fig's hollow (cover too). */
export function jungleCover(shapes: JungleShapes | null): { face: number; k: number }[] {
  const out: { face: number; k: number }[] = [];
  if (!shapes) return out;
  const sp = shapes.spires;
  const R = JUNGLE_MARKS.sprayCells;
  if (sp) for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) out.push({ face: sp.face, k: pointIndex(sp.ci + a, sp.cj + b) });
  if (shapes.fig) out.push({ face: shapes.fig.face, k: pointIndex(shapes.fig.ci, shapes.fig.cj) });
  return out;
}

/** Faces x points of jungle for tests (how much of the planet is Greenwild). */
export function junglePointCount(map: TerrainMap): number {
  let n = 0;
  for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k++) if (map.kind[f][k] === GREENWILD) n++;
  return n;
}
