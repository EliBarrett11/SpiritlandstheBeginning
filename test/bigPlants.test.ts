import { describe, expect, it } from 'vitest';
import { BIG_PLACES, BLOCKS, bigKinds, bigPlantAt, bigShare } from '../src/render/bigPlants';
import { hashU, type CellInfo } from '../src/render/groundcover';
import { cubeToDir, R } from '../src/render/terrainMath';

const cell = (o: Partial<CellInfo> = {}): CellInfo => ({
  face: 0, i: 0, j: 0, w: [1, 0, 0, 0, 0, 0, 0, 0], h: 5, c: 1, forest: 0, village: 0, grassVar: 0.5, lake: 0, snow: 0, dry: 0, wild: 0, gold: 0,
  cold: 0, fen: 0, ash: 0, ember: 0, stone: 0, salt: 0, saltBack: 0, dir: [0, 1, 0], ...o,
});
const aspect = Array.from({ length: 72 }, () => 1);
const all = (o: Partial<CellInfo> = {}): number[][] => {
  const out: number[][] = [];
  for (let k = 0; k < BIG_PLACES; k++) {
    const v = bigPlantAt(Math.floor(k / BLOCKS ** 2), k % BLOCKS, Math.floor(k / BLOCKS) % BLOCKS,
      (f, i, j) => { const d = [0, 0, 0]; cubeToDir(f, i + 0.5, j + 0.5, d); return cell({ dir: d, ...o }); },
      (f, s, t, at) => { cubeToDir(f, s, t, at); for (let q = 0; q < 3; q++) at[q] *= R + 5; at[3] = 5; }, hashU, aspect);
    if (v) out.push(v);
  }
  return out;
};

describe('the larger plants', () => {
  it('thin out with height, and some stand at every zoom', () => {
    let last = 2;
    for (let d = 10; d < 1500; d += 10) {
      const s = bigShare(d);
      expect(s).toBeLessThanOrEqual(last);
      last = s;
    }
    expect(bigShare(40)).toBe(1);
    expect(last).toBeGreaterThan(0.1);
    const plants = all();
    expect(plants.filter((p) => p[7] < last).length).toBeGreaterThan(100);
  });
  it('stand where the seed of the place puts them, larger than the small ones', () => {
    const a = all();
    expect(all()).toEqual(a);
    expect(a.length).toBeLessThan(BIG_PLACES * 0.7);
    expect(Math.min(...a.map((p) => p[4]))).toBeGreaterThan(0.7);
  });
  it('keep off water, steep ground, trodden earth and bare ground', () => {
    for (const o of [{ h: 0 }, { lake: 1 }, { c: 0.7 }, { village: 0.5 }, { w: [0, 0, 0, 0, 0, 0, 0, 0] }, { salt: 1, h: 2 }]) expect(bigKinds(cell(o))).toBeNull();
    expect(bigKinds(cell({ dry: 1 }))).not.toBeNull();
  });
});
