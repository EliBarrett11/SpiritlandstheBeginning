import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { GOLDGRASS } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';
import type { Lake, LakeSet } from './lakes';

/**
 * Terrain types, step 84: the shape of the Goldgrass (the savanna), carved into the heights where the terrain map says
 * Goldgrass. Pure, integer-only and seeded (own random streams), so a planet without savanna is untouched.
 *  - Open plains: the hills are lowered toward wide rolling grassland (PLAINS), with long gentle swells.
 *  - Granite outcrops: a few low domes of piled, rounded granite (4-9 m), standing alone in the grass.
 *  - Waterholes: a few small shallow pools of muddy water in a wide trampled hollow (a lake held at a fixed level).
 */
export const PLAINS = {
  /** Ground above this (cm) is lowered toward it: keepPct of the rise above it is kept. */
  baseCm: 200,
  keepPct: 60,
  /** Long low swells: size (metres) and height (cm, either way). */
  swellM: 60,
  swellCm: 110,
};
export const OUTCROPS = {
  count: 6,
  /** Radius, cells (about 3 m each), and height of the dome above the ground under it, cm. */
  radiusCells: [2, 4] as const,
  riseCm: [400, 900] as const,
  /** Clear of village sites, metres. */
  villageM: 75,
};
export const WATERHOLES = {
  count: 4,
  /** Pool radius, cells; the water sits this far below the lowest rim point, cm; depth at the middle, cm. */
  radiusCells: 3,
  dropCm: 40,
  depthCm: 130,
  /** The trampled hollow around the water, cells past the pool's edge. */
  rimCells: 4,
  /** Clear of village sites, metres. */
  villageM: 60,
};

/**
 * Step 85: the savanna's twists. Walking over the open grass is quicker (walkPct), and there is about half the woods'
 * wood: trees stand alone or in small groups (treePct of the woods' forest density, plus the open-ground scatter). The
 * huge Bottle tree holds bottleLogs logs, a Parasol tree parasolLogs.
 */
export const SAVANNA_RULES = {
  walkPct: 110,
  treePct: 22,
  bottleLogs: 8,
  /** A Parasol tree is big too: more logs than the woods' trees (so fewer trees stand for the same wood). */
  parasolLogs: 6,
  /** Open savanna starts this far from a village site (the village floor walks like any other). */
  villageM: 48,
};

/** Per walking-graph point: 1 when it is open Goldgrass (for the walking twist). */
export function savannaPoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], heights: readonly Int32Array[], villages: readonly CubePoint[]): Uint8Array {
  const out = new Uint8Array(count);
  if (!kind.some((f) => f.includes(GOLDGRASS))) return out;
  const vs = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clear = um(SAVANNA_RULES.villageM);
  for (let p = 0; p < count; p++) {
    const f = face[p], k = idx[p];
    if (kind[f][k] !== GOLDGRASS || heights[f][k] <= 0) continue;
    const pos = spherifyInt(cubePos(f, k % (N + 1), Math.floor(k / (N + 1))));
    if (vs.some((v) => d2(v, pos) < clear * clear)) continue;
    out[p] = 1;
  }
  return out;
}

/** Village floors: no plains swells within this many metres of a village site, fading in over the next 25 m. */
const VILLAGE_CLEAR_M = 70;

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

/** What the savanna carved, for the game and the look. */
export interface SavannaShapes {
  outcrops: { face: number; ci: number; cj: number; rCells: number; topCm: number }[];
  waterholes: { face: number; ci: number; cj: number; rCells: number; levelCm: number }[];
  /** Grid points lowered toward the plains. */
  plainsPoints: number;
}

/** Per face, per point: Goldgrass weight 0..256 (softened), or null when the planet has no savanna. */
export function savannaWeights(map: TerrainMap): Uint16Array[] | null {
  return terrainWeights(map, GOLDGRASS);
}

/** Open plains (before the lakes and rivers). Returns null on a planet with no savanna. */
export function shapeSavanna(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[]): SavannaShapes | null {
  const sw = savannaWeights(map);
  if (!sw) return null;
  const rng = new Rng((seed ^ 0x73617661) | 0);
  const salt = rng.nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clearIn = um(VILLAGE_CLEAR_M), clearOut = um(VILLAGE_CLEAR_M + 25);
  const shapes: SavannaShapes = { outcrops: [], waterholes: [], plainsPoints: 0 };
  const field = um(PLAINS.swellM);
  for (let f = 0; f < 6; f++) {
    const hs = heights[f], w = sw[f];
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = pointIndex(i, j);
        const h = hs[k];
        if (w[k] === 0 || h <= 0) continue;
        // Hills lowered toward the plain (the coast and low land as they are).
        let target = h > PLAINS.baseCm ? PLAINS.baseCm + Math.trunc(((h - PLAINS.baseCm) * PLAINS.keepPct) / 100) : h;
        // Long gentle swells, faded out near the shore and the village floors.
        const s = spherifyInt(cubePos(f, i, j));
        let best = Infinity;
        for (const v of vpos) best = Math.min(best, d2(s, v));
        const fade = best >= clearOut * clearOut ? 1024 : smoothI(clearIn, clearOut, isqrt(best));
        const shore = smoothI(40, 260, h);
        const n = gradNoise(s[0], s[1], s[2], field, salt); // about -32768..32767
        target += Math.trunc((((n * PLAINS.swellCm) >> 15) * Math.floor((fade * shore) / 1024)) / 1024);
        if (target < 30) target = Math.min(h, 30);
        const nh = h + Math.trunc(((target - h) * w[k]) / 256);
        if (nh !== h) shapes.plainsPoints++;
        hs[k] = nh;
      }
  }
  return shapes;
}

/**
 * Waterholes (after the lakes and rivers, clear of them): fixed-level shallow pools on flat Goldgrass ground, in a wide
 * trampled hollow. Returns the lakes to add to the lake set.
 */
export function carveWaterholes(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: SavannaShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[]): Lake[] {
  const sw = savannaWeights(map);
  if (!sw) return [];
  const W = WATERHOLES;
  const rng = new Rng((seed ^ 0x686f6c65) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(W.villageM);
  const r = W.radiusCells, rim = W.rimCells;
  const pad = r + rim + 3;
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 2)
      for (let i = pad; i <= N - pad; i += 2) {
        const k = pointIndex(i, j);
        if (sw[f][k] < 256 || heights[f][k] < W.depthCm + 120) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r + rim + 2) ** 2)) continue;
        cands.push({ f, i, j });
      }
  const lakes: Lake[] = [];
  for (let tries = 0; tries < 300 && lakes.length < W.count && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    if (shapes.waterholes.some((o) => o.face === c.f && (o.ci - c.i) ** 2 + (o.cj - c.j) ** 2 < 26 * 26)) continue;
    const hs = heights[c.f];
    const lv = water.level[c.f];
    let wet = false, lo = Infinity, hi = -Infinity;
    for (let dj = -r - rim; dj <= r + rim; dj++)
      for (let di = -r - rim; di <= r + rim; di++) {
        const k = pointIndex(c.i + di, c.j + dj);
        if (lv[k] > 0) wet = true;
        const q = di * di + dj * dj;
        if (q > r * r && q <= (r + 2) * (r + 2)) { lo = Math.min(lo, hs[k]); hi = Math.max(hi, hs[k]); }
      }
    if (wet || hi - lo > 200) continue;
    const level = lo - W.dropCm;
    // A wide, gentle trampled hollow down to the water; the bed dips to the full depth in the middle.
    for (let dj = -r - rim; dj <= r + rim; dj++)
      for (let di = -r - rim; di <= r + rim; di++) {
        const q = di * di + dj * dj;
        const d = isqrt(q * 65536); // cells x 256
        const k = pointIndex(c.i + di, c.j + dj);
        if (d <= r << 8) {
          const fr = 1024 - Math.floor((d * 1024) / (r << 8));
          hs[k] = Math.min(hs[k], level - 25 - Math.floor(((W.depthCm - 25) * fr) / 1024));
        } else if (d <= (r + rim) << 8) {
          const t = Math.floor(((d - (r << 8)) * 1024) / (rim << 8)); // 0 at the water's edge, 1024 at the hollow's rim
          const e = Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
          hs[k] = Math.min(hs[k], level + 8 + Math.floor(((Math.max(lo, hs[k]) - level - 8) * e) / 1024));
        }
      }
    lakes.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, regionCells: r + 1, level, target: level, points: [], clearCells: 4, fixed: true });
    shapes.waterholes.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, levelCm: level });
  }
  return lakes;
}

/**
 * Granite outcrops (last of all, so no later carving cuts them): low domes of rounded granite boulders standing alone
 * in the grass, on dry land, clear of villages, every lake, river and waterhole, the other landmarks and each other.
 */
export function raiseOutcrops(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: SavannaShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[]): void {
  const sw = savannaWeights(map);
  if (!sw) return;
  const O = OUTCROPS;
  const rng = new Rng((seed ^ 0x6b6f706a) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const pad = O.radiusCells[1] + 3;
  const farV = um(O.villageM);
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 3)
      for (let i = pad; i <= N - pad; i += 3) {
        const k = pointIndex(i, j);
        if (sw[f][k] < 256 || heights[f][k] < 120) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < farV * farV)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + pad + 2) ** 2)) continue;
        if (shapes.waterholes.some((o) => o.face === f && (o.ci - i) ** 2 + (o.cj - j) ** 2 < (o.rCells + WATERHOLES.rimCells + pad) ** 2)) continue;
        cands.push({ f, i, j });
      }
  for (let tries = 0; tries < 400 && shapes.outcrops.length < O.count && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const r = O.radiusCells[0] + rng.nextInt(O.radiusCells[1] - O.radiusCells[0] + 1);
    const rise = O.riseCm[0] + rng.nextInt(O.riseCm[1] - O.riseCm[0] + 1);
    const ms = rng.nextInt(1 << 20);
    if (shapes.outcrops.some((m) => m.face === c.f && (m.ci - c.i) ** 2 + (m.cj - c.j) ** 2 < 16 * 16)) continue;
    const hs = heights[c.f];
    let lo = Infinity, hi = -Infinity, wet = false;
    for (let dj = -r - 4; dj <= r + 4; dj++)
      for (let di = -r - 4; di <= r + 4; di++) {
        const k = pointIndex(c.i + di, c.j + dj);
        if (water.level[c.f][k] > 0) wet = true;
        if (di * di + dj * dj > (r + 2) * (r + 2)) continue;
        lo = Math.min(lo, hs[k]);
        hi = Math.max(hi, hs[k]);
      }
    if (wet || lo < 100 || hi - lo > 300) continue;
    const top = hi + rise;
    // A lumpy dome of piled boulders: steep rounded sides, a knobbly crown, a skirt of fallen blocks at the foot.
    for (let dj = -r - 2; dj <= r + 2; dj++)
      for (let di = -r - 2; di <= r + 2; di++) {
        const q = di * di + dj * dj;
        const d = isqrt(q * 65536); // cells x 256
        const ux = q ? Math.round((di * 3 * 256) / d) : 0, uy = q ? Math.round((dj * 3 * 256) / d) : 0;
        const edge = (r << 8) + Math.trunc(((hash(ux, uy, ms) - 512) * 200) / 1024);
        const k = pointIndex(c.i + di, c.j + dj);
        if (d <= edge) {
          // Dome: full height in the middle, falling off as a rounded shoulder (1 - x^2, then steeper).
          const x = Math.floor((d * 1024) / Math.max(1, edge));
          const dome = 1024 - Math.floor((x * x) / 1024);
          const boulder = Math.trunc(((hash(c.i + di, c.j + dj, ms) - 512) * 90) / 1024);
          hs[k] = Math.max(hs[k], lo + Math.floor(((top - lo) * (dome * 3 + 1024)) / 4096) + boulder);
        } else if (d <= edge + 512) {
          const skirt = Math.trunc((((top - lo) / 5) * (512 - (d - edge))) / 512) + Math.trunc(((hash(di, dj, ms) - 400) * 60) / 1024);
          hs[k] = Math.max(hs[k], lo + Math.max(0, skirt));
        }
      }
    shapes.outcrops.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, topCm: top });
  }
}

/** Faces x points of savanna for tests (how much of the planet is Goldgrass). */
export function savannaPointCount(map: TerrainMap): number {
  let n = 0;
  for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k++) if (map.kind[f][k] === GOLDGRASS) n++;
  return n;
}
