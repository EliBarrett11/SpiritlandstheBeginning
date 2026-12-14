import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, color, dot, exp2, float, length, mix, normalize, normalWorld, positionGeometry,
  normalGeometry, positionWorld, smoothstep, transformNormalToView,
} from 'three/tsl';
import type { Terrain as TerrainData } from '../sim';
import { HeightField } from './terrainMath';
import {
  FACE_SIZE_M, HeightBounds, MORPH_START, P, SPLIT, buildIndices, makeChunk, selectChunks,
  type Chunk, type ChunkData,
} from './terrainLod';
import type { BuildRequest } from './terrainWorker';

/** Built chunk meshes kept for reuse (about 250 KB each on the GPU). */
const CACHE_MAX = 260;
/** At most this many new chunk meshes are created per frame (each is uploaded on its first draw). */
const UPLOADS_PER_FRAME = 4;
/** Requests in flight per worker. */
const IN_FLIGHT_PER_WORKER = 3;

interface Entry {
  mesh: THREE.Mesh;
  lastUsed: number;
}

/**
 * The drawn terrain: a chunked level-of-detail mesh built by background workers, with a morphing shader
 * and placeholder colouring by height and slope.
 */
export class TerrainView {
  readonly group = new THREE.Group();
  readonly hf: HeightField;
  readonly bounds: HeightBounds;
  private readonly roots: Chunk[];
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly index: THREE.BufferAttribute;
  private readonly cache = new Map<string, Entry>();
  private readonly requested = new Set<string>();
  private readonly queue: Chunk[] = [];
  private readonly arrived: (ChunkData & { key: string })[] = [];
  private readonly workers: Worker[] = [];
  private readonly busy: number[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly projView = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private frame = 0;
  /** Stats for the overlay. */
  drawn = 0;
  triangles = 0;
  buildMs = 0;

  constructor(data: TerrainData, hf: HeightField) {
    this.hf = hf;
    this.bounds = new HeightBounds(hf);
    this.roots = [0, 1, 2, 3, 4, 5].map((f) => makeChunk(this.bounds, f, 0, 0, 0));
    this.index = new THREE.BufferAttribute(buildIndices(), 1);
    this.material = makeMaterial();
    this.group.name = 'terrain';

    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' });
      w.postMessage({ type: 'init', seed: data.seed, heights: data.heights });
      w.onmessage = (e: MessageEvent<ChunkData & { key: string; ms: number }>) => {
        this.busy[i]--;
        this.buildMs = e.data.ms;
        this.arrived.push(e.data);
      };
      this.workers.push(w);
      this.busy.push(0);
    }
    for (const r of this.roots) this.requestChunk(r);
  }

  /** Chunks waiting to be built or uploaded (0 when the view has settled). */
  get pending(): number {
    return this.queue.length + this.arrived.length + this.busy.reduce((a, b) => a + b, 0);
  }

  private requestChunk(c: Chunk): void {
    if (this.requested.has(c.key) || this.cache.has(c.key)) return;
    this.requested.add(c.key);
    this.queue.push(c);
  }

  private makeMesh(d: ChunkData & { key: string }): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
    g.setAttribute('coarsePos', new THREE.BufferAttribute(d.coarsePos, 3));
    g.setAttribute('coarseNormal', new THREE.BufferAttribute(d.coarseNormal, 3));
    g.setAttribute('aux', new THREE.BufferAttribute(d.aux, 2));
    g.setIndex(this.index);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.frustumCulled = false; // culled by the chunk selection
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.name = `terrain ${d.key}`;
    this.group.add(mesh);
    this.cache.set(d.key, { mesh, lastUsed: this.frame });
    this.requested.delete(d.key);
  }

  /** Per frame: choose chunks for this camera, start builds, upload finished ones. */
  update(camera: THREE.PerspectiveCamera): void {
    this.frame++;
    // Finished builds become meshes (a few per frame).
    for (let i = 0; i < UPLOADS_PER_FRAME && this.arrived.length; i++) this.makeMesh(this.arrived.shift()!);

    for (const e of this.cache.values()) e.mesh.visible = false;
    this.projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView, camera.coordinateSystem);
    const eye = camera.position;
    const wanted: Chunk[] = [];
    let drawn = 0;
    selectChunks(this.roots, this.bounds, {
      ex: eye.x,
      ey: eye.y,
      ez: eye.z,
      inFrustum: (c) => this.frustum.intersectsSphere(this.sphere.set(this.sphere.center.set(c.cx, c.cy, c.cz), c.radius)),
      ready: (c) => this.cache.has(c.key),
      request: (c) => wanted.push(c),
      draw: (c) => {
        const e = this.cache.get(c.key)!;
        e.mesh.visible = true;
        e.lastUsed = this.frame;
        drawn++;
      },
    });
    this.drawn = drawn;
    this.triangles = drawn * (P * P * 2 + 8 * P);

    // Newest wishes first; coarse chunks before fine ones; drop stale queued requests.
    for (const c of wanted) this.requestChunk(c);
    const wantedKeys = new Set(wanted.map((c) => c.key));
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (!wantedKeys.has(this.queue[i].key)) {
        this.requested.delete(this.queue[i].key);
        this.queue.splice(i, 1);
      }
    }
    this.queue.sort((a, b) => a.level - b.level);
    for (let w = 0; w < this.workers.length; w++) {
      while (this.busy[w] < IN_FLIGHT_PER_WORKER && this.queue.length) {
        const c = this.queue.shift()!;
        const req: BuildRequest = { type: 'build', key: c.key, face: c.face, level: c.level, x0: c.x0, y0: c.y0 };
        this.workers[w].postMessage(req);
        this.busy[w]++;
      }
    }

    // Forget the least recently used meshes beyond the cache size.
    if (this.cache.size > CACHE_MAX) {
      const old = [...this.cache.entries()].filter(([, e]) => e.lastUsed < this.frame).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
      for (let i = 0; i < old.length && this.cache.size > CACHE_MAX; i++) {
        const [key, e] = old[i];
        if (key.split('/')[1] === '0') continue; // keep the six whole-face chunks
        this.group.remove(e.mesh);
        e.mesh.geometry.dispose();
        this.cache.delete(key);
      }
    }
  }
}

/** Placeholder palette (style bible world colours, tuned for untextured ground). */
const SEA_FLOOR = 0x3d463a; // dark muddy grey-green
const SAND = 0xcdb894; // pale warm sand
const MOSS = 0x6b7a3a; // meadow green (style bible Moss)
const MEADOW_DEEP = 0x4a6a2c; // lusher green
const DRY_GRASS = 0x8c8a4c; // sun-dried grass
const EARTH = 0x6a5038; // bare earth (Umber family)
const ROCK = 0x84817a; // grey stone (between Ash and Lichen grey)
const SNOW = 0xe9e8e4;

function makeMaterial(): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  mat.name = 'terrain';

  // Morph towards the parent chunk's shape with distance (CDLOD). end = SPLIT x parent size.
  const aux = attribute('aux', 'vec2');
  const end = float(SPLIT * FACE_SIZE_M * 2).mul(exp2(aux.x.negate()));
  const start = end.mul(MORPH_START);
  const dist = length(positionGeometry.sub(cameraPosition));
  const k = dist.sub(start).div(end.sub(start)).clamp(0, 1);
  mat.positionNode = mix(positionGeometry, attribute('coarsePos', 'vec3'), k);
  const n = mix(normalGeometry, attribute('coarseNormal', 'vec3'), k);
  mat.normalNode = transformNormalToView(n).toVarying('vMorphNormal').normalize();

  // Placeholder colouring by height above sea level and slope, blended smoothly.
  const h = length(positionWorld).sub(500);
  const up = normalize(positionWorld);
  const c = dot(normalWorld, up); // cos(slope)
  const g = aux.y; // large-scale variation 0..1
  const grass = mix(mix(color(MOSS), color(MEADOW_DEEP), smoothstep(0.2, 0.8, g)), color(DRY_GRASS), smoothstep(0.7, 1.0, g).mul(0.6));
  const earthW = float(1).sub(smoothstep(0.835, 0.875, c)); // a thin band of bare earth, ~29-33 degrees
  const rockW = float(1).sub(smoothstep(0.8, 0.85, c)); // past ~32-37 degrees (cliffs)
  const sandW = float(1).sub(smoothstep(1.0, 1.7, h)).mul(smoothstep(0.86, 0.94, c));
  const snowW = smoothstep(47.5, 49.5, h.add(g.sub(0.5).mul(1.5))).mul(smoothstep(0.6, 0.72, c));
  const seaW = float(1).sub(smoothstep(-0.9, -0.15, h));
  let col = mix(grass, color(EARTH), earthW);
  col = mix(col, color(SAND), sandW);
  col = mix(col, color(ROCK), rockW);
  col = mix(col, color(SNOW), snowW);
  col = mix(col, color(SEA_FLOOR), seaW);
  mat.colorNode = col;
  return mat;
}
