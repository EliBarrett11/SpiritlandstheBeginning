/**
 * Step 103: shapes the planets the match setup previews, off the page's thread (about a third of a second each). It has
 * its own copy of the rules' modules at the 1v1 planet's size, so the page itself loads none of them before the match.
 * In: { id, seed, planet } for a map, or with `yours` and `rival` for its picture. Out: { id, villages } or { id, px }.
 */
import { generateTerrain, type Terrain } from '../sim';
import { GRID_N } from '../sim/planetConstants';
import { planetCode, type PlanetSettings } from '../sim/planetSettings';
import { cubeToDir, dirToFace, HeightField } from '../render/terrainMath';
import { previewFrame, previewPixels } from './setupPreview';

export interface MapAsk { id: number; seed: number; planet: PlanetSettings; yours?: readonly number[]; rival?: readonly number[] }
export interface MapReply { id: number; villages?: number[][]; px?: Uint8ClampedArray<ArrayBuffer> }

const scope = self as unknown as { onmessage: ((e: MessageEvent<MapAsk>) => void) | null; postMessage(m: MapReply, transfer?: Transferable[]): void };
const at = { face: 0, s: 0, t: 0 };
const maps = new Map<string, { t: Terrain; hf: HeightField }>();

scope.onmessage = (e) => {
  const { id, seed, planet, yours, rival } = e.data;
  const key = planetCode(seed, planet);
  let m = maps.get(key);
  if (!m) {
    const t = generateTerrain(seed, planet);
    m = { t, hf: new HeightField(t) };
    if (maps.size > 8) maps.delete(maps.keys().next().value as string);
    maps.set(key, m);
  }
  const { t, hf } = m;
  if (yours && rival) {
    const px = previewPixels(previewFrame(yours, rival), (x, y, z) => hf.groundDir(x, y, z), (x, y, z) => {
      const f = dirToFace(x, y, z, at);
      return t.terrainAt(f.face, Math.round(f.t) * (GRID_N + 1) + Math.round(f.s));
    });
    scope.postMessage({ id, px }, [px.buffer]);
    return;
  }
  const villages = t.villages.map((v) => { const d = [0, 0, 0]; cubeToDir(v.face, v.i, v.j, d); return d; });
  scope.postMessage({ id, villages });
};
