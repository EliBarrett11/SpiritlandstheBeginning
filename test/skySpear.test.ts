/**
 * Sky Spear (step 27, coordinator's design with Elliott's change): a direct hit kills even a Shieldbearer and leaves a
 * Spiritcaller close to dead, knocked flat where she stands (not thrown); the lightning jumps on to up to three people
 * near, each hurt (not killed, if a Shieldbearer) and knocked down.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, DEAD, FLYING, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELL_SPEAR } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';

type V = [number, number, number];
/** Her world and a spot about 12 m from her. */
function stage(seed = 2): { w: World; me: Unit; T: V } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 4, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  for (let k = 0; k < 3; k++) w.step();
  const me = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  w.issue({ kind: 'spellTest', village: 0, on: true });
  const off = Math.round((12 / 200) * SPHERE_UNITS);
  const t = [me.p[0] + off, me.p[1], me.p[2]];
  const l = Math.hypot(t[0], t[1], t[2]);
  return { w, me, T: t.map((x) => Math.round((x / l) * SPHERE_UNITS)) as V };
}
const cm = (a: readonly number[], b: readonly number[]): number => Math.round((isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) * 20000) / SPHERE_UNITS);
/** Casts at a unit and runs on; how far it was moved by the strike (cm, -1 if not knocked). */
function strike(w: World, me: Unit, at: Unit, ticks = 30, watch: Unit[] = [at]): Map<number, number> {
  w.issue({ kind: 'cast', id: me.id, spell: SPELL_SPEAR, target: [at.p[0], at.p[1], at.p[2]] });
  const moved = new Map<number, number>(watch.map((u) => [u.id, -1]));
  for (let k = 0; k < ticks; k++) {
    w.step();
    for (const u of watch) if (u.state === FLYING && moved.get(u.id)! < 0) moved.set(u.id, cm(u.land, u.from));
  }
  return moved;
}

describe('Sky Spear (step 27)', () => {
  it('a direct hit kills a Shieldbearer', () => {
    expect(LAND.spear.dmg).toBeGreaterThanOrEqual(COMBAT.hp[1]);
    const { w, me, T } = stage();
    w.issue({ kind: 'spawnAt', village: 1, target: T, count: 1, role: ROLE_SHIELD });
    w.step(); w.step();
    const foe = w.units.list.filter((u) => u.village === 1 && u.role === ROLE_SHIELD).pop()!;
    w.issue({ kind: 'holdGround', ids: [foe.id], on: true });
    w.step();
    strike(w, me, foe);
    expect(foe.state === DEAD || foe.hp <= 0).toBe(true);
  });

  it('leaves a Spiritcaller close to dead, knocked flat where she stands', () => {
    const { w, me, T } = stage();
    w.issue({ kind: 'spawnCaller', village: 1 });
    for (let k = 0; k < 3; k++) w.step();
    const her = w.units.list.find((u) => u.type === CALLER && u.village === 1)!;
    w.issue({ kind: 'stop', ids: [her.id] });
    w.issue({ kind: 'warp', ids: [her.id], target: T });
    w.issue({ kind: 'holdGround', ids: [her.id], on: true });
    w.step(); w.step();
    const full = her.hp;
    const moved = strike(w, me, her);
    expect(her.state === DEAD).toBe(false);
    expect(her.hp).toBeGreaterThan(0);
    expect(her.hp).toBeLessThanOrEqual(Math.round(full * 0.15));
    expect(moved.get(her.id)).toBeGreaterThanOrEqual(0);
    expect(moved.get(her.id)).toBeLessThan(50);
  });

  it('jumps on to up to three people near, hurting and knocking them down', () => {
    const { w, me, T } = stage();
    w.issue({ kind: 'spawnAt', village: 1, target: T, count: 5, role: ROLE_SHIELD });
    w.step(); w.step();
    const squad = w.units.list.filter((u) => u.village === 1 && u.role === ROLE_SHIELD);
    expect(squad.length).toBe(5);
    w.issue({ kind: 'holdGround', ids: squad.map((u) => u.id), on: true });
    w.step();
    const moved = strike(w, me, squad[0], 30, squad);
    const sp = w.units.spells.spears[w.units.spells.spears.length - 1];
    expect(sp.chain.length).toBeLessThanOrEqual(LAND.spear.chainN);
    expect(sp.chain.length).toBeGreaterThanOrEqual(2);
    const dead = squad.filter((u) => u.state === DEAD || u.hp <= 0);
    expect(dead.length).toBe(1);
    const chained = squad.filter((u) => u.hp === COMBAT.hp[1] - LAND.spear.chainDmg);
    expect(chained.length).toBe(sp.chain.length);
    for (const u of chained) expect(moved.get(u.id)).toBeGreaterThanOrEqual(0);
    // The rest untouched.
    expect(squad.filter((u) => u.state === ALIVE && u.hp === COMBAT.hp[1]).length).toBe(5 - 1 - sp.chain.length);
  });
});
