/** Step 201: the ground's corners are kept between questions (drawing only): the same heights to the last bit, also after the ground changes. */
import { describe, expect, it } from 'vitest';
import { generateTerrain, DEFAULT_SEED } from '../src/sim/terrain';
import { GRID_N } from '../src/sim/planetConstants';
import { Rng } from '../src/sim/rng';
import { HeightField } from '../src/render/terrainMath';

const rng = new Rng(201);
const rand = (): number => rng.nextU32() / 4294967296;

describe('step 201: ground heights kept', () => {
  it('gives what a new height field gives, asked again and again, before and after a plot is levelled', () => {
    const terrain = generateTerrain(DEFAULT_SEED);
    const hf = new HeightField(terrain);
    const plots = Array.from({ length: 6 }, () => new Uint8Array((GRID_N + 1) * (GRID_N + 1)));
    // Places all over the planet (more than are kept), and a crowd on one spot.
    const at = Array.from({ length: 60000 }, (_, k) => (k < 40000 ? [k % 6, rand() * GRID_N, rand() * GRID_N] : [2, 60 + rand() * 12, 60 + rand() * 12]));
    const same = (): void => {
      let wrong = 0;
      const again = at.map(([f, s, t]) => hf.groundAt(f, s, t));
      const fresh = new HeightField(terrain);
      fresh.rebuild(terrain, plots);
      at.forEach(([f, s, t], k) => {
        const v = fresh.groundAt(f, s, t);
        if (v !== again[k] || v !== hf.groundAt(f, s, t)) wrong++;
      });
      expect(wrong).toBe(0);
    };
    same();
    const before = hf.groundAt(2, 66.3, 66.4);
    for (let j = 62; j <= 70; j++) for (let i = 62; i <= 70; i++) {
      terrain.heights[2][j * (GRID_N + 1) + i] = 900;
      plots[2][j * (GRID_N + 1) + i] = 1;
    }
    hf.rebuildRegion(terrain, plots, 2, 62, 62, 70, 70);
    expect(hf.groundAt(2, 66.3, 66.4)).not.toBe(before);
    same();
  });
});
