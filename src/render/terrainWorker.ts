import { Terrain } from '../sim/terrain';
import { RampGrid } from './ramps';
import { HeightField } from './terrainMath';
import { setBuildingSites } from './groundRules';
import { allocChunk, buildChunk, type ChunkData } from './terrainLod';

/**
 * Builds terrain chunk meshes off the main thread. Receives the game's height grid once, then chunk requests.
 * The main thread hands the arrays back after uploading them ('recycle'), so steady flying allocates nothing.
 */
export interface BuildRequest {
  type: 'build';
  key: string;
  face: number;
  level: number;
  x0: number;
  y0: number;
}
export interface InitRequest {
  type: 'init';
  seed: number;
  heights: Int32Array[];
  /** Village centre directions, x, y, z per village. */
  villages: number[];
  /** Step 193: the villages people live in (trodden earth); the others are 0, 0, 0. */
  homes: number[];
}
/** Step 6b: the height grid changed (a plot was levelled) or the building sites did. */
export interface TerrainUpdate {
  type: 'terrain';
  heights: Int32Array[];
  plot: Uint8Array[];
  sites: Float32Array;
  /** Step 168: the Rising Paths (null: none yet). */
  ramps: Pick<RampGrid, 'own' | 'bare' | 'list'> | null;
}
export interface RecycleRequest extends ChunkData {
  type: 'recycle';
}
/** Step 9b: one region of one face changed (a plot levelled a step): its heights and plot points (rows I0..I1 x J0..J1). */
export interface RegionUpdate {
  type: 'region';
  face: number;
  i0: number;
  j0: number;
  i1: number;
  j1: number;
  /** The region's box with its margin: heights and plot points, row by row. */
  I0: number;
  J0: number;
  I1: number;
  J1: number;
  heights: Int32Array;
  plot: Uint8Array;
  sites: Float32Array;
  /** Step 168: the Rising Paths over the region's box (null: none yet). */
  ramps: { own: Uint16Array; bare: Int32Array; list: Float64Array } | null;
}
export type BuiltChunk = ChunkData & { type: 'built'; key: string; ms: number };

interface WorkerScope {
  onmessage: ((e: MessageEvent<InitRequest | BuildRequest | RecycleRequest | TerrainUpdate | RegionUpdate | { type: 'sites'; sites: Float32Array }>) => void) | null;
  postMessage(msg: unknown, transfer: Transferable[]): void;
}
const ctx = self as unknown as WorkerScope;
let hf: HeightField | null = null;
let terrain: Terrain | null = null;
let plot: Uint8Array[] = [];
let villages: number[] = [];
let homes: number[] = [];
const ramps = new RampGrid();
const pool: ChunkData[] = [];

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    terrain = new Terrain(m.seed, m.heights, []);
    hf = new HeightField(terrain);
    plot = Array.from({ length: 6 }, () => new Uint8Array(m.heights[0].length));
    villages = m.villages;
    homes = m.homes;
    return;
  }
  if (m.type === 'terrain') {
    setBuildingSites(m.sites);
    terrain = new Terrain(0, m.heights, []);
    plot = m.plot;
    if (m.ramps) {
      for (let f = 0; f < 6; f++) {
        ramps.own[f].set(m.ramps.own[f]);
        ramps.bare[f].set(m.ramps.bare[f]);
      }
      ramps.list = m.ramps.list;
    }
    if (hf) hf.rebuild(terrain, m.plot, ramps);
    return;
  }
  if (m.type === 'sites') {
    setBuildingSites(m.sites);
    return;
  }
  if (m.type === 'region') {
    setBuildingSites(m.sites);
    if (!hf || !terrain) return;
    const n = Math.round(Math.sqrt(terrain.heights[0].length));
    const w = m.I1 - m.I0 + 1;
    for (let j = m.J0; j <= m.J1; j++)
      for (let i = m.I0; i <= m.I1; i++) {
        terrain.heights[m.face][j * n + i] = m.heights[(j - m.J0) * w + i - m.I0];
        plot[m.face][j * n + i] = m.plot[(j - m.J0) * w + i - m.I0];
        if (!m.ramps) continue;
        ramps.own[m.face][j * n + i] = m.ramps.own[(j - m.J0) * w + i - m.I0];
        ramps.bare[m.face][j * n + i] = m.ramps.bare[(j - m.J0) * w + i - m.I0];
      }
    if (m.ramps) ramps.list = m.ramps.list;
    hf.rebuildRegion(terrain, plot, m.face, m.i0, m.j0, m.i1, m.j1, ramps);
    return;
  }
  if (m.type === 'recycle') {
    pool.push({ position: m.position, normal: m.normal, coarsePos: m.coarsePos, coarseNormal: m.coarseNormal, aux: m.aux });
    return;
  }
  if (!hf) return;
  const t0 = performance.now();
  const d = buildChunk(hf, m.face, m.level, m.x0, m.y0, villages, pool.pop() ?? allocChunk(), homes);
  ctx.postMessage(
    { type: 'built', key: m.key, ms: performance.now() - t0, ...d },
    [d.position.buffer, d.normal.buffer, d.coarsePos.buffer, d.coarseNormal.buffer, d.aux.buffer],
  );
};
