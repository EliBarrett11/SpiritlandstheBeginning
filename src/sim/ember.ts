import { GRID_N, PLANET_RADIUS_M } from './planetConstants';
import { cubePos, isqrt, pointIndex, spherifyInt, SPHERE_UNITS, type CubePoint, type Vec3i } from './cube';
import { Rng } from './rng';
import { EMBERLEAF, landmarkCount, type PlanetSettings } from './planetSettings';
import type { TerrainMap } from './terrainMap';
import { terrainWeights } from './desert';
import { FX, forestMaskFx } from './forest';
import type { LakeSet } from './lakes';

/**
 * Terrain types, step 95 (wave 2, P17): Emberleaf's landmarks. Pure, integer-only and seeded (own random stream), so a
 * planet without Emberleaf is untouched.
 *  - Leaf-filled hollows: round dips in the woods' floor, drifted full of fallen leaves. People inside are hidden until
 *    they strike (cover, like a reed bed); nothing grows or lies in them.
 *  - Mushroom rings: a ring of big toadstools in a small bare clearing among the trees (look only).
 *  - The Crimson Elder (large) is a tree: src/sim/trees.ts addOldGiant (on a planet with Emberleaf the Old Giant is an
 *    enormous ancient Emberwood standing there, with the Old Giant's rules).
 */
export const EMBER_MARKS = {
  /** How many of each on the 1v1 planet at the Normal setting (the Landmarks setting scales them). */
  hollows: 7,
  rings: 10,
  /** A hollow's radius (cells, about 3 m each) and depth (cm); people are hidden within coverCells of its middle. */
  hollowCells: 3,
  hollowCm: 170,
  coverCells: 2,
  /** The ground kept clear round a ring's middle (cells). */
  ringCells: 2,
  /** Most rise and fall (cm) of the ground under each. */
  hollowLevelCm: 260,
  ringLevelCm: 110,
  /** Clear of villages, and of each other (m). */
  villageM: 48,
  spacingM: 26,
};

export interface EmberMark {
  readonly face: number;
  readonly ci: number;
  readonly cj: number;
  readonly rCells: number;
}

export interface EmberShapes {
  readonly hollows: EmberMark[];
  readonly rings: EmberMark[];
}

type Avoid = readonly { face: number; ci: number; cj: number; r: number }[];

const N = GRID_N;
const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
const d2 = (a: Vec3i, b: Vec3i): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Cheap integer hash, 0..1023. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x428a2f98, 0x9e3779b1) ^ Math.imul(b ^ 0x71374491, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & 1023;
}

/** Digs the hollows and picks the rings' places (after every other carving). Null on a planet with no Emberleaf. */
export function placeEmberLandmarks(heights: Int32Array[], seed: number, map: TerrainMap, villages: readonly CubePoint[], water: LakeSet, avoid: Avoid, planet: PlanetSettings): EmberShapes | null {
  const ew = terrainWeights(map, EMBERLEAF);
  if (!ew) return null;
  const M = EMBER_MARKS;
  const shapes: EmberShapes = { hollows: [], rings: [] };
  const salt = new Rng((seed ^ 0x656d6272) | 0).nextInt(1 << 20);
  const vpos = villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
  const far = um(M.villageM), gap = um(M.spacingM);
  const pad = M.hollowCells + 2;
  const cands: { f: number; i: number; j: number; s: Vec3i; wood: number; h: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let j = pad; j <= N - pad; j++)
      for (let i = pad; i <= N - pad; i++) {
        const k = pointIndex(i, j);
        if (ew[f][k] < 256 || heights[f][k] < 220 || heights[f][k] > 3000) continue;
        const h = hash(i, j, f ^ salt);
        // (A quarter of the points are plenty to choose from.)
        if (h & 3) continue;
        const s = spherifyInt(cubePos(f, i, j));
        if (vpos.some((v) => d2(s, v) < far * far)) continue;
        if (avoid.some((a) => a.face === f && (i - a.ci) ** 2 + (j - a.cj) ** 2 < (a.r + pad) ** 2)) continue;
        cands.push({ f, i, j, s, wood: forestMaskFx(s, vpos), h });
      }
  cands.sort((a, b) => a.h - b.h || a.f - b.f || a.j - b.j || a.i - b.i);
  const took: Vec3i[] = [];
  /** Dry Emberleaf ground, level within the limit, r cells round. */
  const level = (c: (typeof cands)[number], r: number, most: number): boolean => {
    let lo = Infinity, hi = -Infinity;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (di * di + dj * dj > r * r) continue;
        const k = pointIndex(c.i + di, c.j + dj), h = heights[c.f][k];
        if (h < 200 || water.level[c.f][k] > 0 || ew[c.f][k] < 200) return false;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    return hi - lo <= most;
  };
  const pick = (want: number, r: number, most: number, wood: (w: number) => boolean, out: EmberMark[], made: (c: (typeof cands)[number]) => void): void => {
    // In the woods first; anywhere in Emberleaf if too few fit there.
    for (const strict of [true, false])
      for (const c of cands) {
        if (out.length >= want) return;
        if (strict && !wood(c.wood)) continue;
        if (took.some((t) => d2(t, c.s) < gap * gap) || !level(c, r + 1, most)) continue;
        took.push(c.s);
        out.push({ face: c.f, ci: c.i, cj: c.j, rCells: r });
        made(c);
      }
  };
  pick(landmarkCount(planet, M.hollows), M.hollowCells, M.hollowLevelCm, (w) => w > FX / 2, shapes.hollows, (c) => {
    const hs = heights[c.f], r = M.hollowCells;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const d = isqrt((di * di + dj * dj) * 65536); // distance, 1/256 cells
        if (d >= r << 8) continue;
        // A round bowl: deepest across the middle, easing up to the rim.
        const t = Math.max(0, Math.min(1024, Math.floor((((r << 8) - d) * 1024) / ((r << 8) - 256))));
        const dig = Math.floor((t * t * (3072 - 2 * t)) / (1024 * 1024));
        hs[pointIndex(c.i + di, c.j + dj)] -= Math.floor((M.hollowCm * dig) / 1024);
      }
  });
  pick(landmarkCount(planet, M.rings), M.ringCells, M.ringLevelCm, (w) => w > FX / 4, shapes.rings, () => undefined);
  return shapes;
}

/** Whether no tree or rock may stand in cell (i, j): in a hollow or on a ring's clearing. */
export function emberMarkClear(shapes: EmberShapes | null, f: number, i: number, j: number): boolean {
  if (!shapes) return false;
  // (Measured from the cell's middle, in half cells.)
  const on = (m: EmberMark): boolean => m.face === f && (2 * (i - m.ci) + 1) ** 2 + (2 * (j - m.cj) + 1) ** 2 <= (2 * m.rCells + 1) ** 2;
  return shapes.hollows.some(on) || shapes.rings.some(on);
}

/** The points in the hollows' leaves (people there are hidden until they strike). */
export function emberCover(shapes: EmberShapes | null): { face: number; k: number }[] {
  const out: { face: number; k: number }[] = [];
  const r = EMBER_MARKS.coverCells;
  for (const h of shapes?.hollows ?? [])
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r) out.push({ face: h.face, k: pointIndex(h.ci + a, h.cj + b) });
  return out;
}
