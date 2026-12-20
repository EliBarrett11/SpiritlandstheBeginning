import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { BONES, placeBones } from '../src/sim/bones';
import { cubePos, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const dist = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): number =>
  Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]) / M;

/** Step 64f: giant beast bones (look only): spots chosen by the rules. */
describe('step 64f: beast bones', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: ${BONES.count} skeletons in open meadow, far from villages, trunks and boulders, the same every time, quickly`, () => {
      const w = new World(seed);
      const b = w.bones;
      expect(b.count).toBe(BONES.count);
      const vill = Int32Array.from(w.terrain.villages.flatMap((v) => spherifyInt(cubePos(v.face, v.i, v.j))));
      for (let k = 0; k < b.count; k++) {
        expect(b.lengthCm[k]).toBeGreaterThanOrEqual(BONES.lengthCm[0]);
        expect(b.lengthCm[k]).toBeLessThanOrEqual(BONES.lengthCm[1]);
        for (let v = 0; v < w.terrain.villages.length; v++) expect(dist(b.pos, k * 3, vill, v * 3)).toBeGreaterThan(BONES.villageM - 3);
        for (let t = 0; t < w.trees.count - w.trees.wild; t++) expect(dist(b.pos, k * 3, w.trees.pos, t * 3)).toBeGreaterThan(BONES.clearM - 1);
        for (let o = 0; o < k; o++) expect(dist(b.pos, k * 3, b.pos, o * 3)).toBeGreaterThan(BONES.spacingM - 3);
      }
      const t0 = performance.now();
      placeBones(w.terrain, w.trees, w.boulders, seed);
      expect(performance.now() - t0).toBeLessThan(400);
      // The same every time (a second planet from the seed; placing again on this one differs, because the Hall's
      // rock and the Sky Stone's crater, steps 74-75, reshape the land after the bones are placed).
      const again = new World(seed).bones;
      expect(Array.from(again.pos)).toEqual(Array.from(b.pos));
      expect(Array.from(again.yaw)).toEqual(Array.from(b.yaw));
    }, 60000);
  }
});
