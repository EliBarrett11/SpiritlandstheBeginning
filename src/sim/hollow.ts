import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint } from './cube';
import { Rng } from './rng';
import type { Lake, LakeSet } from './lakes';

/**
 * Natural landmarks, large: the Drowned Hollow. A round sinkhole 20-30 m across with sheer sides dropping 4-6 m to
 * dark, deep water. Nothing walks in or out: anyone blasted into it drowns (a trap, and blasting enemies in is a
 * tactic). Made in the rules from the seed (own random stream), after everything else (the hill lakes and rivers
 * included). Its water is a lake held at a fixed level (Lake.fixed). Integer-only and deterministic.
 */
export const HOLLOW = {
  /** Radius, cells (about 3 m each): 20-30 m across. */
  radiusCells: [4, 5] as const,
  /** From the lowest point of its rim down to the water, cm, and the water's depth, cm. */
  dropCm: [400, 600] as const,
  depthCm: 650,
  /** The bottom stays this far above the sea, cm (so the land must be high enough). */
  bottomCm: 100,
  /** The land round it: no lower than the drop and depth need, no more uneven than this, cm. */
  spreadCm: 700,
  /** Clear of village sites, metres. */
  villageM: 55,
  /** Bare rock round the lip: no trees this many cells past the rim. */
  bareCells: 3,
};

const N = GRID_N;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);

export interface Hollow {
  readonly face: number;
  readonly ci: number;
  readonly cj: number;
  readonly rCells: number;
  /** Its water level, cm. */
  readonly levelCm: number;
}

/** True where point k of a face is in the hollow or on its bare lip (no trees there). */
export function onHollow(h: Hollow | null, face: number, k: number): boolean {
  if (!h || h.face !== face) return false;
  const di = (k % (N + 1)) - h.ci, dj = ((k / (N + 1)) | 0) - h.cj, r = h.rCells + HOLLOW.bareCells;
  return di * di + dj * dj <= r * r;
}

/** Cheap integer hash, 0..1023. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x2545f491, 0x9e3779b1) ^ Math.imul(b ^ 0x68e31da4, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

/** Carves the Drowned Hollow and returns it with its lake (unpainted), or null where no site fits. */
export function carveHollow(heights: Int32Array[], seed: number, villages: readonly CubePoint[], avoid: readonly { face: number; ci: number; cj: number; r: number }[], water: LakeSet | null = null): { hollow: Hollow; lake: Lake } | null {
  const H = HOLLOW;
  const rng = new Rng((seed ^ 0x686f6c6c) | 0);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(H.villageM + H.radiusCells[1] * 3);
  const need = H.dropCm[0] + H.depthCm + H.bottomCm;
  const pad = H.radiusCells[1] + 6;
  const cands: { f: number; i: number; j: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j += 2)
      for (let i = pad; i <= N - pad; i += 2) {
        if (heights[f][pointIndex(i, j)] < need) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => (v[0] - s[0]) ** 2 + (v[1] - s[1]) ** 2 + (v[2] - s[2]) ** 2 < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + H.radiusCells[1] + 4) ** 2)) continue;
        cands.push({ f, i, j });
      }
  for (let tries = 0; tries < 200 && cands.length; tries++) {
    const c = cands[rng.nextInt(cands.length)];
    const r = H.radiusCells[0] + rng.nextInt(H.radiusCells[1] - H.radiusCells[0] + 1);
    const drop = H.dropCm[0] + rng.nextInt(H.dropCm[1] - H.dropCm[0] + 1);
    const salt = rng.nextInt(1 << 20);
    const hs = heights[c.f];
    // The rim: the land just round it, fairly even.
    let lo = Infinity, hi = -Infinity;
    for (let dj = -r - 2; dj <= r + 2; dj++)
      for (let di = -r - 2; di <= r + 2; di++) {
        const q = di * di + dj * dj;
        if (q <= r * r || q > (r + 2) * (r + 2)) continue;
        const h = hs[pointIndex(c.i + di, c.j + dj)];
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (hi - lo > H.spreadCm) continue;
    // Clear of the hill lakes and rivers (and their banks) by 3 cells.
    if (water) {
      let wet = false;
      const lv = water.level[c.f];
      for (let dj = -r - 3; dj <= r + 3 && !wet; dj++) for (let di = -r - 3; di <= r + 3 && !wet; di++) if (lv[pointIndex(c.i + di, c.j + dj)] > 0) wet = true;
      if (wet) continue;
    }
    const level = lo - drop;
    if (level - H.depthCm < H.bottomCm) continue;
    // Sheer sides straight down into the water; a ragged edge (the radius wobbles by direction); a bowl-shaped bottom.
    for (let dj = -r - 1; dj <= r + 1; dj++)
      for (let di = -r - 1; di <= r + 1; di++) {
        const q = di * di + dj * dj;
        const d = isqrt(q * 65536);
        const ux = q ? Math.round((di * 4 * 256) / d) : 0, uy = q ? Math.round((dj * 4 * 256) / d) : 0;
        const edge = (r << 8) + Math.trunc(((hash(ux, uy, salt) - 512) * 160) / 1024);
        if (d > edge) continue;
        const k = pointIndex(c.i + di, c.j + dj);
        const fr = Math.trunc((((edge - d) * 1024) / Math.max(1, edge)));
        hs[k] = Math.min(hs[k], level - 120 - Math.trunc(((H.depthCm - 120) * fr) / 1024));
      }
    const lake: Lake = { face: c.f, ci: c.i, cj: c.j, rCells: r, regionCells: r + 1, level, target: level, points: [], clearCells: 6, fixed: true };
    return { hollow: { face: c.f, ci: c.i, cj: c.j, rCells: r, levelCm: level }, lake };
  }
  return null;
}
