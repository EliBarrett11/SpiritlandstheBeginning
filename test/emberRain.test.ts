/**
 * Ember Rain (step 27b, the coordinator's design approved by Elliott): everyone in the circle (24 m across, three close Huts) catches fire and
 * burns (a Kin in about 3 s, a Shieldbearer in about 6), panics for 2 s when it catches; buildings in it burn; people
 * outside are untouched.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, DEAD, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_EMBERS } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';

type V = [number, number, number];
function spot(me: Unit, m: number): V {
  const off = Math.round((m / 200) * SPHERE_UNITS);
  const t = [me.p[0] + off, me.p[1], me.p[2]];
  const l = Math.hypot(t[0], t[1], t[2]);
  return t.map((x) => Math.round((x / l) * SPHERE_UNITS)) as V;
}
function stage(): { w: World; me: Unit } {
  const w = new World(2);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 4, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  for (let k = 0; k < 3; k++) w.step();
  const me = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  w.issue({ kind: 'spellTest', village: 0, on: true });
  return { w, me };
}

describe('Ember Rain (step 27b)', () => {
  it('burns about 25 a second: a Kin in about 3 s, a Shieldbearer in about 6', () => {
    const E = LAND.embers;
    const perS = (E.burnDmg * 10) / E.burnEvery;
    expect(COMBAT.hp[0] / perS).toBeGreaterThan(2);
    expect(COMBAT.hp[0] / perS).toBeLessThan(3.5);
    expect(COMBAT.hp[1] / perS).toBeGreaterThan(5);
    expect(COMBAT.hp[1] / perS).toBeLessThan(7);
    expect(E.radiusCm).toBe(1200);
    expect(E.lastTicks).toBe(90); // step 50 (Elliott): 9 s, 50% longer and stronger
    expect(SPELLS[SPELL_EMBERS].castTicks).toBeLessThanOrEqual(10);
  });

  it('a Kin in the middle catches fire, panics and dies; people well outside are untouched', () => {
    const { w, me } = stage();
    const T = spot(me, 14), far = spot(me, 40);
    w.issue({ kind: 'spawnAt', village: 1, target: T, count: 1, role: ROLE_KIN });
    w.issue({ kind: 'spawnAt', village: 1, target: far, count: 1, role: ROLE_SHIELD });
    w.step(); w.step();
    const kin = w.units.list.filter((u) => u.village === 1 && u.role === ROLE_KIN).pop()!;
    const out = w.units.list.filter((u) => u.village === 1 && u.role === ROLE_SHIELD).pop()!;
    w.issue({ kind: 'holdGround', ids: [out.id], on: true });
    w.issue({ kind: 'stop', ids: [kin.id] });
    w.step();
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_EMBERS, target: [kin.p[0], kin.p[1], kin.p[2]] });
    let panicked = false, burnt = false;
    for (let k = 0; k < 120; k++) {
      w.step();
      if (kin.fearT > w.tick) panicked = true;
      if (kin.burnT > w.tick) burnt = true;
    }
    expect(burnt).toBe(true);
    expect(panicked).toBe(true);
    expect(kin.state === DEAD || kin.hp <= 0).toBe(true);
    expect(out.state).toBe(ALIVE);
    expect(out.hp).toBe(COMBAT.hp[1]);
  });

  it('a building in the circle catches fire', () => {
    const { w, me } = stage();
    const hut = w.buildings.list.find((b) => b.village === 0 && b.type !== undefined && w.units.list.length >= 0 && b.fire === 0 && b.progress > 0)!;
    const c = (w.units as unknown as { info(b: unknown): { c: number[] } }).info(hut).c;
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_EMBERS, target: [c[0], c[1], c[2]] as V });
    for (let k = 0; k < 40; k++) w.step();
    expect(hut.fire).toBeGreaterThan(0);
  });
});
