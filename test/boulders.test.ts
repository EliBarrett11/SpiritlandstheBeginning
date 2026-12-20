import { describe, expect, it } from 'vitest';
import { generateTerrain, DEFAULT_SEED } from '../src/sim/terrain';
import { plantTrees } from '../src/sim/trees';
import { boulderChecksum, placeBoulders, BOULDER_RULES, BOULDER_VARIANTS, KIND_NEEDLE } from '../src/sim/boulders';
import { classifyWater, LAND } from '../src/sim/water';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const terrain = generateTerrain(DEFAULT_SEED);
const trees = plantTrees(terrain, DEFAULT_SEED);
const boulders = placeBoulders(terrain, trees, DEFAULT_SEED);
const M = SPHERE_UNITS / PLANET_RADIUS_M; // sphere units per metre
const dist = (a: ArrayLike<number>, ia: number, b: ArrayLike<number>, ib: number): number =>
  Math.hypot(a[ia * 3] - b[ib * 3], a[ia * 3 + 1] - b[ib * 3 + 1], a[ia * 3 + 2] - b[ib * 3 + 2]) / M;

describe('boulders in the rules (step 5b)', () => {
  it('the same seed gives the same boulder list; another seed a different one', () => {
    expect(boulderChecksum(placeBoulders(terrain, trees, DEFAULT_SEED))).toBe(boulderChecksum(boulders));
    const t2 = generateTerrain(2);
    expect(boulderChecksum(placeBoulders(t2, plantTrees(t2, 2), 2))).not.toBe(boulderChecksum(boulders));
  }, 60000);

  it('places a few hundred boulders, every variant, sizes 0.5-3.5 m with most of them small', () => {
    expect(boulders.count).toBeGreaterThan(300);
    expect(boulders.count).toBeLessThan(1500);
    expect(new Set(boulders.variant).size).toBe(BOULDER_VARIANTS);
    // (Step 64: tors and erratics are landmarks, bigger on purpose: checked in landmarks64.)
    const d = [...boulders.diamCm].filter((_, k) => boulders.kind[k] < 5).sort((a, b) => a - b);
    expect(d[0]).toBeGreaterThanOrEqual(BOULDER_RULES.minDiamCm);
    expect(d[d.length - 1]).toBeLessThanOrEqual(BOULDER_RULES.maxDiamCm);
    expect(d[d.length >> 1]).toBeLessThan(150); // median under 1.5 m
    expect(d[d.length - 1]).toBeGreaterThan(300); // and some big ones
  });

  it('no boulder in a village, in the sea or a lake, or below the waterline', () => {
    const vill = terrain.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
    const water = classifyWater(terrain.heights);
    for (let k = 0; k < boulders.count; k++) {
      // Step 64j: the Needle Stacks stand in the sea on purpose (test/needles64j.test.ts).
      if (boulders.kind[k] === KIND_NEEDLE) continue;
      for (const v of vill) expect(dist(boulders.pos, k, v, 0)).toBeGreaterThan(BOULDER_RULES.villageClearM - 0.01);
      expect(boulders.groundCm[k]).toBeGreaterThanOrEqual(BOULDER_RULES.minHeightCm);
      const f = boulders.face[k], i = boulders.i[k], j = boulders.j[k];
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(water.kind[f][pointIndex(i + a, j + b)]).toBe(LAND);
    }
  });

  it('no boulder overlaps a tree trunk, and boulders do not overlap each other (piles may touch)', () => {
    let worstTree = Infinity;
    let worstRock = Infinity;
    for (let k = 0; k < boulders.count; k++) {
      // (Step 64: a tor's slabs rest on each other: checked in landmarks64.)
      if (boulders.kind[k] >= 5) continue;
      const r = boulders.diamCm[k] / 200;
      for (let t = 0; t < trees.count; t++) {
        const d = dist(boulders.pos, k, trees.pos, t);
        if (d < 6) worstTree = Math.min(worstTree, d - r);
      }
      for (let q = k + 1; q < boulders.count; q++) {
        if (boulders.kind[q] >= 5) continue;
        const d = dist(boulders.pos, k, boulders.pos, q);
        if (d < 6) worstRock = Math.min(worstRock, d / (r + boulders.diamCm[q] / 200));
      }
    }
    expect(worstTree).toBeGreaterThan(BOULDER_RULES.treeGapM - 0.05);
    expect(worstRock).toBeGreaterThan(0.79);
  }, 60000);
});
