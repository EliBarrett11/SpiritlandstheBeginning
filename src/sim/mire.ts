import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { bigLandmarks, CLASSIC, landmarkCount, MIREFEN, type PlanetSettings } from './planetSettings';
import type { Hollow } from './hollow';
import type { LakeSet } from './lakes';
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
  /** Step 91: the Lily Lagoon (a round pool of giant lily pads that bear a person's weight), or null. */
  lagoon: { face: number; ci: number; cj: number; rCells: number } | null;
  /** Step 91: bubbling mud pots and the spots the ghost lights drift over (look only). */
  pots: { face: number; i: number; j: number }[];
  lights: { face: number; i: number; j: number }[];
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
  const shapes: MireShapes = { poolPoints: 0, mudPoints: 0, lagoon: null, pots: [], lights: [] };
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

/** Per walking-graph point: 1 in the fen's reeds and mist (for the twists above); step 91: 2 on the Lily Lagoon. */
export function mirePoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], heights: readonly Int32Array[], villages: readonly CubePoint[], shapes: MireShapes | null = null): Uint8Array {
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
  const lg = shapes?.lagoon;
  if (lg)
    for (let p = 0; p < count; p++) {
      const f = face[p], k = idx[p];
      if (f === lg.face && ((k % (N + 1)) - lg.ci) ** 2 + (Math.floor(k / (N + 1)) - lg.cj) ** 2 <= lg.rCells * lg.rCells) out[p] = 2;
    }
  return out;
}

/**
 * Step 91 (P13): the swamp's landmarks. On a planet with Mirefen the Drowned Hollow moves into the fen: a round pit of
 * black water, sheer-sided and far too deep to wade (anyone blasted or walked in drowns), ringed by a low peat bank.
 * The Lily Lagoon: a round, very shallow pool covered in giant lily pads strong enough to bear a person, so people
 * cross it at full speed without wading and nothing hides there (no reeds). Bog-oak stumps (src/sim/boulders.ts
 * KIND_BOGOAK) block the way like boulders; bubbling mud pots and ghost lights are for the look only.
 */
export const MIRE_MARKS = {
  /** The Drowned Hollow in the fen: radius (cells, about 3 m each), its depth (cm) and its peat bank's height (cm). */
  hollowCells: [4, 5] as const,
  hollowDepthCm: 650,
  bankCm: 45,
  /** The Lily Lagoon: radius (cells), its floor (cm, a hand under the water) and its bank (cm). */
  lagoonCells: 5,
  lagoonFloorCm: -12,
  lagoonBankCm: 25,
  /** Both clear of village sites (metres). */
  villageM: 60,
  /** Bog-oak stumps, mud pots and ghost-light spots on the 1v1 planet at the Normal setting; stump sizes (cm). */
  stumps: 16,
  stumpCm: [110, 170] as const,
  stumpTallCm: [90, 260] as const,
  pots: 8,
  lights: 8,
  /** Spacing between any two of the small ones (metres). */
  spacingM: 14,
};

/** Cheap integer hash, 0..1023. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x3c6ef372, 0x9e3779b1) ^ Math.imul(b ^ 0x5be0cd19, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

type Avoid = readonly { face: number; ci: number; cj: number; r: number }[];

/** Fen sites (Mirefen, every point within r of the centre low and not open sea or a hill lake), best first. */
function fenSites(heights: readonly Int32Array[], mw: readonly Uint16Array[], villages: readonly CubePoint[], water: LakeSet, avoid: Avoid, r: number, salt: number): { f: number; i: number; j: number }[] {
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(MIRE_MARKS.villageM + r * 3);
  const pad = r + 4;
  const out: { f: number; i: number; j: number; h: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 2)
      for (let i = pad; i <= N - pad; i += 2) {
        if (mw[f][pointIndex(i, j)] < 256) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r + 3) ** 2)) continue;
        let ok = true;
        for (let dj = -r; dj <= r && ok; dj++)
          for (let di = -r; di <= r; di++) {
            if (di * di + dj * dj > r * r) continue;
            const k = pointIndex(i + di, j + dj);
            const h = heights[f][k];
            if (mw[f][k] < 200 || h < -150 || h > 400 || water.level[f][k] > 0) { ok = false; break; }
          }
        if (ok) out.push({ f, i, j, h: hash(i, j, f ^ salt) });
      }
  out.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);
  return out;
}

/**
 * Step 91: the Drowned Hollow, moved into the fen (instead of src/sim/hollow.ts carveHollow on a planet with swamp;
 * only at the Normal and Many landmark settings). Its water is the fen's own (the sea's level), so no lake. Returns it,
 * or null where no site fits.
 */
export function carveFenHollow(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], water: LakeSet, avoid: Avoid, planet: PlanetSettings = CLASSIC): Hollow | null {
  const mw = mireWeights(map);
  if (!mw || !bigLandmarks(planet)) return null;
  const M = MIRE_MARKS;
  const rng = new Rng((seed ^ 0x686f6c66) | 0);
  const r = M.hollowCells[0] + rng.nextInt(M.hollowCells[1] - M.hollowCells[0] + 1);
  const salt = rng.nextInt(1 << 20);
  const site = fenSites(heights, mw, villages, water, avoid, r + 1, salt)[0];
  if (!site) return null;
  const hs = heights[site.f];
  for (let dj = -r - 2; dj <= r + 2; dj++)
    for (let di = -r - 2; di <= r + 2; di++) {
      const q = di * di + dj * dj;
      const d = isqrt(q * 65536);
      const ux = q ? Math.round((di * 4 * 256) / d) : 0, uy = q ? Math.round((dj * 4 * 256) / d) : 0;
      // A ragged edge (the radius wobbles by direction).
      const edge = (r << 8) + Math.trunc(((hash(ux, uy, salt) - 512) * 160) / 1024);
      const k = pointIndex(site.i + di, site.j + dj);
      if (d <= edge) {
        // Sheer sides straight down; a bowl-shaped bottom.
        const fr = Math.trunc(((edge - d) * 1024) / Math.max(1, edge));
        hs[k] = Math.min(hs[k], -170 - Math.trunc(((M.hollowDepthCm - 170) * fr) / 1024));
      } else if (d <= edge + 512) hs[k] = Math.max(hs[k], M.bankCm - Math.trunc(((d - edge) * 15) / 512)); // the peat bank
    }
  return { face: site.f, ci: site.i, cj: site.j, rCells: r, levelCm: 0 };
}

/** Step 91: the Lily Lagoon (big landmarks only), then the mud pots and ghost-light spots, into the swamp's shapes. */
export function placeMireLandmarks(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: MireShapes, water: LakeSet, avoid: Avoid, hollow: Hollow | null, planet: PlanetSettings = CLASSIC): void {
  const mw = mireWeights(map);
  if (!mw) return;
  const M = MIRE_MARKS;
  const rng = new Rng((seed ^ 0x6c696c79) | 0);
  const salt = rng.nextInt(1 << 20);
  const keep = [...avoid, ...(hollow ? [{ face: hollow.face, ci: hollow.ci, cj: hollow.cj, r: hollow.rCells + 4 }] : [])];
  if (bigLandmarks(planet)) {
    const r = M.lagoonCells;
    const site = fenSites(heights, mw, villages, water, keep, r + 1, salt)[0];
    if (site) {
      const hs = heights[site.f];
      for (let dj = -r - 2; dj <= r + 2; dj++)
        for (let di = -r - 2; di <= r + 2; di++) {
          const q = di * di + dj * dj;
          const k = pointIndex(site.i + di, site.j + dj);
          if (q <= r * r) hs[k] = M.lagoonFloorCm;
          else if (q <= (r + 1) * (r + 1)) hs[k] = Math.max(hs[k], M.lagoonBankCm);
        }
      shapes.lagoon = { face: site.f, ci: site.i, cj: site.j, rCells: r };
      keep.push({ face: site.f, ci: site.i, cj: site.j, r: r + 3 });
    }
  }
  // Mud pots on the mud just above the water, ghost lights over the open pools (and always over the hollow).
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clear = um(MIRE_RULES.villageM);
  const potC: { f: number; i: number; j: number; s: Vec3i; h: number }[] = [];
  const lightC: { f: number; i: number; j: number; s: Vec3i; h: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = 3; j <= N - 3; j++)
      for (let i = 3; i <= N - 3; i++) {
        const k = pointIndex(i, j), h = heights[f][k];
        if (mw[f][k] < 256 || water.level[f][k] > 0) continue;
        const pot = h >= 8 && h <= 45, pool = h <= -30 && h >= FEN.deepestCm - 10;
        if (!pot && !pool) continue;
        if (keep.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + 2) ** 2)) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < clear * clear)) continue;
        (pot ? potC : lightC).push({ f, i, j, s, h: hash(i * 3 + (pot ? 1 : 2), j, f ^ salt) });
      }
  const gap = um(M.spacingM);
  const pick = (c: typeof potC, want: number, out: { face: number; i: number; j: number }[]): void => {
    c.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);
    const took: Vec3i[] = [];
    for (const x of c) {
      if (out.length >= want) break;
      if (took.some((t) => d2(t, x.s) < gap * gap * 4)) continue;
      took.push(x.s);
      out.push({ face: x.f, i: x.i, j: x.j });
    }
  };
  pick(potC, landmarkCount(planet, M.pots), shapes.pots);
  if (hollow) shapes.lights.push({ face: hollow.face, i: hollow.ci, j: hollow.cj });
  pick(lightC, landmarkCount(planet, M.lights), shapes.lights);
}

/** Step 91: whether no tree may grow here (the Lily Lagoon and its bank). */
export function mireMarkClear(shapes: MireShapes | null, f: number, i: number, j: number): boolean {
  const lg = shapes?.lagoon;
  return !!lg && lg.face === f && (i - lg.ci) ** 2 + (j - lg.cj) ** 2 <= (lg.rCells + 2) ** 2;
}
