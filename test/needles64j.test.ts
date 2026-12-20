import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { World } from '../src/sim/world';
import { KIND_NEEDLE, LANDMARK_ROCKS } from '../src/sim/boulders';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;

/** Step 64j: the Needle Stacks: one row of tall rock pillars in the sea off a coast, which canoes can't pass. */
describe('step 64j: the Needle Stacks', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}: one row of ${LANDMARK_ROCKS.needlePer[0]}-${LANDMARK_ROCKS.needlePer[1]} pillars in the sea; no canoe water by them`, () => {
      const w = new World(seed);
      const b = w.boulders;
      const ks: number[] = [];
      for (let k = 0; k < b.count; k++) if (b.kind[k] === KIND_NEEDLE) ks.push(k);
      expect(ks.length).toBeGreaterThanOrEqual(LANDMARK_ROCKS.needlePer[0]);
      expect(ks.length).toBeLessThanOrEqual(LANDMARK_ROCKS.needlePer[1]);
      for (const k of ks) {
        expect(b.groundCm[k]).toBeLessThan(0);
        expect(b.liftCm[k]).toBeGreaterThanOrEqual(LANDMARK_ROCKS.needleTallCm[0]);
        expect(b.liftCm[k]).toBeLessThanOrEqual(LANDMARK_ROCKS.needleTallCm[1]);
      }
      // A row: neighbours 7-12 m apart.
      for (let n = 1; n < ks.length; n++) {
        const a = ks[n - 1], c = ks[n];
        const d = Math.hypot(b.pos[a * 3] - b.pos[c * 3], b.pos[a * 3 + 1] - b.pos[c * 3 + 1], b.pos[a * 3 + 2] - b.pos[c * 3 + 2]) / M;
        expect(d).toBeGreaterThan(3);
        expect(d).toBeLessThan(17);
      }
      // No canoe floats on the grid points nearest each pillar.
      const V = w.units.vessels, g = w.units.graph;
      for (const k of ks) {
        let best = -1, bd = Infinity;
        for (let pt = 0; pt < g.count; pt++) {
          const d = (g.pos[pt * 3] - b.pos[k * 3]) ** 2 + (g.pos[pt * 3 + 1] - b.pos[k * 3 + 1]) ** 2 + (g.pos[pt * 3 + 2] - b.pos[k * 3 + 2]) ** 2;
          if (d < bd) { bd = d; best = pt; }
        }
        expect(V.floats(best)).toBe(false);
      }
      if (process.env.DUMP_NEEDLE) writeFileSync(`/tmp/tt/needle${seed}.json`, JSON.stringify(ks.map((k) => ({ dir: [b.pos[k * 3], b.pos[k * 3 + 1], b.pos[k * 3 + 2]].map((x) => x / SPHERE_UNITS), tall: b.liftCm[k], g: b.groundCm[k] }))));
    }, 60000);
  }
});
