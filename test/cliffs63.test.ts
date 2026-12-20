import { describe, expect, it } from 'vitest';
import { generateTerrain, terraced, terraceStats, TERRACE, walkReach, VILLAGE_DIAMETER_M } from '../src/sim/terrain';
import { FACE_POINTS, GRID_N } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';

/** Step 63: inland cliff bands (terraces) with ramps, away from the villages. */
describe('step 63: cliffs and terraces', () => {
  it('terraced(): flat treads, a short riser up to the next step, never lower than the tread below', () => {
    const step = 900;
    let prev = -Infinity;
    for (let h = 0; h <= 3 * step; h += 10) {
      const t = terraced(h, step);
      expect(t).toBeGreaterThanOrEqual(prev);
      prev = t;
    }
    // The lower 89 % of each step is flat; the riser climbs the whole step in the top 11 %.
    expect(terraced(step + 100, step)).toBe(step);
    expect(terraced(step + 780, step)).toBe(step);
    expect(terraced(2 * step - 1, step)).toBeGreaterThan(2 * step - 20);
  });

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`seed ${seed}: has cliff bands, every terraced shelf can be walked onto, villages untouched`, () => {
      const t = generateTerrain(seed);
      expect(terraceStats.points).toBeGreaterThan(2000);
      expect(terraceStats.stepCm).toBeGreaterThanOrEqual(TERRACE.stepCm[0]);
      expect(terraceStats.stepCm).toBeLessThanOrEqual(TERRACE.stepCm[1]);
      expect(terraceStats.stuck).toBe(0);
      // Nearly all dry land stays walkable from the villages (the cut-off bits are riser faces and natural crags; from
      // step 71 also the Broken Crown's rim and the Riven Gorge's walls, so 94 % rather than 95).
      const seen = walkReach(t.heights, t.villages);
      let land = 0, reached = 0;
      for (let g = 0; g < 6 * FACE_POINTS; g++) {
        if (t.heights[(g / FACE_POINTS) | 0][g % FACE_POINTS] <= 0) continue;
        land++;
        if (seen[g]) reached++;
      }
      expect(reached * 100).toBeGreaterThan(land * 94);
      // Each village site stays gentle: no step inside it steeper than 35 degrees.
      const S = GRID_N + 1;
      const cells = Math.floor(VILLAGE_DIAMETER_M / 2 / 3.02) - 2;
      for (const v of t.villages) {
        const a = t.heights[v.face];
        for (let dj = -cells; dj <= cells; dj++)
          for (let di = -cells; di <= cells; di++) {
            const i = v.i + di, j = v.j + dj;
            if (i < 0 || j < 0 || i >= GRID_N || j >= GRID_N || di * di + dj * dj > cells * cells) continue;
            const k = pointIndex(i, j);
            expect(Math.abs(a[k + 1] - a[k])).toBeLessThan(211);
            expect(Math.abs(a[k + S] - a[k])).toBeLessThan(211);
          }
      }
    }, 60000);
  }
});
