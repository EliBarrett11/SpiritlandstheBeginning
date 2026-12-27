import * as THREE from 'three/webgpu';
import { abs, float, fract, int, select, sin, smoothstep, texture, vec2 } from 'three/tsl';
import { GRID_N } from '../sim/planetConstants';
import { ASHLANDS, EMBERLEAF, FROSTMOOR, GOLDGRASS, GREENWILD, MIREFEN, SALTSHORE, STONECROWN, SUNSCAR } from '../sim/planetSettings';
import type { ShoreShapes } from '../sim/shore';
import type { TerrainMap } from '../sim/terrainMap';
import { seaTime, texelDir } from './sea';
import { dirToFace, type FaceST } from './terrainMath';
import { uniform } from './sharedUniforms';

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
 * Step 79 (terrain types): where each terrain is, for the ground shader and the ground cover, as cube faces baked once
 * from the rules' terrain map: red = Sunscar, green = Greenwild (step 82), blue = Goldgrass (step 84), alpha = Frostmoor
 * (step 86) (0..1, soft at borders). Only made on a planet that has a terrain other than Greenwood, so a Classic planet's ground is unchanged.
 */
export class TerrainKindMap {
  /**
   * One texture for all the terrains. (Until step 99b each group was a cube map of its own; with all three the ground
   * shader read 18 textures at High and Ultra, and WebGPU allows 16: Chrome refused it and the ground was not drawn.)
   */
  readonly map: THREE.DataArrayTexture;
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
  /**
   * Step 90: the same for Mirefen. The first group's four channels are all used, so the wave-2 terrains get a second group
   * (red = Mirefen; green Ashlands, blue Emberleaf, alpha Stonecrown), made only when the planet has one.
   */
  readonly mire: Float32Array[] = [];
  readonly hasMire: boolean;
  /** Step 92: the same for the Ashlands (second group, green). */
  readonly ash: Float32Array[] = [];
  readonly hasAsh: boolean;
  /** Step 94: the same for Emberleaf (second group, blue). */
  readonly ember: Float32Array[] = [];
  readonly hasEmber: boolean;
  /** Step 96: the same for Stonecrown (second group, alpha). */
  readonly stone: Float32Array[] = [];
  readonly hasStone: boolean;
  /**
   * Step 98: Saltshore, in a third group (made only when the planet has it): red = its weight, green = how far behind the
   * dunes (0 on the open beach, 1 where the land behind takes over), blue = the rock shelves at the ends of the beaches.
   */
  readonly salt: Float32Array[] = [];
  readonly saltBack: Float32Array[] = [];
  readonly saltRock: Float32Array[] = [];
  readonly hasSalt: boolean;
  /** The group (six layers each) of the wave-2 terrains and of Saltshore; -1 when the planet has none. */
  private readonly group2: number;
  private readonly group3: number;

  constructor(map: TerrainMap, shore: ShoreShapes | null = null) {
    this.hasDesert = this.soften(map, SUNSCAR, this.desert);
    this.hasJungle = this.soften(map, GREENWILD, this.jungle);
    this.hasSavanna = this.soften(map, GOLDGRASS, this.savanna);
    this.hasTundra = this.soften(map, FROSTMOOR, this.tundra);
    this.hasMire = this.soften(map, MIREFEN, this.mire);
    this.hasAsh = this.soften(map, ASHLANDS, this.ash);
    this.hasEmber = this.soften(map, EMBERLEAF, this.ember);
    this.hasStone = this.soften(map, STONECROWN, this.stone);
    // (Its border is sharper than the others': the strip is only some 25 cells wide.)
    this.hasSalt = this.soften(map, SALTSHORE, this.salt, 2);
    if (this.hasSalt) {
      const P = S * S;
      for (let f = 0; f < 6; f++) {
        const back = new Float32Array(P), rock = new Float32Array(P);
        for (let k = 0; k < P; k++) {
          const c = (shore?.coastCm[f * P + k] ?? 0) / 100, st = shore?.strip?.[f * P + k] ?? 1024;
          const b = Math.min(1, Math.max(0, (c - 16) / 11));
          back[k] = b * b * (3 - 2 * b);
          rock[k] = c > 14 || c < -24 ? 0 : Math.max(0, 1 - Math.abs(st - 330) / 300);
        }
        this.saltBack.push(back);
        this.saltRock.push(rock);
      }
    }
    const groups = [(f: number, s: number, t: number) => [this.desertAt(f, s, t), this.jungleAt(f, s, t), this.savannaAt(f, s, t), this.tundraAt(f, s, t)]];
    const wave2 = this.hasMire || this.hasAsh || this.hasEmber || this.hasStone;
    this.group2 = wave2 ? groups.push((f, s, t) => [this.hasMire ? this.mireAt(f, s, t) : 0, this.hasAsh ? this.ashAt(f, s, t) : 0, this.hasEmber ? this.emberAt(f, s, t) : 0, this.hasStone ? this.stoneAt(f, s, t) : 0]) - 1 : -1;
    this.group3 = this.hasSalt ? groups.push((f, s, t) => [this.saltAt(f, s, t), this.saltBackAt(f, s, t), this.at(this.saltRock, f, s, t), 0]) - 1 : -1;
    this.map = this.bake(groups);
  }

  /**
   * The map: a texture array (RGBA8, linear, no mips), six cube faces for each group of four weights. Every face has a
   * one-texel rim that holds its neighbours' weights, so filtering runs smoothly across the cube's edges.
   */
  private bake(groups: ((face: number, s: number, t: number) => number[])[]): THREE.DataArrayTexture {
    const n = CUBE + 2;
    const d = new Uint8Array(n * n * 4 * 6 * groups.length);
    const st: FaceST = { face: 0, s: 0, t: 0 };
    for (let f = 0; f < 6; f++)
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const dir = texelDir(f, i - 1, j - 1, CUBE);
          const q = dirToFace(dir[0], dir[1], dir[2], st);
          for (let g = 0; g < groups.length; g++) {
            const w = groups[g](q.face, q.s, q.t);
            const at = (((g * 6 + f) * n + j) * n + i) * 4;
            for (let c = 0; c < 4; c++) d[at + c] = Math.round(255 * w[c]);
          }
        }
    const tex = new THREE.DataArrayTexture(d, n, n, 6 * groups.length);
    tex.format = THREE.RGBAFormat;
    tex.type = THREE.UnsignedByteType;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.name = 'terrain-kinds';
    tex.needsUpdate = true;
    return tex;
  }

  /** One terrain's weight per face and point (box-blurred), into out; true if the planet has any of it. */
  private soften(map: TerrainMap, which: number, out: Float32Array[], soft = SOFT): boolean {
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
      const n = 2 * soft + 1;
      for (let pass = 0; pass < 2; pass++) {
        const b = new Float32Array(S * S), c = new Float32Array(S * S);
        for (let j = 0; j < S; j++)
          for (let i = 0; i < S; i++) {
            let sum = 0;
            for (let d = -soft; d <= soft; d++) sum += a[j * S + Math.min(S - 1, Math.max(0, i + d))];
            b[j * S + i] = sum / n;
          }
        for (let j = 0; j < S; j++)
          for (let i = 0; i < S; i++) {
            let sum = 0;
            for (let d = -soft; d <= soft; d++) sum += b[Math.min(S - 1, Math.max(0, j + d)) * S + i];
            c[j * S + i] = sum / n;
          }
        a = c;
      }
      out.push(a);
    }
    return any;
  }

  /** Step 101: the share (0..1) that is none of the terrains with weather of their own to come: Greenwood, where it rains. */
  plainAt(face: number, s: number, t: number): number {
    const own = this.desertAt(face, s, t) + this.jungleAt(face, s, t) + this.savannaAt(face, s, t) + this.tundraAt(face, s, t)
      + this.mireAt(face, s, t) + this.ashAt(face, s, t) + this.emberAt(face, s, t) + this.stoneAt(face, s, t);
    return Math.min(1, Math.max(0, 1 - own));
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

  /** Step 90: Mirefen weight (0..1) at grid position (face, s, t), bilinear. */
  mireAt(face: number, s: number, t: number): number {
    return this.at(this.mire, face, s, t);
  }

  /** Step 92: Ashlands weight (0..1) at grid position (face, s, t), bilinear. */
  ashAt(face: number, s: number, t: number): number {
    return this.at(this.ash, face, s, t);
  }

  /** Step 94: Emberleaf weight (0..1) at grid position (face, s, t), bilinear. */
  emberAt(face: number, s: number, t: number): number {
    return this.at(this.ember, face, s, t);
  }

  /** Step 96: Stonecrown weight (0..1) at grid position (face, s, t), bilinear. */
  stoneAt(face: number, s: number, t: number): number {
    return this.at(this.stone, face, s, t);
  }

  /** Step 98: Saltshore weight (0..1) at grid position (face, s, t), bilinear; and how far behind the dunes (0..1). */
  saltAt(face: number, s: number, t: number): number {
    return this.at(this.salt, face, s, t);
  }
  saltBackAt(face: number, s: number, t: number): number {
    return this.at(this.saltBack, face, s, t);
  }

  private at(w: Float32Array[], face: number, s: number, t: number): number {
    const lv = w[face];
    const ss = Math.min(GRID_N - 1e-6, Math.max(0, s)), tt = Math.min(GRID_N - 1e-6, Math.max(0, t));
    const a = Math.floor(ss), b = Math.floor(tt), u = ss - a, v = tt - b;
    const k = b * S + a;
    return lv[k] * (1 - u) * (1 - v) + lv[k + 1] * u * (1 - v) + lv[k + S] * (1 - u) * v + lv[k + S + 1] * u * v;
  }

  /** Where a world direction node falls in the map: the cube face and the place on it (the inverse of texelDir). */
  private spot(up: N): { face: N; uv: N } {
    const x = up.x.negate(), y = up.y, z = up.z;
    const ax = abs(x), ay = abs(y), az = abs(z);
    const onX = ax.greaterThanEqual(ay).and(ax.greaterThanEqual(az)), onY = ay.greaterThanEqual(az);
    const pick = (a: N, b: N, c: N): N => (select as N)(onX, a, (select as N)(onY, b, c));
    const side = (v: N, plus: number): N => (select as N)(v.greaterThanEqual(0), float(plus), float(plus + 1));
    const sg = (v: N): N => (select as N)(v.greaterThanEqual(0), float(1), float(-1));
    const sc = pick(z.mul(sg(x)).negate(), x, x.mul(sg(z)));
    const tc = pick(y.negate(), z.mul(sg(y)), y.negate());
    const uv = (vec2 as N)(sc, tc).div(pick(ax, ay, az)).mul(0.5).add(0.5).mul(CUBE).add(1).div(CUBE + 2);
    return { face: pick(side(x, 0), side(y, 2), side(z, 4)).toVar(), uv: uv.toVar() };
  }

  private read(q: { face: N; uv: N }, group: number): N {
    return (texture as any)(this.map, q.uv).depth((int as N)(q.face.add(group * 6 + 0.5))).level(0);
  }

  /** Step 98: Saltshore's weight, back share and rock share at a world direction node (only on a planet with Saltshore). */
  sampleSalt(up: N): { salt: N; back: N; rock: N } {
    if (this.group3 < 0) return { salt: float(0), back: float(0), rock: float(0) };
    const c = this.read(this.spot(up), this.group3);
    return { salt: c.r, back: c.g, rock: c.b };
  }

  /** The weights at a world direction node: desert = Sunscar 0..1, jungle = Greenwild 0..1. (Call it once per shader: each call reads the map again.) */
  sample(up: N): { desert: N; jungle: N; savanna: N; tundra: N; mire: N; ash: N; ember: N; stone: N } {
    const q = this.spot(up);
    const c = this.read(q, 0);
    const c2 = this.group2 >= 0 ? this.read(q, this.group2) : null;
    return { desert: c.r, jungle: c.g, savanna: c.b, tundra: c.a, mire: c2 && this.hasMire ? c2.r : float(0), ash: c2 && this.hasAsh ? c2.g : float(0), ember: c2 && this.hasEmber ? c2.b : float(0), stone: c2 && this.hasStone ? c2.a : float(0) };
  }
}

/**
 * Step 90: the fen's low mist. Over the Mirefen a white mist lies on the water and the mud, a metre or two deep,
 * drifting in banks: the ground and water shaders (terrainMaterial.ts, sea.ts) fade what lies under ~2.5 m above the
 * water into it with distance, so trees and hills stand up out of it. (Not a screen effect: that needs the depth of
 * every leaf card, which the depth pass does not have.) main.ts sets the strength (0 elsewhere and from high up) and
 * the colour.
 */
export const fenMistU = { strength: uniform(0), colour: uniform(new THREE.Color(0.62, 0.66, 0.64)) };

/** The mist's share (0..1) at a point h metres above the water, dist metres from the camera (p: world position). */
export function fenMist(p: N, h: N, dist: N): N {
  const bank = (sin as N)(p.x.mul(0.045)).mul((sin as N)(p.z.mul(0.037).add(p.y.mul(0.02)))).mul(0.35).add(0.75);
  return (smoothstep as N)(2.6, 0.3, h).mul((smoothstep as N)(6, 110, dist)).mul(bank).mul(fenMistU.strength);
}

/**
 * Step 98: the wash on Saltshore's beaches: every 7.5 s or so a wave runs up the sand and slides back, the rhythm
 * drifting along the coast. The sea's surface rises and falls by this many metres in the shallows (sea.ts) and the sand
 * it reached stays dark behind it (terrainMaterial.ts). p: world position.
 */
export function washPhase(p: N): N {
  return (fract as N)(seaTime.mul(1 / 7.5).add((sin as N)(p.x.mul(0.09).add(p.y.mul(0.05))).mul(0.55)).add((sin as N)(p.z.mul(0.083).sub(p.y.mul(0.06)).add(1.7)).mul(0.5)));
}
export function washRise(p: N): N {
  const ph = washPhase(p);
  return (smoothstep as N)(0, 0.24, ph).mul(float(1).sub((smoothstep as N)(0.27, 0.9, ph))).mul(WASH_M).sub(0.05);
}
/** How high up the sand is still wet from the last wave (m): it follows the wave up, and dries back more slowly. */
export function washWet(p: N): N {
  const ph = washPhase(p);
  return (smoothstep as N)(0, 0.24, ph).mul(float(1).sub((smoothstep as N)(0.4, 1, ph).mul(0.8))).mul(WASH_M);
}
export const WASH_M = 0.34;

let current: TerrainKindMap | null = null;
/** main sets the map (only on a planet with a terrain other than Greenwood) before the ground material is made. */
export function setTerrainKinds(m: TerrainKindMap | null): void {
  current = m;
}
export function terrainKinds(): TerrainKindMap | null {
  return current;
}
