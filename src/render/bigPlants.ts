import { GRID_N } from '../sim/planetConstants';
import { MAT } from './groundRules';
import { R, valueNoise } from './terrainMath';
import type { CellInfo } from './groundcover';

/**
 * Step 184: the larger plants (bushes, tall ferns, reeds, palms), scattered singly and in loose groups over the whole
 * planet and seen from every height: the higher the camera, the fewer (groundcover.ts draws them, all in one go).
 * There is one place for a plant in every block of cells; the place stays, so a land spell only looks again at its own.
 */
export const BLOCK = 3;
export const BLOCKS = Math.ceil(GRID_N / BLOCK);
/** Places for a large plant on the whole planet. */
export const BIG_PLACES = 6 * BLOCKS * BLOCKS;

/** How many of them stand (0..1) with the camera this far off (m): all close by, one in five from the highest view. */
export const BIG_THIN: readonly (readonly [number, number])[] = [[55, 1], [130, 0.55], [300, 0.32], [700, 0.2]];
/** From where to where (m) those that stay grow, and by how much. */
export const BIG_GROWS = [110, 480, 1.5] as const;
export function bigShare(d: number): number {
  let v = BIG_THIN[0][1];
  for (let k = 1; k < BIG_THIN.length; k++) {
    const [a, x] = BIG_THIN[k - 1], [b, y] = BIG_THIN[k];
    const t = Math.min(1, Math.max(0, (d - a) / (b - a)));
    v += (y - x) * t * t * (3 - 2 * t);
  }
  return v;
}

/** Card (plants.json), height (m), how likely against its neighbours, sway. */
type Kind = readonly [layer: number, height: number, often: number, sway: number];
const MEADOW: readonly Kind[] = [[15, 1.5, 3, 0.3], [53, 1.9, 2, 0.2], [22, 1.3, 1, 0.3]];
const WOOD: readonly Kind[] = [[4, 1.3, 3, 0.6], [15, 1.6, 2, 0.3], [53, 1.9, 1, 0.2]];
const HEATH: readonly Kind[] = [[6, 0.95, 2, 0.25], [58, 1.05, 1, 0.25], [53, 1.6, 1, 0.2]];
const JUNGLE: readonly Kind[] = [[13, 2.3, 3, 0.5], [12, 1.7, 2, 0.5], [14, 1.7, 1, 0.5]];
const GOLD: readonly Kind[] = [[20, 2.0, 3, 0.25], [22, 1.6, 2, 0.3], [23, 1.6, 1, 0.3], [21, 1.6, 1, 0.1]];
const MOOR: readonly Kind[] = [[31, 1.25, 3, 0.15], [24, 1.15, 2, 0.6]];
const SNOW: readonly Kind[] = [[27, 0.95, 1, 0.5]];
const REEDS: readonly Kind[] = [[32, 2.7, 3, 0.8], [33, 2.2, 2, 0.8]];
const FEN: readonly Kind[] = [[35, 1.35, 3, 0.7], [37, 0.95, 1, 0.2]];
const ASH: readonly Kind[] = [[47, 1.6, 3, 0.2], [45, 1.2, 1, 0.4]];
const EMBER: readonly Kind[] = [[53, 2.3, 2, 0.2], [52, 1.5, 3, 0.2], [50, 1.4, 2, 0.4]];
const STONE: readonly Kind[] = [[56, 1.05, 3, 0.25], [62, 0.95, 1, 0.2], [63, 1.1, 1, 0.3]];
const SALT: readonly Kind[] = [[70, 2.4, 2, 0.5], [71, 1.6, 3, 0.25]];
const DESERT: readonly Kind[] = [[9, 1.8, 3, 0.25], [10, 3.1, 1, 0.04], [8, 1.1, 1, 0.6]];

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What grows large here, and how readily (0..1). */
export function bigKinds(cell: CellInfo): { kinds: readonly Kind[]; amount: number } | null {
  // None in water, on steep ground, or on a village's or a building's trodden earth.
  if (cell.village > 0.12 || cell.c < 0.86 || cell.lake > 0.5 || cell.h < 0.35) return null;
  const lands: [number, readonly Kind[], number][] = [
    [cell.dry, DESERT, 0.45], [cell.wild, JUNGLE, 0.9], [cell.gold, GOLD, 0.65],
    [cell.cold, cell.snow > 0.4 || cell.h > 12.5 ? SNOW : MOOR, 0.55],
    [cell.fen, cell.h < 1.1 ? REEDS : FEN, 0.8], [cell.ash, ASH, 0.45], [cell.ember, EMBER, 0.7], [cell.stone, STONE, 0.6],
    [cell.salt, SALT, cell.saltBack > 0.35 && cell.h > 1.5 ? 0.6 : 0],
  ];
  let most: [number, readonly Kind[], number] | null = null;
  for (const l of lands) if (l[0] > 0.35 && (!most || l[0] > most[0])) most = l;
  if (most) return most[2] > 0 ? { kinds: most[1], amount: most[2] } : null;
  // (Nothing weighs anything on a salt pan or in a mushroom ring: bare.)
  const green = cell.w[MAT.grass] + cell.w[MAT.forest];
  if (green < 0.5 || cell.snow > 0.3) return null;
  if (cell.h > 20) return { kinds: HEATH, amount: 0.55 * green };
  return cell.forest > 0.35 ? { kinds: WOOD, amount: 0.5 * green } : { kinds: MEADOW, amount: 0.6 * green };
}

/** A big plant's own numbers, as groundcover's STRIDE wants them, or null where none stands. */
export function bigPlantAt(
  face: number, bi: number, bj: number, info: (face: number, i: number, j: number) => CellInfo,
  place: (face: number, s: number, t: number, o: number[]) => void, hash: (a: number, b: number, c: number) => number, aspect: readonly number[],
): number[] | null {
  const s = Math.min(GRID_N - 0.01, (bi + 0.12 + 0.76 * hash(bi, bj, face + 301)) * BLOCK);
  const t = Math.min(GRID_N - 0.01, (bj + 0.12 + 0.76 * hash(bj, bi, face + 317)) * BLOCK);
  const cell = info(face, Math.floor(s), Math.floor(t));
  const what = bigKinds(cell);
  if (!what) return null;
  // Loose groups with open ground between, never an even scatter.
  const p = cell.dir;
  const group = smooth(-0.3, 0.35, valueNoise((p[0] * R) / 26 + 5.7, (p[1] * R) / 26, (p[2] * R) / 26 + 1.9));
  if (hash(bi + 7, bj, face + 331) > what.amount * (0.25 + 0.95 * group)) return null;
  let pick = hash(bj, bi + 3, face + 347) * what.kinds.reduce((a, k) => a + k[2], 0);
  let kind = what.kinds[0];
  for (const k of what.kinds) {
    kind = k;
    pick -= k[2];
    if (pick < 0) break;
  }
  const rank = hash(bi, bj + 11, face + 353);
  // (Those still standing in the highest views are the largest of their kind.)
  const h = kind[1] * (0.8 + 0.4 * hash(bi + 1, bj + 5, face + 359)) * (1 + 0.45 * (1 - smooth(0.15, 0.35, rank)));
  const o = [0, 0, 0, 0];
  place(face, s, t, o);
  // (Set a little into the ground, so no card's foot shows on a slope.)
  const l = Math.hypot(o[0], o[1], o[2]), sink = 1 - (0.05 * h) / l;
  return [o[0] * sink, o[1] * sink, o[2] * sink, hash(bi, bj, face + 367) * Math.PI * 2, h, h * aspect[kind[0]], kind[0], rank, 0, 0, kind[3]];
}
