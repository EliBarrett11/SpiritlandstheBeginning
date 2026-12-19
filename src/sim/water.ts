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

/** Step 12a: the sphere position of every grid point (fixed), worked out once: the spells re-run this often. */
let spherePos: Int32Array | null = null;
function gridSphere(): Int32Array {
  if (spherePos) return spherePos;
  const out = new Int32Array(6 * FACE_POINTS * 3);
  for (let g = 0; g < 6 * FACE_POINTS; g++) {
    const f = (g / FACE_POINTS) | 0;
    const k = g % FACE_POINTS;
    const s = spherifyInt(cubePos(f, k % STRIDE, (k / STRIDE) | 0));
    out[g * 3] = s[0];
    out[g * 3 + 1] = s[1];
    out[g * 3 + 2] = s[2];
  }
  spherePos = out;
  // Each edge or corner point's copies (up to 3, -1 for none), in copiesOf's order.
  const cp = new Int32Array(6 * FACE_POINTS * 3).fill(-1);
  for (let g = 0; g < 6 * FACE_POINTS; g++) {
    const f = (g / FACE_POINTS) | 0;
    const k = g % FACE_POINTS;
    const i = k % STRIDE, j = (k / STRIDE) | 0;
    if (i !== 0 && j !== 0 && i !== GRID_N && j !== GRID_N) continue;
    copiesOf(cubePos(f, i, j)).forEach((q, n) => (cp[g * 3 + n] = q.face * FACE_POINTS + pointIndex(q.i, q.j)));
  }
  copies = cp;
  return out;
}
let copies: Int32Array = new Int32Array(0);

/** Step 63: every grid point's sphere position (x, y, z per point) and its copies on other faces (3 per point, -1 for none). */
export function gridGeometry(): { pos: Int32Array; copies: Int32Array } {
  const pos = gridSphere();
  return { pos, copies };
}

/** Labels the water bodies of a height grid (per face, (N+1)^2 heights in cm, index j * (N+1) + i). */
export function classifyWater(heights: Int32Array[]): WaterMap {
  const total = 6 * FACE_POINTS;
  const label = new Int32Array(total).fill(-1);
  const found: { points: number[]; extent: number }[] = [];
  const stack: number[] = [];
  const SP = gridSphere();
  const CP = copies;
  const wetA = new Uint8Array(total);
  for (let f = 0; f < 6; f++) {
    const hf = heights[f];
    for (let k = 0; k < FACE_POINTS; k++) wetA[f * FACE_POINTS + k] = hf[k] <= 0 ? 1 : 0;
  }
  const wet = (g: number): boolean => wetA[g] === 1;
  let id = 0;
  const visit = (n: number): void => {
    if (label[n] === -1 && wetA[n] === 1) {
      label[n] = id;
      stack.push(n);
    }
  };

  for (let start = 0; start < total; start++) {
    if (label[start] !== -1 || !wet(start)) continue;
    id = found.length;
    const points: number[] = [];
    let lo0 = Infinity, lo1 = Infinity, lo2 = Infinity, hi0 = -Infinity, hi1 = -Infinity, hi2 = -Infinity;
    label[start] = id;
    stack.push(start);
    while (stack.length > 0) {
      const g = stack.pop() as number;
      points.push(g);
      const f = (g / FACE_POINTS) | 0;
      const k = g % FACE_POINTS;
      const i = k % STRIDE;
      const j = (k / STRIDE) | 0;
      const x = SP[g * 3], y = SP[g * 3 + 1], z = SP[g * 3 + 2];
      if (x < lo0) lo0 = x;
      if (x > hi0) hi0 = x;
      if (y < lo1) lo1 = y;
      if (y > hi1) hi1 = y;
      if (z < lo2) lo2 = z;
      if (z > hi2) hi2 = z;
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
        for (let n = 0; n < 3; n++) if (CP[g * 3 + n] >= 0) visit(CP[g * 3 + n]);
      }
    }
    found.push({ points, extent: Math.max(hi0 - lo0, hi1 - lo1, hi2 - lo2) });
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
