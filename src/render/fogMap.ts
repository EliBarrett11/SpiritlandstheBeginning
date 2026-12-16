/**
 * Step 14c: the fog of war for the drawing. A small cube map (FOG_N texels a face, about 2.5 m each) painted from the
 * rules' vision of the player's tribe: red 255 = seen now, 110 = explored, 0 = never seen. The post pass darkens the
 * picture by it (post.ts). Same texel layout as volcanic.ts (cubeTexel), so cubeTexture(world position) finds it.
 *
 * Each texel's nearest grid point is found once at load; a repaint is then one look-up per texel (only when the
 * rules' vision of the tribe has changed, every 0.4 s).
 */
import * as THREE from 'three/webgpu';
import { cubeTexel } from './volcanic';

export const FOG_N = 128;
export const FOG_SEEN = 255;
export const FOG_KNOWN = 110;

/** The unit direction of texel (i, j) of face f (the inverse of volcanic.ts cubeTexel). */
export function texelDir(f: number, i: number, j: number, n = FOG_N): [number, number, number] {
  const sc = ((i + 0.5) / n) * 2 - 1, tc = ((j + 0.5) / n) * 2 - 1;
  let s: [number, number, number];
  if (f === 0) s = [1, -tc, -sc];
  else if (f === 1) s = [-1, -tc, sc];
  else if (f === 2) s = [sc, 1, tc];
  else if (f === 3) s = [sc, -1, -tc];
  else if (f === 4) s = [sc, -tc, 1];
  else s = [-sc, -tc, -1];
  const l = Math.hypot(s[0], s[1], s[2]);
  return [-s[0] / l, s[1] / l, s[2] / l];
}

/** What the fog map needs of the rules' point graph. */
export interface FogGraph {
  readonly count: number;
  nearest(p: readonly number[], start: number): number;
  locate(p: readonly number[]): number;
}

export class FogMap {
  readonly cube: THREE.CubeTexture;
  private readonly faces: Uint8Array[] = [];
  private readonly images: THREE.DataTexture[] = [];
  /** Per face, per texel: its nearest grid point. */
  private readonly pointOf: Int32Array[] = [];
  private seen = -1;
  /** Last repaint's cost, ms. */
  lastMs = 0;

  constructor(g: FogGraph, sphereUnits: number) {
    for (let f = 0; f < 6; f++) {
      const d = new Uint8Array(FOG_N * FOG_N * 4);
      this.faces.push(d);
      this.images.push(new THREE.DataTexture(d, FOG_N, FOG_N, THREE.RGBAFormat, THREE.UnsignedByteType));
      const t = new Int32Array(FOG_N * FOG_N);
      let prev = -1;
      for (let j = 0; j < FOG_N; j++)
        for (let i = 0; i < FOG_N; i++) {
          const dir = texelDir(f, i, j);
          const p = [Math.round(dir[0] * sphereUnits), Math.round(dir[1] * sphereUnits), Math.round(dir[2] * sphereUnits)];
          prev = prev < 0 || i === 0 ? g.locate(p) : g.nearest(p, prev);
          t[j * FOG_N + i] = prev;
        }
      this.pointOf.push(t);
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

  /** Repaints from the tribe's sight when it changed (version). Returns whether it painted. */
  update(version: number, visible: Uint8Array, explored: Uint8Array): boolean {
    if (version === this.seen) return false;
    const t0 = performance.now();
    this.seen = version;
    for (let f = 0; f < 6; f++) {
      const d = this.faces[f], t = this.pointOf[f];
      for (let k = 0; k < t.length; k++) {
        const p = t[k];
        d[k * 4] = visible[p] ? FOG_SEEN : explored[p] ? FOG_KNOWN : 0;
      }
    }
    for (const img of this.images) img.needsUpdate = true;
    this.cube.needsUpdate = true;
    this.lastMs = performance.now() - t0;
    return true;
  }

  /** The fog at a direction: 1 seen now, FOG_KNOWN / 255 explored, 0 never seen (nearest texel). */
  at(x: number, y: number, z: number): number {
    const l = Math.hypot(x, y, z) || 1;
    const [f, ti, tj] = cubeTexel(x / l, y / l, z / l, FOG_N);
    const i = Math.max(0, Math.min(FOG_N - 1, Math.round(ti))), j = Math.max(0, Math.min(FOG_N - 1, Math.round(tj)));
    return this.faces[f][(j * FOG_N + i) * 4] / 255;
  }

  /** Everything seen (fog off). */
  clear(): void {
    for (const d of this.faces) for (let k = 0; k < d.length; k += 4) d[k] = FOG_SEEN;
    for (const img of this.images) img.needsUpdate = true;
    this.cube.needsUpdate = true;
    this.seen = -1;
  }
}
