import { describe, expect, it } from 'vitest';
import { classifyWater, LAKE, LAND, OCEAN } from '../src/sim/water';
import { DEFAULT_SEED, generateTerrain, MIN_LAKE_M, UNITS_PER_M } from '../src/sim/terrain';
import { FACE_POINTS, GRID_N } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';

/** A planet of deep sea with a ring of land on face 4 around an enclosed basin (radius in grid points). */
function ringWorld(basin: number, ring: number): Int32Array[] {
  const hs = Array.from({ length: 6 }, () => new Int32Array(FACE_POINTS).fill(-2000));
  const c = GRID_N / 2;
  for (let j = 0; j <= GRID_N; j++) {
    for (let i = 0; i <= GRID_N; i++) {
      const r2 = (i - c) * (i - c) + (j - c) * (j - c);
      if (r2 > basin * basin && r2 <= ring * ring) hs[4][pointIndex(i, j)] = 500;
    }
  }
  return hs;
}

describe('ocean and lakes (step 4b)', () => {
  it('the open ocean is one connected body; a basin enclosed by land is a lake', () => {
    const w = classifyWater(ringWorld(20, 30));
    const c = GRID_N / 2;
    expect(w.bodies.length).toBe(2);
    // Ocean on every face (it wraps the whole planet as one body), including across face edges.
    for (let f = 0; f < 6; f++) expect(w.kind[f][pointIndex(0, 0)]).toBe(OCEAN);
    expect(w.kind[4][pointIndex(c, c)]).toBe(LAKE);
    expect(w.kind[4][pointIndex(c + 25, c)]).toBe(LAND);
    expect(w.body[4 * FACE_POINTS + pointIndex(c, c)]).toBe(1);
  });

  it('a gap in the ring joins the basin to the ocean', () => {
    const hs = ringWorld(20, 30);
    const c = GRID_N / 2;
    for (let i = c + 19; i <= c + 31; i++) hs[4][pointIndex(i, c)] = -100;
    const w = classifyWater(hs);
    expect(w.bodies.length).toBe(1);
    expect(w.kind[4][pointIndex(c, c)]).toBe(OCEAN);
  });

  it('the generated planet has one open ocean and no lake under 30 m across', () => {
    for (const seed of [DEFAULT_SEED, 2]) {
      const t = generateTerrain(seed);
      const w = classifyWater(t.heights);
      const ocean = w.bodies[0].points.length;
      for (const b of w.bodies.slice(1)) {
        // Step 70: a river's bed may dip under sea level in coastal flats; that is river, not a sea-level lake.
        if (b.points.every((g) => t.lakes.level[Math.trunc(g / FACE_POINTS)][g % FACE_POINTS] > 0)) continue;
        expect(b.points.length).toBeLessThan(ocean / 10);
        expect(b.extent / UNITS_PER_M).toBeGreaterThanOrEqual(MIN_LAKE_M);
      }
    }
  }, 60000);
});
