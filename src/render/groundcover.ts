import * as THREE from 'three/webgpu';
import { getFile } from './getFile';
import {
  abs, attribute, cos, cross, cubeTexture, dot, float, Fn, fract, int, length, max, mix, normalize, positionGeometry, pow, select, sin,
  smoothstep, step, texture, transformNormalToView, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { GRID_N } from '../sim/planetConstants';
import { decodeBC3, decodeBC5 } from './bcDecode';
import { forestMask, MAT, materialWeights, numOps, snowWeight, earthMask } from './groundRules';
import { seaTime } from './sea';
import { grassVariation } from './terrainLod';
import { cubeToDir, dirToFace, R, valueNoise, type FaceST, type HeightField } from './terrainMath';
import { gustAt, uWind } from './trees';
import { grassWave, sunShade, uHere } from './weather';
import { grassBlast, grassBlight } from './blast';
import { swellGrass, swellLift } from './swell';
import { biteBare } from './hungerGround';
import { quakePlant } from './quakeGround';
import { plantBurnt } from './emberGround';
import { pathBare } from './pathGround';
import { cutDepth } from './cutDepth';
import { volcanic } from './volcanic';
import { fixedArray, uniform } from './sharedUniforms';
import { BIG_GROWS, BIG_PLACES, BIG_THIN, BLOCK, BLOCKS, bigPlantAt } from './bigPlants';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Ground cover (step 5b, render only; grass is not a game resource): meadow grass, small plants, and the code-built
 * thin blades between grass clumps.
 *
 * Placement is fixed to the world: the planet's grid cells (~3 m) around the camera each get a list of instances,
 * made once from a hash of the cell (so the same grass always stands in the same place) and cached. A cell's list
 * follows the ground materials of groundRules.ts (grass where the ground shader paints grass, less and shorter on
 * forest floor and near villages, none on rock, sand, wet sand, scree or village earth). Cells are built nearest
 * first, a slice of time per frame. Per frame the CPU only re-collects the cell lists when the camera has moved.
 *
 * Every instance carries a random rank: the shader keeps it only while the density at its distance is above that
 * rank, and shrinks it into the ground towards the end of the draw distance, so the field thins out and fades into
 * the ground texture with no ring and no pop.
 */

/** Layout written by tools/plantTextures.mjs (public/textures/plants.json). */
interface PlantManifest {
  cardSize: number;
  cards: { name: string; layer: number; aspect: number; base: [number, number]; coverage: number; avgLinear: number[] }[];
  files: Record<'colour' | 'normal', { file: string; format: 'bc3' | 'bc5'; size: number; layers: number; bytes: number; levels: { size: number; offset: number; bytesPerLayer: number }[] }>;
}

export interface PlantTextures {
  manifest: PlantManifest;
  colour: THREE.Texture;
}

export async function loadPlantTextures(renderer: THREE.WebGPURenderer, software: boolean): Promise<PlantTextures> {
  const base = `${import.meta.env.BASE_URL}textures/`;
  const manifest = (await (await getFile(`${base}plants.json`)).json()) as PlantManifest;
  const bc = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true && renderer.hasFeature('texture-compression-bc');
  const info = manifest.files.colour;
  const data = new Uint8Array(await (await getFile(`${base}${info.file}`)).arrayBuffer());
  let tex: THREE.Texture;
  if (bc) {
    const mipmaps = info.levels.map((l) => ({ data: data.subarray(l.offset, l.offset + l.bytesPerLayer * info.layers), width: l.size, height: l.size }));
    tex = new THREE.CompressedArrayTexture(mipmaps as unknown as ImageData[], info.size, info.size, info.layers, THREE.RGBA_S3TC_DXT5_Format);
  } else {
    const l = info.levels[0];
    const out = new Uint8Array(l.size * l.size * 4 * info.layers);
    for (let i = 0; i < info.layers; i++) {
      const src = data.subarray(l.offset + i * l.bytesPerLayer, l.offset + (i + 1) * l.bytesPerLayer);
      decodeBC3(src, l.size, l.size, out.subarray(i * l.size * l.size * 4, (i + 1) * l.size * l.size * 4));
    }
    tex = new THREE.DataArrayTexture(out, l.size, l.size, info.layers);
    tex.generateMipmaps = true;
  }
  void decodeBC5;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = software ? 1 : 4;
  tex.needsUpdate = true;
  tex.name = 'plants-colour';
  return { manifest, colour: tex };
}

// ---------------------------------------------------------------- placement helpers

/** Cheap integer hash to 0..1. */
export function hashU(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Step 65: a hill lake's level (m) over a grid cell (face, i, j) in its area, else 0; main sets it. */
export let hillLakeShift: (face: number, i: number, j: number) => number = () => 0;
export function setHillLakeShift(f: (face: number, i: number, j: number) => number): void {
  hillLakeShift = f;
}

/** Step 79: the Sunscar weight (0..1) at grid position (face, s, t); main sets it on a planet with desert. */
/** Step 87: ground where nothing grows at all (the salt pans), by direction. */
let bareAt: (d: readonly number[]) => boolean = () => false;
export function setBareAt(f: (d: readonly number[]) => boolean): void {
  bareAt = f;
}
export let desertAt: (face: number, s: number, t: number) => number = () => 0;
export function setDesertAt(f: (face: number, s: number, t: number) => number): void {
  desertAt = f;
}
/** Step 82: the Greenwild weight (0..1) at grid position (face, s, t); main sets it on a planet with jungle. */
/** Step 84: the Goldgrass weight (0..1) at grid position (face, s, t); main sets it on a planet with savanna. */
export let savannaAt: (face: number, s: number, t: number) => number = () => 0;
export function setSavannaAt(f: (face: number, s: number, t: number) => number): void {
  savannaAt = f;
}
/** Step 86: the Frostmoor weight (0..1) at grid position (face, s, t); main sets it on a planet with tundra. */
export let tundraAt: (face: number, s: number, t: number) => number = () => 0;
export function setTundraAt(f: (face: number, s: number, t: number) => number): void {
  tundraAt = f;
}
/** Step 90: the Mirefen weight (0..1) at grid position (face, s, t); main sets it on a planet with swamp. */
export let mireAt: (face: number, s: number, t: number) => number = () => 0;
export function setMireAt(f: (face: number, s: number, t: number) => number): void {
  mireAt = f;
}
/** Step 92: the Ashlands weight (0..1) at grid position (face, s, t); main sets it on a planet with Ashlands. */
export let ashAt: (face: number, s: number, t: number) => number = () => 0;
export function setAshAt(f: (face: number, s: number, t: number) => number): void {
  ashAt = f;
}
/** Step 94: the Emberleaf weight (0..1) at grid position (face, s, t); main sets it on a planet with Emberleaf. */
export let emberAt: (face: number, s: number, t: number) => number = () => 0;
export function setEmberAt(f: (face: number, s: number, t: number) => number): void {
  emberAt = f;
}
/** Step 96: the Stonecrown weight (0..1) at grid position (face, s, t); main sets it on a planet with Stonecrown. */
export let stoneAt: (face: number, s: number, t: number) => number = () => 0;
export function setStoneAt(f: (face: number, s: number, t: number) => number): void {
  stoneAt = f;
}
/** Step 98: the Saltshore weight (0..1) and how far behind the dunes (0..1) at grid position (face, s, t). */
let saltAt: (face: number, s: number, t: number) => number = () => 0;
let saltBackAt: (face: number, s: number, t: number) => number = () => 0;
export function setSaltAt(f: (face: number, s: number, t: number) => number, back: (face: number, s: number, t: number) => number): void {
  saltAt = f;
  saltBackAt = back;
}
/** Step 86: the tundra's snow line (m above sea), as the ground shader's TUNDRA_SNOW_M: snow above, moor below. */
const TUNDRA_SNOW_M = 12.5;
export let jungleAt: (face: number, s: number, t: number) => number = () => 0;
export function setJungleAt(f: (face: number, s: number, t: number) => number): void {
  jungleAt = f;
}

/** What a cell's generator needs to know about the ground at its centre. */
export interface CellInfo {
  face: number;
  i: number;
  j: number;
  /** Ground materials (groundRules.ts) at the centre. */
  w: number[];
  /** Height above sea (m), slope cos, forest and village masks, grass variation 0..1, lake nearness 0..1. */
  h: number;
  c: number;
  forest: number;
  village: number;
  grassVar: number;
  lake: number;
  snow: number;
  /** Step 81: Sunscar desert weight 0..1 at the centre. */
  dry: number;
  /** Step 83: Greenwild weight (jungle undergrowth). */
  wild: number;
  /** Step 85: Goldgrass weight (tall grass). */
  gold: number;
  /** Step 86: Frostmoor weight 0..1. */
  cold: number;
  /** Step 90: Mirefen weight 0..1. */
  fen: number;
  /** Step 92: Ashlands weight 0..1. */
  ash: number;
  /** Step 94: Emberleaf weight 0..1. */
  ember: number;
  /** Step 96: Stonecrown weight 0..1. */
  stone: number;
  /** Step 98: Saltshore weight 0..1, and 0 on the open beach .. 1 behind the dunes. */
  salt: number;
  saltBack: number;
  /** Centre direction. */
  dir: number[];
}

/**
 * A cache of per-cell instance lists around the camera, world-locked. `stride` floats per instance.
 * gen(cell, rnd, place) fills a cell; place(s, t) returns the ground position (world, metres) at grid (s, t).
 */
export class CellCache {
  private readonly cells = new Map<number, Float32Array>();
  /** Cells whose ground has changed since they were built. */
  private readonly stale = new Set<number>();
  private wanted: number[] = [];
  private readonly lastEye = new THREE.Vector3(1e9, 0, 0);
  private pending = 0;
  /** Instances collected after the last change, nearest cells first. */
  count = 0;
  changed = false;
  built = 0;

  constructor(
    readonly name: string,
    readonly stride: number,
    readonly capacity: number,
    private readonly hf: HeightField,
    private readonly villages: ArrayLike<number>,
    private readonly lake: (x: number, y: number, z: number) => number,
    private readonly gen: (cell: CellInfo, out: number[], place: (s: number, t: number, o: number[]) => void) => void,
    /** Step 193: the villages with trodden earth (all, unless told). */
    private readonly homes: ArrayLike<number> = villages,
  ) {}

  /** Draw distance (m from the eye) of this layer: set by the quality knob. */
  reach = 50;
  /**
   * Fraction of a cell's instances kept at a distance (m): each cell's list is sorted by rank (float 7), so the
   * CPU sends only the prefix the shader would keep anyway (plus a margin), and far cells cost little.
   */
  keep: (dist: number) => number = () => 1;
  private readonly centres = new Map<number, number[]>();
  private lastFill = 0;
  private unsent = 0;

  private readonly fs: FaceST = { face: 0, s: 0, t: 0 };
  private readonly d = new Float64Array(3);

  /** Cell info at (face, i, j). */
  info(face: number, i: number, j: number): CellInfo {
    const s = i + 0.5, t = j + 0.5;
    const d = [0, 0, 0];
    cubeToDir(face, s, t, d);
    const hf = this.hf;
    // Step 65: height above a hill lake's level in its area (its bed grows nothing, its shore is sand, like the sea's).
    const h = hf.smooth(face, s, t) - hillLakeShift(face, i, j);
    const cell = ((Math.PI / 2) * R) / GRID_N;
    const gx = (hf.smooth(face, s + 0.5, t) - hf.smooth(face, s - 0.5, t)) / cell;
    const gy = (hf.smooth(face, s, t + 0.5) - hf.smooth(face, s, t - 0.5)) / cell;
    const c = 1 / Math.sqrt(1 + gx * gx + gy * gy);
    const forest = forestMask(d[0], d[1], d[2], this.villages);
    const village = earthMask(d[0], d[1], d[2], this.homes);
    // Broad slope ~ the cell slope here (cells are ~3 m); a little gentler so short banks stay grassy.
    const w = materialWeights(numOps, h, c, forest, village, Math.min(1, c * 1.04));
    // Step 79: no meadow grass or woodland plants on desert ground (its own plants come with the desert's life).
    const dry = desertAt(face, s, t);
    if (dry > 0) {
      const keep = Math.max(0, 1 - dry * 1.6);
      for (const m of [MAT.grass, MAT.forest, MAT.earth, MAT.rock, MAT.scree, MAT.cliff]) w[m] *= keep;
    }
    // Step 82: the jungle floor is leaf litter and moss: meadow grass only in thin patches (its own plants come later).
    const wild = jungleAt(face, s, t);
    if (wild > 0) w[MAT.grass] *= 1 - 0.6 * Math.min(1, wild * 1.6);
    // Step 84: the savanna's green meadow grass thins out (its own tall golden grass comes with its life); no woodland plants.
    const gold = savannaAt(face, s, t);
    if (gold > 0) {
      w[MAT.grass] *= 1 - 0.75 * Math.min(1, gold * 1.6);
      w[MAT.forest] *= 1 - Math.min(1, gold * 1.6);
    }
    // Step 86: no green meadow grass or woodland plants on the tundra (its moor grass and plants replace them).
    const cold = tundraAt(face, s, t);
    if (cold > 0) {
      const keep = Math.max(0, 1 - cold * 1.6);
      w[MAT.grass] *= keep;
      w[MAT.forest] *= keep;
    }
    // Step 90: the fen's green meadow grass thins to tufts, and no woodland plants (reeds and bog plants replace them).
    const fen = mireAt(face, s, t);
    if (fen > 0) {
      w[MAT.grass] *= 1 - 0.7 * Math.min(1, fen * 1.6);
      w[MAT.forest] *= 1 - Math.min(1, fen * 1.6);
    }
    // Step 92: no green grass or woodland plants on the Ashlands (its own ash grasses and hardy plants replace them).
    const ash = ashAt(face, s, t);
    if (ash > 0) {
      const keep = Math.max(0, 1 - ash * 1.6);
      w[MAT.grass] *= keep;
      w[MAT.forest] *= keep;
    }
    // Step 94: Emberleaf's meadow grass thins out and dries (its straw grasses and ferns replace the woodland plants).
    const ember = emberAt(face, s, t);
    if (ember > 0) {
      w[MAT.grass] *= 1 - 0.6 * Math.min(1, ember * 1.6);
      w[MAT.forest] *= 1 - Math.min(1, ember * 1.6);
    }
    // Step 96: Stonecrown's grass is short and thin, dried by the wind (its heather and mountain plants replace the woodland's).
    const stone = stoneAt(face, s, t);
    if (stone > 0) {
      w[MAT.grass] *= 1 - 0.55 * Math.min(1, stone * 1.6);
      w[MAT.forest] *= 1 - Math.min(1, stone * 1.6);
    }
    // Step 98: no meadow grass or woodland plants on Saltshore's sand (its dune grass and beach plants replace them).
    const salt = saltAt(face, s, t);
    if (salt > 0) {
      const keep = Math.max(0, 1 - salt * 1.6);
      for (const m of [MAT.grass, MAT.forest, MAT.earth, MAT.scree]) w[m] *= keep;
    }
    const saltBack = salt > 0 ? saltBackAt(face, s, t) : 0;
    // Step 87: a salt pan grows nothing at all (step 91: nor the Lily Lagoon's water or the Drowned Hollow's; step 95: nor Emberleaf's leaf hollows and mushroom rings).
    if ((dry > 0 || fen > 0 || ash > 0 || ember > 0) && bareAt(d)) {
      for (let m = 0; m < w.length; m++) w[m] = 0;
      return { face, i, j, w, h, c, forest, village, grassVar: 0, lake: 0, snow: 0, dry: 0, wild: 0, gold: 0, cold: 0, fen: 0, ash: 0, ember: 0, stone: 0, salt: 0, saltBack: 0, dir: d };
    }
    return { face, i, j, w, h, c, forest, village, grassVar: grassVariation(d[0], d[1], d[2]), lake: this.lake(d[0], d[1], d[2]), snow: snowWeight(numOps, h, c), dry, wild, gold, cold, fen, ash, ember, stone, salt, saltBack, dir: d };
  }

  /** The ground (world, metres, and its height) at grid (face, s, t). */
  groundAt(face: number, s: number, t: number, o: number[]): void {
    const d = this.d;
    cubeToDir(face, s, t, d);
    const g = this.hf.groundAt(face, s, t);
    o[0] = d[0] * (R + g);
    o[1] = d[1] * (R + g);
    o[2] = d[2] * (R + g);
    o[3] = g;
  }

  private build(key: number): Float32Array {
    const face = Math.floor(key / (GRID_N * GRID_N));
    const rest = key - face * GRID_N * GRID_N;
    const j = Math.floor(rest / GRID_N);
    const i = rest - j * GRID_N;
    const cell = this.info(face, i, j);
    const out: number[] = [];
    const d = this.d;
    const hf = this.hf;
    this.gen(cell, out, (s, t, o) => {
      cubeToDir(face, s, t, d);
      const g = hf.groundAt(face, s, t);
      o[0] = d[0] * (R + g);
      o[1] = d[1] * (R + g);
      o[2] = d[2] * (R + g);
      o[3] = g;
    });
    this.built++;
    // Sort by rank so a prefix of the list is the instances with the lowest ranks.
    const S = this.stride;
    const n = out.length / S;
    const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => out[a * S + 7] - out[b * S + 7]);
    const sorted = new Float32Array(out.length);
    order.forEach((src, k) => {
      for (let q = 0; q < S; q++) sorted[k * S + q] = out[src * S + q];
    });
    this.centres.set(key, [cell.dir[0] * (R + cell.h), cell.dir[1] * (R + cell.h), cell.dir[2] * (R + cell.h)]);
    return sorted;
  }

  /**
   * Per frame: re-collects the wanted cells when the eye has moved, builds missing ones (nearest first) for up
   * to `budgetMs`, and writes the instance lists into `target` (nearest cells first). Sets `changed`.
   */
  update(eye: THREE.Vector3, target: Float32Array, budgetMs: number): void {
    this.changed = false;
    // Cells are built every frame (within budgetMs) but the lists are re-collected only after a 2.5 m move and
    // re-sent only then, or at most 4 times a second while new cells come in (and once when the last is built):
    // sending the whole list every frame cost frames of up to 150 ms in flight (step 5b perf).
    const now = performance.now();
    const moved = eye.distanceToSquared(this.lastEye) > 2.5 * 2.5;
    if (moved) {
      this.lastEye.copy(eye);
      this.wanted = this.collect(eye);
    }
    let pending = 0;
    let built = 0;
    if (moved || this.pending > 0) {
      const t0 = performance.now();
      for (const key of this.wanted) {
        if (this.cells.has(key) && !this.stale.has(key)) continue;
        if (performance.now() - t0 > budgetMs) {
          pending++;
          continue;
        }
        this.cells.set(key, this.build(key));
        this.stale.delete(key);
        built++;
      }
    }
    this.unsent += built;
    const finished = this.pending > 0 && pending === 0;
    this.pending = pending;
    if (!moved && !(this.unsent > 0 && (finished || now - this.lastFill > 250))) return;
    this.lastFill = now;
    this.unsent = 0;
    // Fill the target, nearest first, each cell's prefix for its distance.
    let n = 0;
    const S = this.stride;
    for (const key of this.wanted) {
      const all = this.cells.get(key);
      if (!all) continue;
      const c = this.centres.get(key)!;
      const frac = Math.min(1, this.keep(Math.hypot(c[0] - eye.x, c[1] - eye.y, c[2] - eye.z) - 2.2) + 0.04);
      let k = 0;
      const total = all.length / S;
      while (k < total && all[k * S + 7] < frac) k++;
      if (k === 0) continue;
      const list = all.subarray(0, k * S);
      if (n + k > this.capacity) break;
      target.set(list, n * S);
      n += k;
    }
    this.count = n;
    this.changed = true;
    // Forget far cells when the cache grows large.
    if (this.cells.size > 6000) {
      const keep = new Set(this.wanted);
      for (const key of this.cells.keys()) if (!keep.has(key)) {
        this.cells.delete(key);
        this.stale.delete(key);
        this.centres.delete(key);
      }
    }
  }

  /** Cells whose ground lies within reach of the eye, nearest first. */
  private collect(eye: THREE.Vector3): number[] {
    const r = eye.length();
    const alt = r - R - this.hf.groundDir(eye.x / r, eye.y / r, eye.z / r);
    const reach = this.reach;
    if (alt > reach) return [];
    const ground = Math.sqrt(Math.max(0, reach * reach - Math.max(0, alt) ** 2));
    const nx = eye.x / r, ny = eye.y / r, nz = eye.z / r;
    // Tangent frame at the nadir.
    const rx = Math.abs(ny) > 0.9 ? 1 : 0, ry = Math.abs(ny) > 0.9 ? 0 : 1;
    let e1x = ry * nz, e1y = -rx * nz, e1z = rx * ny - ry * nx;
    const l = Math.hypot(e1x, e1y, e1z);
    e1x /= l; e1y /= l; e1z /= l;
    const e2x = ny * e1z - nz * e1y, e2y = nz * e1x - nx * e1z, e2z = nx * e1y - ny * e1x;
    const step = 1.4;
    const n = Math.ceil(ground / step);
    const dist = new Map<number, number>();
    for (let b = -n; b <= n; b++)
      for (let a = -n; a <= n; a++) {
        const x = a * step, y = b * step;
        const g2 = x * x + y * y;
        if (g2 > ground * ground) continue;
        const px = nx * R + e1x * x + e2x * y, py = ny * R + e1y * x + e2y * y, pz = nz * R + e1z * x + e2z * y;
        const f = dirToFace(px, py, pz, this.fs);
        const i = Math.min(GRID_N - 1, Math.max(0, Math.floor(f.s)));
        const j = Math.min(GRID_N - 1, Math.max(0, Math.floor(f.t)));
        const key = (f.face * GRID_N + j) * GRID_N + i;
        const prev = dist.get(key);
        if (prev === undefined || g2 < prev) dist.set(key, g2);
      }
    return [...dist.entries()].sort((p, q) => p[1] - q[1]).map((e) => e[0]);
  }

  get pendingCells(): number {
    return this.pending;
  }

  /** Step 6b: forgets the cells within radius (m) of a ground point (world), so they are rebuilt next frame. */
  invalidate(x: number, y: number, z: number, radius: number): void {
    const r2 = radius * radius;
    for (const [key, c] of this.centres) {
      if ((c[0] - x) ** 2 + (c[1] - y) ** 2 + (c[2] - z) ** 2 > r2) continue;
      // (Its plants stay until the new ones are ready: the meadow round a spell went bare for a moment each time.)
      this.stale.add(key);
    }
    this.lastEye.set(1e9, 0, 0);
  }
}

// ---------------------------------------------------------------- shared shader parts

const uEye = uniform(new THREE.Vector3());
const uSunDir = uniform(new THREE.Vector3(0, 1, 0));
const uSunCol = uniform(new THREE.Color(1, 1, 1));
/** Grass density knob, 0.25..1 (thins every layer's far field and the instance count). */
export const uDensity = uniform(1);

/** Fraction of instances kept at distance d (m) for a layer drawn to `end`, at density knob k (matches the shader). */
export function keepFraction(d: number, end: number, k: number): number {
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const density = (1 + (0.35 * k - 1) * sm(end * 0.12, end * 0.7, d)) * (1 - sm(end * 0.7, end, d));
  return density * (d < end * 0.12 ? 1 : k * 0.5 + 0.5);
}

/** Instance attributes: iPos (base, world), iA (yaw, height m, width m, layer), iB (rank, dry, lush, sway). */
const STRIDE = 11;

/** Local frame at the instance base: up, and the two horizontal axes turned by yaw. */
function frame(ip: N, yaw: N): { up: N; ax: N; az: N } {
  const up: N = normalize(ip);
  const ref = select(abs(up.y).greaterThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0));
  const e1: N = normalize(cross(ref, up));
  const e2: N = cross(up, e1);
  const cy = cos(yaw), sy = sin(yaw);
  return { up, ax: e1.mul(cy).add(e2.mul(sy)), az: e2.mul(cy).sub(e1.mul(sy)) };
}

/**
 * Builds the vertex position for a card or blade instance: scaled into its frame, thinned and shrunk with
 * distance (end = draw distance), bent by the wind (the trees' gusts, stronger on grass).
 */
function instancePosition(end: number, windScale: number, big = false): { pos: N; up: N; dist: N; az: N; dead: N } {
  const ip = attribute('iPos', 'vec4').xyz;
  const ia = attribute('iA', 'vec4');
  const ib = attribute('iB', 'vec4');
  const { up, ax, az } = frame(ip, ia.x);
  const dist = length(ip.sub(uEye));
  // Density falls from 1 (near) to ~0.35 at 70% of the draw distance, then 0; the knob scales the far part.
  const density = mix(float(1), float(0.35).mul(uDensity), smoothstep(end * 0.12, end * 0.7, dist)).mul(float(1).sub(smoothstep(end * 0.7, end, dist)));
  // (Step 184: the large plants: fewer the further off, as bigShare says; one that goes sinks away over a stretch.)
  const share: N = BIG_THIN.slice(1).reduce((v: N, [d, y], k) => v.add(smoothstep(BIG_THIN[k][0], d, dist).mul(y - BIG_THIN[k][1])), float(1.06));
  const keep = big ? ib.x.lessThan(share) : ib.x.lessThan(density.mul(select(dist.lessThan(end * 0.12), float(1), uDensity.mul(0.5).add(0.5))));
  let shrink: N = big ? smoothstep(0, 0.06, share.sub(ib.x)) : float(1).sub(smoothstep(end * 0.6, end, dist));
  const g = positionGeometry;
  // (And those left in the highest views stand larger, or they would be specks.)
  if (big) shrink = shrink.mul(smoothstep(BIG_GROWS[0], BIG_GROWS[1], dist).mul(BIG_GROWS[2]).add(1));
  // A spell's blast: burnt away in its crater, pushed flat as its front passes (blast.ts).
  const blast: N = grassBlast(ip);
  // Level Ground's swells carry it up, bend it over their crests and leave it pressed for a while (swell.ts).
  const swell: N = swellGrass(ip);
  // Wasting Fever's withered ground: it dries, shrinks and hangs its head.
  const dried: N = grassBlight(ip);
  // Ember Rain's fire: black and shrunk to a stub where it has passed.
  const burnt: N = plantBurnt(ip).toVar(), dead: N = max(dried, burnt.mul(2));
  const height = ia.y.mul(shrink).mul(blast.w.oneMinus()).mul(swell.w.oneMinus()).mul(dried.mul(-0.5).add(1)).mul(burnt.mul(-0.86).add(1));
  const width = ia.z.mul(big ? shrink : shrink.mul(0.5).add(0.5));
  const plate: N = quakePlant(ip).toVar(); // (on an Earthshake's plates they go up and down with them)
  // (None through a Rising Path's fresh stone, nor on a Fire Mountain's rock and lava.)
  const bare: N = max(max(max(pathBare(ip), biteBare(ip)), plate.y), smoothstep(0.3, 0.6, (cubeTexture(volcanic.cube, ip) as N).level(0).r));
  let p: N = ax.mul(g.x.mul(width)).add(up.mul(g.y.mul(height))).add(az.mul(g.z.mul(width)));
  // Wind: lean with the gust plus a sway, more towards the tip (y^2); a little flutter on top.
  const wdir: N = normalize(uWind.sub(up.mul(dot(up, uWind))));
  const side = cross(up, wdir);
  const gust = gustAt(ip);
  const phase = fract(ib.x.mul(13.7).add(ip.x.mul(0.31)));
  const t = seaTime;
  const sway = gust.mul(0.75).add(sin(t.mul(1.9).add(phase.mul(6.283))).mul(0.35).mul(gust.add(0.25)));
  const flutter = sin(t.mul(7.3).add(phase.mul(40)).add(g.y.mul(3))).mul(0.06).mul(gust.add(0.2));
  // Step 109: slow waves roll through Goldgrass's tall grass (its layers: 16 to 19), deeper in a front's gusts.
  const wave = grassWave(ip, t).mul(step(15.5, ia.w)).mul(step(ia.w, float(19.5))).mul(uHere.z.mul(0.55));
  const bend = g.y.mul(g.y).mul(height).mul(ib.w).mul(windScale);
  p = p.add(wdir.mul(bend.mul(sway.add(wave)))).add(side.mul(bend.mul(flutter))).sub(up.mul(bend.mul(bend).mul(0.25).mul(sway.mul(sway))));
  const flat = g.y.mul(height);
  const push: N = blast.xyz.add(swell.xyz);
  p = p.add(push.sub(up.mul(length(push).mul(0.55))).mul(flat)).add(up.mul(mix(swellLift(ip), plate.x, plate.z)));
  const pos = select(keep.and(blast.w.lessThan(0.97)).and(bare.lessThan(0.97)), ip.add(p.mul(bare.oneMinus())), vec3(0));
  return { pos, up, dist, az, dead };
}

/** Sun through the blades (seen against the sun), mostly at low sun; tips glow more than bases. */
function translucency(albedo: N, tip: N): N {
  const pw: N = attribute('iPos', 'vec4').xyz;
  const v: N = normalize(uEye.sub(pw));
  const back = max(dot(v, uSunDir.negate()), 0);
  const up = normalize(pw);
  const sunUp = smoothstep(-0.05, 0.12, dot(up, uSunDir));
  return albedo.mul(uSunCol).mul(sunShade()).mul(pow(back, float(4)).mul(0.28).add(0.02)).mul(tip).mul(sunUp);
}

/** Wasting Fever's withered grass: its green gone to a dead, ashen straw. */
const withered = (col: N, dead: N): N => mix(mix(col, vec3(0.3, 0.25, 0.17).mul(dot(col, vec3(0.3, 0.59, 0.11)).mul(1.35).add(0.03)), dead.min(1).mul(0.92)), vec3(0.014, 0.012, 0.011), smoothstep(1, 1.5, dead)); // (past 1: charred)

/** Card material (grass clumps and plants): photographed cards, alpha-tested with alpha to coverage. */
function cardMaterial(tex: PlantTextures, end: number, windScale: number, groundAvg: number[], layerMatch: THREE.Vector3[], name: string, big = false): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial();
  const { pos, up, dist, dead } = instancePosition(end, windScale, big);
  mat.positionNode = Fn(() => pos)();
  const ia = attribute('iA', 'vec4');
  const ib = attribute('iB', 'vec4');
  const layerF: N = varying(ia.w);
  const layer = int(layerF.add(0.5));
  // The card images are stored top row first (row 0 = the plant's top) and a texture's first row is at v = 0, while
  // the quads put v = 0 at the base: sample with v flipped so every plant card stands the right way up (step 85 fix;
  // before it the cards were drawn upside down, which made dense ones like the tall grass read as blocks).
  const c = texture(tex.colour, vec2(uv().x, float(1).sub(uv().y))).depth(layer);
  const v = uv().y;
  // Ground-matched tint per card (so grass meets the ground grass texture), dry / lush variation, base darkening.
  // (A table, not a chain of selects: with 72 layers the chain nested deeper than the 127 levels WebGPU allows, and
  // Chrome refused the whole shader, so no grass clump or plant was drawn.)
  const match: N = (fixedArray(layerMatch.map((m) => new THREE.Vector4(m.x, m.y, m.z, 0)), 'vec4').element(layer) as N).xyz;
  let col: N = mix(c.rgb, c.rgb.mul(match), 0.75);
  const dry = varying(ib.y);
  const lush = varying(ib.z);
  col = col.mul(mix(vec3(1), vec3(1.06, 1.0, 0.82), dry)).mul(mix(vec3(1), vec3(0.86, 1.04, 0.84), lush));
  const ao = mix(float(0.38), float(1), smoothstep(0.0, 0.55, v));
  col = col.mul(ao);
  // Far: towards the ground's own grass colour (with the same darkening), as the field thins into the texture.
  const dv: N = varying(dist);
  // (Step 81: the desert's plants, layers 8+, keep their own colour: there is no grass texture for them to melt into.)
  const farCol = big ? col : select(layer.greaterThanEqual(int(8)), col, vec3(groundAvg[0], groundAvg[1], groundAvg[2]).mul(ao.mul(0.4).add(0.6)));
  col = mix(col, farCol, smoothstep(end * 0.45, end, dv));
  col = withered(col, varying(dead));
  mat.colorNode = vec4(col, c.a as N);
  mat.alphaTest = 0.5;
  mat.userData.solid = (c.a as N).greaterThan(0.5); // (cutDepth.ts)
  mat.alphaToCoverage = true;
  mat.side = THREE.DoubleSide;
  // Grass is lit as a mat of blades: mostly up, so a clump never shows a dark back face.
  mat.normalNode = transformNormalToView(normalize(varying(up)));
  mat.roughness = 0.85;
  mat.metalness = 0;
  mat.emissiveNode = translucency(col, smoothstep(0.15, 0.9, v));
  mat.name = name;
  return mat;
}

/** Code-built blade tufts: plain colour, base to tip. */
function bladeMaterial(end: number, groundAvg: number[]): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial();
  const { pos, up, dist, dead } = instancePosition(end, 1.2);
  mat.positionNode = Fn(() => pos)();
  const ib = attribute('iB', 'vec4');
  const v = uv().y;
  const g = vec3(groundAvg[0], groundAvg[1], groundAvg[2]);
  const base = g.mul(vec3(0.55, 0.7, 0.5));
  const tipGreen = g.mul(vec3(1.25, 1.35, 1.0));
  const tipDry = vec3(0.42, 0.36, 0.18);
  const tip = mix(tipGreen, tipDry, varying(ib.y).mul(0.8));
  let col: N = mix(base, tip, smoothstep(0, 1, v));
  const dv: N = varying(dist);
  col = mix(col, g, smoothstep(end * 0.5, end, dv));
  col = withered(col, varying(dead));
  mat.colorNode = col;
  mat.side = THREE.DoubleSide;
  mat.normalNode = transformNormalToView(normalize(varying(up)));
  mat.roughness = 0.8;
  mat.metalness = 0;
  mat.emissiveNode = translucency(col, v);
  mat.name = 'grass-blades';
  return mat;
}

// ---------------------------------------------------------------- geometry

/**
 * A fan of 5 cards around the base, each leaning out by `lean` (radians): seen from the game's high camera a
 * fan still covers the ground, where upright crossed cards show only their edges. x in -0.5..0.5, y 0..1.
 */
function fanClump(lean: number, count = 5): THREE.InstancedBufferGeometry {
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let k = 0; k < count; k++) {
    const a = (k * Math.PI * 2) / count + 0.3 * Math.sin(k * 2.1);
    const rx = Math.cos(a), rz = Math.sin(a);
    const tx = -rz, tz = rx;
    const l = lean * (0.75 + 0.5 * ((k * 0.618) % 1));
    const b = pos.length / 3;
    for (const [x, y] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
      const out = 0.06 + y * Math.sin(l);
      pos.push(tx * x + rx * out, y * Math.cos(l), tz * x + rz * out);
      uvs.push(x + 0.5, y);
    }
    idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/** Step 184: a bush: nine cards of different sizes standing across each other at odd angles, the outer ones leaning out. */
function bushClump(): THREE.InstancedBufferGeometry {
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let k = 0; k < 9; k++) {
    const out = k / 8, a = k * 2.4 + hashU(k, 1, 9), at = 0.11 * Math.sqrt(out);
    const face = a + (hashU(k, 2, 5) - 0.5) * 1.1, lean = 0.12 + 0.95 * Math.sqrt(out) * (0.8 + 0.3 * hashU(k, 7, 3)), size = 1 - 0.3 * out * hashU(k, 4, 8) - 0.08 * (k % 2);
    const nx = Math.cos(face), nz = Math.sin(face), flip = k % 3 === 1 ? -1 : 1;
    const b = pos.length / 3;
    for (const [x, y] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
      const o = y * Math.sin(lean) * size;
      pos.push(Math.cos(a) * at - nz * x * size + nx * o, y * Math.cos(lean) * size, Math.sin(a) * at + nx * x * size + nz * o);
      uvs.push(x * flip + 0.5, y);
    }
    idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/** A tuft of 9 thin curved blades (1.2 cm wide, tapered), in a 0.25 m circle, unit height. */
function bladeTuft(): THREE.InstancedBufferGeometry {
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  const SEG = 3;
  for (let k = 0; k < 9; k++) {
    const a = hashU(k, 3, 7) * Math.PI * 2;
    const r = Math.sqrt(hashU(k, 5, 1)) * 0.12;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const h = 0.55 + hashU(k, 9, 2) * 0.45;
    const lean = (hashU(k, 2, 8) - 0.5) * 0.5;
    const facing = hashU(k, 4, 4) * Math.PI;
    const fx = Math.cos(facing), fz = Math.sin(facing);
    const la = a + (hashU(k, 6, 6) - 0.5);
    const lx = Math.cos(la), lz = Math.sin(la);
    const w = 0.012 / 0.4; // relative to the tuft's width scale (instances use width ~0.4 m)
    const b0 = pos.length / 3;
    for (let sgm = 0; sgm <= SEG; sgm++) {
      const t = sgm / SEG;
      const half = (w * (1 - t * 0.85)) / 2;
      const off = lean * t * t;
      for (const sx of [-1, 1]) {
        pos.push(bx / 0.4 + lx * off + fx * half * sx, h * t, bz / 0.4 + lz * off + fz * half * sx);
        uvs.push(sx < 0 ? 0 : 1, t * h);
      }
    }
    for (let sgm = 0; sgm < SEG; sgm++) {
      const o = b0 + sgm * 2;
      idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- the layers

/** Draw distances (m from the eye) at full density; the knob scales grass and blades. */
export const GRASS_END = 55;
export const BLADES_END = 16;
export const PLANTS_END = 36;

interface Layer {
  cache: CellCache;
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  attrs: THREE.InstancedBufferAttribute[];
  staging: Float32Array;
  baseEnd: number;
}

export class Groundcover {
  readonly group = new THREE.Group();
  readonly grass: Layer;
  readonly blades: Layer;
  readonly plants: Layer;
  /** Step 184: the large plants, over the whole planet. */
  readonly big: THREE.Mesh;
  private readonly bigAt: (number[] | null)[] = [];
  private readonly aspect: number[];
  /** Instances drawn per layer after the last update (before the shader's distance thinning). */
  counts = { grass: 0, blades: 0, plants: 0, big: 0 };
  private density = 1;

  constructor(tex: PlantTextures, groundGrassAvg: number[], hf: HeightField, villages: ArrayLike<number>, homes: ArrayLike<number>, lake: (x: number, y: number, z: number) => number) {
    const cards = tex.manifest.cards;
    const match = cards.map((c) => new THREE.Vector3(...[0, 1, 2].map((k) => Math.min(1.5, Math.max(0.5, groundGrassAvg[k] / Math.max(1e-3, c.avgLinear[k]))))));
    // Plants keep their own colours (only grass cards are matched to the ground).
    for (let k = 4; k < match.length; k++) match[k].set(1, 1, 1);
    const aspect = this.aspect = cards.map((c) => c.aspect);

    this.grass = this.layer('grass', 90000, GRASS_END, fanClump(0.5), cardMaterial(tex, GRASS_END, 0.55, groundGrassAvg, match, 'grass'),
      new CellCache('grass', STRIDE, 90000, hf, villages, lake, (cell, out, place) => grassCell(cell, out, place, aspect), homes));
    this.blades = this.layer('blades', 60000, BLADES_END, bladeTuft(), bladeMaterial(BLADES_END, groundGrassAvg),
      new CellCache('blades', STRIDE, 60000, hf, villages, lake, (cell, out, place) => bladeCell(cell, out, place), homes));
    this.plants = this.layer('plants', 20000, PLANTS_END, fanClump(0.38, 4), cardMaterial(tex, PLANTS_END, 0.35, groundGrassAvg, match, 'plants'),
      new CellCache('plants', STRIDE, 20000, hf, villages, lake, (cell, out, place) => plantCell(cell, out, place, aspect), homes));
    this.big = this.bigLayer(cardMaterial(tex, PLANTS_END, 0.3, groundGrassAvg, match, 'big-plants', true));
  }

  private bigLayer(mat: THREE.Material): THREE.Mesh {
    const geom = bushClump();
    for (const k of ['iPos', 'iA', 'iB']) geom.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(BIG_PLACES * 4), 4));
    geom.instanceCount = 0;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'big-plants';
    cutDepth(mesh, mat.userData.solid);
    this.group.add(mesh);
    return mesh;
  }

  /** Looks again at the places of large plants within radius (m) of a ground point (all, without one), and sends the list. */
  private placeBig(x = 0, y = 0, z = 0, radius = Infinity): void {
    const c = this.plants.cache, o = [0, 0, 0, 0];
    let any = false;
    for (let k = 0; k < BIG_PLACES; k++) {
      const face = Math.floor(k / (BLOCKS * BLOCKS)), bj = Math.floor(k / BLOCKS) % BLOCKS, bi = k % BLOCKS;
      if (radius !== Infinity) {
        cubeToDir(face, Math.min(GRID_N, (bi + 0.5) * BLOCK), Math.min(GRID_N, (bj + 0.5) * BLOCK), o);
        // (Along the ground, whatever its height; a block is some 9 m across.)
        const l = Math.hypot(x, y, z);
        if (Math.hypot(o[0] - x / l, o[1] - y / l, o[2] - z / l) * R > radius + 7) continue;
      }
      this.bigAt[k] = bigPlantAt(face, bi, bj, (f, i, j) => c.info(f, i, j), (f, s, t, at) => c.groundAt(f, s, t, at), hashU, this.aspect);
      any = true;
    }
    if (!any) return;
    const g = this.big.geometry as THREE.InstancedBufferGeometry;
    const [P, A, B] = ['iPos', 'iA', 'iB'].map((k) => g.getAttribute(k) as THREE.InstancedBufferAttribute);
    let n = 0;
    for (const v of this.bigAt) if (v) {
      P.setXYZ(n, v[0], v[1], v[2]);
      A.setXYZW(n, v[3], v[4], v[5], v[6]);
      B.setXYZW(n++, v[7], v[8], v[9], v[10]);
    }
    P.needsUpdate = A.needsUpdate = B.needsUpdate = true;
    g.instanceCount = n;
    this.counts.big = n;
  }

  private layer(name: string, cap: number, end: number, geom: THREE.InstancedBufferGeometry, mat: THREE.Material, cache: CellCache): Layer {
    const staging = new Float32Array(cap * STRIDE);
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const iA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const iB = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    // Not DynamicDrawUsage: in three r187 WebGPU that re-uploads the whole buffer on every draw of every pass (Attributes.js), ~20 MB a frame (step 7b2). needsUpdate uploads it once when it changes.
    geom.setAttribute('iPos', iPos);
    geom.setAttribute('iA', iA);
    geom.setAttribute('iB', iB);
    geom.instanceCount = 0;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.name = name;
    if (mat.userData.solid) cutDepth(mesh, mat.userData.solid);
    this.group.add(mesh);
    cache.reach = end;
    cache.keep = (d) => keepFraction(d, end, this.density);
    return { cache, mesh, geom, attrs: [iPos, iA, iB], staging, baseEnd: end };
  }

  /** Quality knob: 0.25..1 (1 = full density). Fewer far instances and a shorter grass draw distance below 1. */
  setDensity(d: number): void {
    this.density = Math.min(1, Math.max(0.25, d));
    uDensity.value = this.density;
    this.grass.cache.reach = GRASS_END * (0.6 + 0.4 * this.density);
  }

  get densityKnob(): number {
    return this.density;
  }

  /** Per frame: grass and blades. budgetMs: time allowed for building new cells. */
  updateGrass(camera: THREE.Camera, sunDir: THREE.Vector3, sunColour: THREE.Color, budgetMs = 1.0): void {
    uEye.value.copy(camera.position);
    uSunDir.value.copy(sunDir);
    uSunCol.value.copy(sunColour);
    this.updateLayers(camera, [['blades', this.blades], ['grass', this.grass]], budgetMs / 2);
  }

  /** Per frame: small plants (after updateGrass). */
  updatePlants(camera: THREE.Camera, budgetMs = 0.3): void {
    if (!this.bigAt.length) this.placeBig();
    this.updateLayers(camera, [['plants', this.plants]], budgetMs);
  }

  private updateLayers(camera: THREE.Camera, layers: [keyof Groundcover['counts'], Layer][], budgetMs: number): void {
    for (const [key, l] of layers) {
      if (!l.mesh.visible) continue;
      l.cache.update(camera.position, l.staging, budgetMs);
      if (!l.cache.changed) continue;
      const n = l.cache.count;
      const [iPos, iA, iB] = l.attrs;
      const P = iPos.array as Float32Array, A = iA.array as Float32Array, B = iB.array as Float32Array;
      const st = l.staging;
      for (let k = 0; k < n; k++) {
        const o = k * STRIDE;
        P[k * 4] = st[o]; P[k * 4 + 1] = st[o + 1]; P[k * 4 + 2] = st[o + 2];
        A[k * 4] = st[o + 3]; A[k * 4 + 1] = st[o + 4]; A[k * 4 + 2] = st[o + 5]; A[k * 4 + 3] = st[o + 6];
        B[k * 4] = st[o + 7]; B[k * 4 + 1] = st[o + 8]; B[k * 4 + 2] = st[o + 9]; B[k * 4 + 3] = st[o + 10];
      }
      for (const [a, size] of [[iPos, 4], [iA, 4], [iB, 4]] as const) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, Math.max(1, n * size));
        a.needsUpdate = true;
      }
      l.geom.instanceCount = n;
      this.counts[key] = n;
    }
  }

  /** Step 6b: rebuild the grass and plants near a changed spot (a new plot's levelled, trampled ground). */
  invalidate(x: number, y: number, z: number, radius: number): void {
    for (const l of [this.grass, this.blades, this.plants]) l.cache.invalidate(x, y, z, radius);
    if (this.bigAt.length) this.placeBig(x, y, z, radius);
  }

  /** Cells still to be built (all layers): tools wait for 0 before a screenshot. */
  get pending(): number {
    return this.grass.cache.pendingCells + this.blades.cache.pendingCells + this.plants.cache.pendingCells;
  }
}

// ---------------------------------------------------------------- generators

const _o = [0, 0, 0, 0];

/** Grass card layers (plants.json order): 0 green, 1 seed heads, 2 dry, 3 short dark. */
function grassCell(cell: CellInfo, out: number[], place: (s: number, t: number, o: number[]) => void, aspect: number[]): void {
  const w = cell.w;
  // Grass where the ground is grass; less, and shorter, on forest floor; none on the other materials or snow.
  const cover = (w[MAT.grass] + 0.4 * w[MAT.forest]) * (1 - cell.snow);
  if (cover < 0.04) return;
  const [dx, dy, dz] = cell.dir;
  const p = [dx * R, dy * R, dz * R];
  // Meadow patches: large-scale noise varies density, height and mix so meadows are never an even carpet.
  const patch = valueNoise(p[0] / 17 + 3.3, p[1] / 17, p[2] / 17) + 0.5 * valueNoise(p[0] / 6, p[1] / 6 + 1.7, p[2] / 6);
  const tall = smooth(-0.25, 0.45, patch);
  // (Step 85: on the savanna the short grass is all sun-dried.)
  const dryLand = Math.max(Math.min(1, smooth(0.6, 1.0, cell.grassVar) + smooth(22, 34, cell.h) * 0.7), Math.min(1, Math.max(cell.gold, cell.ember, cell.stone * 0.75) * 1.6));
  const lush = Math.max(1 - smooth(0.0, 0.35, cell.grassVar), cell.lake * 0.8) * (1 - Math.min(1, Math.max(cell.gold, cell.ember, cell.stone * 0.75) * 1.6));
  const seedPatch = smooth(0.1, 0.35, valueNoise(p[0] / 11 + 9.1, p[1] / 11, p[2] / 11));
  const forestShort = 1 - 0.5 * w[MAT.forest] / Math.max(0.05, w[MAT.grass] + w[MAT.forest]);
  const trampled = 1 - 0.55 * smooth(0.05, 0.4, cell.village);
  const n = Math.round(110 * cover * (0.6 + 0.4 * tall) * (1 - 0.45 * w[MAT.forest]));
  for (let k = 0; k < n; k++) {
    const r1 = hashU(cell.face * 131 + cell.i, cell.j, k * 7 + 1);
    const r2 = hashU(cell.j * 17 + k, cell.i, cell.face + 11);
    const s = cell.i + hashU(cell.i, cell.j * 3 + k, cell.face + 2);
    const t = cell.j + hashU(cell.j, cell.i * 5 + k, cell.face + 5);
    place(s, t, _o);
    // Card: dry clumps on dry/high ground, seed heads in patches, short dark tufts where lush, green elsewhere.
    let layer = 0;
    // (Step 94: in the autumn woods every clump has turned: no green ones.)
    if (r2 < Math.max(dryLand * (0.3 + 0.55 * Math.min(1, Math.max(cell.gold, cell.ember, cell.stone * 0.75) * 1.6)), Math.min(1, cell.ember * 1.6))) layer = 2;
    else if (r2 < dryLand * 0.3 + seedPatch * 0.25) layer = 1;
    else if (r1 < 0.35 + lush * 0.3) layer = 3;
    // Height: ankle to knee (0.15-0.55 m) against a 1.75 m person; seed heads to ~0.8 m.
    const base = [0.4, 0.62, 0.48, 0.26][layer];
    const hgt = base * (0.55 + 0.6 * hashU(k, cell.i + 3, cell.j + 9)) * (0.7 + 0.45 * tall) * forestShort * trampled;
    out.push(_o[0], _o[1], _o[2], hashU(k, cell.i, cell.j + 77) * Math.PI * 2, hgt, hgt * aspect[layer], layer, r1, dryLand, lush, layer === 1 ? 1.25 : 1);
  }
}

/** Thin blades between the clumps, near the camera only. */
function bladeCell(cell: CellInfo, out: number[], place: (s: number, t: number, o: number[]) => void): void {
  const w = cell.w;
  const cover = (w[MAT.grass] + 0.5 * w[MAT.forest]) * (1 - cell.snow);
  if (cover < 0.04) return;
  const n = Math.round(150 * cover);
  const dryLand = Math.min(1, smooth(0.6, 1.0, cell.grassVar) + smooth(22, 34, cell.h) * 0.7 + cell.ember * 0.9);
  const trampled = 1 - 0.5 * smooth(0.05, 0.4, cell.village);
  for (let k = 0; k < n; k++) {
    const s = cell.i + hashU(cell.i * 3 + k, cell.j, cell.face + 21);
    const t = cell.j + hashU(cell.j * 7, cell.i + k, cell.face + 23);
    place(s, t, _o);
    const hgt = (0.14 + 0.22 * hashU(k, cell.i, cell.j + 31)) * trampled;
    out.push(_o[0], _o[1], _o[2], hashU(k, cell.j, cell.i + 5) * Math.PI * 2, hgt, 0.4, 0, hashU(cell.face, cell.i * 13 + k, cell.j), dryLand, 0, 1.3);
  }
}

/** Plant card layers: 4 fern, 5 buttercup, 6 heather, 7 yarrow (8-11 desert, 12-15 jungle undergrowth). In natural clusters, never an even scatter. */
function plantCell(cell: CellInfo, out: number[], place: (s: number, t: number, o: number[]) => void, aspect: number[]): void {
  const w = cell.w;
  if (cell.snow > 0.5) return;
  const [dx, dy, dz] = cell.dir;
  const p = [dx * R, dy * R, dz * R];
  const cl = (off: number, scale: number, lo: number, hi: number): number => smooth(lo, hi, valueNoise(p[0] / scale + off, p[1] / scale, p[2] / scale + off * 0.7) + 0.4 * valueNoise(p[0] / 3 + off, p[1] / 3 + 2, p[2] / 3));
  const veg = w[MAT.grass] + w[MAT.forest];
  // Ferns under trees and at forest edges.
  const fern = (w[MAT.forest] + 0.5 * w[MAT.grass] * smooth(0.15, 0.4, cell.forest)) * cl(4.1, 8, 0.0, 0.2);
  // Buttercups and yarrow in meadow patches (buttercups lower and lusher, yarrow drier).
  const meadow = w[MAT.grass] * (1 - smooth(0.2, 0.5, cell.forest));
  const dryLand = Math.min(1, smooth(0.55, 1.0, cell.grassVar) + smooth(20, 32, cell.h) * 0.6);
  const butter = meadow * (1 - smooth(18, 30, cell.h)) * (1 - 0.7 * dryLand) * cl(7.7, 10, 0.12, 0.3);
  const yarrow = meadow * (0.4 + 0.6 * dryLand) * cl(1.3, 9, 0.14, 0.32);
  // Heather on higher, rockier and drier ground.
  const rocky = 1 - smooth(0.88, 0.97, cell.c);
  const heather = (veg + 0.6 * w[MAT.rock] + 0.4 * w[MAT.earth] + 0.5 * w[MAT.scree]) * Math.max(smooth(14, 26, cell.h), rocky * 0.8, dryLand * 0.5) * cl(2.9, 7, 0.0, 0.22) * (1 - cell.village);
  // Step 83: the jungle's own undergrowth replaces the woodland plants there.
  // (Step 85: and the savanna's.)
  // (Step 86: and the tundra's.)
  const wOut = 1 - Math.min(1, Math.max(cell.wild, cell.gold, cell.cold, cell.ember, cell.stone, cell.salt) * 1.6);
  const kinds: [number, number, number][] = [[4, fern * wOut, 0.7], [5, butter * wOut, 0.36], [6, heather * wOut, 0.36], [7, yarrow * wOut, 0.52]];
  // Layers 12-15: nest ferns everywhere, elephant-ears in drifts (lusher by water and low down), torch flowers here and
  // there in patches, leafy shrubs filling in. Dense: the jungle floor is hidden under it. Not in water or villages.
  if (cell.wild > 0.2 && cell.h > 0.3 && cell.lake < 0.5) {
    const jj = smooth(0.2, 0.7, cell.wild) * (1 - cell.village) * (1 - 0.6 * (1 - smooth(0.8, 0.92, cell.c)));
    const low = 1 - smooth(4, 14, cell.h);
    kinds.push(
      [12, jj * (0.05 + 0.16 * cl(2.3, 9, 0.2, 0.4)), 1.0],
      [13, jj * (0.02 + 0.12 * low) * cl(5.9, 12, 0.15, 0.4) * 2, 1.5],
      [14, jj * 0.05 * cl(9.1, 15, 0.25, 0.45), 0.95],
      [15, jj * (0.01 + 0.04 * cl(4.4, 10, 0.25, 0.45)), 0.85],
    );
  }
  // Step 85: the Goldgrass (layers 16-23): a sea of tall grass in swathes (golden plumes, cream windblown grass, red
  // drooping grass in patches, low tufts filling in), and now and then a thorn bush, an aloe in flower, a yellow-flowered
  // bush or a sword-leaf clump. Trampled short on village floors; none in water or on rock.
  if (cell.gold > 0.2 && cell.h > 0.4 && cell.lake < 0.5) {
    const gg = smooth(0.2, 0.7, cell.gold) * (1 - 0.85 * smooth(0.05, 0.4, cell.village)) * (1 - 0.8 * (1 - smooth(0.78, 0.9, cell.c)));
    const plume = cl(3.1, 14, 0.15, 0.45), cream = cl(7.3, 17, 0.2, 0.5), red = cl(1.7, 11, 0.3, 0.5);
    kinds.push(
      [16, gg * (0.3 + 0.9 * plume), 1.3],
      [17, gg * 0.6 * red, 0.95],
      [18, gg * (0.15 + 0.6 * cream), 1.25],
      [19, gg * (0.45 + 0.3 * (1 - plume)), 0.55],
      [20, gg * 0.035 * cl(9.7, 13, 0.2, 0.45), 1.1],
      [21, gg * 0.03 * cl(4.9, 18, 0.25, 0.45), 1.0],
      [22, gg * 0.04 * cl(6.6, 12, 0.2, 0.45), 0.75],
      [23, gg * 0.025 * cl(2.2, 15, 0.25, 0.45), 0.8],
    );
  }
  // Step 86: the Frostmoor (layers 24-31). Below the snow line a moor: pale tussocks and rust grass in drifts, cotton-sedge
  // in wet hollows and by water, crowberry, red bearberry, reindeer lichen and dwarf birch in low patches between. Above
  // it only frosted tufts poke through the snow. Trampled short on village floors; none in water or on steep rock.
  if (cell.cold > 0.2 && cell.h > 0.3 && cell.lake < 0.6) {
    const cc = smooth(0.2, 0.7, cell.cold) * (1 - 0.85 * smooth(0.05, 0.4, cell.village)) * (1 - 0.8 * (1 - smooth(0.78, 0.9, cell.c)));
    const moor = cc * (1 - smooth(TUNDRA_SNOW_M - 1.5, TUNDRA_SNOW_M + 0.5, cell.h));
    const snowy = cc - moor;
    const wet = Math.max(cell.lake * 1.5, 1 - smooth(0.6, 1.6, cell.h));
    kinds.push(
      [24, moor * (0.12 + 0.45 * cl(3.3, 13, 0.15, 0.45)), 0.75],
      [25, moor * (0.02 + 0.35 * wet) * cl(8.1, 9, 0.2, 0.45), 0.8],
      [26, moor * 0.3 * cl(5.5, 11, 0.25, 0.5), 0.55],
      [27, moor * 0.12 + snowy * 0.2 * cl(1.9, 7, 0.2, 0.45), 0.5],
      [28, moor * 0.1 * cl(6.3, 8, 0.2, 0.45), 0.35],
      [29, moor * 0.08 * cl(2.7, 9, 0.25, 0.5), 0.35],
      [30, moor * 0.07 * cl(9.4, 7, 0.25, 0.5), 0.3],
      [31, moor * 0.05 * cl(4.2, 12, 0.25, 0.5), 0.6],
    );
  }
  // Step 90: the Mirefen (layers 32-39). Reed beds stand thick in the shallows and along every wet edge, from half a metre
  // of water to a metre above it (where the rules hide units in them): tall plumed reeds and bulrushes, dead winter reed
  // in drifts, sedge round the margins. Above them, on the drier fen, sedge, arrow-leaf at the water's edge, pitcher
  // plants and marsh marigolds in low patches, and creeping bog plants on the moss. Thin on village floors; none on
  // steep ground or in the deeper pools.
  if (cell.fen > 0.2 && cell.h > -0.45) {
    const ff = smooth(0.2, 0.7, cell.fen) * (1 - 0.85 * smooth(0.05, 0.4, cell.village)) * (1 - 0.85 * (1 - smooth(0.8, 0.92, cell.c)));
    const reedBed = ff * (1 - smooth(0.6, 1.1, cell.h)) * smooth(-0.45, -0.25, cell.h) * (0.25 + 0.75 * cl(2.9, 11, 0.2, 0.45));
    const bank = ff * smooth(0.2, 0.6, cell.h) * (1 - smooth(2.5, 4.5, cell.h));
    const fen = ff * smooth(0.3, 0.9, cell.h);
    kinds.push(
      [32, reedBed * (0.45 + 0.4 * cl(6.2, 9, 0.2, 0.5)), 2.3],
      [33, reedBed * 0.4 * cl(1.4, 7, 0.25, 0.5), 1.8],
      [34, reedBed * 0.3 * cl(8.6, 12, 0.3, 0.5) + fen * 0.04, 1.6],
      [35, reedBed * 0.15 + fen * (0.1 + 0.25 * cl(4.4, 10, 0.2, 0.45)), 0.75],
      [36, bank * 0.12 * cl(7.7, 8, 0.25, 0.5), 0.6],
      [37, fen * 0.05 * cl(3.1, 13, 0.3, 0.5), 0.45],
      [38, fen * 0.06 * cl(5.8, 9, 0.25, 0.5), 0.4],
      [39, fen * 0.08 * cl(0.9, 11, 0.2, 0.45), 0.28],
    );
  }
  // Step 92: the Ashlands (layers 40-47). Sparse: wiry grey-green grass and blue-grey seed grass in thin drifts over the
  // ash, scorched tufts and rust tufts here and there, silver cushions and ash rosettes tucked in on the cinders, the odd
  // young fern and flowering ash shrub greener by water. Thin on village floors; none in water or on steep rock.
  if (cell.ash > 0.2 && cell.h > 0.3 && cell.lake < 0.6) {
    const aa = smooth(0.2, 0.7, cell.ash) * (1 - 0.85 * smooth(0.05, 0.4, cell.village)) * (1 - 0.85 * (1 - smooth(0.8, 0.92, cell.c)));
    const wet = Math.max(cell.lake * 1.5, 1 - smooth(0.5, 2.0, cell.h));
    kinds.push(
      [40, aa * (0.04 + 0.3 * cl(3.9, 12, 0.2, 0.45)), 0.6],
      [41, aa * 0.08 * cl(7.4, 10, 0.25, 0.5), 0.5],
      [42, aa * (0.02 + 0.2 * cl(1.6, 14, 0.25, 0.5)), 0.7],
      [43, aa * 0.06 * cl(5.2, 9, 0.3, 0.5), 0.45],
      [44, aa * 0.04 * cl(8.8, 11, 0.25, 0.5), 0.3],
      [45, aa * (0.005 + 0.06 * wet) * cl(2.6, 8, 0.2, 0.45), 0.6],
      [46, aa * 0.03 * cl(6.9, 10, 0.25, 0.5), 0.25],
      [47, aa * (0.01 + 0.05 * wet) * cl(4.1, 13, 0.25, 0.5), 0.7],
    );
  }
  // Step 94: Emberleaf (layers 48-55): straw grass and tan seed grass on the open ground, russet bracken in wide beds at the
  // woods' edges and golden ferns under the trees, red huckleberry bushes and berry shrubs here and there, and clusters of
  // brown and red mushrooms on the leaves. Thin on village floors; none in water or on steep rock.
  if (cell.ember > 0.2 && cell.h > 0.4 && cell.lake < 0.5) {
    const ee = smooth(0.2, 0.7, cell.ember) * (1 - 0.88 * smooth(0.05, 0.4, cell.village)) * (1 - 0.85 * (1 - smooth(0.78, 0.9, cell.c)));
    const inWood = smooth(0.35, 0.65, cell.forest), edge = smooth(0.1, 0.35, cell.forest) * (1 - 0.6 * inWood), open = 1 - inWood;
    kinds.push(
      [48, ee * open * (0.05 + 0.34 * cl(3.1, 12, 0.1, 0.4)), 0.5],
      [49, ee * open * 0.2 * cl(6.6, 14, 0.15, 0.45), 0.8],
      [50, ee * (0.02 + 0.24 * edge + 0.08 * inWood) * cl(1.2, 9, 0.05, 0.35), 0.8],
      [51, ee * (0.015 + 0.13 * inWood) * cl(8.4, 8, 0.1, 0.4), 0.55],
      [52, ee * (0.01 + 0.07 * edge) * cl(4.9, 11, 0.2, 0.45), 0.7],
      [53, ee * (0.004 + 0.035 * edge) * cl(2.3, 16, 0.2, 0.5), 1.7],
      [54, ee * 0.07 * inWood * cl(9.7, 6, 0.3, 0.55), 0.17],
      [55, ee * 0.08 * (0.3 * edge + inWood) * cl(5.8, 6, 0.32, 0.55), 0.18],
    );
  }
  // Step 96: Stonecrown (layers 56-63): heather in wide purple drifts over the terraces, mauve and faded clumps mixed
  // through it, wind-combed grass between, bilberry under the heather, white cushions and gold flowers on the bare rocky
  // ground, and ferns tucked in at the foot of the walls. Thin on village floors and loose stone; none in water.
  if (cell.stone > 0.2 && cell.h > 0.4 && cell.lake < 0.5) {
    const ss = smooth(0.2, 0.7, cell.stone) * (1 - 0.88 * smooth(0.05, 0.4, cell.village));
    const flat = ss * smooth(0.9, 0.965, cell.c), broken = ss * smooth(0.78, 0.9, cell.c) * (1 - smooth(0.93, 0.98, cell.c));
    const moor = cl(5.8, 24, -0.1, 0.25);
    kinds.push(
      [56, flat * (0.03 + 0.55 * moor), 0.5],
      [57, flat * (0.02 + 0.3 * moor) * cl(3.7, 9, 0.0, 0.35), 0.42],
      [58, flat * (0.02 + 0.16 * moor) * cl(8.2, 7, 0.1, 0.4) + broken * 0.05, 0.42],
      [59, flat * (0.12 + 0.35 * cl(1.9, 13, 0.05, 0.4)) * (1 - 0.6 * moor) + broken * 0.12, 0.55],
      [60, (flat * 0.05 + broken * 0.12) * cl(6.4, 6, 0.15, 0.45), 0.16],
      [61, (flat * 0.05 + broken * 0.1) * cl(2.6, 8, 0.2, 0.45), 0.3],
      [62, flat * 0.1 * cl(9.3, 10, 0.1, 0.4), 0.32],
      [63, broken * 0.16 * cl(4.5, 7, 0.1, 0.4), 0.45],
    );
  }
  // Step 98: Saltshore (layers 64-71): dune grasses thick on the dunes and thinning down the beach face, in drifts; pink
  // creeper and yellow cushions knitting the sand behind them; young palms and silvery shrubs further back. The open
  // beach is left bare.
  if (cell.salt > 0.25 && cell.h > 1.25 && cell.lake < 0.5) {
    const ss = smooth(0.25, 0.65, cell.salt) * (1 - 0.9 * smooth(0.05, 0.4, cell.village)) * smooth(0.7, 0.85, cell.c);
    const dune = ss * smooth(1.7, 2.8, cell.h), low = ss * smooth(1.25, 1.7, cell.h) * (1 - smooth(1.9, 2.8, cell.h)), back = ss * cell.saltBack;
    const drift = cl(4.4, 9, -0.12, 0.28);
    kinds.push(
      [64, dune * (0.12 + 0.34 * drift), 0.8],
      [65, dune * (0.05 + 0.16 * drift) * cl(2.2, 6, -0.2, 0.3), 1.05],
      [66, dune * 0.12 + low * (0.05 + 0.25 * cl(7.6, 7, 0.05, 0.35)), 0.5],
      [67, dune * (1 - 0.7 * cell.saltBack) * (0.1 + 0.2 * drift), 0.75],
      [68, (back * 0.28 + low * 0.1) * cl(6.3, 7, 0.05, 0.35), 0.24],
      [69, (back * 0.14 + low * 0.08) * cl(9.8, 6, 0.12, 0.4), 0.24],
      [70, back * 0.05 * cl(3.1, 9, 0.1, 0.35), 1.35],
      [71, back * 0.08 * cl(5.7, 10, 0.05, 0.35), 1.05],
    );
  }
  // Step 81: the Sunscar's own plants (layers 8-11): dry tussocks in loose drifts, thorn shrubs scattered, the odd
  // pillar succulent standing alone on firmer ground, and a few tumbleweeds caught in hollows. Nothing in water.
  if (cell.dry > 0.2 && cell.h > 0.4 && cell.lake < 0.5) {
    const dd = smooth(0.2, 0.7, cell.dry) * (1 - cell.village);
    const flat = smooth(0.85, 0.95, cell.c);
    kinds.push(
      [8, dd * (0.03 + 0.3 * cl(5.3, 11, 0.15, 0.4)), 0.55],
      [9, dd * 0.12 * cl(8.9, 14, 0.15, 0.4), 1.0],
      [10, dd * flat * 0.05 * cl(3.7, 20, 0.25, 0.45), 2.3],
      [11, dd * 0.04 * cl(6.1, 16, 0.2, 0.45), 0.55],
    );
  }
  for (const [layer, amount, size] of kinds) {
    const n = Math.round(22 * amount);
    for (let k = 0; k < n; k++) {
      const s = cell.i + hashU(cell.i * 5 + k, cell.j + layer, cell.face + 41);
      const t = cell.j + hashU(cell.j * 3 + layer, cell.i + k, cell.face + 43);
      place(s, t, _o);
      const hgt = size * (0.7 + 0.55 * hashU(k, cell.i + layer, cell.j + 3));
      const sway = layer >= 71 ? 0.3 : layer === 70 ? 0.55 : layer >= 68 ? 0.1 : layer >= 64 ? 1.15 : layer >= 60 ? (layer === 60 ? 0 : 0.25) : layer === 59 ? 0.9 : layer >= 56 ? 0.3 : layer >= 54 ? 0 : layer >= 52 ? 0.2 : layer >= 50 ? 0.4 : layer >= 48 ? 0.85 : layer >= 44 ? 0.2 : layer >= 40 ? 0.6 : layer >= 36 ? 0.3 : layer >= 32 ? 0.85 : layer >= 28 ? 0.15 : layer >= 24 ? 0.7 : layer === 6 || layer === 9 ? 0.35 : layer === 10 ? 0.05 : layer === 11 ? 0.15 : layer >= 16 && layer <= 19 ? 0.8 : layer === 21 ? 0.1 : layer >= 20 ? 0.35 : layer === 4 || layer >= 12 ? 0.7 : 1;
      out.push(_o[0], _o[1], _o[2], hashU(k, cell.j + layer, cell.i) * Math.PI * 2, hgt, hgt * aspect[layer], layer, hashU(cell.face + layer, cell.i * 7 + k, cell.j), dryLand * 0.4, 0, sway);
    }
  }
}
