/**
 * Step 211 (Elliott: "the Shaman should not move on her own"): the Spiritcaller stays where her player left her, day and
 * night, thrown over, after a cast or under attack. She strikes back within reach, and does what she is told.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { COMBAT } from '../src/sim/economy';
import { SPELL_BOLT } from '../src/sim/spells';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { ALIVE, CALLER, ORDER_ATTACK, ORDER_NONE, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { matchWorld } from './train10b.helpers';

type V = [number, number, number];
const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
const copy = (p: readonly number[]): V => [p[0], p[1], p[2]];
const off = (u: Unit, p: readonly number[], m: number): V => copy([0, 1, 2].map((k) => p[k] + Math.trunc((u.h[k] * unitsFromCm(m * 100)) / 1024)));
const run = (w: World, n: number, each?: () => void): void => {
  for (let t = 0; t < n; t++) {
    w.step();
    each?.();
  }
};
function start(): { w: World; her: Unit } {
  const w = matchWorld(1, 12, 0, 3);
  w.issue({ kind: 'spawnCaller', village: 0 });
  run(w, 3);
  return { w, her: w.units.list.find((u) => u.type === CALLER && u.village === 0)! };
}
function enemy(w: World, at: V, role: number): Unit {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village: 1, at, count: 1, role });
  w.step();
  return w.units.list.find((u) => !had.has(u.id) && u.village === 1)!;
}
/** How far she gets from where she stands over n ticks. */
function strays(w: World, her: Unit, n: number): number {
  const from = copy(her.p);
  let worst = 0;
  run(w, n, () => (worst = Math.max(worst, metres(her.p, from))));
  return worst;
}

describe('Step 211: the Spiritcaller never moves on her own', () => {
  it('stays put from the afternoon to the next morning, at home, where she was sent, and after a late cast', () => {
    const { w, her } = start();
    const night = (): number => {
      w.issue({ kind: 'clock', s: 16 * 3600 + 1800, rate: 60 });
      return strays(w, her, 1200);
    };
    expect(night()).toBeLessThan(1.5);
    w.issue({ kind: 'moveUnits', ids: [her.id], target: off(her, her.p, 15) });
    run(w, 200);
    expect(her.order).toBe(ORDER_NONE);
    expect(night()).toBeLessThan(1.5);
    // The case seen: a cast late at night.
    w.issue({ kind: 'clock', s: 23 * 3600, rate: 1 });
    w.issue({ kind: 'fillSpells', village: 0 });
    w.step();
    const cast0 = w.units.casts[0];
    w.issue({ kind: 'cast', id: her.id, spell: SPELL_BOLT, target: off(her, her.p, 8) });
    expect(strays(w, her, 300)).toBeLessThan(1.5);
    expect(w.units.casts[0]).toBe(cast0 + 1);
  });

  it('thrown over in her own village, she gets up and stays where she landed', () => {
    const { w, her } = start();
    w.issue({ kind: 'blast', centre: off(her, her.p, 2) });
    let down = false;
    run(w, 100, () => (down ||= her.state !== ALIVE));
    expect(down).toBe(true);
    expect(her.state).toBe(ALIVE);
    expect(her.order).toBe(ORDER_NONE);
    expect(strays(w, her, 900)).toBeLessThan(1.5);
  });

  it('never goes after an enemy near by or one that throws at her; strikes back at one that reaches her', () => {
    const { w, her } = start();
    const post = copy(her.p);
    const far = enemy(w, off(her, post, 9), ROLE_EMBER);
    run(w, 40);
    expect(metres(her.p, post)).toBeLessThan(5); // (a fireball may throw her)
    expect(her.foeU).toBe(0);
    w.issue({ kind: 'despawn', ids: [far.id] });
    run(w, 60);
    her.hp = COMBAT.callerHp;
    const from = copy(her.p);
    const foe = enemy(w, off(her, from, 7), ROLE_SHIELD);
    w.issue({ kind: 'attack', ids: [foe.id], unit: her.id, building: 0 });
    let walked = 0, hit = false;
    run(w, 300, () => {
      if (her.walking) walked++;
      hit ||= foe.hp < COMBAT.hp[ROLE_SHIELD];
    });
    expect(walked).toBe(0);
    expect(hit).toBe(true);
  });

  it('struck on her way, she keeps going; told to attack, she goes, and stops when it is done', () => {
    const { w, her } = start();
    const goal = off(her, her.p, 25);
    const foe = enemy(w, off(her, her.p, 3), ROLE_KIN);
    w.issue({ kind: 'moveUnits', ids: [her.id], target: goal });
    run(w, 260);
    expect(metres(her.p, goal)).toBeLessThan(3);
    w.issue({ kind: 'despawn', ids: [foe.id] });
    const a = enemy(w, off(her, her.p, 8), ROLE_KIN), b = enemy(w, off(her, her.p, 13), ROLE_KIN);
    w.issue({ kind: 'holdGround', ids: [a.id, b.id], on: true });
    w.issue({ kind: 'attack', ids: [her.id], unit: a.id, building: 0 });
    let went = false;
    for (let t = 0; t < 600 && a.state === ALIVE; t++) {
      w.step();
      went ||= her.order === ORDER_ATTACK && her.walking;
    }
    expect(went).toBe(true);
    expect(a.hp).toBeLessThanOrEqual(0);
  });
});
