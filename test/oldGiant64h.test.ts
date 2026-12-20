import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { World } from '../src/sim/world';
import { OLD_GIANT, PINE } from '../src/sim/trees';
import { T_FULL } from '../src/sim/wood';
import { KIND_OLD_GIANT } from '../src/sim/boulders';
import { cubePos, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const dist = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / M;

/** Step 64h: the Old Giant: one ancient pine in a clearing, never felled, dropping a log every 2 minutes. */
describe('step 64h: the Old Giant', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}: one, in its clearing, far from villages, can't be felled, drops logs`, () => {
      const w = new World(seed);
      const t = w.trees, W = w.woods;
      const k = t.old;
      expect(k).toBeGreaterThanOrEqual(0);
      expect(t.species[k]).toBe(PINE);
      expect(t.size[k]).toBe(255);
      const p = W.pos(k);
      for (const v of w.terrain.villages) expect(dist(p, spherifyInt(cubePos(v.face, v.i, v.j)))).toBeGreaterThan(OLD_GIANT.villageM[1] - 2);
      for (let o = 0; o < t.count - t.wild; o++) if (o !== k) expect(dist(p, W.pos(o))).toBeGreaterThan(OLD_GIANT.clearM - 0.5);
      // Its roots are an obstacle (a boulder kind, not drawn as a rock).
      const b = w.boulders;
      const roots = Array.from(b.kind).filter((x) => x === KIND_OLD_GIANT).length;
      expect(roots).toBe(1);
      // Never felled, never uprooted.
      expect(W.hasWork(k)).toBe(false);
      W.uproot(k, 10, null, true);
      expect(W.state[k]).toBe(T_FULL);
      // A log every dropTicks, up to maxLoose lying there; all near its trunk; counted as cut (wood is conserved).
      const before = W.ground.length, cut = W.cutTotal;
      for (let n = 1; n <= OLD_GIANT.maxLoose + 2; n++) W.step(n * OLD_GIANT.dropTicks);
      expect(W.ground.length - before).toBe(OLD_GIANT.maxLoose);
      expect(W.cutTotal - cut).toBe(OLD_GIANT.maxLoose);
      for (const g of W.ground.slice(before)) {
        const d = dist(g.p, p);
        expect(d).toBeGreaterThan(OLD_GIANT.dropCm / 100 - 0.5);
        expect(d).toBeLessThan(OLD_GIANT.dropCm / 100 + 0.5);
      }
      // One picked up: the next drop replaces it.
      W.pickUp(W.ground[W.ground.length - 1].id);
      W.step((OLD_GIANT.maxLoose + 3) * OLD_GIANT.dropTicks);
      expect(W.ground.length - before).toBe(OLD_GIANT.maxLoose);
      if (process.env.DUMP_OLD) writeFileSync(`/tmp/tt/old${seed}.json`, JSON.stringify({ k, dir: Array.from(p).map((x) => x / SPHERE_UNITS), h: t.groundCm[k] }));
    }, 60000);
  }
});
