import * as THREE from 'three/webgpu';
import { cubeTexture } from 'three/tsl';
import { GRID_N } from '../sim/planetConstants';
import { FROSTMOOR, GOLDGRASS, GREENWILD, SUNSCAR } from '../sim/planetSettings';
import type { TerrainMap } from '../sim/terrainMap';
import { texelDir } from './sea';
import { dirToFace, type FaceST } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Texels per cube face edge (about 2.4 m at a face centre: borders are soft and wobbled in the shader anyway). */
const CUBE = 128;
const S = GRID_N + 1;
/**
 * Grid cells (about 3 m each) the border between terrains is softened over. Step 89: 4 (two passes: a ramp about 16
 * cells, ~48 m, wide), and the shader breaks that ramp into wobbling patches, so terrains blend over 30-50 m.
 */
const SOFT = 4;

/**
 * Step 79 (terrain types): where each terrain is, for the ground shader and the ground cover, as a cube map baked once
 * from the rules' terrain map: red = Sunscar, green = Greenwild (step 82), blue = Goldgrass (step 84), alpha = Frostmoor
 * (step 86) (0..1, soft at borders). Only made on a planet that has a terrain other than Greenwood, so a Classic planet's ground is unchanged.
 */
export class TerrainKindMap {
  readonly cube: THREE.CubeTexture;
  /** Per face, per grid point: Sunscar weight 0..1 (softened). */
  readonly desert: Float32Array[] = [];
  readonly hasDesert: boolean;
  /** Step 82: the same for Greenwild. */
  readonly jungle: Float32Array[] = [];
  readonly hasJungle: boolean;
  /** Step 84: the same for Goldgrass (blue channel). */
  readonly savanna: Float32Array[] = [];
  readonly hasSavanna: boolean;
  /** Step 86: the same for Frostmoor (alpha channel). */
  readonly tundra: Float32Array[] = [];
  readonly hasTundra: boolean;

  constructor(map: TerrainMap) {
    this.hasDesert = this.soften(map, SUNSCAR, this.desert);
    this.hasJungle = this.soften(map, GREENWILD, this.jungle);
    this.hasSavanna = this.soften(map, GOLDGRASS, this.savanna);
    this.hasTundra = this.soften(map, FROSTMOOR, this.tundra);
    const images: THREE.DataTexture[] = [];
    const st: FaceST = { face: 0, s: 0, t: 0 };
    for (let f = 0; f < 6; f++) {
      const d = new Uint8Array(CUBE * CUBE * 4);
      for (let j = 0; j < CUBE; j++)
        for (let i = 0; i < CUBE; i++) {
          const dir = texelDir(f, i, j, CUBE);
          const q = dirToFace(dir[0], dir[1], dir[2], st);
          d[(j * CUBE + i) * 4] = Math.round(255 * this.desertAt(q.face, q.s, q.t));
          d[(j * CUBE + i) * 4 + 1] = Math.round(255 * this.jungleAt(q.face, q.s, q.t));
          d[(j * CUBE + i) * 4 + 2] = Math.round(255 * this.savannaAt(q.face, q.s, q.t));
          d[(j * CUBE + i) * 4 + 3] = Math.round(255 * this.tundraAt(q.face, q.s, q.t));
        }
      images.push(new THREE.DataTexture(d, CUBE, CUBE, THREE.RGBAFormat, THREE.UnsignedByteType));
    }
    const cube = new THREE.CubeTexture(images as unknown as HTMLImageElement[]);
    cube.format = THREE.RGBAFormat;
    cube.type = THREE.UnsignedByteType;
    cube.magFilter = THREE.LinearFilter;
    cube.minFilter = THREE.LinearFilter;
    cube.generateMipmaps = false;
    cube.colorSpace = THREE.NoColorSpace;
    for (const img of images) img.needsUpdate = true;
    cube.needsUpdate = true;
    this.cube = cube;
  }

  /** One terrain's weight per face and point (box-blurred), into out; true if the planet has any of it. */
  private soften(map: TerrainMap, which: number, out: Float32Array[]): boolean {
    let any = false;
    for (let f = 0; f < 6; f++) {
      const kind = map.kind[f];
      const raw = new Float32Array(S * S);
      for (let k = 0; k < S * S; k++) if (kind[k] === which) { raw[k] = 1; any = true; }
      // Box blur over SOFT cells each way (twice: a smooth ramp about 4 * SOFT cells wide), one axis at a time.
      let a = raw;
      if (!any) {
        out.push(a);
        continue;
      }
      const n = 2 * SOFT + 1;
      for (let pass = 0; pass < 2; pass++) {
        const b = new Float32Array(S * S), c = new Float32Array(S * S);
        for (let j = 0; j < S; j++)
          for (let i = 0; i < S; i++) {
            let sum = 0;
            for (let d = -SOFT; d <= SOFT; d++) sum += a[j * S + Math.min(S - 1, Math.max(0, i + d))];
            b[j * S + i] = sum / n;
          }
        for (let j = 0; j < S; j++)
          for (let i = 0; i < S; i++) {
            let sum = 0;
            for (let d = -SOFT; d <= SOFT; d++) sum += b[Math.min(S - 1, Math.max(0, j + d)) * S + i];
            c[j * S + i] = sum / n;
          }
        a = c;
      }
      out.push(a);
    }
    return any;
  }

  /** Sunscar weight (0..1) at grid position (face, s, t), bilinear. */
  desertAt(face: number, s: number, t: number): number {
    return this.at(this.desert, face, s, t);
  }

  /** Step 82: Greenwild weight (0..1) at grid position (face, s, t), bilinear. */
  jungleAt(face: number, s: number, t: number): number {
    return this.at(this.jungle, face, s, t);
  }

  /** Step 84: Goldgrass weight (0..1) at grid position (face, s, t), bilinear. */
  savannaAt(face: number, s: number, t: number): number {
    return this.at(this.savanna, face, s, t);
  }

  /** Step 86: Frostmoor weight (0..1) at grid position (face, s, t), bilinear. */
  tundraAt(face: number, s: number, t: number): number {
    return this.at(this.tundra, face, s, t);
  }

  private at(w: Float32Array[], face: number, s: number, t: number): number {
    const lv = w[face];
    const ss = Math.min(GRID_N - 1e-6, Math.max(0, s)), tt = Math.min(GRID_N - 1e-6, Math.max(0, t));
    const a = Math.floor(ss), b = Math.floor(tt), u = ss - a, v = tt - b;
    const k = b * S + a;
    return lv[k] * (1 - u) * (1 - v) + lv[k + 1] * u * (1 - v) + lv[k + S] * (1 - u) * v + lv[k + S + 1] * u * v;
  }

  /** The weights at a world direction node: desert = Sunscar 0..1, jungle = Greenwild 0..1. */
  sample(up: N): { desert: N; jungle: N; savanna: N; tundra: N } {
    const c = (cubeTexture as any)(this.cube, up).level(0);
    return { desert: c.r, jungle: c.g, savanna: c.b, tundra: c.a };
  }
}

let current: TerrainKindMap | null = null;
/** main sets the map (only on a planet with a terrain other than Greenwood) before the ground material is made. */
export function setTerrainKinds(m: TerrainKindMap | null): void {
  current = m;
}
export function terrainKinds(): TerrainKindMap | null {
  return current;
}
