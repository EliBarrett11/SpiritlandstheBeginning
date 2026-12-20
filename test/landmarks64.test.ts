import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { plantTrees } from '../src/sim/trees';
import { placeBoulders, KIND_ARCH, KIND_ERRATIC, KIND_HOODOO, KIND_NEEDLE, KIND_TOR, LANDMARK_ROCKS } from '../src/sim/boulders';
import { cubePos, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const d = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): number =>
  Math.hypot(a[i * 3] - b[j * 3], a[i * 3 + 1] - b[j * 3 + 1], a[i * 3 + 2] - b[j * 3 + 2]) / M;

/** Step 64: natural landmarks: rock tors and erratic boulders. */
describe('step 64: tors and erratics', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: about ${LANDMARK_ROCKS.tors} tors and ${LANDMARK_ROCKS.erratics} erratics, away from villages and trunks, the same every time`, () => {
      const t = generateTerrain(seed);
      const trees = plantTrees(t, seed);
      const b = placeBoulders(t, trees, seed);
      const again = placeBoulders(t, trees, seed);
      expect(Array.from(again.pos)).toEqual(Array.from(b.pos));
      const vill = Int32Array.from(t.villages.flatMap((v) => spherifyInt(cubePos(v.face, v.i, v.j))));
      const tors: number[] = [];
      let erratics = 0;
      for (let k = 0; k < b.count; k++) {
        if (b.kind[k] < KIND_TOR || b.kind[k] === KIND_HOODOO || b.kind[k] === KIND_ARCH || b.kind[k] === KIND_NEEDLE) continue;
        for (let v = 0; v < t.villages.length; v++) expect(d(b.pos, k, vill, v)).toBeGreaterThan(LANDMARK_ROCKS.villageM - 5);
        for (let q = 0; q < trees.count; q++) expect(d(b.pos, k, trees.pos, q)).toBeGreaterThan(b.diamCm[k] / 200);
        if (b.kind[k] === KIND_ERRATIC) {
          erratics++;
          expect(b.diamCm[k]).toBeGreaterThanOrEqual(LANDMARK_ROCKS.erraticCm2[0]);
        } else if (b.liftCm[k] === 0 && !tors.some((o) => d(b.pos, k, b.pos, o) < 10)) tors.push(k);
        else if (b.liftCm[k] > 0) expect(b.liftCm[k]).toBeLessThan(600);
      }
      expect(erratics).toBe(LANDMARK_ROCKS.erratics);
      expect(tors.length).toBeGreaterThanOrEqual(LANDMARK_ROCKS.tors - 2);
      expect(tors.length).toBeLessThanOrEqual(LANDMARK_ROCKS.tors);
    }, 60000);
  }
});

/** Step 64d: hoodoo groups: thin spires, each with a capstone, on dry mid-height ground. */
describe('step 64d: hoodoos', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: ${LANDMARK_ROCKS.hoodooGroups} groups of ${LANDMARK_ROCKS.hoodooPer[0]}-${LANDMARK_ROCKS.hoodooPer[1]} capped spires, away from villages, other landmarks and trunks`, () => {
      const t = generateTerrain(seed);
      const trees = plantTrees(t, seed);
      const b = placeBoulders(t, trees, seed);
      const vill = Int32Array.from(t.villages.flatMap((v) => spherifyInt(cubePos(v.face, v.i, v.j))));
      const spires: number[] = [], caps: number[] = [], others: number[] = [];
      for (let k = 0; k < b.count; k++) {
        if (b.kind[k] === KIND_HOODOO) (b.liftCm[k] ? caps : spires).push(k);
        else if (b.kind[k] >= KIND_TOR && b.kind[k] !== KIND_ARCH && b.kind[k] !== KIND_NEEDLE) others.push(k);
      }
      expect(caps.length).toBe(spires.length);
      const groups: number[] = [];
      for (const k of spires) {
        expect(b.diamCm[k]).toBeGreaterThanOrEqual(LANDMARK_ROCKS.hoodooDiamCm[0]);
        expect(b.groundCm[k]).toBeGreaterThan(LANDMARK_ROCKS.hoodooCm[0] - 200);
        for (let v = 0; v < t.villages.length; v++) expect(d(b.pos, k, vill, v)).toBeGreaterThan(LANDMARK_ROCKS.villageM - 10);
        for (const o of others) expect(d(b.pos, k, b.pos, o)).toBeGreaterThan(LANDMARK_ROCKS.spacingM - 10);
        if (!groups.some((g) => d(b.pos, k, b.pos, g) < 10)) groups.push(k);
      }
      expect(groups.length).toBe(LANDMARK_ROCKS.hoodooGroups);
      expect(spires.length).toBeGreaterThanOrEqual(LANDMARK_ROCKS.hoodooGroups * LANDMARK_ROCKS.hoodooPer[0]);
    }, 60000);
  }
});

/** Step 64h: the Sky Arch: two feet about 30 m apart, far from villages, as tall as the rules say. */
describe('step 64h: Sky Arch', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}: one arch, its feet 24-36 m apart and well away from every village`, () => {
      const t = generateTerrain(seed);
      const trees = plantTrees(t, seed);
      const b = placeBoulders(t, trees, seed);
      const feet: number[] = [];
      for (let k = 0; k < b.count; k++) if (b.kind[k] === KIND_ARCH) feet.push(k);
      expect(feet.length).toBe(2 * LANDMARK_ROCKS.arches);
      const [a, c] = feet;
      expect(c).toBe(a + 1);
      const span = d(b.pos, a, b.pos, c);
      expect(span).toBeGreaterThan(24);
      expect(span).toBeLessThan(36);
      expect(b.liftCm[a]).toBeGreaterThanOrEqual(LANDMARK_ROCKS.archHeightCm[0]);
      expect(b.liftCm[a]).toBeLessThanOrEqual(LANDMARK_ROCKS.archHeightCm[1]);
      const vill = Int32Array.from(t.villages.flatMap((v) => spherifyInt(cubePos(v.face, v.i, v.j))));
      for (const k of feet) for (let v = 0; v < t.villages.length; v++) expect(d(b.pos, k, vill, v)).toBeGreaterThan(60);
    }, 60000);
  }
});
