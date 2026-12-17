/**
 * Call of Kin (step 28, the coordinator's design with Elliott's changes): a slow golden orb with one of the longest
 * ranges (60 m) that converts grey Wanderers only. Where it lands they kneel facing her, then join her tribe and walk to
 * her side. Enemy people in the wave are untouched.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, ROLE_KIN, ROLE_SHIELD, ROLE_WANDERER, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_CALL } from '../src/sim/spells';

type V = [number, number, number];
function spot(me: Unit, m: number): V {
  const off = Math.round((m / 200) * SPHERE_UNITS);
  const t = [me.p[0] + off, me.p[1], me.p[2]];
  const l = Math.hypot(t[0], t[1], t[2]);
  return t.map((x) => Math.round((x / l) * SPHERE_UNITS)) as V;
}
const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / SPHERE_UNITS) * 200;

describe('Call of Kin (step 28)', () => {
  it('has one of the longest ranges of any aimed spell', () => {
    const r = SPELLS[SPELL_CALL].rangeCm;
    expect(r).toBe(6000);
    const longer = SPELLS.filter((s) => s.rangeCm > r).map((s) => s.name);
    expect(longer.length).toBeLessThanOrEqual(3); // only the travel and world spells reach further
  });

  it('flies slowly, then far Wanderers kneel, join her tribe and walk to her; enemy Kin in the wave are untouched', () => {
    const w = new World(2);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 4, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: 0 });
    for (let k = 0; k < 3; k++) w.step();
    const me = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    w.issue({ kind: 'spellTest', village: 0, on: true });
    const T = spot(me, 50);
    w.issue({ kind: 'spawnAt', village: 1, target: T, count: 4, role: ROLE_WANDERER });
    w.issue({ kind: 'spawnAt', village: 1, target: T, count: 2, role: ROLE_KIN });
    w.step(); w.step();
    const wand = w.units.list.filter((u) => u.role === ROLE_WANDERER);
    const foes = w.units.list.filter((u) => u.village === 1 && u.role === ROLE_KIN);
    expect(wand.length).toBe(4);
    w.issue({ kind: 'holdGround', ids: foes.map((u) => u.id), on: true });
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_CALL, target: T });
    let flew = 0, knelt = false;
    for (let k = 0; k < 60 && !knelt; k++) {
      w.step();
      if (w.units.spells.orbs.length) flew++;
      if (wand.some((u) => u.callT)) knelt = true;
    }
    expect(flew).toBeGreaterThanOrEqual(25); // ~50 m at 15 m/s: over 3 s in the air
    expect(knelt).toBe(true);
    for (let k = 0; k < LAND.call.kneelTicks + 2; k++) w.step();
    for (const u of wand) {
      expect(u.state).toBe(ALIVE);
      expect(u.role).toBe(ROLE_KIN);
      expect(u.village).toBe(0);
    }
    for (const u of foes) { expect(u.village).toBe(1); expect(u.role).toBe(ROLE_KIN); }
    expect(foes.every((u) => u.role !== ROLE_SHIELD)).toBe(true);
    const d0 = Math.max(...wand.map((u) => metres(u.p, me.p)));
    for (let k = 0; k < 150; k++) w.step();
    const d1 = Math.max(...wand.map((u) => metres(u.p, me.p)));
    expect(d1).toBeLessThan(d0 - 15); // walking to her side
  });
});
