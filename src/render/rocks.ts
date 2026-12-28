import * as THREE from 'three/webgpu';
import {
  abs, attribute, cos, cross, dot, float, Fn, int, ivec2, length, mix, normalize, pow, positionWorld, select, sin, smoothstep,
  texture, textureLoad, transformNormalToView, varying, vec2, vec3, vertexIndex,
} from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOULDER_VARIANTS, KIND_ARCH, KIND_LOG, KIND_NEEDLE, KIND_OLD_GIANT, KIND_ERRATIC, KIND_HOODOO, KIND_TOR, type BoulderList } from '../sim/boulders';
import { BOULDER_LAYER, forestMask, MAT } from './groundRules';
import { terrainKinds } from './terrainKinds';
import { dusted, wetColour, wetRough } from './weather';
import { CellCache, hashU, type CellInfo } from './groundcover';
import { R, valueNoise, type HeightField } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import { uniform } from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Rocks (step 5b): the big boulders from the rules (World.boulders) and render-only small stones and pebbles.
 *
 * 14 code-built rock shapes: icospheres pushed out and in by seeded noise, with flattish bases; some rounded,
 * some angular (cut by planes), a few split by a crack. All shapes share one icosphere topology, so their vertex
 * positions and normals sit in a small float texture (one row per shape) and one instanced draw covers every rock
 * of one detail level: the vertex shader reads its shape's row by vertex index.
 *
 * Near boulders (under 45 m) use the fine sphere (642 vertices), the rest the coarse one (162); small stones use
 * the coarsest (42) and only exist within 45 m of the camera, from the same world-locked cell cache as the grass.
 * Textured triplanar with the boulder layer of the ground texture arrays (t3_boulder), with moss and lichen on
 * up-facing sides, more in damp places (forest, near water, low ground).
 */

const SHAPES = BOULDER_VARIANTS;
/** Step 64c: tor slabs are drawn this flat (y squash), so a tor reads as layered slabs, not round stones. */
const TOR_SQUASH = 0.58;
/** Instance layout: base xyz, yaw, radius m, lift m (centre above the base), shape, damp, y squash, tilt, unused. */
const STRIDE = 11;
export const ROCK_NEAR_M = 45;
export const STONES_END = 45;

interface ShapeSet {
  geom: THREE.BufferGeometry;
  verts: number;
  pos: THREE.DataTexture;
  nrm: THREE.DataTexture;
  /** Per shape: lowest and highest local y (unit radius, before the instance's y squash). */
  lo: Float32Array;
  hi: Float32Array;
}

/** Shape k's radius in direction d (unit), before squash; the base is flattened afterwards. */
function shapeRadius(k: number, dx: number, dy: number, dz: number): number {
  const kind = k % 4; // 0 rounded, 1 angular, 2 knobbly, 3 split
  const o = k * 7.31;
  let r = 1 + valueNoise(dx * 1.6 + o, dy * 1.6, dz * 1.6) * (kind === 0 ? 0.25 : 0.45) + valueNoise(dx * 4 + o, dy * 4 + 3, dz * 4) * (kind === 2 ? 0.22 : 0.1) + valueNoise(dx * 9 + o, dy * 9, dz * 9 + 1) * 0.04;
  if (kind === 1 || kind === 3) {
    // Cut by 7 seeded planes: a faceted, angular block.
    let cut = 1.4;
    for (let p = 0; p < 7; p++) {
      let nx = hashU(k, p, 1) - 0.5, ny = hashU(k, p, 2) - 0.5, nz = hashU(k, p, 3) - 0.5;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const dd = dx * nx + dy * ny + dz * nz;
      if (dd > 0.05) cut = Math.min(cut, (0.72 + 0.2 * hashU(k, p, 4)) / dd);
    }
    r = Math.min(r, cut * (1 + valueNoise(dx * 5 + o, dy * 5, dz * 5) * 0.06));
  }
  if (kind === 3) {
    // A crack through the rock: a groove along a seeded plane.
    let nx = hashU(k, 9, 1) - 0.5, nz = hashU(k, 9, 3) - 0.5;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l; nz /= l;
    const dd = Math.abs(dx * nx + dz * nz + dy * 0.15);
    r *= 1 - 0.22 * Math.max(0, 1 - dd / 0.07);
  }
  return r;
}

function buildShapes(detail: number): ShapeSet {
  const base = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
  const V = base.attributes.position.count;
  const pos = new Float32Array(V * SHAPES * 4);
  const nrm = new Float32Array(V * SHAPES * 4);
  const p = base.attributes.position.array as Float32Array;
  const lo = new Float32Array(SHAPES), hi = new Float32Array(SHAPES);
  for (let k = 0; k < SHAPES; k++) {
    const sq = 0.62 + 0.25 * hashU(k, 3, 3); // flatter than tall
    const sz = 0.72 + 0.28 * hashU(k, 4, 4);
    const g = new THREE.BufferGeometry();
    const arr = new Float32Array(V * 3);
    for (let v = 0; v < V; v++) {
      const dx = p[v * 3], dy = p[v * 3 + 1], dz = p[v * 3 + 2];
      const r = shapeRadius(k, dx, dy, dz);
      let y = dy * r * sq;
      const fl = -0.32 * sq;
      if (y < fl) y = fl + (y - fl) * 0.18; // flattish base
      arr[v * 3] = dx * r;
      arr[v * 3 + 1] = y;
      lo[k] = Math.min(lo[k], y);
      hi[k] = Math.max(hi[k], y);
      arr[v * 3 + 2] = dz * r * sz;
    }
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    g.setIndex(base.index);
    g.computeVertexNormals();
    const n = g.attributes.normal.array as Float32Array;
    for (let v = 0; v < V; v++) {
      const o = (k * V + v) * 4;
      pos[o] = arr[v * 3]; pos[o + 1] = arr[v * 3 + 1]; pos[o + 2] = arr[v * 3 + 2]; pos[o + 3] = 1;
      nrm[o] = n[v * 3]; nrm[o + 1] = n[v * 3 + 1]; nrm[o + 2] = n[v * 3 + 2]; nrm[o + 3] = 0;
    }
  }
  const tex = (data: Float32Array): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, V, SHAPES, THREE.RGBAFormat, THREE.FloatType);
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  };
  const geom = new THREE.InstancedBufferGeometry();
  geom.setIndex(base.index);
  geom.setAttribute('position', base.attributes.position);
  return { geom, verts: V, pos: tex(pos), nrm: tex(nrm), lo, hi };
}

const uEye = uniform(new THREE.Vector3());

function rockMaterial(shapes: ShapeSet, tex: TerrainTextures, name: string): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
  const ip = attribute('iPos', 'vec4').xyz;
  const ia = attribute('iA', 'vec4');
  const ib = attribute('iB', 'vec4');
  const up: N = normalize(ip);
  const ref = select(abs(up.y).greaterThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0));
  const e1: N = normalize(cross(ref, up));
  const e2: N = cross(up, e1);
  const cy = cos(ia.x), sy = sin(ia.x);
  const ax: N = e1.mul(cy).add(e2.mul(sy));
  // Right-handed (ax x up = az), so the rock keeps its winding (step 5b: a left-handed frame drew only back faces).
  const az: N = e1.mul(sy).sub(e2.mul(cy));
  // A little tilt (small stones lie every which way; boulders barely lean).
  const tilt = ib.z;
  const upT: N = normalize(up.add(ax.mul(tilt)));
  const row = int(ia.w);
  const col = int(vertexIndex);
  const lp: N = textureLoad(shapes.pos, ivec2(col, row)).xyz;
  const ln: N = textureLoad(shapes.nrm, ivec2(col, row)).xyz;
  const radV = ia.y;
  const local = (v: N, s: N): N => ax.mul(v.x.mul(s)).add(upT.mul(v.y.mul(s).mul(ib.y))).add(az.mul(v.z.mul(s)));
  mat.positionNode = Fn(() => ip.add(up.mul(ia.z)).add(local(lp, radV)))();
  const nW: N = normalize(ax.mul(ln.x).add(upT.mul(ln.y.div(ib.y))).add(az.mul(ln.z)));
  const nV: N = varying(nW);
  const damp: N = varying(ib.x);
  const upV: N = varying(up);

  // Triplanar t3_boulder (layer of the ground arrays), tiled per its manifest size.
  const tile = tex.manifest.materials[BOULDER_LAYER]?.tileM ?? 2.5;
  const p: N = positionWorld.div(tile);
  const n: N = normalize(nV);
  const bw0: N = pow(abs(n), vec3(4));
  const bw: N = bw0.div(bw0.x.add(bw0.y).add(bw0.z));
  const uvX = vec2(p.z, p.y), uvY = vec2(p.x, p.z), uvZ = vec2(p.x, p.y);
  const sampleC = (u: N): N => texture(tex.colour, u).depth(int(BOULDER_LAYER)).rgb;
  const sampleN = (u: N): N => texture(tex.normal, u).depth(int(BOULDER_LAYER)).xy.mul(2).sub(1);
  const sampleS = (u: N): N => texture(tex.surface, u).depth(int(BOULDER_LAYER));
  let colour: N = sampleC(uvX).mul(bw.x).add(sampleC(uvY).mul(bw.y)).add(sampleC(uvZ).mul(bw.z));
  const surf: N = sampleS(uvX).mul(bw.x).add(sampleS(uvY).mul(bw.y)).add(sampleS(uvZ).mul(bw.z));
  const tnX = sampleN(uvX), tnY = sampleN(uvY), tnZ = sampleN(uvZ);
  // UDN blend of the three planes' tangent normals onto the surface normal.
  const nMap: N = normalize(n.add(vec3(0, tnX.y, tnX.x).mul(bw.x)).add(vec3(tnY.x, 0, tnY.y).mul(bw.y)).add(vec3(tnZ.x, tnZ.y, 0).mul(bw.z)));
  // Moss on up-facing sides, more where damp; pale lichen spots on the rest; dark wet base near the ground.
  const facing = dot(n, upV);
  const mn = valueNoiseTsl(positionWorld.mul(1.3));
  const moss = smoothstep(0.25, 0.75, facing.add(mn.sub(0.5).mul(0.6))).mul(smoothstep(0.1, 0.9, damp.mul(0.85).add(0.15))).mul(smoothstep(0.38, 0.6, surf.y.add(mn.mul(0.4))));
  colour = mix(colour, mix(vec3(0.1, 0.12, 0.045), vec3(0.2, 0.21, 0.08), mn), moss.mul(0.6));
  const lichen = smoothstep(0.72, 0.8, valueNoiseTsl(positionWorld.mul(3.1).add(vec3(5.2, 1.1, 7.7)))).mul(float(1).sub(moss));
  colour = mix(colour, vec3(0.42, 0.42, 0.34), lichen.mul(0.55));
  const above = length(positionWorld).sub(length(ip)).toVar();
  const rad: N = varying(ia.y);
  colour = colour.mul(mix(float(0.6), float(1), smoothstep(0.0, rad.mul(0.35).max(0.01), above)));
  // Step 92: on the Ashlands the rocks are black basalt, dusted grey on top.
  const kinds = terrainKinds();
  if (kinds?.hasAsh) {
    const aw: N = kinds.sample(normalize(positionWorld)).ash;
    colour = mix(colour, mix(colour.mul(vec3(0.26, 0.25, 0.25)), vec3(0.09, 0.088, 0.085), smoothstep(0.55, 0.9, facing).mul(0.6)), aw);
  }
  // Step 98: on Saltshore they are the same cream rock as its shelves, with little moss.
  if (kinds?.hasSalt) {
    const sw: N = smoothstep(0.35, 0.65, kinds.sampleSalt(normalize(positionWorld)).salt);
    colour = mix(colour, mix(vec3(dot(colour, vec3(0.3, 0.6, 0.1))), colour, 0.35).mul(vec3(2.5, 2.2, 1.75)), sw);
  }
  mat.colorNode = dusted(wetColour(colour, 0.35), facing);
  mat.roughnessNode = wetRough(mix(surf.x, float(0.95), moss));
  mat.normalNode = transformNormalToView(nMap);
  mat.name = name;
  return mat;
}

/** Cheap 3D value noise in TSL (0..1). */
function valueNoiseTsl(p: N): N {
  const i = p.floor();
  const f = p.fract();
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const h = (o: N): N => sin(dot(i.add(o), vec3(127.1, 311.7, 74.7))).mul(43758.5453).fract();
  const x00 = mix(h(vec3(0, 0, 0)), h(vec3(1, 0, 0)), u.x);
  const x10 = mix(h(vec3(0, 1, 0)), h(vec3(1, 1, 0)), u.x);
  const x01 = mix(h(vec3(0, 0, 1)), h(vec3(1, 0, 1)), u.x);
  const x11 = mix(h(vec3(0, 1, 1)), h(vec3(1, 1, 1)), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

interface Batch {
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  attrs: THREE.InstancedBufferAttribute[];
}

function batch(shapes: ShapeSet, mat: THREE.Material, cap: number, name: string, shadows: boolean): Batch {
  const geom = new THREE.InstancedBufferGeometry();
  geom.setIndex(shapes.geom.index);
  geom.setAttribute('position', shapes.geom.attributes.position);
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
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.name = name;
  return { mesh, geom, attrs: [iPos, iA, iB] };
}

function upload(b: Batch, src: Float32Array, n: number): void {
  const [iPos, iA, iB] = b.attrs;
  const P = iPos.array as Float32Array, A = iA.array as Float32Array, B = iB.array as Float32Array;
  for (let k = 0; k < n; k++) {
    const o = k * STRIDE;
    P[k * 4] = src[o]; P[k * 4 + 1] = src[o + 1]; P[k * 4 + 2] = src[o + 2];
    A[k * 4] = src[o + 3]; A[k * 4 + 1] = src[o + 4]; A[k * 4 + 2] = src[o + 5]; A[k * 4 + 3] = src[o + 6];
    B[k * 4] = src[o + 7]; B[k * 4 + 1] = src[o + 8]; B[k * 4 + 2] = src[o + 9]; B[k * 4 + 3] = src[o + 10];
  }
  for (const [a, size] of [[iPos, 4], [iA, 4], [iB, 4]] as const) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, Math.max(1, n * size));
    a.needsUpdate = true;
  }
  b.geom.instanceCount = n;
}

export class RockView {
  readonly group = new THREE.Group();
  /** Boulders as drawn (render data, from the rules' list). */
  private readonly all: Float32Array;
  readonly boulderCount: number;
  private readonly near: Batch;
  private readonly far: Batch;
  private readonly stones: Batch;
  private readonly stoneCache: CellCache;
  private readonly stoneStaging: Float32Array;
  private readonly nearBuf: Float32Array;
  private readonly farBuf: Float32Array;
  private readonly lastEye = new THREE.Vector3(1e9, 0, 0);
  counts = { near: 0, far: 0, stones: 0 };

  constructor(list: BoulderList, tex: TerrainTextures, hf: HeightField, villages: ArrayLike<number>, lake: (x: number, y: number, z: number) => number) {
    const fine = buildShapes(3);
    const mid = buildShapes(2);
    const coarse = buildShapes(1);
    this.boulderCount = list.count;
    this.all = new Float32Array(list.count * STRIDE);
    const SU = 344409; // sphere units (rules)
    // Seated tor slabs so far (the rules list each tor's plinth first, then its column bottom to top).
    const torSeat: { dx: number; dy: number; dz: number; r: number; bottom: number; thick: number }[] = [];
    for (let k = 0; k < list.count; k++) {
      const x = list.pos[k * 3], y = list.pos[k * 3 + 1], z = list.pos[k * 3 + 2];
      const l = Math.hypot(x, y, z) || SU;
      const dx = x / l, dy = y / l, dz = z / l;
      const g = hf.groundDir(dx, dy, dz);
      // Step 64d: hoodoo spires drawn slimmer than their footprint (tall, thin), their caps a little smaller.
      // Step 64h: a Sky Arch's feet are drawn by the arch itself (src/render/skyArch.ts): no boulder there.
      const radius = list.kind[k] === KIND_ARCH || list.kind[k] === KIND_OLD_GIANT || list.kind[k] === KIND_NEEDLE || list.kind[k] >= KIND_LOG ? 0 : (list.diamCm[k] / 200) * (list.kind[k] === KIND_HOODOO ? (list.liftCm[k] > 0 ? 0.85 : 0.7) : 1);
      const sq = 0.62 + 0.25 * hashU(list.variant[k], 3, 3);
      const sink = list.sinkCm[k] / 100;
      // Step 64: an erratic is old and mossy; a tor weathered with a little moss in its joints.
      const kind = list.kind[k];
      const old = kind === KIND_ERRATIC ? 0.75 : kind === KIND_TOR ? 0.3 : kind === KIND_HOODOO ? 0.1 : 0;
      const damp = Math.min(1, forestMask(dx, dy, dz, villages) * 0.8 + lake(dx, dy, dz) * 0.7 + (kind === 3 ? 0.3 : 0) + Math.max(0, 1 - g / 6) * 0.4 + old);
      const o = k * STRIDE;
      let up = 0.32 * sq * radius - sink;
      let ysq = 1;
      if (kind === KIND_TOR || kind === KIND_HOODOO) {
        // Step 64c: tor slabs are flattened, and each upper slab is seated on the highest point of the slabs under
        // its footprint (sunk a few cm into them), so nothing floats. Step 64d: a hoodoo spire is drawn 4.2-6
        // times as tall as its (slimmed) width, so it reads tall and thin, and its capstone flat, seated on the spire the
        // same way.
        const lifted = list.liftCm[k] > 0;
        ysq = kind === KIND_TOR ? TOR_SQUASH : lifted ? 0.5 : 4.2 + 1.8 * hashU(k, 7, 7);
        const v = list.variant[k];
        const thick = (fine.hi[v] - fine.lo[v]) * radius * ysq;
        let bottom = R + g - sink; // a plinth slab: on the ground
        if (lifted) {
          let best = -Infinity;
          const ref = Math.abs(dy) > 0.9 ? [1, 0, 0] : [0, 1, 0];
          let ax = dy * ref[2] - dz * ref[1], ay = dz * ref[0] - dx * ref[2], az = dx * ref[1] - dy * ref[0];
          const al = Math.hypot(ax, ay, az);
          ax /= al; ay /= al; az /= al;
          const bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
          const P = 0.45 * radius;
          const probes = [[0, 0], [P, 0], [-P, 0], [0, P], [0, -P]];
          for (const s of torSeat) {
            for (const [pa, pb] of probes) {
              const px = (dx * R + ax * pa + bx * pb) / R, py = (dy * R + ay * pa + by * pb) / R, pz = (dz * R + az * pa + bz * pb) / R;
              const h = Math.hypot(px - s.dx, py - s.dy, pz - s.dz) * R / (s.r * 0.88);
              if (h >= 1) continue;
              best = Math.max(best, s.bottom + s.thick * Math.sqrt(1 - h * h));
            }
          }
          if (best > -Infinity) bottom = best - Math.min(0.15, 0.08 * thick);
        }
        torSeat.push({ dx, dy, dz, r: radius, bottom, thick });
        up = bottom - (R + g) - fine.lo[v] * radius * ysq;
      }
      this.all.set([dx * (R + g), dy * (R + g), dz * (R + g), (list.yaw[k] / 256) * Math.PI * 2, radius, up, list.variant[k], damp, ysq, kind === KIND_TOR || kind === KIND_HOODOO ? 0 : (hashU(k, 5, 5) - 0.5) * 0.12, 0], o);
    }
    this.nearBuf = new Float32Array(list.count * STRIDE);
    this.farBuf = new Float32Array(list.count * STRIDE);
    this.near = batch(fine, rockMaterial(fine, tex, 'boulders-near'), Math.max(1, list.count), 'boulders-near', true);
    this.far = batch(mid, rockMaterial(mid, tex, 'boulders-far'), Math.max(1, list.count), 'boulders-far', true);
    const STONE_CAP = 30000;
    this.stones = batch(coarse, rockMaterial(coarse, tex, 'stones'), STONE_CAP, 'stones', false);
    this.stoneStaging = new Float32Array(STONE_CAP * STRIDE);
    this.stoneCache = new CellCache('stones', STRIDE, STONE_CAP, hf, villages, lake, (cell, out, place) => stoneCell(cell, out, place, this.all, list));
    this.stoneCache.reach = STONES_END;
    this.group.add(this.near.mesh, this.far.mesh, this.stones.mesh);
    this.group.name = 'rocks';
  }

  update(camera: THREE.Camera, budgetMs = 0.6): void {
    uEye.value.copy(camera.position);
    const eye = camera.position;
    if (eye.distanceToSquared(this.lastEye) > 4) {
      this.lastEye.copy(eye);
      let nn = 0, nf = 0;
      const a = this.all;
      for (let k = 0; k < this.boulderCount; k++) {
        const o = k * STRIDE;
        const dx = a[o] - eye.x, dy = a[o + 1] - eye.y, dz = a[o + 2] - eye.z;
        const r = ROCK_NEAR_M + a[o + 4] * 8;
        if (dx * dx + dy * dy + dz * dz < r * r) this.nearBuf.set(a.subarray(o, o + STRIDE), nn++ * STRIDE);
        else this.farBuf.set(a.subarray(o, o + STRIDE), nf++ * STRIDE);
      }
      upload(this.near, this.nearBuf, nn);
      upload(this.far, this.farBuf, nf);
      this.counts.near = nn;
      this.counts.far = nf;
    }
    if (this.stones.mesh.visible) {
      this.stoneCache.update(eye, this.stoneStaging, budgetMs);
      if (this.stoneCache.changed) {
        upload(this.stones, this.stoneStaging, this.stoneCache.count);
        this.counts.stones = this.stoneCache.count;
      }
    }
  }

  get pending(): number {
    return this.stoneCache.pendingCells;
  }

  /** Step 6b: rebuild the small stones near a changed spot. */
  invalidate(x: number, y: number, z: number, radius: number): void {
    this.stoneCache.invalidate(x, y, z, radius);
  }

  /** Step 12a: boulders near a spot (world, metres) sit on the ground as it is now (a land spell moved it). */
  reground(x: number, y: number, z: number, radius: number, ground: (x: number, y: number, z: number) => number): number {
    const a = this.all;
    let n = 0;
    for (let k = 0; k < this.boulderCount; k++) {
      const o = k * STRIDE;
      if ((a[o] - x) ** 2 + (a[o + 1] - y) ** 2 + (a[o + 2] - z) ** 2 > radius * radius) continue;
      const l = Math.hypot(a[o], a[o + 1], a[o + 2]);
      const dx = a[o] / l, dy = a[o + 1] / l, dz = a[o + 2] / l;
      const r = R + ground(dx, dy, dz);
      a[o] = dx * r; a[o + 1] = dy * r; a[o + 2] = dz * r;
      n++;
    }
    if (n) this.lastEye.set(1e9, 0, 0);
    return n;
  }

  /** Step 204: boulders the rules took away (beside food) are not drawn. */
  hide(list: readonly number[]): void {
    for (const k of list) this.all[k * STRIDE + 4] = 0;
    if (list.length) this.lastEye.set(1e9, 0, 0);
  }

  /** Base direction of boulder k (tools aim the camera with it). */
  boulderDir(k: number): number[] {
    const o = k * STRIDE;
    const l = Math.hypot(this.all[o], this.all[o + 1], this.all[o + 2]);
    return [this.all[o] / l, this.all[o + 1] / l, this.all[o + 2] / l];
  }
}

/**
 * Small stones and pebbles in one cell (render only): scattered on scree and broken rock, a few at cliff feet and
 * on bare earth, and none in meadows except a rare one; never on sand or in villages.
 */
function stoneCell(cell: CellInfo, out: number[], place: (s: number, t: number, o: number[]) => void, _all: Float32Array, _list: BoulderList): void {
  const w = cell.w;
  const rocky = w[MAT.scree] * 1.0 + w[MAT.rock] * 0.35 + w[MAT.cliff] * 0.12 + w[MAT.earth] * 0.12 + w[MAT.grass] * 0.015 + w[MAT.forest] * 0.03;
  const amount = rocky * (1 - cell.village) * (1 - Math.max(w[MAT.sand], w[MAT.wetsand]));
  const n = Math.round(amount * 36 + (hashU(cell.i, cell.j, cell.face + 90) < amount * 36 % 1 ? 1 : 0));
  const o = [0, 0, 0, 0];
  for (let k = 0; k < n; k++) {
    const s = cell.i + hashU(cell.i * 11 + k, cell.j, cell.face + 61);
    const t = cell.j + hashU(cell.j * 13, cell.i + k, cell.face + 67);
    place(s, t, o);
    const r1 = hashU(k, cell.i + 7, cell.j + 71);
    // Pebbles to fist- and head-sized stones (4-35 cm across), most small; bigger ones on scree.
    const rad = (0.02 + 0.16 * r1 * r1 * r1 + 0.05 * r1 * w[MAT.scree]);
    const shape = Math.floor(hashU(k, cell.j, cell.i + 3) * SHAPES);
    const damp = Math.min(1, cell.forest * 0.8 + cell.lake * 0.7);
    out.push(o[0], o[1], o[2], hashU(cell.face, k, cell.i) * Math.PI * 2, rad, 0.06 * rad, shape, damp, 1, (hashU(k, 4, cell.j) - 0.5) * 0.9, 0);
  }
}

