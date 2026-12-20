import * as THREE from 'three/webgpu';
import { cubeTexture } from 'three/tsl';
import type { LakeSet } from '../sim/lakes';
import { GRID_N } from '../sim/planetConstants';
import { dirToFace, type FaceST } from './terrainMath';
import { texelDir } from './sea';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Texels per cube face edge of the inland-water map (about 1.6 m at a face centre). */
const CUBE = 192;
const S = GRID_N + 1;

/**
 * Steps 65-66: the inland water (hill lakes and rivers) for the ground shader, as a cube map: red = the water's
 * level above the sea (m) at points the water holds (its water and a one-cell shore band round it), 0 elsewhere;
 * green = 1 there. The ground measures its height from that level, so a lake or river bed is drawn like the sea
 * bed (sand and mud, darkened and tinted through the water) and its shore gets wet sand; outside it nothing changes.
 */
export class InlandWaterMap {
  readonly cube: THREE.CubeTexture;
  private readonly data: Uint16Array[] = [];
  private readonly sigs: number[] = [];
  private lastBake = -1e9;

  constructor(private readonly water: LakeSet, private readonly heights: Int32Array[], private readonly rivers: { points: number[] }[]) {
    const images: THREE.DataTexture[] = [];
    for (let f = 0; f < 6; f++) {
      const d = new Uint16Array(CUBE * CUBE * 4);
      this.data.push(d);
      images.push(new THREE.DataTexture(d, CUBE, CUBE, THREE.RGBAFormat, THREE.HalfFloatType));
    }
    const cube = new THREE.CubeTexture(images as unknown as HTMLImageElement[]);
    cube.format = THREE.RGBAFormat;
    cube.type = THREE.HalfFloatType;
    cube.magFilter = THREE.LinearFilter;
    cube.minFilter = THREE.LinearFilter;
    cube.generateMipmaps = false;
    this.cube = cube;
    this.bake();
  }

  /**
   * The shift (m) and the inland-water mask (0..1) at a world direction node; river: 1 where that water is a river's;
   * banks: 1 within about two cells of a river's water (its bank slopes, step 67).
   */
  sample(up: N): { shift: N; area: N; river: N; banks: N } {
    const c = (cubeTexture as any)(this.cube, up).level(0);
    return { shift: c.r, area: c.g.clamp(0, 1), river: c.b.clamp(0, 1), banks: c.a.clamp(0, 1) };
  }

  private signature(): number {
    let s = 0;
    for (const l of this.water.list) s = (s * 31 + l.level * 4096 + l.points.length) | 0;
    for (const r of this.rivers) s = (s * 31 + r.points.length) | 0;
    return s;
  }

  /** Bakes again when a lake rose or drained (at most twice a second while it moves). */
  update(nowMs: number): void {
    const sig = this.signature();
    if (sig === this.sigs[0] || nowMs - this.lastBake < 500) return;
    this.lastBake = nowMs;
    this.bake();
  }

  private bake(): void {
    this.sigs[0] = this.signature();
    const st: FaceST = { face: 0, s: 0, t: 0 };
    const H = this.heights;
    // Step 67: river points, and the points within two cells of them (their banks).
    const isRiver: Uint8Array[] = [], nearRiver: Uint8Array[] = [];
    for (let f = 0; f < 6; f++) {
      const ow = this.water.owner[f];
      const r = new Uint8Array(S * S), b = new Uint8Array(S * S);
      for (let k = 0; k < S * S; k++) if (ow[k] >= 100) r[k] = 1;
      for (let k = 0; k < S * S; k++) {
        if (!r[k]) continue;
        const i0 = k % S, j0 = (k / S) | 0;
        for (let dj = -2; dj <= 2; dj++)
          for (let di = -2; di <= 2; di++) {
            const i = i0 + di, j = j0 + dj;
            if (i >= 0 && j >= 0 && i < S && j < S && di * di + dj * dj <= 5) b[j * S + i] = 1;
          }
      }
      isRiver.push(r);
      nearRiver.push(b);
    }
    for (let f = 0; f < 6; f++) {
      const d = this.data[f];
      let any = false;
      for (let j = 0; j < CUBE; j++)
        for (let i = 0; i < CUBE; i++) {
          const dir = texelDir(f, i, j, CUBE);
          const q = dirToFace(dir[0], dir[1], dir[2], st);
          const lv = this.water.level[q.face];
          const s = Math.min(GRID_N - 1e-6, Math.max(0, q.s)), t = Math.min(GRID_N - 1e-6, Math.max(0, q.t));
          const a = Math.floor(s), b = Math.floor(t), u = s - a, v = t - b;
          const k = b * S + a;
          const l00 = lv[k], l10 = lv[k + 1], l01 = lv[k + S], l11 = lv[k + S + 1];
          let shift = 0, area = 0, river = 0;
          const w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v;
          const rv = isRiver[q.face], nb = nearRiver[q.face];
          const banks = nb[k] * w00 + nb[k + 1] * w10 + nb[k + S] * w01 + nb[k + S + 1] * w11;
          if (l00 || l10 || l01 || l11) {
            area = (l00 ? w00 : 0) + (l10 ? w10 : 0) + (l01 ? w01 : 0) + (l11 ? w11 : 0);
            // The level of the held corners (a held corner's level stands in for the others), in metres.
            const sum = l00 * w00 + l10 * w10 + l01 * w01 + l11 * w11;
            shift = area > 0 ? (sum / area / 100) * Math.min(1, area * 1.6) : 0;
            river = area > 0 ? (rv[k] * w00 + rv[k + 1] * w10 + rv[k + S] * w01 + rv[k + S + 1] * w11) / area : 0;
            any = true;
          }
          const o = (j * CUBE + i) * 4;
          d[o] = THREE.DataUtils.toHalfFloat(shift);
          d[o + 1] = THREE.DataUtils.toHalfFloat(area);
          d[o + 2] = THREE.DataUtils.toHalfFloat(river);
          d[o + 3] = THREE.DataUtils.toHalfFloat(banks);
        }
      void any;
      void H;
    }
    for (const img of this.cube.images as unknown as THREE.DataTexture[]) img.needsUpdate = true;
    this.cube.needsUpdate = true;
  }
}

let current: InlandWaterMap | null = null;
/** main sets the map before the ground material is made. */
export function setInlandWater(m: InlandWaterMap): void {
  current = m;
}
export function inlandWater(): InlandWaterMap | null {
  return current;
}
