import { describe, expect, it } from 'vitest';
import { generateTerrain, DEFAULT_SEED } from '../src/sim/terrain';
import { plantTrees, treeChecksum, TREE_RULES, TREE_VARIANTS, PINE, BIRCH } from '../src/sim/trees';
import { forestMaskFx, FX, UNITS_PER_M } from '../src/sim/forest';
import { forestMask } from '../src/render/groundRules';
import { cubeToDir } from '../src/render/terrainMath';
import { cubePos, isqrt, pointIndex, spherifyInt } from '../src/sim/cube';
import { Rng } from '../src/sim/rng';
import { GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';

const terrain = generateTerrain(DEFAULT_SEED);
const trees = plantTrees(terrain, DEFAULT_SEED);

describe('trees in the rules (step 5a)', () => {
  it('the same seed gives the same list; another seed a different one', () => {
    expect(treeChecksum(plantTrees(terrain, DEFAULT_SEED))).toBe(treeChecksum(trees));
    const other = generateTerrain(2);
    expect(treeChecksum(plantTrees(other, 2))).not.toBe(treeChecksum(trees));
  }, 60000);

  // Step 5r: the 200 m planet keeps step 5a's forest density per square metre, so the count falls to ~1,500-2,000.
  // Steps 70-73: the large landmarks (crown, gorge, hot springs, hollow) take some forest land: 1,400 at least.
  it('plants about 1,500-2,000 trees on the default seed, both species, every variant', () => {
    expect(trees.count).toBeGreaterThan(1400);
    expect(trees.count).toBeLessThan(2000);
    expect(trees.perSpecies[PINE] + trees.perSpecies[BIRCH]).toBe(trees.count);
    expect(trees.perSpecies[BIRCH]).toBeGreaterThan(trees.count * 0.2);
    expect(trees.perSpecies[PINE]).toBeGreaterThan(trees.count * 0.2);
    const seen = new Set(trees.variant);
    expect(seen.size).toBe(TREE_VARIANTS);
  });

  it('no tree on beaches, below 1.5 m, above 45 m, on steep slopes or in a village centre', () => {
    const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
    const clear = TREE_RULES.villageClearM * UNITS_PER_M;
    for (let k = 0; k < trees.count; k++) {
      expect(trees.groundCm[k]).toBeGreaterThanOrEqual(170);
      expect(trees.groundCm[k]).toBeLessThanOrEqual(4500);
      const f = trees.face[k], i = trees.i[k], j = trees.j[k];
      const hs = terrain.heights[f];
      const h00 = hs[pointIndex(i, j)], h10 = hs[pointIndex(i + 1, j)], h01 = hs[pointIndex(i, j + 1)], h11 = hs[pointIndex(i + 1, j + 1)];
      const a = spherifyInt(cubePos(f, i, j)), b = spherifyInt(cubePos(f, i + 1, j));
      const cellM = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / UNITS_PER_M;
      const gx = (h10 - h00 + h11 - h01) / 200 / cellM;
      const gy = (h01 - h00 + h11 - h10) / 200 / cellM;
      expect(Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI).toBeLessThanOrEqual(30.5);
      for (const v of villages) {
        const d = Math.hypot(trees.pos[k * 3] - v[0], trees.pos[k * 3 + 1] - v[1], trees.pos[k * 3 + 2] - v[2]);
        expect(d).toBeGreaterThanOrEqual(clear);
      }
    }
  });

  it('trunks keep their minimum spacing', () => {
    const minU = TREE_RULES.minSpacingM * UNITS_PER_M * 0.999;
    const cell = 3 * UNITS_PER_M;
    const grid = new Map<string, number[]>();
    for (let k = 0; k < trees.count; k++) {
      const key = [0, 1, 2].map((a) => Math.floor(trees.pos[k * 3 + a] / cell)).join(',');
      (grid.get(key) ?? grid.set(key, []).get(key)!).push(k);
    }
    let pairs = 0;
    for (let k = 0; k < trees.count; k++) {
      const b = [0, 1, 2].map((a) => Math.floor(trees.pos[k * 3 + a] / cell));
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const o of grid.get([b[0] + dx, b[1] + dy, b[2] + dz].join(',')) ?? []) {
          if (o <= k) continue;
          const d = isqrt((trees.pos[k * 3] - trees.pos[o * 3]) ** 2 + (trees.pos[k * 3 + 1] - trees.pos[o * 3 + 1]) ** 2 + (trees.pos[k * 3 + 2] - trees.pos[o * 3 + 2]) ** 2);
          expect(d).toBeGreaterThanOrEqual(minU);
          pairs++;
        }
      }
    }
    expect(pairs).toBeGreaterThan(1000); // the check really compared neighbours
  });

  it('forests are dense (about one tree per 20-30 m^2) and the open land sparse', () => {
    const villages = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
    let inForest = 0;
    for (let k = 0; k < trees.count; k++) {
      if (forestMaskFx([trees.pos[k * 3], trees.pos[k * 3 + 1], trees.pos[k * 3 + 2]], villages) > FX / 2) inForest++;
    }
    // Forest area: sample the mask over the land where trees may grow.
    const rng = new Rng(9);
    let forestCells = 0, landCells = 0;
    for (let n = 0; n < 40000; n++) {
      const f = rng.nextInt(6), i = rng.nextInt(GRID_N), j = rng.nextInt(GRID_N);
      const h = terrain.heights[f][pointIndex(i, j)];
      if (h < 170 || h > 4500) continue;
      landCells++;
      if (forestMaskFx(spherifyInt(cubePos(f, i, j)), villages) > FX / 2) forestCells++;
    }
    const cellArea = (2 * Math.PI * PLANET_RADIUS_M / 4 / GRID_N) ** 2;
    const landArea = 6 * GRID_N * GRID_N * cellArea * (landCells / 40000);
    const forestArea = landArea * (forestCells / landCells);
    const perTree = forestArea / inForest;
    expect(perTree).toBeGreaterThan(16);
    // (Steps 70-73: forest-mask land now holds the large landmarks' walls and water too, so a little sparser.)
    expect(perTree).toBeLessThan(36);
    const openPerTree = (landArea - forestArea) / (trees.count - inForest);
    expect(openPerTree).toBeGreaterThan(perTree * 5);
  });

  it('the rules\' forest mask matches the ground shader\'s', () => {
    const vs = terrain.villages.map((p) => spherifyInt(cubePos(p.face, p.i, p.j)));
    const vd: number[] = [];
    for (const p of terrain.villages) { const d = [0, 0, 0]; cubeToDir(p.face, p.i, p.j, d); vd.push(...d); }
    const r = new Rng(5);
    for (let k = 0; k < 5000; k++) {
      const f = r.nextInt(6), i = r.nextInt(GRID_N + 1), j = r.nextInt(GRID_N + 1);
      const d = [0, 0, 0];
      cubeToDir(f, i, j, d);
      expect(Math.abs(forestMask(d[0], d[1], d[2], vd) - forestMaskFx(spherifyInt(cubePos(f, i, j)), vs) / FX)).toBeLessThan(0.005);
    }
  });
});
