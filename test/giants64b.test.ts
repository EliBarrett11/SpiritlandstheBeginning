import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { GIANT } from '../src/sim/trees';
import { T_FALLEN, T_STUMP } from '../src/sim/wood';
import { cubePos, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const dist = (a: ArrayLike<number>, b: ArrayLike<number>): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / M;

/** Step 64b: fallen giant trunks, a natural landmark that is also a big wood store. */
describe('step 64b: fallen giant trunks', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: a few giants lie fallen far from villages, hold ${GIANT.logs} logs and block their length`, () => {
      const w = new World(seed);
      const W = w.woods;
      const t = w.trees;
      const giants: number[] = [];
      for (let k = 0; k < t.count; k++) if (t.giant[k]) giants.push(k);
      expect(giants.length).toBeGreaterThanOrEqual(GIANT.count - 2);
      expect(giants.length).toBeLessThanOrEqual(GIANT.count);
      const vill = w.terrain.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
      for (const k of giants) {
        const p = [t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]];
        for (const v of vill) expect(dist(p, v)).toBeGreaterThan(GIANT.villageM - 5);
        for (const o of giants) if (o !== k) expect(dist(p, [t.pos[o * 3], t.pos[o * 3 + 1], t.pos[o * 3 + 2]])).toBeGreaterThan(GIANT.spacingM - 5);
        expect(W.state[k]).toBe(T_FALLEN);
        expect(W.logs[k]).toBe(GIANT.logs);
        expect(W.logMax(k)).toBe(GIANT.logs);
      }
      // Blocking circles run the trunk's full length.
      const far = new Map<number, number>();
      W.trunkCircles((c, _r, pt) => {
        for (const k of giants) if (W.point[k] === pt) {
          const p = W.pos(k);
          far.set(k, Math.max(far.get(k) ?? 0, dist(c, p)));
        }
      });
      for (const k of giants) expect(far.get(k)!).toBeGreaterThan(GIANT.lengthCm / 100 - 3);
      // Chopped up, the stump stays for good.
      const k = giants[0];
      const p = W.pos(k);
      for (let n = 0; n < GIANT.logs; n++) W.cut(k, p, 10);
      expect(W.state[k]).toBe(T_STUMP);
      W.step(10 + 1000000);
      expect(W.state[k]).toBe(T_STUMP);
      // The same every time.
      expect(Array.from(new World(seed).trees.giant)).toEqual(Array.from(t.giant));
    }, 60000);
  }
});
