/**
 * Step 12a: where the ground is volcanic, for the terrain shader. A small cube map (VOLC_N texels a face, about
 * 1.2 m each) painted from the rules: red = volcanic rock (a Fire Mountain's cone or cooled lava), green = lava heat
 * (1 fresh, 0 cold), blue = live Sinking Mire (step 14e). The shader turns it into three materials: lava (hot), cooling crust (orange cracks going dark
 * red) and black basalt. Painted on the CPU when the rules' lava changes, at most every PAINT_MS.
 *
 * Its texel layout matches sea.ts's bakeHeightCube (the same direction for each texel), so cubeTexture(p) finds it.
 */
import * as THREE from 'three/webgpu';
import { PLANET_RADIUS_M } from '../sim/planetConstants';

export const VOLC_N = 256;
const PAINT_MS = 200;
/** The same while a mountain breaks through, and how far from its middle that counts (m). */
const RISE_MS = 66, RISE_FAR = 34;

/** Face and texel (fractional) of a unit direction, in bakeHeightCube's layout. */
export function cubeTexel(x: number, y: number, z: number, n = VOLC_N): [number, number, number] {
  // bakeHeightCube stores the world direction (-sx, sy, sz) at the texel whose standard cube direction is s.
  const sx = -x, sy = y, sz = z;
  const ax = Math.abs(sx), ay = Math.abs(sy), az = Math.abs(sz);
  let f: number, sc: number, tc: number;
  if (ax >= ay && ax >= az) {
    if (sx > 0) { f = 0; sc = -sz / ax; tc = -sy / ax; } else { f = 1; sc = sz / ax; tc = -sy / ax; }
  } else if (ay >= az) {
    if (sy > 0) { f = 2; sc = sx / ay; tc = sz / ay; } else { f = 3; sc = sx / ay; tc = -sz / ay; }
  } else if (sz > 0) { f = 4; sc = sx / az; tc = -sy / az; } else { f = 5; sc = -sx / az; tc = -sy / az; }
  return [f, ((sc + 1) / 2) * n - 0.5, ((tc + 1) / 2) * n - 0.5];
}

export class VolcanicMap {
  readonly cube: THREE.CubeTexture;
  private readonly faces: Uint8Array[] = [];
  private readonly images: THREE.DataTexture[] = [];
  /**
   * Step 256: where a Fire Mountain breaks through just now: its middle (unit), and how far out (m) the turf has split.
   * The rules make all of it rock at once; new rock farther out is painted only when the crack gets there.
   */
  rising: { x: number; y: number; z: number; out: number }[] = [];
  private readonly shown = new Set<number>();
  private held = false;
  private seen = -1;
  private at = -1e9;
  /** Points painted last time (cleared before the next paint). */
  private dirty: number[] = [];
  /** Faces that had mire last paint (cleared again even when the mire is gone). */
  private readonly mireFaces = new Set<number>();
  /** Last paint's cost (ms) and the points painted. */
  lastMs = 0;
  lastPoints = 0;

  constructor() {
    for (let f = 0; f < 6; f++) {
      const d = new Uint8Array(VOLC_N * VOLC_N * 4);
      this.faces.push(d);
      const t = new THREE.DataTexture(d, VOLC_N, VOLC_N, THREE.RGBAFormat, THREE.UnsignedByteType);
      this.images.push(t);
    }
    this.cube = new THREE.CubeTexture(this.images as unknown as HTMLImageElement[]);
    this.cube.format = THREE.RGBAFormat;
    this.cube.type = THREE.UnsignedByteType;
    this.cube.magFilter = THREE.LinearFilter;
    this.cube.minFilter = THREE.LinearFilter;
    this.cube.generateMipmaps = false;
    this.cube.colorSpace = THREE.NoColorSpace;
    this.cube.needsUpdate = true;
  }

  /**
   * Repaints from the rules when their lava changed (version), at most every PAINT_MS. pos: grid point positions
   * (sphere units); rock / heat per point (heatMax = fresh).
   */
  update(now: number, version: number, pos: Int32Array, rock: Uint8Array, heat: Int16Array, heatMax: number, pts: readonly number[], mire?: Int32Array, mirePts: readonly number[] = []): boolean {
    const up = this.rising.length > 0;
    if (!((up || this.held) && now - this.at >= RISE_MS) && (version === this.seen || now - this.at < PAINT_MS)) return false;
    this.held = up;
    const t0 = performance.now();
    this.seen = version;
    this.at = now;
    // Only faces with volcanic ground are cleared and painted again (rock never goes away, so the rest stay empty).
    const used = new Set<number>(this.mireFaces);
    this.mireFaces.clear();
    for (const p of [...pts, ...mirePts]) {
      const x = pos[p * 3], y = pos[p * 3 + 1], z = pos[p * 3 + 2];
      const l = Math.hypot(x, y, z);
      used.add(cubeTexel(x / l, y / l, z / l)[0]);
    }
    for (const f of used) this.faces[f].fill(0);
    let n = 0;
    const R2 = 2.2; // splat radius, texels (the grid points are about 2.5 texels apart)
    // Only points that ever had rock or lava (every lava cell is given rock when it is reached).
    for (const p of pts) {
      if (!rock[p] && !heat[p]) continue;
      n++;
      const x = pos[p * 3], y = pos[p * 3 + 1], z = pos[p * 3 + 2];
      const l = Math.hypot(x, y, z);
      if (up && !this.shown.has(p) && this.rising.some((m) => { const d = Math.hypot(x / l - m.x, y / l - m.y, z / l - m.z) * PLANET_RADIUS_M; return d < RISE_FAR && d > m.out; })) continue;
      this.shown.add(p);
      const [f, ti, tj] = cubeTexel(x / l, y / l, z / l);
      const d = this.faces[f];
      const r = rock[p] ? 255 : 0;
      const g = Math.round((255 * heat[p]) / heatMax);
      for (let j = Math.max(0, Math.floor(tj - R2)); j <= Math.min(VOLC_N - 1, Math.ceil(tj + R2)); j++)
        for (let i = Math.max(0, Math.floor(ti - R2)); i <= Math.min(VOLC_N - 1, Math.ceil(ti + R2)); i++) {
          const w = 1 - Math.hypot(i - ti, j - tj) / (R2 + 0.6);
          if (w <= 0) continue;
          const k = (j * VOLC_N + i) * 4;
          const wv = Math.min(1, w * 1.6);
          d[k] = Math.max(d[k], Math.round(r * wv));
          d[k + 1] = Math.max(d[k + 1], Math.round(g * wv));
        }
    }
    // Step 14e: blue = live Sinking Mire (the shader turns it into wet black mud).
    for (const p of mirePts) {
      if (!mire || !mire[p]) continue;
      n++;
      const x = pos[p * 3], y = pos[p * 3 + 1], z = pos[p * 3 + 2];
      const l = Math.hypot(x, y, z);
      const [f, ti, tj] = cubeTexel(x / l, y / l, z / l);
      this.mireFaces.add(f);
      const d = this.faces[f];
      for (let j = Math.max(0, Math.floor(tj - R2)); j <= Math.min(VOLC_N - 1, Math.ceil(tj + R2)); j++)
        for (let i = Math.max(0, Math.floor(ti - R2)); i <= Math.min(VOLC_N - 1, Math.ceil(ti + R2)); i++) {
          const w = 1 - Math.hypot(i - ti, j - tj) / (R2 + 0.6);
          if (w <= 0) continue;
          const k = (j * VOLC_N + i) * 4 + 2;
          d[k] = Math.max(d[k], Math.round(255 * Math.min(1, w * 1.6)));
        }
    }
    for (const t of this.images) t.needsUpdate = true;
    this.cube.needsUpdate = true;
    void this.dirty;
    this.lastPoints = n;
    this.lastMs = performance.now() - t0;
    return true;
  }
}

/** The one map the terrain shader reads. */
export const volcanic = new VolcanicMap();
