import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { DRIFT } from '../src/sim/trees';
import { T_FALLEN, T_GONE } from '../src/sim/wood';
import { cubePos, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const dist = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / M;

/** Step 64e: driftwood on sea beaches: a little free wood, gone once cut up. */
describe('step 64e: driftwood', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: about ${DRIFT.count} pieces on beaches, ${DRIFT.logs} logs each, gone once cut`, () => {
      const w = new World(seed);
      const t = w.trees, W = w.woods;
      const drift: number[] = [];
      for (let k = 0; k < t.count; k++) if (t.drift[k]) drift.push(k);
      expect(drift.length).toBeGreaterThanOrEqual(DRIFT.count - 3);
      expect(drift.length).toBeLessThanOrEqual(DRIFT.count);
      const vill = w.terrain.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
      for (const k of drift) {
        expect(t.groundCm[k]).toBeGreaterThan(0);
        expect(t.groundCm[k]).toBeLessThan(DRIFT.beachCm[1] + 100);
        expect(t.giant[k]).toBe(0);
        expect(k).toBeLessThan(t.count - t.wild);
        for (const v of vill) expect(dist(W.pos(k), v)).toBeGreaterThan(DRIFT.villageM - 5);
        expect(W.state[k]).toBe(T_FALLEN);
        expect(W.logs[k]).toBe(DRIFT.logs);
      }
      const k = drift[0];
      for (let n = 0; n < DRIFT.logs; n++) W.cut(k, W.pos(k), 10);
      expect(W.state[k]).toBe(T_GONE);
      W.step(1000000);
      expect(W.state[k]).toBe(T_GONE);
      expect(Array.from(new World(seed).trees.drift)).toEqual(Array.from(t.drift));
    }, 60000);
  }
});
