import { Terrain } from '../sim/terrain';
import { HeightField } from './terrainMath';
import { buildChunk } from './terrainLod';

/**
 * Builds terrain chunk meshes off the main thread. Receives the game's height grid once, then chunk requests.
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
}

interface WorkerScope {
  onmessage: ((e: MessageEvent<InitRequest | BuildRequest>) => void) | null;
  postMessage(msg: unknown, transfer: Transferable[]): void;
}
const ctx = self as unknown as WorkerScope;
let hf: HeightField | null = null;

ctx.onmessage = (e: MessageEvent<InitRequest | BuildRequest>) => {
  const m = e.data;
  if (m.type === 'init') {
    hf = new HeightField(new Terrain(m.seed, m.heights, []));
    return;
  }
  if (!hf) return;
  const t0 = performance.now();
  const d = buildChunk(hf, m.face, m.level, m.x0, m.y0);
  ctx.postMessage(
    { type: 'built', key: m.key, ms: performance.now() - t0, ...d },
    [d.position.buffer, d.normal.buffer, d.coarsePos.buffer, d.coarseNormal.buffer, d.aux.buffer],
  );
};
