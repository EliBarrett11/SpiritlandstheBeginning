// Step 14a: village life strolls at the plain walk pace (0.87 m/s); walking somewhere with a purpose stays brisk (1.39).
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { ACT_STROLL, CALLER, ORDER_WANDER, UNIT_RULES } from '../src/sim/units';
import { matchWorld } from './train10b.helpers';

const mps = (u: number): number => (u * PLANET_RADIUS_M * 10) / SPHERE_UNITS;

describe('Step 14a: stroll pace', () => {
  it('the leisure walk is 0.87 m/s', () => {
    expect(mps(Math.trunc((UNIT_RULES.stroll * UNIT_RULES.leisureMm) / 139))).toBeCloseTo(0.87, 1);
  });

  it('strolling Kin top out at their own walk pace (+-10 % of 0.87 m/s), never brisk', () => {
    const w = matchWorld(1, 40, 0, 0);
    let seen = 0, top = 0;
    for (let t = 0; t < 400; t++) {
      w.step();
      for (const u of w.units.list) {
        if (u.type === CALLER || u.order !== ORDER_WANDER || u.activity !== ACT_STROLL || u.running) continue;
        seen++;
        top = Math.max(top, mps(u.speed));
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(top).toBeGreaterThan(0.7);
    expect(top).toBeLessThan(0.87 * 1.1 + 0.02);
  });
});
