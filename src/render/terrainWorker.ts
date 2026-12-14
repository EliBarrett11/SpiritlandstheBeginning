import { Terrain } from '../sim/terrain';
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
}
/** Step 6b: the height grid changed (a plot was levelled) or the building sites did. */
export interface TerrainUpdate {
  type: 'terrain';
  heights: Int32Array[];
  plot: Uint8Array[];
  sites: Float32Array;
}
export interface RecycleRequest extends ChunkData {
  type: 'recycle';
}
export type BuiltChunk = ChunkData & { type: 'built'; key: string; ms: number };

interface WorkerScope {
  onmessage: ((e: MessageEvent<InitRequest | BuildRequest | RecycleRequest | TerrainUpdate>) => void) | null;
  postMessage(msg: unknown, transfer: Transferable[]): void;
}
const ctx = self as unknown as WorkerScope;
let hf: HeightField | null = null;
let villages: number[] = [];
const pool: ChunkData[] = [];

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    hf = new HeightField(new Terrain(m.seed, m.heights, []));
    villages = m.villages;
    return;
  }
  if (m.type === 'terrain') {
    setBuildingSites(m.sites);
    if (hf) hf.rebuild(new Terrain(0, m.heights, []), m.plot);
    return;
  }
  if (m.type === 'recycle') {
    pool.push({ position: m.position, normal: m.normal, coarsePos: m.coarsePos, coarseNormal: m.coarseNormal, aux: m.aux });
    return;
  }
  if (!hf) return;
  const t0 = performance.now();
  const d = buildChunk(hf, m.face, m.level, m.x0, m.y0, villages, pool.pop() ?? allocChunk());
  ctx.postMessage(
    { type: 'built', key: m.key, ms: performance.now() - t0, ...d },
    [d.position.buffer, d.normal.buffer, d.coarsePos.buffer, d.coarseNormal.buffer, d.aux.buffer],
  );
};
