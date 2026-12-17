// Step 13a: the new people's speeds in the rules. Kin run 3.3 m/s on orders, warriors 3.6 m/s, and a Kin walking
// somewhere (village life, fetching, going to work) walks briskly at 1.39 m/s (each within +-10 %).
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { MATCH_SCALE, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { CALLER, UNIT_RULES } from '../src/sim/units';
import { matchWorld } from './train10b.helpers';

/** Metres a second from sphere units a tick (10 ticks a second). */
const mps = (u: number): number => (u * PLANET_RADIUS_M * 10) / SPHERE_UNITS;

describe('Step 13a: speeds', () => {
  it('the brisk walk is 1.39 m/s, every unit, the Spiritcaller too, 3.3 m/s (step 38)', () => {
    expect(mps(UNIT_RULES.stroll)).toBeCloseTo(1.39, 2);
    expect(MATCH_SCALE.kinWalkCmPerTick).toBe(33);
    expect(MATCH_SCALE.warriorWalkCmPerTick).toBe(33);
    expect(mps(UNIT_RULES.walk)).toBeCloseTo(3.3, 1);
    expect(mps(UNIT_RULES.warWalk)).toBeCloseTo(3.3, 1);
    expect(UNIT_RULES.callerWalk).toBe(UNIT_RULES.walk);
    expect(UNIT_RULES.warWalk).toBe(UNIT_RULES.walk);
  });

  it('every Kin walks within +-10 % of 1.39 m/s; the walk times between villages', () => {
    const w = matchWorld(1, 40, 0, 0);
    const kin = w.units.list.filter((u) => u.type !== CALLER);
    expect(kin.length).toBeGreaterThan(30);
    for (const u of kin) {
      expect(mps(u.strollSpeed)).toBeGreaterThan(1.39 * 0.9 - 0.01);
      expect(mps(u.strollSpeed)).toBeLessThan(1.39 * 1.1 + 0.01);
    }
    // Great-circle distances between the village centres, and the time to walk (1.39) and to run (3.3) them.
    const n = w.terrain.villages.length;
    const lines: string[] = [];
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        const pa = w.units.villagePos(a), pb = w.units.villagePos(b);
        const la = Math.hypot(...pa), lb = Math.hypot(...pb);
        const cos = (pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2]) / (la * lb);
        const m = Math.acos(Math.min(1, Math.max(-1, cos))) * PLANET_RADIUS_M;
        lines.push(`village ${a} - ${b}: ${m.toFixed(0)} m, walk ${(m / 1.39).toFixed(0)} s, run ${(m / 3.3).toFixed(0)} s`);
        expect(m).toBeGreaterThan(0);
      }
    console.log(lines.join('\n'));
  });
});
