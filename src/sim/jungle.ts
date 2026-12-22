import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { GREENWILD } from './planetSettings';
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
  const shapes: JungleShapes = { towers: [], swampPoints: 0, swampFloorCm: 0 };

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
    // A round, slightly lumpy outline, a gently domed top, sheer sides and one cell of tumbled rock at the foot.
    for (let dj = -r - 2; dj <= r + 2; dj++)
      for (let di = -r - 2; di <= r + 2; di++) {
        const q = di * di + dj * dj;
        const d = isqrt(q * 65536); // cells x 256
        const ux = q ? Math.round((di * 4 * 256) / d) : 0, uy = q ? Math.round((dj * 4 * 256) / d) : 0;
        const edge = (r << 8) + Math.trunc(((hash(ux, uy, ms) - 512) * 160) / 1024);
        const k = pointIndex(c.i + di, c.j + dj);
        if (d <= edge) {
          const dome = Math.trunc((120 * (edge - d)) / Math.max(1, edge));
          hs[k] = Math.max(hs[k], top - 120 + dome - Math.trunc((hash(c.i + di, c.j + dj, ms) * 30) / 1024));
        } else if (d <= edge + 256) {
          const foot = Math.trunc(((top - hs[k]) * (256 - (d - edge))) / (256 * 5));
          hs[k] = Math.max(hs[k], hs[k] + foot);
        }
      }
    shapes.towers.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, topCm: top });
  }
}

/** Faces x points of jungle for tests (how much of the planet is Greenwild). */
export function junglePointCount(map: TerrainMap): number {
  let n = 0;
  for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k++) if (map.kind[f][k] === GREENWILD) n++;
  return n;
}
