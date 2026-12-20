import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { World } from '../src/sim/world';
import { BLOWHOLES, blowsAt, placeBlowholes } from '../src/sim/blowholes';
import { cubePos, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { FLYING } from '../src/sim/units';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const dist = (a: ArrayLike<number>, b: ArrayLike<number>, o = 0): number => Math.hypot(a[0] - b[o], a[1] - b[o + 1], a[2] - b[o + 2]) / M;

/** Step 64i: blowhole rocks on the shore: each blasts on its own beat and throws whoever stands on the vent. */
describe('step 64i: blowhole rocks', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: about ${BLOWHOLES.count} on the shore, apart, away from villages, each on its beat`, () => {
      const w = new World(seed);
      const b = w.blowholes;
      expect(b.count).toBeGreaterThanOrEqual(BLOWHOLES.count - 2);
      expect(b.count).toBeLessThanOrEqual(BLOWHOLES.count);
      const vill = w.terrain.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
      for (let k = 0; k < b.count; k++) {
        expect(b.groundCm[k]).toBeGreaterThanOrEqual(BLOWHOLES.shoreCm[0]);
        expect(b.groundCm[k]).toBeLessThanOrEqual(BLOWHOLES.shoreCm[1]);
        for (const v of vill) expect(dist(v, b.pos, k * 3)).toBeGreaterThan(BLOWHOLES.villageM - 2);
        for (let o = 0; o < k; o++) expect(dist(b.pos.subarray(k * 3), b.pos, o * 3)).toBeGreaterThan(BLOWHOLES.spacingM - 2);
        expect(b.period[k]).toBeGreaterThanOrEqual(BLOWHOLES.periodTicks[0]);
        expect(b.period[k]).toBeLessThanOrEqual(BLOWHOLES.periodTicks[1]);
        // The sea direction is a unit-ish tangent.
        const l = Math.hypot(b.sea[k * 3], b.sea[k * 3 + 1], b.sea[k * 3 + 2]);
        expect(Math.abs(l - 1024)).toBeLessThan(8);
        let blasts = 0;
        for (let t = 1; t <= b.period[k] * 3; t++) if (blowsAt(b, k, t)) blasts++;
        expect(blasts).toBe(3);
      }
      // Same seed, same holes.
      const again = placeBlowholes(w.terrain, w.trees, w.boulders, seed);
      expect(Array.from(again.pos)).toEqual(Array.from(b.pos));
      if (process.env.DUMP_BLOW) writeFileSync(`/tmp/tt/blow${seed}.json`, JSON.stringify(Array.from({ length: b.count }, (_, k) => ({ dir: [b.pos[k * 3], b.pos[k * 3 + 1], b.pos[k * 3 + 2]].map((x) => x / SPHERE_UNITS), sea: [b.sea[k * 3], b.sea[k * 3 + 1], b.sea[k * 3 + 2]].map((x) => x / 1024), period: b.period[k], phase: b.phase[k] }))));
    }, 60000);
  }

  it('a Kin standing on a vent is thrown when it blasts', () => {
    const w = new World(1);
    const b = w.blowholes;
    w.issue({ kind: 'spawnKin', village: 0, count: 1, wander: false });
    w.step();
    const u = w.units.list.find((x) => x.type === 0 && x.state === 0);
    expect(u).toBeTruthy();
    if (!u) return;
    // Stand it beside the first vent and keep it there: within one beat it is thrown.
    let thrown = false;
    for (let n = 0; n <= b.period[0] + 1 && !thrown; n++) {
      u.p[0] = b.pos[0] + 30; u.p[1] = b.pos[1]; u.p[2] = b.pos[2];
      w.step();
      thrown = u.state === FLYING;
    }
    expect(thrown).toBe(true);
  }, 60000);
});
