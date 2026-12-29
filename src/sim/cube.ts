import { GRID_N } from './planetConstants';

/**
 * Integer cube-sphere geometry.
 *
 * A grid point is (face, i, j) with 0 <= i, j <= GRID_N. Its integer cube position is
 *   pos = n * N + u * (2i - N) + v * (2j - N)
 * so every coordinate lies in [-N, N] and one of them is +-N. Points on a shared edge or corner have the
 * same integer position on every face they belong to; heights are generated from that position, so the copies agree.
 */

export type Vec3i = readonly [number, number, number];

export interface FaceBasis {
  /** Outward normal. */
  readonly n: Vec3i;
  /** Direction of increasing i. */
  readonly u: Vec3i;
  /** Direction of increasing j. u x v = n for every face, so grid order (i, j) is anticlockwise seen from outside. */
  readonly v: Vec3i;
}

export const FACES: readonly FaceBasis[] = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, // +X
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] }, // -X
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, // +Y
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] }, // -Y
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, // +Z
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] }, // -Z
];

/** A grid point. */
export interface CubePoint {
  readonly face: number;
  readonly i: number;
  readonly j: number;
}

/** Index of (i, j) in a face's height array. */
export function pointIndex(i: number, j: number): number {
  return j * (GRID_N + 1) + i;
}

/** Integer cube position of (face, i, j). i and j may lie outside 0..N (used for folding). */
export function cubePos(face: number, i: number, j: number): [number, number, number] {
  const { n, u, v } = FACES[face];
  const cu = 2 * i - GRID_N;
  const cv = 2 * j - GRID_N;
  return [
    n[0] * GRID_N + u[0] * cu + v[0] * cv,
    n[1] * GRID_N + u[1] * cu + v[1] * cv,
    n[2] * GRID_N + u[2] * cu + v[2] * cv,
  ];
}

const dot = (a: Vec3i, b: Vec3i): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Every (face, i, j) that shares the integer cube position p (1 inside a face, 2 on an edge, 3 at a corner). */
export function copiesOf(p: Vec3i): CubePoint[] {
  const out: CubePoint[] = [];
  for (let f = 0; f < 6; f++) {
    const fb = FACES[f];
    if (dot(p, fb.n) !== GRID_N) continue;
    out.push({ face: f, i: (dot(p, fb.u) + GRID_N) / 2, j: (dot(p, fb.v) + GRID_N) / 2 });
  }
  return out;
}

/**
 * Step 242: past an edge of its face a grid goes on over the join, on the face next to it. For each face the four sides
 * (i < 0, i > N, j < 0, j > N): the face there.
 */
const NEXT_FACE: readonly (readonly number[])[] = FACES.map((f) => {
  const at = (d: Vec3i, s: number): number => FACES.findIndex((g) => g.n[0] === d[0] * s && g.n[1] === d[1] * s && g.n[2] === d[2] * s);
  return [at(f.u, -1), at(f.u, 1), at(f.v, -1), at(f.v, 1)];
});
/** The same point named by the face past side `side` of `face` (0: i < 0, 1: i > N, 2: j < 0, 3: j > N). */
function pastSide(face: number, side: number, i: number, j: number): CubePoint {
  const { n, u, v } = FACES[face], to = NEXT_FACE[face][side], g = FACES[to];
  // How far past the edge, in cube units; along the edge the place stays the same.
  const past = 2 * (side === 0 ? -i : side === 1 ? i - GRID_N : side === 2 ? -j : j - GRID_N);
  const cu = side === 0 ? -GRID_N : side === 1 ? GRID_N : 2 * i - GRID_N;
  const cv = side === 2 ? -GRID_N : side === 3 ? GRID_N : 2 * j - GRID_N;
  const cn = GRID_N - past;
  const p: Vec3i = [n[0] * cn + u[0] * cu + v[0] * cv, n[1] * cn + u[1] * cu + v[1] * cv, n[2] * cn + u[2] * cu + v[2] * cv];
  return { face: to, i: (dot(p, g.u) + GRID_N) / 2, j: (dot(p, g.v) + GRID_N) / 2 };
}
const sideOf = (i: number, j: number, hi: number): number => (i < 0 ? 0 : i > hi ? 1 : j < 0 ? 2 : j > hi ? 3 : -1);

/** Step 242: a grid point of a face's grid carried on past one of its edges, as the face it lies on names it. (Past two edges there is no such point: the first is taken, held at the corner.) */
export function foldPoint(face: number, i: number, j: number): CubePoint {
  const side = sideOf(i, j, GRID_N);
  if (side < 0) return { face, i, j };
  if (side < 2) j = j < 0 ? 0 : j > GRID_N ? GRID_N : j;
  return pastSide(face, side, i, j);
}
/** Step 242: the same for a cell (named by its low corner). */
export function foldCell(face: number, i: number, j: number): CubePoint {
  const side = sideOf(i, j, GRID_N - 1);
  if (side < 0) return { face, i, j };
  if (side < 2) j = j < 0 ? 0 : j > GRID_N - 1 ? GRID_N - 1 : j;
  const a = pastSide(face, side, i, j), b = pastSide(face, side, i + 1, j + 1);
  return { face: a.face, i: Math.min(a.i, b.i), j: Math.min(a.j, b.j) };
}
/** Step 242: a grid direction (one step or none along i and j) at a point past an edge, as the face there has it. */
export function foldDir(face: number, i: number, j: number, di: number, dj: number): [number, number] {
  const side = sideOf(i, j, GRID_N);
  if (side < 0) return [di, dj];
  const a = pastSide(face, side, i, j), b = pastSide(face, side, i + di, j + dj);
  return [b.i - a.i, b.j - a.j];
}

/** Integer square root: floor(sqrt(x)) for 0 <= x < 2^53, by Newton's method (no float sqrt). */
export function isqrt(x: number): number {
  if (x < 2) return x < 0 ? 0 : x;
  // Start from a power of two above the root.
  let r = 1;
  while (r * r <= x) r *= 2;
  for (;;) {
    const next = Math.floor((r + Math.floor(x / r)) / 2);
    if (next >= r) break;
    r = next;
  }
  while (r * r > x) r--;
  while ((r + 1) * (r + 1) <= x) r++;
  return r;
}

const N2 = GRID_N * GRID_N;
const SIX_N4 = 6 * N2 * N2;
/**
 * Spherify output scale: positions are divided by this. 64 on the 360-cell grid; 8 on the 104-cell one, so a unit
 * stays a fraction of a millimetre and every product the rules form (distances squared, dot products) stays
 * well under 2^53.
 */
const DIV = 8;
/** Integer sphere radius of spherify(): N * isqrt(6 N^4) / DIV (344,409 for N = 104: about 1,722 units per metre on the 200 m planet). */
export const SPHERE_UNITS = Math.floor((GRID_N * isqrt(SIX_N4)) / DIV);

// spherify factor table: F[a][b] = isqrt(6N^4 - 3N^2(a^2 + b^2) + 2 a^2 b^2) for |a|, |b| <= N, a, b of the grid's parity.
const TABLE = (() => {
  const t = new Float64Array((GRID_N + 1) * (GRID_N + 1));
  for (let a = 0; a <= GRID_N; a++) {
    for (let b = 0; b <= GRID_N; b++) {
      const a2 = a * a;
      const b2 = b * b;
      t[a * (GRID_N + 1) + b] = isqrt(SIX_N4 - 3 * N2 * (a2 + b2) + 2 * a2 * b2);
    }
  }
  return t;
})();

/**
 * Integer "spherified cube" position (the same mapping render/terrainMath.ts draws, in integers):
 *   x' = x * sqrt(1 - y^2/2 - z^2/2 + y^2 z^2 / 3) for coordinates scaled to [-1, 1].
 * Output radius is SPHERE_UNITS (about 1,722 units per metre at 200 m radius). Used for noise and distances in the rules.
 */
export function spherifyInt(p: Vec3i): [number, number, number] {
  const ax = Math.abs(p[0]);
  const ay = Math.abs(p[1]);
  const az = Math.abs(p[2]);
  return [
    Math.trunc((p[0] * TABLE[ay * (GRID_N + 1) + az]) / DIV),
    Math.trunc((p[1] * TABLE[ax * (GRID_N + 1) + az]) / DIV),
    Math.trunc((p[2] * TABLE[ax * (GRID_N + 1) + ay]) / DIV),
  ];
}
