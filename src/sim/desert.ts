import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { gradNoise } from './noise';
import { Rng } from './rng';
import { SUNSCAR } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import type { Lake, LakeSet } from './lakes';

/**
 * Terrain types, step 79: the shape of Sunscar (the red desert), carved into the heights where the terrain map says
 * Sunscar. Pure, integer-only and seeded (own random stream), so a planet without desert is untouched.
 *  - Dunes: fields of wind-built ridges, up to DUNES.ampCm high, fading out at the desert's edge, near the shore and
 *    near every village site (so village floors stay flat).
 *  - Mesas: a few flat-topped sandstone tables with sheer sides (their tops are out of reach).
 *  - Dry stream beds: shallow winding gullies that end before the sea.
 *  - Oases: one or two small pools of fresh water in a shallow hollow (a lake held at a fixed level).
 */
export const DUNES = {
  /** Highest dune crest above the trough, cm. */
  ampCm: 230,
  /** Size of a dune ridge (metres between crests, about) and of a dune field. */
  ridgeM: 15,
  fieldM: 70,
  /** Dunes fade in from the shore over this many cm of height. */
  shoreCm: [60, 450] as const,
};
export const MESAS = {
  count: 4,
  /** Radius, cells (about 3 m), and height above the highest ground under it, cm. */
  radiusCells: [3, 5] as const,
  riseCm: [700, 1100] as const,
  /** Clear of village sites, metres. */
  villageM: 85,
};
export const WADIS = {
  count: 4,
  /** Length in cells; depth at the middle of the bed, cm; half-width, cells. */
  lengthCells: [18, 34] as const,
  depthCm: 90,
  halfCells: 2,
};
export const OASES = {
  count: 2,
  /** Pool radius, cells; the water sits this far below the lowest rim point, cm; depth at the middle, cm. */
  radiusCells: 3,
  dropCm: 50,
  depthCm: 170,
  /** Clear of village sites, metres. */
  villageM: 60,
};
/**
 * Step 81: the desert's rules twists. Walking on Sunscar is slower (dune sand), people standing on it see further, and
 * Kin working near an oasis work faster. Starting terrain is the same for every tribe, so none of this favours one.
 */
export const DESERT_RULES = {
  walkPct: 85,
  sightPct: 120,
  oasisWorkPct: 110,
  /** "Near an oasis": within this many grid cells (about 3 m each) of its middle. */
  oasisCells: 9,
};

/**
 * Per graph point: 0 not desert, 1 Sunscar, 2 Sunscar near an oasis (for the twists). face/idx: each point's face and
 * index on it; kind: the terrain map.
 */
export function desertPoints(count: number, face: Uint8Array, idx: Int32Array, kind: readonly Uint8Array[], shapes: DesertShapes | null): Uint8Array {
  const out = new Uint8Array(count);
  if (!kind.some((f) => f.includes(SUNSCAR))) return out;
  const R = DESERT_RULES.oasisCells;
  for (let p = 0; p < count; p++) {
    const f = face[p], k = idx[p];
    if (kind[f][k] !== SUNSCAR) continue;
    out[p] = 1;
    const i = k % S, j = (k / S) | 0;
    if (shapes?.oases.some((o) => o.face === f && (o.ci - i) ** 2 + (o.cj - j) ** 2 <= R * R)) out[p] = 2;
  }
  return out;
}

/** Village floors: no desert shapes within this many metres of a village site, fading in over the next 25 m. */
const VILLAGE_CLEAR_M = 72;

const N = GRID_N;
const S = N + 1;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** Smoothstep in integers: 0..1024 as x goes a..b. */
const smoothI = (a: number, b: number, x: number): number => {
  if (b === a) return x < a ? 0 : 1024;
  const t = Math.max(0, Math.min(1024, Math.floor(((x - a) * 1024) / (b - a))));
  return Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
};

/** What the desert carved, for the game and the look. */
export interface DesertShapes {
  mesas: { face: number; ci: number; cj: number; rCells: number; topCm: number }[];
  wadis: { face: number; points: number[] }[];
  oases: { face: number; ci: number; cj: number; rCells: number; levelCm: number }[];
}

/** Per face, per point: Sunscar weight 0..256 (the map softened over a few cells), or null when there is no desert. */
export function desertWeights(map: TerrainMap): Uint16Array[] | null {
  return terrainWeights(map, SUNSCAR);
}

/** Per face, per point: one terrain's weight 0..256 (softened over a few cells), or null when the planet has none. */
export function terrainWeights(map: TerrainMap, kind: number): Uint16Array[] | null {
  if (!map.kind.some((f) => f.includes(kind))) return null;
  const out: Uint16Array[] = [];
  const R = 2;
  for (let f = 0; f < 6; f++) {
    let a = new Uint16Array(FACE_POINTS);
    for (let k = 0; k < FACE_POINTS; k++) a[k] = map.kind[f][k] === kind ? 256 : 0;
    for (let pass = 0; pass < 2; pass++) {
      const b = new Uint16Array(FACE_POINTS);
      for (let j = 0; j < S; j++)
        for (let i = 0; i < S; i++) {
          let sum = 0;
          for (let dj = -R; dj <= R; dj++)
            for (let di = -R; di <= R; di++) sum += a[Math.min(N, Math.max(0, j + dj)) * S + Math.min(N, Math.max(0, i + di))];
          b[j * S + i] = Math.floor(sum / ((2 * R + 1) * (2 * R + 1)));
        }
      a = b;
    }
    out.push(a);
  }
  return out;
}

/** Cheap integer hash, 0..1023. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x2545f491, 0x9e3779b1) ^ Math.imul(b ^ 0x68e31da4, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

/**
 * Dunes, mesas and dry stream beds (before the lakes and rivers are carved). Returns null on a planet with no desert
 * (nothing changed).
 */
export function shapeDesert(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[]): DesertShapes | null {
  const dw = desertWeights(map);
  if (!dw) return null;
  const rng = new Rng((seed ^ 0x64737274) | 0);
  const salt = rng.nextU32() | 0;
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const clearIn = um(VILLAGE_CLEAR_M), clearOut = um(VILLAGE_CLEAR_M + 25);
  /** 0..1024: how far from every village (1024 = clear). */
  const villageFade = (s: Vec3i): number => {
    let best = Infinity;
    for (const v of vpos) best = Math.min(best, d2(s, v));
    return best >= clearOut * clearOut ? 1024 : smoothI(clearIn, clearOut, isqrt(best));
  };
  const shapes: DesertShapes = { mesas: [], wadis: [], oases: [] };

  // 1. Dunes: ridged noise (crests where the noise crosses zero), in fields, stretched across the wind.
  const ridge = um(DUNES.ridgeM), field = um(DUNES.fieldM);
  for (let f = 0; f < 6; f++) {
    const hs = heights[f], w = dw[f];
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = pointIndex(i, j);
        if (w[k] === 0 || hs[k] <= DUNES.shoreCm[0]) continue;
        const s = spherifyInt(cubePos(f, i, j));
        const fade = villageFade(s);
        if (fade === 0) continue;
        const n = gradNoise(s[0], s[1] >> 1, s[2], ridge, salt);
        const r = 32768 - Math.min(32768, Math.abs(n) * 2);
        const crest = (r + Math.floor((r * r) / 32768)) >> 1; // 0..32768, crests sharper than the troughs
        const fld = Math.max(0, Math.min(32768, gradNoise(s[0], s[1], s[2], field, salt ^ 0x5a5a) * 2 + 20000));
        let dh = Math.floor((DUNES.ampCm * crest) / 32768);
        dh = Math.floor((dh * fld) / 32768);
        dh = Math.floor((dh * w[k]) / 256);
        dh = Math.floor((dh * fade) / 1024);
        dh = Math.floor((dh * smoothI(DUNES.shoreCm[0], DUNES.shoreCm[1], hs[k])) / 1024);
        hs[k] += dh;
      }
  }

  // 2. Mesas: deep in the desert, on dry land, clear of villages and of each other.
  const cands: { f: number; i: number; j: number }[] = [];
  const pad = MESAS.radiusCells[1] + 3;
  const farV = um(MESAS.villageM);
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 3)
      for (let i = pad; i <= N - pad; i += 3) {
        const k = pointIndex(i, j);
        if (dw[f][k] < 256 || heights[f][k] < 250) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < farV * farV)) continue;
        cands.push({ f, i, j });
      }
  for (let tries = 0; tries < 120 && shapes.mesas.length < MESAS.count && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const r = MESAS.radiusCells[0] + rng.nextInt(MESAS.radiusCells[1] - MESAS.radiusCells[0] + 1);
    const rise = MESAS.riseCm[0] + rng.nextInt(MESAS.riseCm[1] - MESAS.riseCm[0] + 1);
    const ms = rng.nextInt(1 << 20);
    if (shapes.mesas.some((m) => m.face === c.f && (m.ci - c.i) ** 2 + (m.cj - c.j) ** 2 < (m.rCells + r + 8) ** 2)) continue;
    const hs = heights[c.f];
    let lo = Infinity, hi = -Infinity;
    for (let dj = -r - 1; dj <= r + 1; dj++)
      for (let di = -r - 1; di <= r + 1; di++) {
        if (di * di + dj * dj > (r + 1) * (r + 1)) continue;
        const h = hs[pointIndex(c.i + di, c.j + dj)];
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (lo < 150 || hi - lo > 500) continue;
    const top = hi + rise;
    // A ragged outline (the radius wobbles by direction), a flat top, sheer sides, and a short scree skirt.
    for (let dj = -r - 3; dj <= r + 3; dj++)
      for (let di = -r - 3; di <= r + 3; di++) {
        const q = di * di + dj * dj;
        const d = isqrt(q * 65536);
        const ux = q ? Math.round((di * 4 * 256) / d) : 0, uy = q ? Math.round((dj * 4 * 256) / d) : 0;
        const edge = (r << 8) + Math.trunc(((hash(ux, uy, ms) - 512) * 300) / 1024);
        const k = pointIndex(c.i + di, c.j + dj);
        if (d <= edge) hs[k] = Math.max(hs[k], top - Math.trunc((hash(c.i + di, c.j + dj, ms) * 40) / 1024));
        else if (d <= edge + 512) {
          // The skirt: two cells of scree, from a third of the way up down to the ground.
          const t = d - edge; // 0..512
          const skirt = Math.trunc(((top - hs[k]) * (512 - t)) / (512 * 3));
          hs[k] = Math.max(hs[k], hs[k] + skirt);
        }
      }
    shapes.mesas.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, topCm: top });
  }

  // 3. Dry stream beds: a walk across the desert, turning with the noise, stopping near the shore or the desert's edge.
  for (let tries = 0; tries < 60 && shapes.wadis.length < WADIS.count; tries++) {
    const f = rng.nextInt(6);
    let i = 6 + rng.nextInt(N - 11), j = 6 + rng.nextInt(N - 11);
    if (dw[f][pointIndex(i, j)] < 256 || heights[f][pointIndex(i, j)] < 300) continue;
    if (villageFade(spherifyInt(cubePos(f, i, j))) < 1024) continue;
    if (shapes.mesas.some((m) => m.face === f && (m.ci - i) ** 2 + (m.cj - j) ** 2 < (m.rCells + 5) ** 2)) continue;
    const len = WADIS.lengthCells[0] + rng.nextInt(WADIS.lengthCells[1] - WADIS.lengthCells[0] + 1);
    let dir = rng.nextInt(8);
    const pts: number[] = [];
    const DI = [1, 1, 0, -1, -1, -1, 0, 1], DJ = [0, 1, 1, 1, 0, -1, -1, -1];
    for (let step = 0; step < len; step++) {
      const k = pointIndex(i, j);
      if (heights[f][k] < 200 || dw[f][k] < 200) break;
      if (shapes.mesas.some((m) => m.face === f && (m.ci - i) ** 2 + (m.cj - j) ** 2 < (m.rCells + 4) ** 2)) break;
      if (villageFade(spherifyInt(cubePos(f, i, j))) < 1024) break;
      pts.push(k);
      const turn = hash(i, j, salt) % 5;
      if (turn === 0) dir = (dir + 1) & 7;
      else if (turn === 1) dir = (dir + 7) & 7;
      const ni = i + DI[dir], nj = j + DJ[dir];
      if (ni < 3 || nj < 3 || ni > N - 3 || nj > N - 3) break;
      i = ni;
      j = nj;
    }
    if (pts.length < WADIS.lengthCells[0]) continue;
    // A U-shaped bed, shallow at both ends; never down to the sea.
    const hs = heights[f];
    const cut = new Int32Array(FACE_POINTS);
    const R = WADIS.halfCells;
    pts.forEach((k, n) => {
      const ends = Math.min(n, pts.length - 1 - n);
      const depth = Math.floor((WADIS.depthCm * Math.min(1024, ends * 256)) / 1024);
      const ci = k % S, cj = (k / S) | 0;
      for (let dj = -R; dj <= R; dj++)
        for (let di = -R; di <= R; di++) {
          const q = di * di + dj * dj;
          if (q > R * R + 1) continue;
          const kk = pointIndex(Math.min(N, Math.max(0, ci + di)), Math.min(N, Math.max(0, cj + dj)));
          const prof = 1024 - Math.floor((q * 1024) / (R * R + 1));
          cut[kk] = Math.max(cut[kk], Math.floor((depth * prof) / 1024));
        }
    });
    for (let k = 0; k < FACE_POINTS; k++) if (cut[k]) hs[k] = Math.max(Math.min(hs[k], 120), hs[k] - cut[k]);
    shapes.wadis.push({ face: f, points: pts });
  }
  return shapes;
}

/**
 * Oases (after the lakes, rivers and landmarks): a small round pool in a shallow hollow, held at a fixed level, in the
 * desert, clear of villages, water and the other landmarks. Returns the lakes (unpainted) to add to the lake set.
 */
export function carveOases(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], shapes: DesertShapes, water: LakeSet, avoid: readonly { face: number; ci: number; cj: number; r: number }[]): Lake[] {
  const dw = desertWeights(map);
  if (!dw) return [];
  const O = OASES;
  const rng = new Rng((seed ^ 0x6f617369) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(O.villageM);
  const r = O.radiusCells;
  const pad = r + 6;
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 2)
      for (let i = pad; i <= N - pad; i += 2) {
        const k = pointIndex(i, j);
        if (dw[f][k] < 256 || heights[f][k] < O.depthCm + 150) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (shapes.mesas.some((m) => m.face === f && (m.ci - i) ** 2 + (m.cj - j) ** 2 < (m.rCells + r + 6) ** 2)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + r + 4) ** 2)) continue;
        cands.push({ f, i, j });
      }
  const lakes: Lake[] = [];
  for (let tries = 0; tries < 200 && lakes.length < O.count && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    if (shapes.oases.some((o) => o.face === c.f && (o.ci - c.i) ** 2 + (o.cj - c.j) ** 2 < 30 * 30)) continue;
    const hs = heights[c.f];
    // Clear of every lake and river (and their banks) by 4 cells; the rim fairly even.
    const lv = water.level[c.f];
    let wet = false, lo = Infinity, hi = -Infinity;
    for (let dj = -r - 4; dj <= r + 4; dj++)
      for (let di = -r - 4; di <= r + 4; di++) {
        const k = pointIndex(c.i + di, c.j + dj);
        if (lv[k] > 0) wet = true;
        const q = di * di + dj * dj;
        if (q > r * r && q <= (r + 2) * (r + 2)) { lo = Math.min(lo, hs[k]); hi = Math.max(hi, hs[k]); }
      }
    if (wet || hi - lo > 250) continue;
    const level = lo - O.dropCm;
    // A gentle bowl: the banks slope down over two cells to the water, the bed dips to the full depth in the middle.
    for (let dj = -r - 3; dj <= r + 3; dj++)
      for (let di = -r - 3; di <= r + 3; di++) {
        const q = di * di + dj * dj;
        const d = isqrt(q * 65536); // cells x 256
        const k = pointIndex(c.i + di, c.j + dj);
        if (d <= r << 8) {
          const fr = 1024 - Math.floor((d * 1024) / (r << 8));
          hs[k] = Math.min(hs[k], level - 30 - Math.floor(((O.depthCm - 30) * fr) / 1024));
        } else if (d <= (r + 3) << 8) {
          const t = Math.floor(((d - (r << 8)) * 1024) / (3 << 8)); // 0 at the water's edge, 1024 three cells out
          hs[k] = Math.min(hs[k], level + 10 + Math.floor(((Math.max(lo, hs[k]) - level - 10) * t) / 1024));
        }
      }
    lakes.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, regionCells: r + 1, level, target: level, points: [], clearCells: 4, fixed: true });
    shapes.oases.push({ face: c.f, ci: c.i, cj: c.j, rCells: r, levelCm: level });
  }
  return lakes;
}
