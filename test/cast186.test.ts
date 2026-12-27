/**
 * Step 186 (Elliott, 2026-12-27): once a Spiritcaller's cast has begun it goes off. She can't be moved, weapons and
 * the land don't hurt her, and her own spells don't break it off; only another tribe's spell does.
 */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { LAND, SPELLS, SPELL_EMBERS, SPELL_LEVEL, SPELL_MOUNTAIN, SPELL_QUAKE } from '../src/sim/spells';
import { ALIVE, CALLER, DOWN, FLYING, ORDER_ATTACK, ORDER_CAST, ORDER_MOVE, ROLE_EMBER, ROLE_SHIELD, unitsFromCm, type Unit, type UnitCommand } from '../src/sim/units';
import { World } from '../src/sim/world';

type V = [number, number, number];
/** A place m metres east (x) and north (y) of c. */
function off(c: readonly number[], x: number, y: number): V {
  const n = c.map((v) => v / SPHERE_UNITS), l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = n.map((v, k) => v + (e[k] * x + f[k] * y) / PLANET_RADIUS_M), L = Math.hypot(...p);
  return p.map((v) => Math.round((v * SPHERE_UNITS) / L)) as V;
}
const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
type Rules = {
  knock(u: Unit, src: readonly number[], dist: number, weapon?: boolean): void;
  hurtUnit(t: Unit, dmg: number, from: Unit | null, src: readonly number[], weapon?: boolean): void;
};
const rules = (w: World): Rules => w.units as unknown as Rules;
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };

/** Her spells full, and (unless spell < 0) a cast of it just begun, 20 m off. */
function stage(spell: number): { w: World; me: Unit; at: V; left: () => number } {
  const w = new World(1);
  w.issue({ kind: 'setupVillage', village: 0, huts: 2, kin: 4, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.issue({ kind: 'fillSpells', village: 0 });
  run(w, 3);
  const me = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  const at = off(me.p, 20, 0);
  if (spell >= 0) {
    w.issue({ kind: 'cast', id: me.id, spell, target: at });
    run(w, 3);
    expect(me.castTick).toBeGreaterThanOrEqual(0);
  }
  return { w, me, at, left: () => w.units.spells.tribes[0].charges[spell] };
}
const erupts = (w: World): boolean => w.units.spells.morphs.some((m) => m.spell === SPELL_MOUNTAIN);
const CAST = SPELLS[SPELL_MOUNTAIN].castTicks;

describe('step 186: a cast that has begun goes off', () => {
  it('sent away mid-cast, she stands till Fire Mountain is cast, then goes', () => {
    const { w, me, left } = stage(SPELL_MOUNTAIN);
    const p0 = [...me.p], to = off(me.p, -20, 0);
    expect(left()).toBe(0);
    w.issue({ kind: 'moveUnits', ids: [me.id], target: to });
    run(w, CAST - 5);
    expect(me.order).toBe(ORDER_CAST);
    expect(me.p).toEqual(p0);
    run(w, 6);
    expect(erupts(w)).toBe(true);
    expect(me.order).toBe(ORDER_MOVE);
    // (Its heave throws her a little later if she is still near: step 50.)
    run(w, 5);
    expect(metres(me.p, to)).toBeLessThan(metres(p0, to));
  });

  it('no other order breaks it off either', () => {
    const { at } = stage(-1);
    const orders: ((id: number) => UnitCommand)[] = [
      (id) => ({ kind: 'stop', ids: [id] }),
      (id) => ({ kind: 'attackMove', ids: [id], target: at }),
      (id) => ({ kind: 'patrol', ids: [id], target: at }),
      (id) => ({ kind: 'guard', ids: [id], target: at }),
      (id) => ({ kind: 'holdGround', ids: [id], on: true }),
      (id) => ({ kind: 'wander', ids: [id], on: true }),
      (id) => ({ kind: 'hallPray', id }),
      (id) => ({ kind: 'moveUnits', ids: [id], target: at, queue: true }),
    ];
    for (const o of orders) {
      const { w, me } = stage(SPELL_MOUNTAIN);
      w.issue(o(me.id));
      run(w, CAST);
      expect(erupts(w), o(me.id).kind).toBe(true);
    }
  });

  it('a second spell ordered mid-cast follows the first', () => {
    const { w, me, at } = stage(SPELL_MOUNTAIN);
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_EMBERS, target: at });
    run(w, CAST);
    expect(erupts(w)).toBe(true);
    run(w, SPELLS[SPELL_EMBERS].castTicks + 4);
    expect(w.units.spells.rains.length).toBe(1);
  });

  it('warriors and fireballs neither hurt her nor knock her over, until the spell is away', () => {
    const { w, me } = stage(-1);
    const before = new Set(w.units.list.map((u) => u.id));
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 4, at: off(me.p, 0, 3) });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_EMBER, count: 4, at: off(me.p, 0, 10) });
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_MOUNTAIN, target: off(me.p, 25, 0) });
    run(w, 2);
    const foes = w.units.list.filter((u) => !before.has(u.id));
    w.issue({ kind: 'attack', ids: foes.map((u) => u.id), unit: me.id });
    const hp = me.hp;
    let struck = 0;
    while (me.castTick >= 0) {
      w.step();
      struck += foes.filter((f) => f.order === ORDER_ATTACK && f.swing === w.tick - 1).length;
      if (me.castTick >= 0) expect([me.hp, me.state]).toEqual([hp, ALIVE]);
    }
    expect(struck).toBeGreaterThan(2);
    expect(erupts(w)).toBe(true);
    run(w, 40);
    expect(me.hp).toBeLessThan(hp);
  });

  it("another tribe's spell breaks it off, and the charge is lost; what she was told comes after", () => {
    const { w, me, left } = stage(SPELL_MOUNTAIN);
    w.issue({ kind: 'moveUnits', ids: [me.id], target: off(me.p, -20, 0) });
    w.step();
    w.units.spells.land(SPELL_QUAKE, 1, off(me.p, 0, 20), off(me.p, 0, 6));
    run(w, 2);
    expect([FLYING, DOWN]).toContain(me.state);
    let went = false;
    for (let k = 0; k < CAST + 40; k++) {
      w.step();
      went ||= me.state === ALIVE && me.order === ORDER_MOVE;
    }
    expect(went).toBe(true);
    expect(erupts(w)).toBe(false);
    expect(left()).toBe(0);
  });

  it("a spell's own throw reaches her mid-cast, a weapon's does not", () => {
    const { w, me } = stage(SPELL_MOUNTAIN);
    const hp = me.hp;
    rules(w).knock(me, off(me.p, 0, 2), unitsFromCm(300), true);
    rules(w).hurtUnit(me, 10, null, me.p, true);
    expect([me.state, me.hp]).toEqual([ALIVE, hp]);
    rules(w).hurtUnit(me, 10, null, me.p);
    rules(w).knock(me, off(me.p, 0, 2), unitsFromCm(300));
    expect([me.state, me.hp]).toEqual([FLYING, hp - 10]);
  });

  it('her own Earthshake does not shake her out of her next cast', () => {
    const { w, me } = stage(-1);
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_MOUNTAIN, target: off(me.p, 25, 0) });
    run(w, 3);
    w.units.spells.land(SPELL_QUAKE, 0, me.p, off(me.p, 0, 6));
    run(w, Math.min(CAST, LAND.quake.ticks));
    expect(erupts(w)).toBe(true);
  });

  it('called off while she still walks into range, nothing is spent', () => {
    const { w, me } = stage(-1);
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_LEVEL, target: off(me.p, 60, 0) });
    run(w, 3);
    expect(me.order).toBe(ORDER_CAST);
    w.issue({ kind: 'moveUnits', ids: [me.id], target: off(me.p, -10, 0) });
    run(w, 2);
    expect(me.order).toBe(ORDER_MOVE);
    expect(w.units.spells.tribes[0].charges[SPELL_LEVEL]).toBe(SPELLS[SPELL_LEVEL].max);
  });
});
