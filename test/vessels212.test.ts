/**
 * Step 212 (Elliott 2026-12-29): a single balloon or canoe asked for is always made; vessels by their own Dock or Balloon
 * Hut never fall apart; fireballs fly up to a balloon and down from one; one that hits a Spiritcaller throws her out of it.
 */
import { describe, expect, it } from 'vitest';
import type { World } from '../src/sim/world';
import { BALLOON_HUT, HUT, LODGE_SHIELD, type Building } from '../src/sim/buildings';
import { ALIVE, CALLER, DEAD, FLYING, isWarrior, ORDER_CAST, ROLE_EMBER, unitsFromCm, type Unit } from '../src/sim/units';
import { BALLOON, VESSEL, type Vessel } from '../src/sim/vessels';
import { SPELL_LEVEL } from '../src/sim/spells';
import { SPHERE_UNITS } from '../src/sim/cube';
import { finishedLodge, lodgeSpot, matchWorld, mine } from './train10b.helpers';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const last = (w: World): Vessel => w.units.vessels.list[w.units.vessels.list.length - 1];
/** A point cm from p along some tangent. */
function away(p: readonly number[], cm: number): [number, number, number] {
  const t = Math.abs(p[0]) < Math.abs(p[2]) ? [0, -p[2], p[1]] : [-p[1], p[0], 0];
  const L = Math.hypot(t[0], t[1], t[2]), d = unitsFromCm(cm);
  const q = [p[0] + (t[0] * d) / L, p[1] + (t[1] * d) / L, p[2] + (t[2] * d) / L], M = Math.hypot(q[0], q[1], q[2]);
  return [Math.round((q[0] * SPHERE_UNITS) / M), Math.round((q[1] * SPHERE_UNITS) / M), Math.round((q[2] * SPHERE_UNITS) / M)];
}
function balloonHut(w: World): Building {
  return finishedLodge(w, BALLOON_HUT);
}
/** Village v's people of a kind up in a balloon over village 0. */
function aloft(w: World, v: number, who: 'caller' | 'ember'): { u: Unit; b: Vessel } {
  const at = away(w.units.villagePos(0), 1500);
  if (who === 'caller') w.issue({ kind: 'spawnCaller', village: v });
  else w.issue({ kind: 'spawnArmy', village: v, role: ROLE_EMBER, count: 1, at });
  run(w, 2);
  const u = w.units.list.filter((x) => x.village === v && (who === 'caller' ? x.type === CALLER : x.role === ROLE_EMBER)).pop()!;
  w.issue({ kind: 'spawnVessel', village: v, vkind: BALLOON, at: [u.p[0], u.p[1], u.p[2]] });
  w.step();
  const b = last(w);
  w.issue({ kind: 'board', ids: [u.id], vessel: b.id });
  for (let k = 0; k < 600 && u.vessel !== b.id; k++) w.step();
  w.issue({ kind: 'sail', village: v, vessel: b.id, target: away(u.p, 700) });
  for (let k = 0; k < 900 && (b.target || w.units.altOf(u) < 2000); k++) w.step();
  expect(w.units.altOf(u)).toBeGreaterThanOrEqual(2000);
  return { u, b };
}
/** One of village v's Emberthrowers on the ground, cm from p. */
function thrower(w: World, v: number, p: readonly number[], cm: number): Unit {
  w.issue({ kind: 'spawnArmy', village: v, role: ROLE_EMBER, count: 1, at: away(p, cm) });
  run(w, 2);
  return w.units.list.filter((x) => x.village === v && x.role === ROLE_EMBER).pop()!;
}

describe('step 212: canoes and balloons', () => {
  it('a lodge that trains, a new building and Train itself leave the one who makes a balloon alone', () => {
    const w = matchWorld(1, 7, 10, 1);
    const hut = balloonHut(w), lodge = finishedLodge(w, LODGE_SHIELD);
    w.issue({ kind: 'yardCall', building: hut.id });
    run(w, 2);
    const maker = w.units.makersAt(hut.id)[0];
    expect(maker).toBeTruthy();
    for (let k = 0; k < 600 && !maker.craftT; k++) w.step();
    expect(maker.craftT).toBeGreaterThan(0);
    // The maker stands by the hut without an order: no one may take it for idle.
    w.issue({ kind: 'repeatTrain', lodge: lodge.id, on: true });
    w.issue({ kind: 'trainCall', lodge: lodge.id, count: 20 });
    w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, HUT), type: HUT, ids: [] });
    for (let k = 0; k < 700 && !w.units.vessels.list.length; k++) {
      w.step();
      if (!w.units.vessels.list.length) expect(maker.craft).toBe(hut.id);
    }
    expect(w.units.vessels.list.length).toBe(1);
    expect(last(w).village).toBe(0);
  });

  it('left by its own Balloon Hut a balloon stays whole; far from it, or with the hut gone, it falls apart', () => {
    const w = matchWorld(1, 6, 10, 1);
    const hut = balloonHut(w);
    w.issue({ kind: 'yardCall', building: hut.id });
    for (let k = 0; k < 1500 && !(w.units.vessels.list.length && last(w).emptySince >= 0); k++) w.step();
    const home = last(w);
    w.issue({ kind: 'spawnVessel', village: 0, vkind: BALLOON, at: away(w.units.info(hut).c, VESSEL.homeCm + 1500) });
    w.step();
    const far = last(w);
    expect(far).not.toBe(home);
    run(w, VESSEL.decayTicks + 30);
    expect(far.gone).toBeGreaterThanOrEqual(0);
    expect(home.gone).toBe(-1);
    // Another tribe's hut is no home to it.
    home.village = 1;
    expect(w.units.atHome(home)).toBe(false);
    home.village = 0;
    expect(w.units.atHome(home)).toBe(true);
    // Used and left within reach of the hut it is still at home; its time starts anew when the hut goes.
    home.used = true;
    expect(w.units.atHome(home)).toBe(true);
    w.issue({ kind: 'hurt', id: hut.id, amount: 1000 } as never);
    run(w, 60);
    expect(w.units.atHome(home)).toBe(false);
    expect(home.gone).toBe(-1);
    run(w, VESSEL.decayTicks + 30);
    expect(home.gone >= 0 || !w.units.vessels.list.includes(home)).toBe(true);
  });

  it('a fireball at a balloon flies up to its basket, and one from it comes down to the ground', () => {
    const w = matchWorld(1, 2, 0, 0);
    const { u: her, b } = aloft(w, 1, 'caller');
    const e = thrower(w, 0, b.p, 900);
    w.issue({ kind: 'attack', ids: [e.id], unit: her.id });
    for (let k = 0; k < 400 && !w.units.balls.length; k++) w.step();
    const ball = w.units.balls[0];
    expect(ball.toFloor).toBe(b.altCm);
    expect(ball.fromFloor).toBeUndefined();
    // Over 24 m up and some 9 m across: some 25 m to fly, not 9.
    expect(ball.at - ball.t0).toBeGreaterThanOrEqual(15);

    const w2 = matchWorld(1, 2, 0, 0);
    const { u: up, b: b2 } = aloft(w2, 0, 'ember');
    const foe = thrower(w2, 1, b2.p, 700);
    foe.hold = true;
    w2.issue({ kind: 'attack', ids: [up.id], unit: foe.id });
    const hp = foe.hp;
    for (let k = 0; k < 400 && !w2.units.balls.some((x) => x.owner === up.id); k++) w2.step();
    const down = w2.units.balls.find((x) => x.owner === up.id)!;
    expect(down.fromFloor).toBe(b2.altCm);
    expect(down.toFloor).toBeUndefined();
    for (let k = 0; k < 40 && foe.hp === hp; k++) w2.step();
    expect(foe.hp).toBeLessThan(hp);
  });

  it('a fireball that hits a Spiritcaller throws her out of the balloon at once, even as she casts', () => {
    for (const casts of [false, true]) {
      const w = matchWorld(1, 2, 0, 0);
      const { u: her, b } = aloft(w, 1, 'caller');
      const e = thrower(w, 0, b.p, 900);
      w.issue({ kind: 'attack', ids: [e.id], unit: her.id });
      for (let k = 0; k < 400 && !w.units.balls.length; k++) w.step();
      const lands = Math.min(...w.units.balls.map((x) => x.at));
      while (w.tick < lands - 4) w.step();
      if (casts) {
        w.issue({ kind: 'fillSpells', village: 1 });
        w.issue({ kind: 'cast', id: her.id, spell: SPELL_LEVEL, target: away(her.p, 1000) });
        run(w, 2);
        expect(her.order).toBe(ORDER_CAST);
      }
      expect(her.vessel).toBe(b.id);
      for (let k = 0; k < 8 && her.vessel; k++) w.step();
      expect(her.vessel).toBe(0);
      expect(her.state).toBe(FLYING);
      expect(her.order).not.toBe(ORDER_CAST);
      // A fall of 24 m, not a hop: over two seconds, and it hurts.
      expect(her.flyN).toBeGreaterThanOrEqual(22);
      const hp = her.hp;
      for (let k = 0; k < 60 && (her.state as number) === FLYING; k++) w.step();
      expect(her.state === DEAD || her.hp < hp - 150).toBe(true);
    }
  });

  it('a balloon under way is led: the fireball still finds it', () => {
    const w = matchWorld(1, 2, 0, 0);
    const { u: her, b } = aloft(w, 1, 'caller');
    const e = thrower(w, 0, b.p, 300);
    w.issue({ kind: 'attack', ids: [e.id], unit: her.id });
    w.issue({ kind: 'sail', village: 1, vessel: b.id, target: away(b.p, 9000) });
    for (let k = 0; k < 200 && her.vessel; k++) w.step();
    expect(her.vessel).toBe(0);
  });

  it('an empty balloon of the enemy becomes yours as someone climbs in', () => {
    const w = matchWorld(1, 4, 0, 1);
    const k = mine(w).find((u) => !isWarrior(u) && u.state === ALIVE)!;
    w.issue({ kind: 'spawnVessel', village: 1, vkind: BALLOON, at: away(k.p, 600) });
    w.step();
    const b = last(w);
    w.issue({ kind: 'board', ids: [k.id], vessel: b.id });
    for (let n = 0; n < 400 && !k.vessel; n++) w.step();
    expect(b.village).toBe(0);
    expect(b.used).toBe(true);
  });
});
