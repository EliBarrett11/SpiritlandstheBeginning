import { describe, expect, it } from 'vitest';
import { generateTerrain, DEFAULT_SEED, VILLAGE_DIAMETER_M } from '../src/sim/terrain';
import { VILLAGE_CLEAR_FADE_M } from '../src/sim/forest';
import { GRID_N } from '../src/sim/planetConstants';
import { HeightField, R, cubeToDir } from '../src/render/terrainMath';
import { MAT, dominant, forestMask, materialWeights, numOps, villageMask } from '../src/render/groundRules';
import { Rng } from '../src/sim/rng';

const terrain = generateTerrain(DEFAULT_SEED);
const hf = new HeightField(terrain);
const villages: number[] = [];
for (const v of terrain.villages) {
  const d = [0, 0, 0];
  cubeToDir(v.face, v.i, v.j, d);
  villages.push(...d);
}
const cell = ((Math.PI / 2) * R) / GRID_N;
const rng = new Rng(77);
const rand = (): number => rng.nextU32() / 4294967296;
/** Village size relative to the old 120 m sites. */
const VS = VILLAGE_DIAMETER_M / 120;

/** Height, slope cos, masks and material weights at a grid point (s, t may be fractional). */
function at(f: number, s: number, t: number) {
  const h = hf.smooth(f, s, t);
  const gx = (hf.smooth(f, s + 1, t) - hf.smooth(f, s - 1, t)) / (2 * cell);
  const gy = (hf.smooth(f, s, t + 1) - hf.smooth(f, s, t - 1)) / (2 * cell);
  const c = 1 / Math.sqrt(1 + gx * gx + gy * gy);
  const d = [0, 0, 0];
  cubeToDir(f, s, t, d);
  const forest = forestMask(d[0], d[1], d[2], villages);
  const village = villageMask(d[0], d[1], d[2], villages);
  const w = materialWeights(numOps, h, c, forest, village);
  // Distance (m, straight line) to the nearest village centre.
  let near = Infinity;
  for (let k = 0; k < villages.length; k += 3) near = Math.min(near, Math.hypot(d[0] - villages[k], d[1] - villages[k + 1], d[2] - villages[k + 2]) * R);
  return { h, c, forest, village, near, w, top: dominant(w) };
}

/** Random interior grid samples. */
const samples = Array.from({ length: 30000 }, () => {
  const f = Math.floor(rand() * 6);
  const s = 2 + rand() * (GRID_N - 4);
  const t = 2 + rand() * (GRID_N - 4);
  return at(f, s, t);
});

describe('ground material placement', () => {
  it('weights always sum to 1', () => {
    for (const p of samples.slice(0, 2000)) expect(p.w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it('sand near the sea on gentle ground; wet sand at the waterline', () => {
    const beach = samples.filter((p) => p.h > 0.6 && p.h < 1.0 && p.c > 0.96 && p.village < 0.1);
    const wet = samples.filter((p) => p.h > -0.3 && p.h < 0.1 && p.c > 0.9);
    expect(beach.length).toBeGreaterThan(20);
    expect(wet.length).toBeGreaterThan(20);
    for (const p of beach) expect(p.top).toBe(MAT.sand);
    for (const p of wet) expect(p.top).toBe(MAT.wetsand);
  });

  it('rock on steep ground and cliffs (over ~43 degrees at both scales), earth on the slopes just below that', () => {
    const steep = samples.filter((p) => p.c < 0.73);
    expect(steep.length).toBeGreaterThan(50);
    for (const p of steep) expect([MAT.rock, MAT.cliff]).toContain(p.top);
    const mid = samples.filter((p) => p.c > 0.845 && p.c < 0.85 && p.h > 2);
    for (const p of mid) expect(p.top).toBe(MAT.earth);
  });

  it('gentle inland ground is grass or forest floor', () => {
    const land = samples.filter((p) => p.h > 5 && p.h < 35 && p.c > 0.95 && p.village < 0.05);
    expect(land.length).toBeGreaterThan(1000);
    for (const p of land) expect([MAT.grass, MAT.forest]).toContain(p.top);
  });

  // Measured outside the villages' forest clearings (which cover far more of the 200 m planet's land than of the
  // 700 m one's, so they would skew the share).
  it('forest floor covers about 15-25% of the grassland away from the villages', () => {
    const grassland = samples.filter((p) => p.h > 5 && p.h < 35 && p.c > 0.95 && p.village < 0.05 && p.near > VILLAGE_CLEAR_FADE_M);
    const forest = grassland.filter((p) => p.top === MAT.forest).length / grassland.length;
    console.log(`forest floor: ${(forest * 100).toFixed(1)}% of grassland`);
    expect(forest).toBeGreaterThan(0.15);
    expect(forest).toBeLessThan(0.25);
  });

  // Sizes scale with the 90 m villages (40-60 m across, 15 and 40 m out around the old 120 m ones).
  it('village centres are trampled earth, about 30-45 m across, with grass beyond', () => {
    for (const v of terrain.villages) {
      const centre = at(v.face, v.i, v.j);
      expect(centre.village).toBeGreaterThan(0.9);
      expect(centre.top).toBe(MAT.earth);
      // Along 8 directions: earth out to ~15 m, mostly not earth beyond 26 m (paths aside).
      let inner = 0;
      let outer = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.2;
        const p = (m: number) => at(v.face, v.i + (Math.cos(a) * m) / cell, v.j + (Math.sin(a) * m) / cell);
        if (p(15 * VS).village > 0.5) inner++;
        if (p(40 * VS).village > 0.5) outer++;
      }
      expect(inner).toBeGreaterThanOrEqual(6);
      expect(outer).toBeLessThanOrEqual(2);
    }
  });

  it('no rock on flat ground (under 10 degrees), whatever the height or masks (step 4b)', () => {
    const cFlat = Math.cos((10 * Math.PI) / 180);
    for (let k = 0; k < 4000; k++) {
      const c = cFlat + rand() * (1 - cFlat);
      const w = materialWeights(numOps, -2 + rand() * 40, c, rand(), rand(), cFlat + rand() * (1 - cFlat));
      expect(w[MAT.rock] + w[MAT.cliff]).toBe(0);
    }
  });

  it('a short steep bank on broadly gentle ground is not rock; a real cliff is (step 4b)', () => {
    const c = (deg: number): number => Math.cos((deg * Math.PI) / 180);
    const rockOrCliff = (w: number[]): number => w[MAT.rock] + w[MAT.cliff];
    expect(rockOrCliff(materialWeights(numOps, 10, c(45), 0, 0, c(25)))).toBe(0);
    expect(rockOrCliff(materialWeights(numOps, 10, c(50), 0, 0, c(50)))).toBeGreaterThan(0.9);
  });

  it('the steepest rock is cliff, medium rock slopes keep the T1 rock, and scree lies at cliff feet (step 5b)', () => {
    const c = (deg: number): number => Math.cos((deg * Math.PI) / 180);
    expect(materialWeights(numOps, 15, c(63), 0, 0, c(58))[MAT.cliff]).toBeGreaterThan(0.95);
    const medium = materialWeights(numOps, 15, c(41), 0, 0, c(41));
    expect(medium[MAT.rock]).toBeGreaterThan(medium[MAT.cliff]);
    // Foot of a cliff: steep over 7 m, locally ~30 degrees, above the beach.
    expect(dominant(materialWeights(numOps, 6, c(30), 0, 0, c(45)))).toBe(MAT.scree);
    // Never on flat ground, on beaches, or on a lone bank in gentle country.
    expect(materialWeights(numOps, 6, c(8), 0, 0, c(45))[MAT.scree]).toBe(0);
    expect(materialWeights(numOps, 1, c(30), 0, 0, c(45))[MAT.scree]).toBe(0);
    expect(materialWeights(numOps, 6, c(30), 0, 0, c(25))[MAT.scree]).toBe(0);
  });
});
