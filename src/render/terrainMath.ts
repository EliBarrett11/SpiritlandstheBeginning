import { GRID_N, PLANET_RADIUS_M, CM_PER_M } from '../sim/planetConstants';
import { FACES, copiesOf, pointIndex, type Terrain } from '../sim';
import { rampHeight, type RampGrid } from './ramps';

/**
 * Float terrain maths for drawing (no Three.js, so it is testable in Node).
 *
 *  - spherified-cube mapping (face, s, t) <-> unit direction, s and t in grid cells (0..N),
 *  - a ghosted float copy of the game's height grid,
 *  - hDraw: smooth Catmull-Rom interpolation of the grid plus a little render-only detail noise, and on steep
 *    ground the render-only rock shape (cliffDetail: ledges, bulges, cracks; step 5b),
 *  - groundAt: the exact surface of the finest terrain mesh (what people stand on).
 *
 * The game rules keep the plain integer grid; none of this feeds back into them.
 */

export const R = PLANET_RADIUS_M;
const N = GRID_N;
/**
 * Terrain LOD: quads per chunk side, and the deepest quadtree level. GRID_N / 2^LOD_MAX_LEVEL must be whole
 * (104 / 4 = 26 cells per finest chunk). On the 200 m planet a face edge is 314 m, so level 0 has 3.9 m vertex
 * spacing and level 2 has 0.98 m (it was 64 quads and 4 levels: 17 m to 1.07 m on the 700 m planet).
 */
export const CHUNK_QUADS = 80;
export const LOD_MAX_LEVEL = 2;
/** Finest mesh vertex spacing in grid cells (N / (4 x 80) = 0.325 cell, about 0.98 m). */
export const FINE_STEP = N / (2 ** LOD_MAX_LEVEL * CHUNK_QUADS);
const FINE_COUNT = 2 ** LOD_MAX_LEVEL * CHUNK_QUADS; // lattice points per face edge, minus one

/** Float face bases (same as the sim's integer ones). */
export const FACE_N = FACES.map((f) => f.n);
export const FACE_U = FACES.map((f) => f.u);
export const FACE_V = FACES.map((f) => f.v);

export interface FaceST {
  face: number;
  s: number;
  t: number;
}

/**
 * (face, s, t) -> unit direction, written into out[o..o+2]. Spherified cube:
 * x' = x sqrt(1 - y^2/2 - z^2/2 + y^2 z^2 / 3) on the cube [-1, 1]^3 (already unit length).
 */
export function cubeToDir(face: number, s: number, t: number, out: Float64Array | Float32Array | number[], o = 0): void {
  const a = (2 * s) / N - 1;
  const b = (2 * t) / N - 1;
  const n = FACE_N[face];
  const u = FACE_U[face];
  const v = FACE_V[face];
  const x = n[0] + u[0] * a + v[0] * b;
  const y = n[1] + u[1] * a + v[1] * b;
  const z = n[2] + u[2] * a + v[2] * b;
  const x2 = x * x;
  const y2 = y * y;
  const z2 = z * z;
  out[o] = x * Math.sqrt(Math.max(0, 1 - y2 / 2 - z2 / 2 + (y2 * z2) / 3));
  out[o + 1] = y * Math.sqrt(Math.max(0, 1 - z2 / 2 - x2 / 2 + (z2 * x2) / 3));
  out[o + 2] = z * Math.sqrt(Math.max(0, 1 - x2 / 2 - y2 / 2 + (x2 * y2) / 3));
}

/**
 * Step 242: cubeToDir for a place counted on past an edge of its face (a plot across a join): over the edge the grid goes
 * on down the next face, as foldPoint has it in the rules.
 */
export function gridToDir(face: number, s: number, t: number, out: number[]): void {
  const offS = s < 0 || s > N;
  if (!offS && t >= 0 && t <= N) return cubeToDir(face, s, t, out);
  const past = 2 * (offS ? (s < 0 ? -s : s - N) : t < 0 ? -t : t - N);
  const cu = Math.min(N, Math.max(-N, 2 * s - N)), cv = Math.min(N, Math.max(-N, 2 * t - N));
  const n = FACE_N[face], u = FACE_U[face], v = FACE_V[face];
  const [x, y, z] = [0, 1, 2].map((k) => (n[k] * (N - past) + u[k] * cu + v[k] * cv) / N);
  const x2 = x * x, y2 = y * y, z2 = z * z;
  out[0] = x * Math.sqrt(Math.max(0, 1 - y2 / 2 - z2 / 2 + (y2 * z2) / 3));
  out[1] = y * Math.sqrt(Math.max(0, 1 - z2 / 2 - x2 / 2 + (z2 * x2) / 3));
  out[2] = z * Math.sqrt(Math.max(0, 1 - x2 / 2 - y2 / 2 + (x2 * y2) / 3));
}

/** Unit-ish direction -> (face, s, t). Closed-form inverse of cubeToDir. */
export function dirToFace(x: number, y: number, z: number, out: FaceST): FaceST {
  const len = Math.sqrt(x * x + y * y + z * z);
  x /= len;
  y /= len;
  z /= len;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  let face: number;
  if (ax >= ay && ax >= az) face = x > 0 ? 0 : 1;
  else if (ay >= az) face = y > 0 ? 2 : 3;
  else face = z > 0 ? 4 : 5;
  const u = FACE_U[face];
  const v = FACE_V[face];
  const du = x * u[0] + y * u[1] + z * u[2];
  const dv = x * v[0] + y * v[1] + z * v[2];
  const du2 = du * du;
  const dv2 = dv * dv;
  const delta = du2 - dv2;
  const q = 3 - 2 * delta;
  const B = (12 * dv2) / (q + Math.sqrt(Math.max(0, q * q - 24 * dv2)));
  const A = B + 2 * delta;
  const a = Math.sign(du) * Math.sqrt(Math.max(0, Math.min(1, A)));
  const b = Math.sign(dv) * Math.sqrt(Math.max(0, Math.min(1, B)));
  out.face = face;
  out.s = ((a + 1) * N) / 2;
  out.t = ((b + 1) * N) / 2;
  return out;
}

// ---------------------------------------------------------------- render-only detail noise

function hashF(x: number, y: number, z: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5; // -0.5..0.5
}

/** Smooth 3D value noise, about -0.5..0.5. */
export function valueNoise(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const c000 = hashF(ix, iy, iz);
  const c100 = hashF(ix + 1, iy, iz);
  const c010 = hashF(ix, iy + 1, iz);
  const c110 = hashF(ix + 1, iy + 1, iz);
  const c001 = hashF(ix, iy, iz + 1);
  const c101 = hashF(ix + 1, iy, iz + 1);
  const c011 = hashF(ix, iy + 1, iz + 1);
  const c111 = hashF(ix + 1, iy + 1, iz + 1);
  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

/** Render-only surface detail at a unit direction, metres. |detail| < 0.2 m (well under the 30 cm limit). */
export function detailAt(dx: number, dy: number, dz: number): number {
  const px = dx * R;
  const py = dy * R;
  const pz = dz * R;
  return valueNoise(px / 3.5, py / 3.5, pz / 3.5) * 0.24 + valueNoise(px / 1.3 + 17.3, py / 1.3, pz / 1.3) * 0.12;
}

/**
 * Render-only rock shape on steep ground (step 5b), metres, before the steepness fade: ledges that follow the
 * cliff strata (a soft staircase in height, ~1.8 m layers), bulges of ~1.5 m and wide gullies. Added to the drawn
 * mesh only where the ground is steep (HeightField.steepAt), so the game's heights never change.
 */
export function cliffDetail(dx: number, dy: number, dz: number, h: number): number {
  const px = dx * R;
  const py = dy * R;
  const pz = dz * R;
  const layer = h / 1.8 + valueNoise(px / 11, py / 11, pz / 11) * 0.6;
  const f = layer - Math.floor(layer);
  const t = Math.min(1, Math.max(0, (f - 0.7) / 0.25));
  const stair = (t * t * (3 - 2 * t) - f) * 1.8 * 0.5;
  const bulge = valueNoise(px / 6 + 3.1, py / 6, pz / 6) * 1.6;
  // Wide gullies only (~2 m across): narrower cracks than the ~1 m mesh can carry made spiky, dark hatching on
  // steep slopes seen from above (step 5b), so fine cracks are left to the cliff texture.
  const n = Math.abs(valueNoise(px / 7 + 7.7, py / 7, pz / 7));
  const t2 = Math.max(0, 1 - n / 0.12);
  const crack = -0.5 * t2 * t2 * (3 - 2 * t2);
  return stair + bulge + crack;
}

/** Ground slope (rise per metre) where the cliff shape starts and where it is fully on. */
export const CLIFF_SHAPE_SLOPE: readonly [number, number] = [0.85, 1.5];

// ---------------------------------------------------------------- height field

const PAD = 2;
const W = N + 1 + 2 * PAD;
/** How many of the ground's corners a HeightField keeps (a power of two). */
const KEPT = 65536;

/** Catmull-Rom weights for fraction f. */
function crw(f: number, w: number[]): void {
  const f2 = f * f;
  const f3 = f2 * f;
  w[0] = 0.5 * (-f3 + 2 * f2 - f);
  w[1] = 0.5 * (3 * f3 - 5 * f2 + 2);
  w[2] = 0.5 * (-3 * f3 + 4 * f2 + f);
  w[3] = 0.5 * (f3 - f2);
}

/** Every ghost beyond one edge of a face: its face and place, and the point it copies (face, place). */
let GHOSTS: Int32Array | null = null;
function ghostList(): Int32Array {
  const list: number[] = [];
  for (let f = 0; f < 6; f++) {
    const { n, u, v } = FACES[f];
    for (let j = -PAD; j <= N + PAD; j++) {
      for (let i = -PAD; i <= N + PAD; i++) {
        const outI = i < 0 || i > N;
        const outJ = j < 0 || j > N;
        if (outI === outJ) continue; // inside, or a corner ghost (done below)
        const cu = 2 * i - N;
        const cv = 2 * j - N;
        let p: [number, number, number];
        if (outI) {
          if (j === 0 || j === N) continue; // edge line beyond a corner: extrapolated below
          const k = (Math.abs(cu) - N) / 2;
          const su = Math.sign(cu);
          p = [0, 1, 2].map((c) => n[c] * (N - 2 * k) + u[c] * su * N + v[c] * cv) as [number, number, number];
        } else {
          if (i === 0 || i === N) continue;
          const k = (Math.abs(cv) - N) / 2;
          const sv = Math.sign(cv);
          p = [0, 1, 2].map((c) => n[c] * (N - 2 * k) + u[c] * cu + v[c] * sv * N) as [number, number, number];
        }
        const c = copiesOf(p)[0];
        list.push(f, (j + PAD) * W + i + PAD, c.face, (c.j + PAD) * W + c.i + PAD);
      }
    }
  }
  return Int32Array.from(list);
}

/**
 * Float copy of the game's height grid (metres) with a 2-point ghost border on every face, so the
 * smooth interpolation runs straight across face edges.
 */
export class HeightField {
  /** Per face, W x W metres, index (j + PAD) * W + (i + PAD). */
  readonly h: Float32Array[];
  /** Per face, W x W: how steep each grid point is, 0 (gentler than ~40 degrees) .. 1 (~56 degrees and up). */
  readonly steep: Float32Array[] = Array.from({ length: 6 }, () => new Float32Array(W * W));
  /**
   * Step 168: where Rising Paths lie, and (once there is one) the ground as it would be without them, like h and steep:
   * the drawn ground is that ground with each path's exact shape on it, not the grid's rounded one.
   */
  private ramps: RampGrid | null = null;
  private bareH: Float32Array[] | null = null;
  private bareSteep: Float32Array[] | null = null;
  /**
   * Step 6b: per face, (N+1)^2, 1 on points a building plot levelled. The drawn ground there has no detail noise or
   * cliff shape, so a plot is as flat as the rules made it (footings and posts sink into it by a known depth).
   */
  readonly plot: Float32Array[] = Array.from({ length: 6 }, () => new Float32Array((N + 1) * (N + 1)));
  private readonly wx = [0, 0, 0, 0];
  private readonly wy = [0, 0, 0, 0];
  private readonly dir = new Float64Array(3);
  private readonly tri = new Float64Array(9);
  private readonly rdir = new Float64Array(3);
  private readonly rampN = [0, 0, 0, 0];
  private readonly rampW = [0, 0, 0, 0];
  private readonly fst: FaceST = { face: 0, s: 0, t: 0 };

  /**
   * The corners of the ground's triangles that groundAt worked out last (each person asks for the same few every frame):
   * which corner each place holds (-1 none), and its position. Emptied when the ground changes.
   */
  private readonly keptKey = new Int32Array(KEPT).fill(-1);
  private readonly keptAt = new Float64Array(KEPT * 3);

  constructor(terrain: Terrain) {
    this.h = Array.from({ length: 6 }, () => new Float32Array(W * W));
    this.rebuild(terrain);
  }

  /**
   * (Re)reads the game's height grid (step 6b: after a plot is levelled) and the levelled-plot points if given.
   * About as costly as building a new one; the terrain view then rebuilds the chunks that changed.
   */
  rebuild(terrain: Terrain, plotPoints?: readonly Uint8Array[], ramps: RampGrid | null = this.ramps): void {
    this.keptKey.fill(-1);
    if (plotPoints)
      for (let f = 0; f < 6; f++) {
        const p = this.plot[f];
        for (let k = 0; k < p.length; k++) p[k] = plotPoints[f][k];
      }
    this.readAll(this.h, this.steep, (f, i, j) => terrain.heightAt(f, i, j));
    this.ramps = ramps?.any ? ramps : null;
    if (!ramps || !this.ramps) return;
    this.bareH ??= Array.from({ length: 6 }, () => new Float32Array(W * W));
    this.bareSteep ??= Array.from({ length: 6 }, () => new Float32Array(W * W));
    this.readAll(this.bareH, this.bareSteep, (f, i, j) => ramps.bare[f][j * (N + 1) + i]);
  }

  /** Reads a whole height grid (cm) into h (its ghosts, its cliffs rounded) and its steepness into steep. */
  private readAll(h: Float32Array[], steep: Float32Array[], cm: (f: number, i: number, j: number) => number): void {
    for (let f = 0; f < 6; f++) {
      const a = h[f];
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) a[(j + PAD) * W + i + PAD] = cm(f, i, j) / CM_PER_M;
    }
    this.fillGhosts(h);
    this.smoothCliffs(h);
    this.fillGhosts(h);
    this.measureSteepness(h, steep);
  }

  /**
   * Step 9b: re-reads one region of one face (a plot levelled step by step): its heights, plot points, the cliff
   * rounding and the steepness round it, the same as rebuild gives there. Near a face edge (the ghosts) it rebuilds all.
   */
  rebuildRegion(terrain: Terrain, plotPoints: readonly Uint8Array[], face: number, i0: number, j0: number, i1: number, j1: number, ramps: RampGrid | null = this.ramps): void {
    const m = 4;
    const I0 = i0 - m, J0 = j0 - m, I1 = i1 + m, J1 = j1 + m;
    if (I0 < 2 || J0 < 2 || I1 > N - 2 || J1 > N - 2) {
      this.rebuild(terrain, plotPoints, ramps);
      return;
    }
    this.keptKey.fill(-1);
    const p = this.plot[face], src = plotPoints[face];
    for (let j = J0; j <= J1; j++) for (let i = I0; i <= I1; i++) p[j * (N + 1) + i] = src[j * (N + 1) + i];
    this.readRegion(this.h[face], this.steep[face], (i, j) => terrain.heightAt(face, i, j), I0, J0, I1, J1);
    if (!ramps?.any) return;
    if (!this.ramps || !this.bareH || !this.bareSteep) {
      // The first path: the ground without it, copied from the ground as it was drawn, then this region read.
      this.bareH = this.h.map((a) => a.slice());
      this.bareSteep = this.steep.map((a) => a.slice());
    }
    this.ramps = ramps;
    this.readRegion(this.bareH[face], this.bareSteep[face], (i, j) => ramps.bare[face][j * (N + 1) + i], I0, J0, I1, J1);
  }

  /** rebuildRegion for one height grid (cm): heights with their cliffs rounded, then the steepness. */
  private readRegion(a: Float32Array, st: Float32Array, cm: (i: number, j: number) => number, I0: number, J0: number, I1: number, J1: number): void {
    const ww = I1 - I0 + 1;
    const raw = new Float32Array(ww * (J1 - J0 + 1));
    for (let j = J0; j <= J1; j++) for (let i = I0; i <= I1; i++) raw[(j - J0) * ww + i - I0] = cm(i, j) / CM_PER_M;
    const cell = ((Math.PI / 2) * R) / N;
    for (let j = J0 + 1; j < J1; j++)
      for (let i = I0 + 1; i < I1; i++) {
        const r = (j - J0) * ww + i - I0;
        const gx = Math.abs(raw[r + 1] - raw[r - 1]) / (2 * cell);
        const gy = Math.abs(raw[r + ww] - raw[r - ww]) / (2 * cell);
        const g = Math.max(gx, gy);
        let v = raw[r];
        if (g >= 0.5) {
          const t = Math.min(1, (g - 0.5) / 0.7);
          const steep = t * t * (3 - 2 * t) * 0.85;
          const avg = (4 * raw[r] + 2 * (raw[r - 1] + raw[r + 1] + raw[r - ww] + raw[r + ww]) + raw[r - ww - 1] + raw[r - ww + 1] + raw[r + ww - 1] + raw[r + ww + 1]) / 16;
          v += Math.max(-3.5, Math.min(3.5, (avg - raw[r]) * steep));
        }
        a[(j + PAD) * W + i + PAD] = v;
      }
    const [a0, a1] = CLIFF_SHAPE_SLOPE;
    for (let j = J0 + 2; j < J1 - 1; j++)
      for (let i = I0 + 2; i < I1 - 1; i++) {
        const o = (j + PAD) * W + i + PAD;
        const g = Math.hypot(a[o + 1] - a[o - 1], a[o + W] - a[o - W]) / (2 * cell);
        const t = Math.min(1, Math.max(0, (g - a0) / (a1 - a0)));
        st[o] = t * t * (3 - 2 * t);
      }
  }

  /** Levelled-plot weight (0..1) at (face, s, t), bilinear over the plot points (0 off the face interior). */
  plotAt(face: number, s: number, t: number): number {
    if (s <= 0 || t <= 0 || s >= N || t >= N) return 0;
    const i = Math.floor(s), j = Math.floor(t);
    const fx = s - i, fy = t - j;
    const a = this.plot[face];
    const o = j * (N + 1) + i;
    const v00 = a[o], v10 = a[o + 1], v01 = a[o + N + 1], v11 = a[o + N + 2];
    if (v00 + v10 + v01 + v11 === 0) return 0;
    return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  }

  /** Fills steep[]: the grid slope at each point (central differences across the ghosts), smoothstepped. */
  private measureSteepness(h: Float32Array[], steep: Float32Array[]): void {
    const cell = ((Math.PI / 2) * R) / N;
    const [a0, a1] = CLIFF_SHAPE_SLOPE;
    for (let f = 0; f < 6; f++) {
      const a = h[f];
      const out = steep[f];
      for (let j = 1; j < W - 1; j++)
        for (let i = 1; i < W - 1; i++) {
          const o = j * W + i;
          const g = Math.hypot(a[o + 1] - a[o - 1], a[o + W] - a[o - W]) / (2 * cell);
          const t = Math.min(1, Math.max(0, (g - a0) / (a1 - a0)));
          out[o] = t * t * (3 - 2 * t);
        }
    }
  }

  /** Steepness (0..1) at (face, s, t), bilinear. */
  steepAt(face: number, s: number, t: number, steep: readonly Float32Array[] = this.steep): number {
    const x = Math.min(N + PAD - 0.001, Math.max(-PAD + 1, s)) + PAD;
    const y = Math.min(N + PAD - 0.001, Math.max(-PAD + 1, t)) + PAD;
    const i = Math.floor(x), j = Math.floor(y);
    const fx = x - i, fy = y - j;
    const a = steep[face];
    const o = j * W + i;
    return (a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fy) + (a[o + W] * (1 - fx) + a[o + W + 1] * fx) * fy;
  }

  /**
   * Render-only: rounds off the grid stair-steps along steep cliff edges. Where the local slope is steep, a point
   * moves most of the way to a 3 x 3 average of its neighbours (at most 3.5 m). Face-edge points are left alone, so the copies on
   * neighbouring faces still agree. The game's height grid is not changed.
   */
  private smoothCliffs(h: Float32Array[]): void {
    const cell = ((Math.PI / 2) * R) / N;
    for (let f = 0; f < 6; f++) {
      const a = h[f];
      const out = new Float32Array(a);
      for (let j = 1; j < N; j++) {
        for (let i = 1; i < N; i++) {
          const o = (j + PAD) * W + i + PAD;
          const gx = Math.abs(a[o + 1] - a[o - 1]) / (2 * cell);
          const gy = Math.abs(a[o + W] - a[o - W]) / (2 * cell);
          const g = Math.max(gx, gy);
          if (g < 0.5) continue;
          const t = Math.min(1, (g - 0.5) / 0.7);
          const steep = t * t * (3 - 2 * t) * 0.85;
          const avg =
            (4 * a[o] + 2 * (a[o - 1] + a[o + 1] + a[o - W] + a[o + W]) + a[o - W - 1] + a[o - W + 1] + a[o + W - 1] + a[o + W + 1]) / 16;
          // Never more than 3.5 m: a tall step is rounded, not flattened.
          out[o] = a[o] + Math.max(-3.5, Math.min(3.5, (avg - a[o]) * steep));
        }
      }
      h[f] = out;
    }
  }

  /** Fills the ghost border of every face from the face points (folded across edges, extrapolated at corners). */
  private fillGhosts(h: Float32Array[]): void {
    // Ghosts beyond one edge: folded onto the neighbouring face. (Step 242: where each comes from is worked out once.)
    const g = (GHOSTS ??= ghostList());
    for (let k = 0; k < g.length; k += 4) h[g[k]][g[k + 1]] = h[g[k + 2]][g[k + 3]];
    // Edge lines beyond a corner: linear extrapolation along the edge (the same on both faces that share it).
    for (let f = 0; f < 6; f++) {
      const a = h[f];
      const at = (i: number, j: number): number => a[(j + PAD) * W + i + PAD];
      const set = (i: number, j: number, val: number): void => {
        a[(j + PAD) * W + i + PAD] = val;
      };
      for (const e of [0, N]) {
        for (let k = 1; k <= PAD; k++) {
          set(e, -k, at(e, 0) + k * (at(e, 0) - at(e, 1)));
          set(e, N + k, at(e, N) + k * (at(e, N) - at(e, N - 1)));
          set(-k, e, at(0, e) + k * (at(0, e) - at(1, e)));
          set(N + k, e, at(N, e) + k * (at(N, e) - at(N - 1, e)));
        }
      }
      // Corner ghosts: bilinear extrapolation.
      for (let j = -PAD; j <= N + PAD; j++) {
        for (let i = -PAD; i <= N + PAD; i++) {
          if (!((i < 0 || i > N) && (j < 0 || j > N))) continue;
          const i0 = i < 0 ? 0 : N;
          const j0 = j < 0 ? 0 : N;
          set(i, j, at(i, j0) + at(i0, j) - at(i0, j0));
        }
      }
    }
  }

  /** Grid height (metres) at integer (i, j), -2 <= i, j <= N + 2 (ghosts included). */
  raw(face: number, i: number, j: number): number {
    return this.h[face][(j + PAD) * W + i + PAD];
  }

  /** Bilinear height of the game grid at (face, s, t), metres (inside 0..N). */
  linear(face: number, s: number, t: number): number {
    const i = Math.min(N - 1, Math.max(0, Math.floor(s)));
    const j = Math.min(N - 1, Math.max(0, Math.floor(t)));
    const fx = s - i, fy = t - j;
    const a = this.h[face];
    const b = (j + PAD) * W + i + PAD;
    return (a[b] * (1 - fx) + a[b + 1] * fx) * (1 - fy) + (a[b + W] * (1 - fx) + a[b + W + 1] * fx) * fy;
  }

  /** Smooth (Catmull-Rom) height of the game grid at (face, s, t), metres (step 168: with the exact paths). No detail noise. */
  smooth(face: number, s: number, t: number): number {
    const h = this.curve(this.h, face, s, t);
    if (!this.ramps || !this.bareH || !this.nearRamp(face, s, t)) return h;
    const d = this.rdir;
    cubeToDir(face, s, t, d);
    return this.withRamps(h, this.curve(this.bareH, face, s, t), d[0], d[1], d[2], 0);
  }

  /** Step 168: the paths over the four grid points round (face, s, t) and their shares, into rampN and rampW. */
  private nearRamp(face: number, s: number, t: number): boolean {
    const own = (this.ramps as RampGrid).own[face];
    const i = Math.min(N - 1, Math.max(0, Math.floor(s))), j = Math.min(N - 1, Math.max(0, Math.floor(t)));
    const o = j * (N + 1) + i, n = this.rampN, w = this.rampW;
    n[0] = own[o]; n[1] = own[o + 1]; n[2] = own[o + N + 1]; n[3] = own[o + N + 2];
    if (n[0] + n[1] + n[2] + n[3] === 0) return false;
    const fx = Math.min(1, Math.max(0, s - i)), fy = Math.min(1, Math.max(0, t - j));
    w[0] = (1 - fx) * (1 - fy); w[1] = fx * (1 - fy); w[2] = (1 - fx) * fy; w[3] = fx * fy;
    return true;
  }

  /** Height h with the paths found by nearRamp in its place, over ground `bare` high; rough: a little unevenness on top. */
  private withRamps(h: number, bare: number, dx: number, dy: number, dz: number, rough: number): number {
    const n = this.rampN, w = this.rampW, list = (this.ramps as RampGrid).list;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      if (w[k] === 0) continue;
      if (!n[k]) {
        sum += w[k] * h;
        continue;
      }
      // Corners under the same path (nearly always all four) share one look-up.
      let share = w[k];
      for (let m = k + 1; m < 4; m++)
        if (n[m] === n[k]) {
          share += w[m];
          w[m] = 0;
        }
      sum += share * rampHeight(list, n[k] - 1, dx * R, dy * R, dz * R, bare, rough);
    }
    return sum;
  }

  private curve(h: readonly Float32Array[], face: number, s: number, t: number): number {
    let i = Math.floor(s);
    let j = Math.floor(t);
    if (i > N) i = N;
    if (j > N) j = N;
    if (i < -1) i = -1;
    if (j < -1) j = -1;
    const wx = this.wx;
    const wy = this.wy;
    crw(s - i, wx);
    crw(t - j, wy);
    const a = h[face];
    let base = (j - 1 + PAD) * W + (i - 1 + PAD);
    let sum = 0;
    for (let r = 0; r < 4; r++) {
      sum += wy[r] * (wx[0] * a[base] + wx[1] * a[base + 1] + wx[2] * a[base + 2] + wx[3] * a[base + 3]);
      base += W;
    }
    return sum;
  }

  /** Drawn height at (face, s, t) whose unit direction is (dx, dy, dz): smooth grid + detail. */
  hDraw(face: number, s: number, t: number, dx: number, dy: number, dz: number): number {
    const plot = this.plotAt(face, s, t);
    // On a building plot the ground is straight between the levelled points (the smooth curve would overshoot
    // next to a slope and leave the level floor a few centimetres off).
    const c = this.curve(this.h, face, s, t);
    const h = plot > 0 ? c * (1 - plot) + this.linear(face, s, t) * plot : c;
    const st = this.steepAt(face, s, t);
    const flat = 1 - plot;
    if (flat === 0) return h;
    const detail = detailAt(dx, dy, dz);
    const drawn = h + flat * (detail + (st > 0.001 ? st * cliffDetail(dx, dy, dz, h) : 0));
    if (!this.ramps || !this.bareH || !this.bareSteep || !this.nearRamp(face, s, t)) return drawn;
    // Step 168: a Rising Path: its exact shape on the ground there was, its top almost even.
    const b = this.curve(this.bareH, face, s, t), bs = this.steepAt(face, s, t, this.bareSteep);
    const bare = b + detail + (bs > 0.001 ? bs * cliffDetail(dx, dy, dz, b) : 0);
    return drawn + flat * (this.withRamps(drawn, bare, dx, dy, dz, detail * 0.35) - drawn);
  }

  /** Drawn height at a unit direction. */
  hDrawDir(dx: number, dy: number, dz: number): number {
    const f = dirToFace(dx, dy, dz, this.fst);
    return this.hDraw(f.face, f.s, f.t, dx, dy, dz);
  }

  /** Height of a finest-lattice vertex (face, li x FINE_STEP, lj x FINE_STEP): exactly what the mesh uses. */
  latticeHeight(face: number, li: number, lj: number): number {
    const s = li * FINE_STEP;
    const t = lj * FINE_STEP;
    const d = this.dir;
    cubeToDir(face, s, t, d);
    return this.hDraw(face, s, t, d[0], d[1], d[2]);
  }

  /** Position (metres, planet centre at the origin) of a finest-lattice vertex, written into out[o..o+2]. */
  private latticeVertex(face: number, li: number, lj: number, out: Float64Array, o: number): void {
    const h = this.latticeHeight(face, li, lj);
    const d = this.dir;
    out[o] = d[0] * (R + h);
    out[o + 1] = d[1] * (R + h);
    out[o + 2] = d[2] * (R + h);
  }

  /** latticeVertex, kept from the last time it was asked for. */
  private corner(face: number, li: number, lj: number, out: Float64Array, o: number): void {
    const key = (face * (FINE_COUNT + 1) + lj) * (FINE_COUNT + 1) + li;
    const k = key & (KEPT - 1), a = this.keptAt, b = k * 3;
    if (this.keptKey[k] !== key) {
      this.latticeVertex(face, li, lj, a, b);
      this.keptKey[k] = key;
    }
    out[o] = a[b];
    out[o + 1] = a[b + 1];
    out[o + 2] = a[b + 2];
  }

  /**
   * Ground height (metres above sea level) at (face, s, t) on the finest terrain mesh: where the ray from the
   * planet centre through (face, s, t) meets the flat triangle of the finest lattice, diagonal (0,0)-(1,1), the
   * same split the mesh uses. (Interpolating the heights in grid coordinates instead is off by up to ~15 cm on
   * steep ground on the 200 m planet, where a triangle spans a larger angle.)
   */
  groundAt(face: number, s: number, t: number): number {
    const S = s / FINE_STEP;
    const T = t / FINE_STEP;
    const MAXL = FINE_COUNT - 1;
    let i0 = Math.floor(S);
    let j0 = Math.floor(T);
    if (i0 > MAXL) i0 = MAXL;
    if (j0 > MAXL) j0 = MAXL;
    if (i0 < 0) i0 = 0;
    if (j0 < 0) j0 = 0;
    const fx = S - i0;
    const fy = T - j0;
    const v = this.tri;
    this.corner(face, i0, j0, v, 0);
    this.corner(face, i0 + 1, j0 + 1, v, 3);
    if (fx >= fy) this.corner(face, i0 + 1, j0, v, 6);
    else this.corner(face, i0, j0 + 1, v, 6);
    // Plane of the triangle: n = (B - A) x (C - A); the ray q (unit) meets it at distance n.A / n.q.
    const ex = v[3] - v[0], ey = v[4] - v[1], ez = v[5] - v[2];
    const fx2 = v[6] - v[0], fy2 = v[7] - v[1], fz2 = v[8] - v[2];
    const nx = ey * fz2 - ez * fy2, ny = ez * fx2 - ex * fz2, nz = ex * fy2 - ey * fx2;
    const q = this.dir;
    cubeToDir(face, s, t, q);
    const den = nx * q[0] + ny * q[1] + nz * q[2];
    const num = nx * v[0] + ny * v[1] + nz * v[2];
    if (Math.abs(den) < 1e-12) return Math.hypot(v[0], v[1], v[2]) - R;
    return num / den - R;
  }

  /** groundAt for a direction (need not be unit length). */
  groundDir(x: number, y: number, z: number): number {
    const f = dirToFace(x, y, z, this.fst);
    return this.groundAt(f.face, f.s, f.t);
  }
}

export { pointIndex };
