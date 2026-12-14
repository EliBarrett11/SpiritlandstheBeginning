import { FACE_POINTS, GRID_N } from './planetConstants';
import { copiesOf, cubePos, pointIndex, spherifyInt } from './cube';

/**
 * Water bodies on the height grid: every point at or below sea level (h <= 0) belongs to one connected body
 * (4-neighbours plus the mesh diagonal on a face, joined across face edges through the shared copies). The largest body is the open
 * ocean; every other body is an enclosed lake. Integer-only and deterministic.
 */
export const LAND = 0;
export const OCEAN = 1;
export const LAKE = 2;

export interface WaterBody {
  /** Point indices (face * FACE_POINTS + pointIndex), each shared edge/corner point counted once per copy. */
  readonly points: number[];
  /** Largest extent along any axis, in sphere units (spherifyInt). */
  readonly extent: number;
}

export interface WaterMap {
  /** Per face, (N+1)^2 entries: LAND, OCEAN or LAKE. */
  readonly kind: Uint8Array[];
  /** Body id per point (-1 on land); body 0 is the ocean. */
  readonly body: Int32Array;
  /** Bodies, the ocean first, then the lakes in discovery order. */
  readonly bodies: WaterBody[];
}

const STRIDE = GRID_N + 1;

/** Labels the water bodies of a height grid (per face, (N+1)^2 heights in cm, index j * (N+1) + i). */
export function classifyWater(heights: Int32Array[]): WaterMap {
  const total = 6 * FACE_POINTS;
  const label = new Int32Array(total).fill(-1);
  const found: { points: number[]; extent: number }[] = [];
  const stack: number[] = [];
  const wet = (g: number): boolean => heights[(g / FACE_POINTS) | 0][g % FACE_POINTS] <= 0;

  for (let start = 0; start < total; start++) {
    if (label[start] !== -1 || !wet(start)) continue;
    const id = found.length;
    const points: number[] = [];
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    label[start] = id;
    stack.push(start);
    while (stack.length > 0) {
      const g = stack.pop() as number;
      points.push(g);
      const f = (g / FACE_POINTS) | 0;
      const k = g % FACE_POINTS;
      const i = k % STRIDE;
      const j = (k / STRIDE) | 0;
      const s = spherifyInt(cubePos(f, i, j));
      for (let a = 0; a < 3; a++) {
        if (s[a] < lo[a]) lo[a] = s[a];
        if (s[a] > hi[a]) hi[a] = s[a];
      }
      const visit = (n: number): void => {
        if (label[n] === -1 && wet(n)) {
          label[n] = id;
          stack.push(n);
        }
      };
      const base = f * FACE_POINTS;
      if (i > 0) visit(base + k - 1);
      if (i < GRID_N) visit(base + k + 1);
      if (j > 0) visit(base + k - STRIDE);
      if (j < GRID_N) visit(base + k + STRIDE);
      // The mesh splits each cell along (i, j)-(i+1, j+1), so water touching across that diagonal is joined.
      if (i > 0 && j > 0) visit(base + k - STRIDE - 1);
      if (i < GRID_N && j < GRID_N) visit(base + k + STRIDE + 1);
      // Edge and corner points: the copies on the neighbouring faces are the same point.
      if (i === 0 || j === 0 || i === GRID_N || j === GRID_N) {
        for (const c of copiesOf(cubePos(f, i, j))) visit(c.face * FACE_POINTS + pointIndex(c.i, c.j));
      }
    }
    found.push({ points, extent: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) });
  }

  // The largest body is the ocean (ties: the first found). Renumber so it is body 0.
  let ocean = -1;
  for (let b = 0; b < found.length; b++) if (ocean < 0 || found[b].points.length > found[ocean].points.length) ocean = b;
  const order = ocean < 0 ? [] : [ocean, ...found.map((_, b) => b).filter((b) => b !== ocean)];
  const remap = new Int32Array(found.length);
  order.forEach((b, n) => (remap[b] = n));
  const body = new Int32Array(total).fill(-1);
  for (let g = 0; g < total; g++) if (label[g] >= 0) body[g] = remap[label[g]];
  const kind: Uint8Array[] = [];
  for (let f = 0; f < 6; f++) {
    const a = new Uint8Array(FACE_POINTS);
    for (let k = 0; k < FACE_POINTS; k++) {
      const b = body[f * FACE_POINTS + k];
      a[k] = b < 0 ? LAND : b === 0 ? OCEAN : LAKE;
    }
    kind.push(a);
  }
  return { kind, body, bodies: order.map((b) => found[b]) };
}
