/** Step 56 (Elliott): Kin level a new plot by jumping INSIDE its rope, not round its outside. */
import { describe, expect, it } from 'vitest';
import { HUT, LODGE_SHIELD } from '../src/sim/buildings';
import { DO_LEVEL, JOB_LEVEL, ORDER_BUILD, unitsFromCm } from '../src/sim/units';
import { lodgeSpot, matchWorld, mine } from './train10b.helpers';

const d = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('step 56: levelling inside the plot', () => {
  for (const [name, type] of [['Hut', HUT], ['War Lodge', LODGE_SHIELD]] as const)
    it(`a ${name}'s levellers jump inside its rope`, () => {
      const w = matchWorld(1, 12, 30, 0);
      const s = lodgeSpot(w, type, 0);
      const before = w.buildings.list.length;
      w.issue({ kind: 'placeHut', village: 0, ...s, type, ids: mine(w).slice(0, 6).map((u) => u.id) });
      w.step();
      const b = w.buildings.list[before];
      const info = w.units.info(b);
      const inner = Math.max(...info.inner.map((p) => d(p, info.c)));
      const outer = Math.min(...info.spots.map((p) => d(p, info.c)));
      expect(inner).toBeLessThan(outer);
      let seen = 0;
      for (let t = 0; t < 900 && b.levelWork < b.levelNeed; t++) {
        w.step();
        for (const u of w.units.list)
          if (u.site === b.id && u.order === ORDER_BUILD && u.job === JOB_LEVEL && u.acting && u.act === DO_LEVEL) {
            seen++;
            expect(d(u.p, info.c)).toBeLessThan(inner + unitsFromCm(60));
          }
      }
      expect(seen).toBeGreaterThan(0);
    });
});
