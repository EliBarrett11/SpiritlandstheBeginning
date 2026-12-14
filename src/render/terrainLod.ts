import { GRID_N } from '../sim/planetConstants';
import { HeightField, R, cubeToDir, valueNoise } from './terrainMath';

/**
 * Terrain level of detail (pure maths, no Three.js renderer, so it is testable in Node).
 *
 * Each cube face is a quadtree of square chunks. Every chunk is a (P+1) x (P+1) vertex grid with a skirt.
 * Level 0 is a whole face (12 m vertex spacing); level MAX_LEVEL has 0.77 m spacing (4 vertices per grid cell).
 * A chunk splits when the camera is closer than SPLIT x its size. Vertices morph smoothly towards the parent
 * chunk's shape as the distance approaches the parent's split distance, so a switch never pops (CDLOD style).
 * Skirts hang down from every edge to hide any hairline gap.
 */

/** Quads per chunk side. */
export const P = 64;
export const MAX_LEVEL = 4;
/** A chunk splits when the camera is closer than SPLIT x its size (metres). */
export const SPLIT = 2.5;
/** Morph starts at MORPH_START x the end distance. */
export const MORPH_START = 0.8;
/** Size of a level-0 chunk (one face), metres along the surface. */
export const FACE_SIZE_M = (Math.PI / 2) * R;

export const sizeM = (level: number): number => FACE_SIZE_M / 2 ** level;
/** Morph range for a chunk at `level`: fully the parent's shape at distance >= end. */
export function morphRange(level: number): [number, number] {
  if (level === 0) return [1e9, 2e9];
  const end = SPLIT * sizeM(level - 1);
  return [end * MORPH_START, end];
}

export const VERTS = (P + 1) * (P + 1);
/** Grid vertices plus one skirt vertex per edge vertex. */
export const TOTAL_VERTS = VERTS + 4 * (P + 1);

export interface ChunkData {
  position: Float32Array;
  normal: Float32Array;
  coarsePos: Float32Array;
  coarseNormal: Float32Array;
  /** x = level, y = large-scale grass variation (0..1). */
  aux: Float32Array;
}

/**
 * Shared index buffer: two triangles per quad split along the (0,0)-(1,1) diagonal (as groundAt assumes),
 * anticlockwise seen from outside on every face, plus outward-facing skirt quads.
 */
export function buildIndices(): Uint16Array {
  const idx: number[] = [];
  const v = (a: number, b: number): number => b * (P + 1) + a;
  for (let b = 0; b < P; b++) {
    for (let a = 0; a < P; a++) {
      idx.push(v(a, b), v(a + 1, b), v(a + 1, b + 1));
      idx.push(v(a, b), v(a + 1, b + 1), v(a, b + 1));
    }
  }
  // Skirts. Edge e: 0 bottom (b=0), 1 right (a=P), 2 top (b=P), 3 left (a=0); edge vertices listed in increasing order.
  const edgeVert = (e: number, k: number): number => (e === 0 ? v(k, 0) : e === 1 ? v(P, k) : e === 2 ? v(k, P) : v(0, k));
  const skirt = (e: number, k: number): number => VERTS + e * (P + 1) + k;
  for (let e = 0; e < 4; e++) {
    // Wind each skirt quad so it faces away from the chunk (worked through on face +Z: u = x, v = y, n = z).
    const flip = e === 0 || e === 1;
    for (let k = 0; k < P; k++) {
      const t0 = edgeVert(e, k);
      const t1 = edgeVert(e, k + 1);
      const s0 = skirt(e, k);
      const s1 = skirt(e, k + 1);
      if (flip) idx.push(t0, s0, s1, t0, s1, t1);
      else idx.push(t0, s1, s0, t0, t1, s1);
    }
  }
  return new Uint16Array(idx);
}

/** Large-scale meadow colour variation at a unit direction (0..1). */
export function grassVariation(dx: number, dy: number, dz: number): number {
  const v = valueNoise(dx * 9, dy * 9, dz * 9) + 0.5 * valueNoise(dx * 23 + 5, dy * 23, dz * 23);
  return Math.min(1, Math.max(0, v * 1.1 + 0.5));
}

const _d = new Float64Array(3);
const _d1 = new Float64Array(3);

/**
 * Smooth surface normal at unit direction d from finite differences over `eps` metres (a function of the
 * direction only, so chunks of every level and on every face agree).
 */
export function surfaceNormal(hf: HeightField, dx: number, dy: number, dz: number, eps: number, out: Float32Array | Float64Array, o: number): void {
  // Tangent frame T1 = normalize(ref x d), T2 = d x T1 (so T1 x T2 = d, outward).
  let rx = 0;
  let ry = 1;
  let rz = 0;
  if (Math.abs(dy) > 0.9) {
    rx = 1;
    ry = 0;
  }
  let t1x = ry * dz - rz * dy;
  let t1y = rz * dx - rx * dz;
  let t1z = rx * dy - ry * dx;
  const l1 = Math.sqrt(t1x * t1x + t1y * t1y + t1z * t1z);
  t1x /= l1;
  t1y /= l1;
  t1z /= l1;
  const t2x = dy * t1z - dz * t1y;
  const t2y = dz * t1x - dx * t1z;
  const t2z = dx * t1y - dy * t1x;
  const e = eps / R;
  // Central differences: h(+T1) - h(-T1), h(+T2) - h(-T2).
  const hAt = (sx: number, sy: number, sz: number): number => {
    const l = Math.sqrt(sx * sx + sy * sy + sz * sz);
    return hf.hDrawDir(sx / l, sy / l, sz / l);
  };
  const h1p = hAt(dx + t1x * e, dy + t1y * e, dz + t1z * e);
  const h1m = hAt(dx - t1x * e, dy - t1y * e, dz - t1z * e);
  const h2p = hAt(dx + t2x * e, dy + t2y * e, dz + t2z * e);
  const h2m = hAt(dx - t2x * e, dy - t2y * e, dz - t2z * e);
  const g1 = (h1p - h1m) / (2 * eps);
  const g2 = (h2p - h2m) / (2 * eps);
  // n = d - g1 T1 - g2 T2 (normalised).
  let nx = dx - g1 * t1x - g2 * t2x;
  let ny = dy - g1 * t1y - g2 * t2y;
  let nz = dz - g1 * t1z - g2 * t2z;
  const ln = Math.sqrt(nx * nx + ny * ny + nz * nz);
  nx /= ln;
  ny /= ln;
  nz /= ln;
  out[o] = nx;
  out[o + 1] = ny;
  out[o + 2] = nz;
}

/** Normal smoothing distance for a level: the vertex spacing (so far chunks are not grainy). */
export const normalEps = (level: number): number => sizeM(level) / P;

/** Builds one chunk's vertex data. x0, y0, size in grid cells. */
export function buildChunk(hf: HeightField, face: number, level: number, x0: number, y0: number): ChunkData {
  const size = GRID_N / 2 ** level;
  const step = size / P;
  const position = new Float32Array(TOTAL_VERTS * 3);
  const normal = new Float32Array(TOTAL_VERTS * 3);
  const coarsePos = new Float32Array(TOTAL_VERTS * 3);
  const coarseNormal = new Float32Array(TOTAL_VERTS * 3);
  const aux = new Float32Array(TOTAL_VERTS * 2);
  const parentN = new Float32Array(VERTS * 3);
  const eps = normalEps(level);
  const epsParent = normalEps(Math.max(0, level - 1));
  const d = _d;
  for (let b = 0; b <= P; b++) {
    for (let a = 0; a <= P; a++) {
      const k = b * (P + 1) + a;
      const s = x0 + a * step;
      const t = y0 + b * step;
      cubeToDir(face, s, t, d);
      const h = hf.hDraw(face, s, t, d[0], d[1], d[2]);
      const r = R + h;
      position[k * 3] = d[0] * r;
      position[k * 3 + 1] = d[1] * r;
      position[k * 3 + 2] = d[2] * r;
      surfaceNormal(hf, d[0], d[1], d[2], eps, normal, k * 3);
      // Parent's normal at the parent's vertices (even, even): what the chunk must match when fully morphed.
      if (level > 0 && (a & 1) === 0 && (b & 1) === 0) surfaceNormal(hf, d[0], d[1], d[2], epsParent, parentN, k * 3);
      aux[k * 2] = level;
      aux[k * 2 + 1] = grassVariation(d[0], d[1], d[2]);
    }
  }
  // Coarse (parent) shape: even vertices stay; odd ones sit on the parent's edge or diagonal midpoints.
  for (let b = 0; b <= P; b++) {
    for (let a = 0; a <= P; a++) {
      const k = b * (P + 1) + a;
      let k0 = k;
      let k1 = k;
      if (level > 0) {
        const oa = a & 1;
        const ob = b & 1;
        if (oa && ob) {
          k0 = (b - 1) * (P + 1) + (a - 1);
          k1 = (b + 1) * (P + 1) + (a + 1);
        } else if (oa) {
          k0 = k - 1;
          k1 = k + 1;
        } else if (ob) {
          k0 = k - (P + 1);
          k1 = k + (P + 1);
        }
      }
      const srcN = level > 0 ? parentN : normal;
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (let c = 0; c < 3; c++) {
        coarsePos[k * 3 + c] = 0.5 * (position[k0 * 3 + c] + position[k1 * 3 + c]);
      }
      nx = srcN[k0 * 3] + srcN[k1 * 3];
      ny = srcN[k0 * 3 + 1] + srcN[k1 * 3 + 1];
      nz = srcN[k0 * 3 + 2] + srcN[k1 * 3 + 2];
      const ln = Math.sqrt(nx * nx + ny * ny + nz * nz);
      coarseNormal[k * 3] = nx / ln;
      coarseNormal[k * 3 + 1] = ny / ln;
      coarseNormal[k * 3 + 2] = nz / ln;
    }
  }
  // Skirts: copies of the edge vertices pulled down towards the planet centre.
  const drop = Math.max(1.5, step * 3);
  for (let e = 0; e < 4; e++) {
    for (let kk = 0; kk <= P; kk++) {
      const src = e === 0 ? kk : e === 1 ? kk * (P + 1) + P : e === 2 ? P * (P + 1) + kk : kk * (P + 1);
      const dst = VERTS + e * (P + 1) + kk;
      const px = position[src * 3];
      const py = position[src * 3 + 1];
      const pz = position[src * 3 + 2];
      const inv = 1 / Math.sqrt(px * px + py * py + pz * pz);
      for (let c = 0; c < 3; c++) {
        const radial = [px, py, pz][c] * inv;
        position[dst * 3 + c] = position[src * 3 + c] - radial * drop;
        coarsePos[dst * 3 + c] = coarsePos[src * 3 + c] - radial * drop;
        normal[dst * 3 + c] = normal[src * 3 + c];
        coarseNormal[dst * 3 + c] = coarseNormal[src * 3 + c];
      }
      aux[dst * 2] = level;
      aux[dst * 2 + 1] = aux[src * 2 + 1];
    }
  }
  return { position, normal, coarsePos, coarseNormal, aux };
}

/** Morph factor the shader computes for a vertex at distance `dist` from the camera. */
export function morphFactor(level: number, dist: number): number {
  const [a, b] = morphRange(level);
  return Math.min(1, Math.max(0, (dist - a) / (b - a)));
}

// ---------------------------------------------------------------- quadtree

export interface Chunk {
  face: number;
  level: number;
  /** Lower corner and size in grid cells. */
  x0: number;
  y0: number;
  size: number;
  key: string;
  /** Bounding sphere. */
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  minH: number;
  maxH: number;
  children: Chunk[] | null;
}

/** Per-face min/max pyramid over grid cells, for chunk bounds. */
export class HeightBounds {
  /** mins[face][m] / maxs[face][m]: blocks of 2^m cells, (N >> m)^2 entries. */
  private readonly mins: Float32Array[][] = [];
  private readonly maxs: Float32Array[][] = [];
  constructor(hf: HeightField) {
    const N = GRID_N;
    for (let f = 0; f < 6; f++) {
      const mn: Float32Array[] = [];
      const mx: Float32Array[] = [];
      // Level 0: cell (i, j) covers grid points i..i+1 (plus the Catmull-Rom neighbours i-1..i+2).
      const a0 = new Float32Array(N * N);
      const b0 = new Float32Array(N * N);
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          let lo = Infinity;
          let hi = -Infinity;
          for (let dj = -1; dj <= 2; dj++)
            for (let di = -1; di <= 2; di++) {
              const h = hf.raw(f, i + di, j + dj);
              if (h < lo) lo = h;
              if (h > hi) hi = h;
            }
          a0[j * N + i] = lo;
          b0[j * N + i] = hi;
        }
      }
      mn.push(a0);
      mx.push(b0);
      for (let w = N / 2, m = 1; w >= 1; w /= 2, m++) {
        const pa = mn[m - 1];
        const pb = mx[m - 1];
        const pw = w * 2;
        const a = new Float32Array(w * w);
        const b = new Float32Array(w * w);
        for (let j = 0; j < w; j++)
          for (let i = 0; i < w; i++) {
            const q = 2 * j * pw + 2 * i;
            a[j * w + i] = Math.min(pa[q], pa[q + 1], pa[q + pw], pa[q + pw + 1]);
            b[j * w + i] = Math.max(pb[q], pb[q + 1], pb[q + pw], pb[q + pw + 1]);
          }
        mn.push(a);
        mx.push(b);
      }
      this.mins.push(mn);
      this.maxs.push(mx);
    }
  }
  /** Min/max (metres, with margin for overshoot and detail) of a chunk. */
  range(face: number, x0: number, y0: number, size: number): [number, number] {
    const m = Math.log2(size);
    const w = GRID_N / size;
    const k = (y0 / size) * w + x0 / size;
    const lo = this.mins[face][m][k];
    const hi = this.maxs[face][m][k];
    const pad = 0.3 + (hi - lo) * 0.1;
    return [lo - pad, hi + pad];
  }
}

export function makeChunk(bounds: HeightBounds, face: number, level: number, x0: number, y0: number): Chunk {
  const size = GRID_N / 2 ** level;
  const [minH, maxH] = bounds.range(face, x0, y0, size);
  const d = _d;
  cubeToDir(face, x0 + size / 2, y0 + size / 2, d);
  const midR = R + (minH + maxH) / 2;
  const cx = d[0] * midR;
  const cy = d[1] * midR;
  const cz = d[2] * midR;
  let radius = 0;
  for (let b = 0; b <= 2; b++)
    for (let a = 0; a <= 2; a++) {
      cubeToDir(face, x0 + (a * size) / 2, y0 + (b * size) / 2, _d1);
      for (const h of [minH, maxH]) {
        const r = R + h;
        const dx = _d1[0] * r - cx;
        const dy = _d1[1] * r - cy;
        const dz = _d1[2] * r - cz;
        radius = Math.max(radius, Math.sqrt(dx * dx + dy * dy + dz * dz));
      }
    }
  // Margin for the surface bulging between the 9 sample points.
  radius = radius * 1.02 + 0.5;
  return { face, level, x0, y0, size, key: `${face}/${level}/${x0}/${y0}`, cx, cy, cz, radius, minH, maxH, children: null };
}

export function childrenOf(bounds: HeightBounds, c: Chunk): Chunk[] {
  if (!c.children) {
    const h = c.size / 2;
    c.children = [
      makeChunk(bounds, c.face, c.level + 1, c.x0, c.y0),
      makeChunk(bounds, c.face, c.level + 1, c.x0 + h, c.y0),
      makeChunk(bounds, c.face, c.level + 1, c.x0, c.y0 + h),
      makeChunk(bounds, c.face, c.level + 1, c.x0 + h, c.y0 + h),
    ];
  }
  return c.children;
}

/** Distance from the camera to the nearest point of a chunk's bounding sphere (0 inside). */
export function chunkDistance(c: Chunk, ex: number, ey: number, ez: number): number {
  const dx = c.cx - ex;
  const dy = c.cy - ey;
  const dz = c.cz - ez;
  return Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - c.radius);
}

/** Deepest sea floor (metres). The planet below this radius always hides what is behind it. */
const OCCLUDER_R = R - 45;

/**
 * True if the chunk is entirely hidden behind the planet (horizon culling against a sphere just inside the
 * deepest sea floor). Conservative: the occluder is shrunk by the chunk's radius.
 */
export function behindHorizon(c: Chunk, ex: number, ey: number, ez: number): boolean {
  const ro = OCCLUDER_R - c.radius;
  if (ro <= 0) return false;
  // Scale so the occluder is a unit sphere.
  const vx = ex / ro;
  const vy = ey / ro;
  const vz = ez / ro;
  const vh2 = vx * vx + vy * vy + vz * vz - 1;
  if (vh2 <= 0) return false;
  const tx = c.cx / ro - vx;
  const ty = c.cy / ro - vy;
  const tz = c.cz / ro - vz;
  const vtDotVc = -(tx * vx + ty * vy + tz * vz);
  if (vtDotVc <= vh2) return false;
  const vt2 = tx * tx + ty * ty + tz * tz;
  return (vtDotVc * vtDotVc) / vt2 > vh2;
}

/** The sea is opaque: a chunk entirely below this height is never seen. */
export const UNDERWATER_CULL_M = -0.6;

export interface SelectOptions {
  /** Camera (eye) position. */
  ex: number;
  ey: number;
  ez: number;
  /** Frustum test for a bounding sphere; return false to cull. */
  inFrustum: (c: Chunk) => boolean;
  /** Whether a chunk's mesh is ready to draw. */
  ready: (c: Chunk) => boolean;
  /** Called for chunks that are wanted but not ready. */
  request: (c: Chunk) => void;
  /** Receives the chunks to draw. */
  draw: (c: Chunk) => void;
}

/** True if the chunk can never be seen: behind the planet, off screen, or under the opaque sea. */
export function culled(c: Chunk, o: SelectOptions): boolean {
  return c.maxH < UNDERWATER_CULL_M || behindHorizon(c, o.ex, o.ey, o.ez) || !o.inFrustum(c);
}

/**
 * Chooses the chunks to draw for one camera position. A chunk is replaced by its children only when all
 * visible children are built; until then the chunk itself is drawn and the children are requested.
 */
export function selectChunks(roots: Chunk[], bounds: HeightBounds, o: SelectOptions): void {
  const visit = (c: Chunk): void => {
    if (culled(c, o)) return;
    const split = c.level < MAX_LEVEL && chunkDistance(c, o.ex, o.ey, o.ez) < SPLIT * sizeM(c.level);
    if (split) {
      const kids = childrenOf(bounds, c);
      let allReady = true;
      for (const k of kids) {
        if (!culled(k, o) && !o.ready(k)) {
          allReady = false;
          o.request(k);
        }
      }
      if (allReady) {
        for (const k of kids) visit(k);
        return;
      }
    }
    if (o.ready(c)) o.draw(c);
    else o.request(c);
  };
  for (const r of roots) visit(r);
}
