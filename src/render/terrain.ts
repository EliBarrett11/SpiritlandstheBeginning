import { RampGrid, type RampSource } from './ramps';
import { GRID_N, PLANET_RADIUS_M } from '../sim/planetConstants';
import * as THREE from 'three/webgpu';
import type { Terrain as TerrainData } from '../sim';
import { HeightField } from './terrainMath';
import {
  AUX, HeightBounds, P, SPLIT, buildIndices, lodSplit, makeChunk, selectChunks, type Chunk, type SelectOptions,
} from './terrainLod';
import { makeTerrainMaterial, morphEye, uCliffs, uSplit } from './terrainMaterial';
import type { TerrainTextures } from './terrainTextures';
import type { BuildRequest, BuiltChunk, InitRequest, RegionUpdate, TerrainUpdate } from './terrainWorker';
import { setBuildingSites } from './groundRules';

/** Built chunk meshes kept for reuse (about 250 KB each on the GPU). */
const CACHE_MAX = 260;
/** At most this many chunks reach the GPU per frame... */
const UPLOADS_PER_FRAME = 2;
/** ...and uploads stop for the frame once this much main-thread time is spent on them. */
const UPLOAD_BUDGET_MS = 1.0;
/** Requests in flight per worker. */
const IN_FLIGHT_PER_WORKER = 3;

interface Entry {
  mesh: THREE.Mesh;
  level: number;
  lastUsed: number;
}

type Arrived = BuiltChunk & { worker: number };

/** Bounding sphere of a chunk from its vertices (fine and coarse shapes both inside), plus a small margin. */
function setBounds(g: THREE.BufferGeometry): void {
  g.computeBoundingSphere();
  const s = g.boundingSphere!;
  const coarse = g.getAttribute('coarsePos') as THREE.BufferAttribute;
  const a = coarse.array as Float32Array;
  let r2 = 0;
  for (let i = 0; i < a.length; i += 3) {
    const dx = a[i] - s.center.x, dy = a[i + 1] - s.center.y, dz = a[i + 2] - s.center.z;
    r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
  }
  s.radius = Math.max(s.radius, Math.sqrt(r2)) + 1;
}

const ATTRS = [
  ['position', 3],
  ['normal', 3],
  ['coarsePos', 3],
  ['coarseNormal', 3],
  ['aux', AUX],
] as const;

/**
 * The drawn terrain: a chunked level-of-detail mesh built by background workers, with a morphing shader and
 * the textured ground material (terrainMaterial.ts).
 *
 * Smooth flying: chunk meshes are pooled. A chunk that falls out of the cache gives its mesh (and GPU
 * buffers) to the next chunk that arrives, which copies its data in (one buffer write, no buffer creation),
 * and hands the worker's arrays back to it for its next build, so steady flying allocates nothing. At most
 * two chunks are uploaded per frame, inside a small time budget.
 */
export class TerrainView {
  readonly group = new THREE.Group();
  readonly hf: HeightField;
  readonly bounds: HeightBounds;
  private readonly roots: Chunk[];
  private material: THREE.Material;
  private readonly materials: { textured: THREE.Material; plain: THREE.Material; lite: THREE.Material | null };
  private readonly index: THREE.BufferAttribute;
  private readonly cache = new Map<string, Entry>();
  private readonly free: THREE.Mesh[] = [];
  private readonly requested = new Set<string>();
  /** Step 6b: cached chunks whose ground changed; they stay drawn until their rebuild arrives. */
  private readonly stale = new Set<string>();
  /** Chunks asked for by key (to re-request a stale one). */
  private readonly chunkOf = new Map<string, Chunk>();
  /** Builds that were in flight when the ground changed: asked for again once they arrive. */
  private readonly redo = new Set<string>();
  private readonly data: TerrainData;
  /** Waiting requests, kept sorted coarse levels first. */
  private readonly queue: Chunk[] = [];
  private readonly arrived: Arrived[] = [];
  private readonly workers: Worker[] = [];
  private readonly busy: number[] = [];
  private readonly frustum = new THREE.Frustum();
  /**
   * Shadow reach: towards the sun, in metres (the sun's direction times the longest shadow worth drawing).
   * Chunks out of view whose shadows can fall into view are kept, so hills behind the camera still cast.
   * The main pass skips them by its own frustum culling; only the shadow cascades draw them.
   */
  readonly shadowReach = new THREE.Vector3();
  private readonly projView = new THREE.Matrix4();
  private readonly wanted = new Set<string>();
  private readonly select: SelectOptions;
  private frame = 0;
  /** Stats for the overlay. */
  drawn = 0;
  triangles = 0;
  buildMs = 0;
  uploadMs = 0;
  /** Chunks uploaded in the last update, and brand-new meshes created so far (each makes new GPU buffers). */
  uploads = 0;
  meshesCreated = 0;
  /** Chunk uploads allowed per frame. */
  uploadsPerFrame = UPLOADS_PER_FRAME;

  constructor(data: TerrainData, hf: HeightField, private readonly textures: TerrainTextures, villages: number[], homes: number[], private readonly groundCube: THREE.CubeTexture) {
    this.hf = hf;
    this.data = data;
    this.bounds = new HeightBounds(hf);
    this.roots = [0, 1, 2, 3, 4, 5].map((f) => makeChunk(this.bounds, f, 0, 0, 0));
    this.index = new THREE.BufferAttribute(buildIndices(), 1);
    this.materials = { textured: makeTerrainMaterial(textures, groundCube, 'full'), plain: makeTerrainMaterial(textures, groundCube, 'plain'), lite: null };
    this.material = this.materials.textured;
    this.group.name = 'terrain';

    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./terrainWorkerBoot.ts', import.meta.url), { type: 'module', name: `planet:${PLANET_RADIUS_M}:${GRID_N}` });
      const init: InitRequest = { type: 'init', seed: data.seed, heights: data.heights, villages, homes };
      w.postMessage(init);
      w.onmessage = (e: MessageEvent<BuiltChunk>) => {
        this.busy[i]--;
        this.buildMs = e.data.ms;
        const a = e.data as Arrived;
        a.worker = i;
        this.arrived.push(a);
      };
      this.workers.push(w);
      this.busy.push(0);
    }
    const sel: SelectOptions = {
      ex: 0,
      ey: 0,
      ez: 0,
      inFrustum: (c) => this.inView(c.cx, c.cy, c.cz, c.radius),
      ready: (c) => this.cache.has(c.key),
      request: (c) => {
        this.wanted.add(c.key);
        this.requestChunk(c);
      },
      draw: (c) => {
        const e = this.cache.get(c.key)!;
        // A stale chunk is rebuilt while it stays drawn (wanted, or the queue's clean-up below drops it again).
        if (this.stale.has(c.key)) {
          this.wanted.add(c.key);
          this.requestChunk(c);
        }
        e.mesh.visible = true;
        e.lastUsed = this.frame;
        this.drawn++;
      },
    };
    this.select = sel;
    for (const r of this.roots) this.requestChunk(r);
  }

  /** Speed check: draw the ground with or without its textures (to measure what they cost on the GPU). */
  /** Speed checks: cliff walls' strata, ledge shading and streaks on or off (shader only). */
  setCliffs(on: boolean): void {
    uCliffs.value = on ? 1 : 0;
  }

  setTextured(on: boolean): void {
    this.material = on ? this.materials.textured : this.materials.plain;
    for (const m of this.group.children) (m as THREE.Mesh).material = this.material;
  }

  /** Step 77: coarser chunks far off (the Lowest preset: 0.6 of the usual split distance), or the usual ones. */
  setCoarse(on: boolean): void {
    lodSplit.k = on ? SPLIT * 0.6 : SPLIT;
    uSplit.value = lodSplit.k;
  }

  /** Step 37: the Lowest preset's simple ground (built the first time it is asked for), or the full one. */
  setSimple(on: boolean): void {
    if (on && !this.materials.lite) this.materials.lite = makeTerrainMaterial(this.textures, this.groundCube, 'lite');
    this.material = on ? this.materials.lite! : this.materials.textured;
    for (const m of this.group.children) (m as THREE.Mesh).material = this.material;
  }

  /** Chunks waiting to be built or uploaded (0 when the view has settled). */
  get pending(): number {
    let busy = 0;
    for (const b of this.busy) busy += b;
    return this.queue.length + this.arrived.length + busy;
  }

  /** Step 168: the Rising Paths, as the ground is drawn; main sets where they are read from. */
  readonly ramps = new RampGrid();
  rampsFrom: RampSource | null = null;

  /**
   * Step 6b: the height grid or the building sites changed. The height field and the workers re-read them, and
   * every chunk touching one of the changed spots (world points with a radius, metres) is rebuilt; the old mesh
   * stays drawn until the new one arrives, so nothing flickers.
   */
  refresh(plotPoints: readonly Uint8Array[], sites: Float32Array, spots: readonly { x: number; y: number; z: number; r: number }[]): void {
    if (this.rampsFrom) this.ramps.read(this.rampsFrom);
    this.hf.rebuild(this.data, plotPoints, this.ramps);
    setBuildingSites(sites);
    const msg: TerrainUpdate = { type: 'terrain', heights: this.data.heights.map((a) => a.slice()), plot: plotPoints.map((a) => a.slice()), sites: sites.slice(), ramps: this.ramps.any ? { own: this.ramps.own, bare: this.ramps.bare, list: this.ramps.list } : null };
    for (const w of this.workers) w.postMessage(msg);
    for (const key of this.requested) this.redo.add(key);
    for (const [key, e] of this.cache) {
      const s = e.mesh.geometry.boundingSphere;
      if (!s) continue;
      for (const p of spots) {
        if (Math.hypot(s.center.x - p.x, s.center.y - p.y, s.center.z - p.z) < s.radius + p.r) {
          this.stale.add(key);
          break;
        }
      }
    }
  }

  /**
   * Step 9b: one region of one face changed (a plot levelled a step). The height field and the workers re-read just
   * that region (the whole grid only near a face edge), and the chunks touching the spots are rebuilt.
   */
  refreshRegion(plotPoints: readonly Uint8Array[], sites: Float32Array, spots: readonly { x: number; y: number; z: number; r: number }[], face: number, i0: number, j0: number, i1: number, j1: number): void {
    const N = Math.round(Math.sqrt(this.data.heights[0].length)) - 1;
    const I0 = i0 - 4, J0 = j0 - 4, I1 = i1 + 4, J1 = j1 + 4;
    if (I0 < 2 || J0 < 2 || I1 > N - 2 || J1 > N - 2) {
      this.refresh(plotPoints, sites, spots);
      return;
    }
    if (this.rampsFrom) this.ramps.read(this.rampsFrom, face, I0, J0, I1, J1);
    this.hf.rebuildRegion(this.data, plotPoints, face, i0, j0, i1, j1, this.ramps);
    setBuildingSites(sites);
    const w = I1 - I0 + 1, hgt = J1 - J0 + 1;
    for (const wk of this.workers) {
      const heights = new Int32Array(w * hgt), plot = new Uint8Array(w * hgt);
      for (let j = J0; j <= J1; j++)
        for (let i = I0; i <= I1; i++) {
          heights[(j - J0) * w + i - I0] = this.data.heights[face][j * (N + 1) + i];
          plot[(j - J0) * w + i - I0] = plotPoints[face][j * (N + 1) + i];
        }
      const msg: RegionUpdate = { type: 'region', face, i0, j0, i1, j1, I0, J0, I1, J1, heights, plot, sites: sites.slice(), ramps: null };
      if (this.ramps.any) {
        const own = new Uint16Array(w * hgt), bare = new Int32Array(w * hgt);
        for (let j = J0; j <= J1; j++)
          for (let i = I0; i <= I1; i++) {
            own[(j - J0) * w + i - I0] = this.ramps.own[face][j * (N + 1) + i];
            bare[(j - J0) * w + i - I0] = this.ramps.bare[face][j * (N + 1) + i];
          }
        msg.ramps = { own, bare, list: this.ramps.list };
      }
      wk.postMessage(msg, [heights.buffer, plot.buffer]);
    }
    for (const key of this.requested) this.redo.add(key);
    for (const [key, e] of this.cache) {
      const s = e.mesh.geometry.boundingSphere;
      if (!s) continue;
      for (const p of spots) {
        if (Math.hypot(s.center.x - p.x, s.center.y - p.y, s.center.z - p.z) < s.radius + p.r) {
          this.stale.add(key);
          break;
        }
      }
    }
  }

  /** Step 9b: only the building sites changed (a plot placed or removed, the ground as it was). */
  refreshSites(sites: Float32Array, spots: readonly { x: number; y: number; z: number; r: number }[]): void {
    setBuildingSites(sites);
    for (const wk of this.workers) wk.postMessage({ type: 'sites', sites: sites.slice() });
    this.markStale(spots);
  }

  private markStale(spots: readonly { x: number; y: number; z: number; r: number }[]): void {
    for (const key of this.requested) this.redo.add(key);
    for (const [key, e] of this.cache) {
      const s = e.mesh.geometry.boundingSphere;
      if (!s) continue;
      for (const p of spots) {
        if (Math.hypot(s.center.x - p.x, s.center.y - p.y, s.center.z - p.z) < s.radius + p.r) {
          this.stale.add(key);
          break;
        }
      }
    }
  }

  private requestChunk(c: Chunk): void {
    this.chunkOf.set(c.key, c);
    if (this.requested.has(c.key) || (this.cache.has(c.key) && !this.stale.has(c.key))) return;
    this.requested.add(c.key);
    // Insert after every chunk of the same or a coarser level (coarse first, then oldest first).
    let i = this.queue.length;
    while (i > 0 && this.queue[i - 1].level > c.level) i--;
    this.queue.splice(i, 0, c);
  }

  private upload(d: Arrived): void {
    let mesh = this.free.pop();
    if (mesh) {
      // Reuse a retired chunk's mesh and GPU buffers: copy the data in, hand the arrays back to the worker.
      const g = mesh.geometry;
      for (const [name] of ATTRS) {
        const attr = g.getAttribute(name) as THREE.BufferAttribute;
        (attr.array as Float32Array).set(d[name]);
        attr.needsUpdate = true;
      }
      setBounds(g);
      this.workers[d.worker].postMessage(
        { type: 'recycle', position: d.position, normal: d.normal, coarsePos: d.coarsePos, coarseNormal: d.coarseNormal, aux: d.aux },
        [d.position.buffer, d.normal.buffer, d.coarsePos.buffer, d.coarseNormal.buffer, d.aux.buffer],
      );
    } else {
      const g = new THREE.BufferGeometry();
      for (const [name, size] of ATTRS) g.setAttribute(name, new THREE.BufferAttribute(d[name], size));
      g.setIndex(this.index);
      setBounds(g);
      mesh = new THREE.Mesh(g, this.material);
      // The chunk selection culls for the main view; real bounds let each shadow cascade skip chunks outside it.
      mesh.frustumCulled = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.meshesCreated++;
    }
    mesh.visible = false;
    mesh.name = d.key;
    // A rebuilt (stale) chunk: its old mesh goes back to the pool.
    const old = this.cache.get(d.key);
    if (old && old.mesh !== mesh) {
      old.mesh.visible = false;
      this.free.push(old.mesh);
    }
    this.cache.set(d.key, { mesh, level: d.key.charCodeAt(2) - 48, lastUsed: old ? old.lastUsed : this.frame });
    this.requested.delete(d.key);
    this.stale.delete(d.key);
    if (this.redo.delete(d.key)) {
      this.stale.add(d.key);
      const c = this.chunkOf.get(d.key);
      if (c) this.requestChunk(c);
    }
  }

  /** Per frame: choose chunks for this camera, start builds, upload finished ones. */
  /** In the view, or able to shadow it: the sphere swept from the sun's side towards the view. */
  private inView(x: number, y: number, z: number, r: number): boolean {
    const s = this.shadowReach;
    for (const pl of this.frustum.planes) {
      const d0 = pl.normal.x * x + pl.normal.y * y + pl.normal.z * z + pl.constant;
      // The shadow lands on the far side of the chunk from the sun: d at the end of the sweep.
      const d1 = d0 - (pl.normal.x * s.x + pl.normal.y * s.y + pl.normal.z * s.z);
      if (Math.max(d0, d1) < -r) return false;
    }
    return true;
  }

  update(camera: THREE.PerspectiveCamera): void {
    this.frame++;
    morphEye.value.copy(camera.position);
    // Finished builds reach the GPU, a few per frame.
    const t0 = performance.now();
    this.uploads = 0;
    for (let i = 0; i < this.uploadsPerFrame && this.arrived.length; i++) {
      this.upload(this.arrived.shift()!);
      this.uploads++;
      if (this.uploadsPerFrame === UPLOADS_PER_FRAME && performance.now() - t0 > UPLOAD_BUDGET_MS) break;
    }
    this.uploadMs = performance.now() - t0;

    for (const e of this.cache.values()) e.mesh.visible = false;
    this.projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView, camera.coordinateSystem);
    const sel = this.select;
    sel.ex = camera.position.x;
    sel.ey = camera.position.y;
    sel.ez = camera.position.z;
    this.drawn = 0;
    this.wanted.clear();
    selectChunks(this.roots, this.bounds, sel);
    this.triangles = this.drawn * (P * P * 2 + 8 * P);

    // Drop queued requests the view no longer wants (the six roots always stay wanted until built).
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const c = this.queue[i];
      if (c.level > 0 && !this.wanted.has(c.key)) {
        this.requested.delete(c.key);
        this.queue.splice(i, 1);
      }
    }
    for (let w = 0; w < this.workers.length; w++) {
      while (this.busy[w] < IN_FLIGHT_PER_WORKER && this.queue.length) {
        const c = this.queue.shift()!;
        const req: BuildRequest = { type: 'build', key: c.key, face: c.face, level: c.level, x0: c.x0, y0: c.y0 };
        this.workers[w].postMessage(req);
        this.busy[w]++;
      }
    }

    // Retire the least recently used chunks beyond the cache size; their meshes go to the pool.
    while (this.cache.size > CACHE_MAX) {
      let oldKey = '';
      let oldest = this.frame;
      for (const [key, e] of this.cache) {
        if (e.level > 0 && e.lastUsed < oldest) {
          oldest = e.lastUsed;
          oldKey = key;
        }
      }
      if (!oldKey) break;
      const e = this.cache.get(oldKey)!;
      e.mesh.visible = false;
      this.free.push(e.mesh);
      this.cache.delete(oldKey);
    }
  }
}
