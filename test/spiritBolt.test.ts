/**
 * Spirit Bolt, Elliott's brief (2026-12-17): a quick cast and flight; a Kin hit square dies; everyone hit is thrown,
 * the weak farther than the strong.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, FLYING, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { MAGIC, SPELLS, SPELL_BOLT } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';

type V = [number, number, number];
/** Her world, and one enemy of a role put down about 12 m from her, standing still. */
function stage(role: number, seed = 2): { w: World; me: Unit; foe: Unit } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 4, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  for (let k = 0; k < 3; k++) w.step();
  const me = w.units.list.find((u) => u.type === CALLER)!;
  w.issue({ kind: 'spellTest', village: 0, on: true });
  const off = Math.round((12 / 200) * SPHERE_UNITS);
  const t = [me.p[0] + off, me.p[1], me.p[2]];
  const l = Math.hypot(t[0], t[1], t[2]);
  const T = t.map((x) => Math.round((x / l) * SPHERE_UNITS)) as V;
  w.issue({ kind: 'spawnAt', village: 1, target: T, count: 1, role });
  w.step();
  w.step();
  const foe = w.units.list.filter((u) => u.village === 1 && u.role === role).pop()!;
  if (role !== ROLE_KIN) w.issue({ kind: 'holdGround', ids: [foe.id], on: true });
  else w.issue({ kind: 'stop', ids: [foe.id] });
  w.step();
  return { w, me, foe };
}
/** Casts at where the foe stands and runs until the bolt has landed; the foe's throw (cm) or -1. */
function hit(role: number): { foe: Unit; thrownCm: number; ticks: number } {
  const { w, me, foe } = stage(role);
  w.issue({ kind: 'cast', id: me.id, spell: SPELL_BOLT, target: [foe.p[0], foe.p[1], foe.p[2]] });
  let thrownCm = -1, ticks = 0, flew = false;
  for (let k = 0; k < 40; k++) {
    w.step();
    if (w.units.bolts.length) flew = true;
    if (flew && !w.units.bolts.length && !ticks) ticks = k + 1;
    if (foe.state === FLYING && thrownCm < 0) thrownCm = Math.round((isqrt((foe.land[0] - foe.from[0]) ** 2 + (foe.land[1] - foe.from[1]) ** 2 + (foe.land[2] - foe.from[2]) ** 2) * 20000) / SPHERE_UNITS);
  }
  return { foe, thrownCm, ticks };
}

describe('Spirit Bolt (Elliott 2026-12-17)', () => {
  it('casts in a blink and lands well under a second later at 12 m', () => {
    expect(SPELLS[SPELL_BOLT].castTicks).toBeLessThanOrEqual(3);
    expect(hit(ROLE_SHIELD).ticks).toBeLessThanOrEqual(8);
  });

  it('a Kin hit square dies', () => {
    expect(MAGIC.bolt.dmg).toBeGreaterThan(COMBAT.hp[0]);
    expect(hit(ROLE_KIN).foe.state).not.toBe(ALIVE);
  });

  it('the weak are thrown farther than the strong', () => {
    const ember = hit(ROLE_EMBER), shield = hit(ROLE_SHIELD);
    expect(shield.thrownCm).toBeGreaterThan(150);
    expect(ember.thrownCm).toBeGreaterThan(shield.thrownCm * 1.4);
  });
});
