/**
 * Step 185 (Elliott): idle warriors stay where the player left them, day and night, and never do a Kin's work. They
 * still defend their place against an enemy that comes near, and go back to it afterwards.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { LODGE_SHIELD } from '../src/sim/buildings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import {
  ALIVE, isWarrior, ORDER_ATTACK, ORDER_NONE, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, unitsFromCm, type Unit,
} from '../src/sim/units';
import { finishedLodge, matchWorld, mine } from './train10b.helpers';

type V = [number, number, number];
const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
const copy = (p: readonly number[]): V => [p[0], p[1], p[2]];
/** A point `m` metres from p along the unit's heading (or across it). */
const off = (u: Unit, p: readonly number[], m: number): V => copy([0, 1, 2].map((k) => p[k] + Math.trunc((u.h[k] * unitsFromCm(m * 100)) / 1024)));
const run = (w: World, n: number, each?: () => void): void => {
  for (let t = 0; t < n; t++) {
    w.step();
    each?.();
  }
};
/** One warrior of village 0, idle where it stands. */
function idle(w: World, role: number): Unit {
  const u = mine(w).find((k) => k.role === ROLE_KIN)!;
  w.issue({ kind: 'train', ids: [u.id], role });
  w.issue({ kind: 'stop', ids: [u.id] });
  w.step();
  return u;
}
function enemy(w: World, at: V, role: number): Unit {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village: 1, at, count: 1, role });
  w.step();
  return w.units.list.find((u) => !had.has(u.id) && u.village === 1)!;
}

describe('Step 185: idle warriors stay where they were left', () => {
  it('trained at a lodge, they stay by it, then where they are sent, through the evening, the night and the morning', () => {
    const w = matchWorld(6, 24, 0, 3);
    const lodge = finishedLodge(w, LODGE_SHIELD);
    const ids = mine(w).slice(0, 4).map((u) => u.id);
    w.issue({ kind: 'trainAt', ids, lodge: lodge.id });
    for (let t = 0; t < 2400 && ids.some((id) => !isWarrior(w.units.byId(id)!)); t++) w.step();
    const war = ids.map((id) => w.units.byId(id)!);
    run(w, 200);
    // A day and a night (60 game seconds a tick) by the lodge, then 20 m away from it.
    const stay = (): number => {
      const from = war.map((u) => copy(u.p));
      let worst = 0;
      w.issue({ kind: 'clock', s: 16 * 3600 + 1800, rate: 60 });
      run(w, 1500, () => war.forEach((u, k) => (worst = Math.max(worst, metres(u.p, from[k])))));
      return worst;
    };
    expect(stay()).toBeLessThan(3.5);
    const door = w.units.lodgePlaces(lodge).door;
    w.issue({ kind: 'moveUnits', ids, target: off({ h: w.units.lodgePlaces(lodge).out } as unknown as Unit, door, 20) });
    run(w, 300);
    for (const u of war) expect(u.order).toBe(ORDER_NONE);
    expect(stay()).toBeLessThan(3.5);
  });

  it('they never take up work: no building, chopping, gathering or carrying, whoever asks', () => {
    const w = matchWorld(6, 24, 0, 3);
    const us = [ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER, ROLE_SHADE].map((r) => idle(w, r));
    const ids = us.map((u) => u.id);
    const from = us.map((u) => copy(u.p));
    // Plenty to do: a site to build, and orders a Kin would follow.
    const lodge = finishedLodge(w, LODGE_SHIELD);
    w.issue({ kind: 'chop', ids, tree: 0 });
    w.issue({ kind: 'build', ids, site: lodge.id });
    w.issue({ kind: 'repair', ids, building: lodge.id });
    let busy = 0;
    run(w, 800, () => {
      for (const u of us) if (u.order !== ORDER_NONE || u.log || u.basket) busy++;
    });
    expect(busy).toBe(0);
    us.forEach((u, k) => expect(metres(u.p, from[k])).toBeLessThan(3.5));
  });

  it('an enemy that comes near is fought, and the warrior goes back to its place', () => {
    const w = matchWorld(1, 12, 0, 0);
    const u = idle(w, ROLE_SHIELD);
    const post = copy(u.p);
    const foe = enemy(w, off(u, post, 8), ROLE_KIN);
    let fought = false;
    run(w, 600, () => {
      fought ||= u.order === ORDER_ATTACK && u.foeU === foe.id;
    });
    expect(fought).toBe(true);
    expect(u.state).toBe(ALIVE);
    expect(u.order).toBe(ORDER_NONE);
    expect(metres(u.p, post)).toBeLessThan(3.5);
  });

  it('an enemy that runs, again and again just ahead, never draws it far from its place', () => {
    const w = matchWorld(1, 12, 0, 0);
    const u = idle(w, ROLE_SHIELD);
    const post = copy(u.p);
    const foe = enemy(w, off(u, post, 8), ROLE_KIN);
    let worst = 0, chased = false;
    for (let k = 0; k < 40; k++) {
      // Always 6 m further out than the warrior.
      if (foe.state === ALIVE) w.issue({ kind: 'moveUnits', ids: [foe.id], target: off(u, u.p, 6) });
      run(w, 10, () => {
        worst = Math.max(worst, metres(u.p, post));
        chased ||= u.foeU === foe.id;
      });
    }
    expect(chased).toBe(true);
    expect(worst).toBeLessThan(19);
    w.issue({ kind: 'moveUnits', ids: [foe.id], target: off(u, u.p, 60) });
    run(w, 500);
    expect(metres(u.p, post)).toBeLessThan(3.5);
  });

  it('step 188: thrown while idle, it stays where it landed; thrown on the march, it still goes where it was sent', () => {
    const w = matchWorld(1, 12, 0, 0);
    const u = idle(w, ROLE_SHIELD), m = idle(w, ROLE_SHIELD);
    const from = copy(u.p), to = off(m, m.p, 25);
    w.issue({ kind: 'moveUnits', ids: [m.id], target: to });
    run(w, 20);
    const knock = (x: Unit, cm: number): void => (w.units as unknown as { knock(u: Unit, src: readonly number[], d: number): void }).knock(x, off(x, x.p, 2), unitsFromCm(cm));
    knock(u, 700);
    knock(m, 400);
    const land = copy(u.land);
    expect(metres(land, from)).toBeGreaterThan(6);
    run(w, 400);
    expect(u.state).toBe(ALIVE);
    expect(metres(u.p, land)).toBeLessThan(0.5);
    expect(metres(m.p, to)).toBeLessThan(3.5);
  });
});
