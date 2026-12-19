import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { plantTrees } from '../src/sim/trees';
import { placeBoulders, KIND_ERRATIC, KIND_TOR, LANDMARK_ROCKS } from '../src/sim/boulders';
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
        if (b.kind[k] < KIND_TOR) continue;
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
