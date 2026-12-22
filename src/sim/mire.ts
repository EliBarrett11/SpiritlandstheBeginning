import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { MIREFEN } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';

/**
 * Terrain types, step 90 (wave 2, P12): the shape of the Mirefen (the swamp), carved into the heights where the terrain
 * map says Mirefen. Pure, integer-only and seeded (own random stream), so a planet without swamp is untouched.
 *  - The fen: low Mirefen ground sinks into a wide flat of black water just under the sea's level, wadeable all over
 *    (never deeper than FEN.deepestCm), broken by low mud islands and hummocks a little above it.
 *  - Higher ground (hills) keeps its shape, its foot easing down into the fen.
 */
export const FEN = {
  /** Ground lower than topCm sinks into the fen, all of it below fullCm. */
  topCm: 900,
  fullCm: 350,
  /** The fen's floor: pools down to deepestCm, mud islands up to islandCm (cm). */
  deepestCm: -55,
  islandCm: 70,
  /** Size of the islands' pattern (metres) and of the hummocks between them. */
  islandM: 26,
  hummockM: 6,
};

/**
 * Step 90: the swamp's twists. Reeds and mist cover the fen (Mirefen ground from coverMinCm to coverMaxCm): people there
 * are hidden from anyone further than hideM (until they strike, like jungle undergrowth), see sightPct as far, and on
 * the mud between the pools walk at walkPct (in the pools they wade, slower still, as anywhere). Wood: fewer trees
 * than the woods (treePct), and the drowned trees' rotten trunks give only drownedLogs.
 */
export const MIRE_RULES = {
  coverMinCm: -70,
  coverMaxCm: 90,
  hideM: 9,
  sightPct: 85,
  walkPct: 85,
  treePct: 70,
  /** The fen's cover starts this far from a village site (the village floor is trodden). */
  villageM: 48,
  /** Trees stand in the pools down to this depth (cm): willows and cypresses at the edges, drowned trees further in. */
  treeMinCm: -55,
  /** A drowned tree's rotten trunk gives this many logs (an ordinary tree 4). */
  drownedLogs: 2,
};

/** Village floors: no fen within this many metres of a village site, fading in over the next 25 m. */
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

/** What the swamp carved, for the game and the look. */
export interface MireShapes {
  /** Grid points sunk under the water's level (the fen's pools). */
  poolPoints: number;
  /** Grid points of the fen above the water (mud islands and hummocks). */
  mudPoints: number;
}

/** Per face, per point: Mirefen weight 0..256 (softened), or null when the planet has no swamp. */
export function mireWeights(map: TerrainMap): Uint16Array[] | null {
  return terrainWeights(map, MIREFEN);
}

/** The fen (before the lakes and rivers). Returns null on a planet with no swamp. */
export function shapeMire(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[]): MireShapes | null {
  const mw = mireWeights(map);
  if (!mw) return null;
  const rng = new Rng((seed ^ 0x6d697265) | 0);
  const saltI = rng.nextU32() | 0, saltH = rng.nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clearIn = um(VILLAGE_CLEAR_M), clearOut = um(VILLAGE_CLEAR_M + 25);
  const isle = um(FEN.islandM), hum = um(FEN.hummockM);
  const shapes: MireShapes = { poolPoints: 0, mudPoints: 0 };
  for (let f = 0; f < 6; f++) {
    const hs = heights[f], w = mw[f];
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = pointIndex(i, j);
        const h = hs[k];
        // (The sea stays the sea: only land sinks.)
        if (w[k] === 0 || h <= 0 || h >= FEN.topCm) continue;
        const s = spherifyInt(cubePos(f, i, j));
        let best = Infinity;
        for (const v of vpos) best = Math.min(best, d2(s, v));
        const fade = best >= clearOut * clearOut ? 1024 : smoothI(clearIn, clearOut, isqrt(best));
        if (fade === 0) continue;
        const low = 1024 - smoothI(FEN.fullCm, FEN.topCm, h);
        const wt = Math.floor((Math.floor((low * fade) / 1024) * w[k]) / 256);
        if (wt === 0) continue;
        // Islands (a broad pattern) and hummocks (a small one) between the pools' floor and the islands' tops.
        const a = smoothI(-6000, 9000, gradNoise(s[0], s[1], s[2], isle, saltI));
        const b = smoothI(-12000, 12000, gradNoise(s[0], s[1], s[2], hum, saltH));
        const n = Math.min(1024, Math.floor((a * 3 + b) / 4));
        const target = FEN.deepestCm + Math.floor(((FEN.islandCm - FEN.deepestCm) * n) / 1024);
        const nh = h + Math.floor(((target - h) * wt) / 1024);
        hs[k] = nh;
        if (wt > 900) {
          if (nh < 0) shapes.poolPoints++;
          else shapes.mudPoints++;
        }
      }
  }
  return shapes;
}

/** Per walking-graph point: 1 in the fen's reeds and mist (for the twists above). */
export function mirePoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], heights: readonly Int32Array[], villages: readonly CubePoint[]): Uint8Array {
  const out = new Uint8Array(count);
  if (!kind.some((f) => f.includes(MIREFEN))) return out;
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clear = um(MIRE_RULES.villageM);
  for (let p = 0; p < count; p++) {
    const f = face[p], k = idx[p];
    const h = heights[f][k];
    if (kind[f][k] !== MIREFEN || h < MIRE_RULES.coverMinCm || h > MIRE_RULES.coverMaxCm) continue;
    const pos = spherifyInt(cubePos(f, k % (N + 1), Math.floor(k / (N + 1))));
    if (vs.some((v) => d2(v, pos) < clear * clear)) continue;
    out[p] = 1;
  }
  return out;
}
