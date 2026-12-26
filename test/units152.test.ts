/**
 * Step 152: what the units were missing next to the classics of the genre (Elliott 2026-12-26: "fix everything you
 * recommend"): Truthsingers, Shades, Emberthrowers, towers, guarding the Spiritcaller, Huts defended, fires, mana.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, CALLER, DEAD, DROWNED, KIN, ORDER_ATTACK, ORDER_GUARD, ORDER_STAY, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, unitsFromCm, type Unit } from '../src/sim/units';
import { DESTROYED, HUT, TOWER, type Building } from '../src/sim/buildings';
import { SPELL_BOLT, SPELLS } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { lodgeSpot, matchWorld } from './train10b.helpers';

type V = [number, number, number];
/** A point eastM, northM of a point (metres). */
function from(p: readonly number[], eastM: number, northM: number): V {
  const n = p.map((x) => x / SPHERE_UNITS);
  const l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const q = n.map((x, k) => x + (e[k] * eastM + f[k] * northM) / PLANET_RADIUS_M);
  const L = Math.hypot(...q);
  return q.map((x) => Math.round((x * SPHERE_UNITS) / L)) as V;
}
const at = (w: World, e: number, n: number): V => from(w.units.villagePos(0), e, n);
const live = (w: World, v: number, role: number): Unit[] => w.units.list.filter((u) => u.type === KIN && u.village === v && u.role === role && u.state !== DEAD && u.state !== DROWNED);
const m = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
function army(w: World, village: number, role: number, count: number, p: V): Unit[] {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village, role, count, at: p });
  w.step();
  return w.units.list.filter((u) => !had.has(u.id));
}
const run = (w: World, n: number, each?: () => void): void => {
  for (let k = 0; k < n; k++) {
    w.step();
    each?.();
  }
};
function put(w: World, type: number, village: number, v = 0, skip = 0): Building {
  const n = w.buildings.list.length;
  w.issue({ kind: 'place', ...lodgeSpot(w, type, v, skip), progress: 1000, type });
  w.step();
  const b = w.buildings.list[n];
  b.village = village;
  return b;
}
const caller = (w: World, v: number): Unit | undefined => w.units.list.find((u) => u.type === CALLER && u.village === v && u.state === ALIVE);

describe('Step 152: Truthsingers', () => {
  it('when one listener is won over the others are not sent back to the start', () => {
    const w = new World(3);
    army(w, 0, ROLE_SINGER, 1, at(w, 40, 0));
    const mixed = [...army(w, 1, ROLE_KIN, 2, at(w, 40, 5)), ...army(w, 1, ROLE_SHIELD, 2, at(w, 42, 5))];
    const won = new Map<number, number>();
    run(w, 260, () => mixed.forEach((u) => u.village === 0 && !won.has(u.id) && won.set(u.id, w.tick)));
    const shields = mixed.filter((u) => u.role === ROLE_SHIELD).map((u) => won.get(u.id) ?? 9999), kin = mixed.filter((u) => u.role === ROLE_KIN).map((u) => won.get(u.id) ?? 9999);
    expect(Math.max(...kin)).toBeLessThan(9999);
    // Everyone sat down at about the same time: the warriors turn 6 s after the Kin, not 14 s.
    expect(Math.max(...shields) - Math.max(...kin)).toBeLessThan(COMBAT.convertWarrior - COMBAT.convertKin + 25);
  });

  it('stops warriors sent to attack it; but not one trading blows', () => {
    const w = new World(3);
    const singers = army(w, 0, ROLE_SINGER, 2, at(w, 40, 0));
    const shields = army(w, 1, ROLE_SHIELD, 5, at(w, 40, 14));
    w.issue({ kind: 'attack', ids: shields.map((u) => u.id), unit: singers[0].id });
    run(w, 300);
    expect(singers.every((u) => u.state === ALIVE)).toBe(true);
    expect(shields.filter((u) => u.village === 0).length).toBe(5);
    // Two Shieldbearers at blows: a Truthsinger beside them does not reach the enemy one until it is over.
    const w2 = new World(3);
    const mine = army(w2, 0, ROLE_SHIELD, 1, at(w2, 40, 0))[0], foe = army(w2, 1, ROLE_SHIELD, 1, at(w2, 40, 2))[0];
    run(w2, 30);
    const singer = army(w2, 0, ROLE_SINGER, 1, at(w2, 43, 1))[0];
    let sat = 0, both = 0;
    run(w2, 100, () => {
      if (mine.state !== ALIVE || foe.state !== ALIVE ||  m(mine.p, foe.p) > 2.4) return;
      both++;
      if (foe.listen) sat++;
    });
    expect(singer.role).toBe(ROLE_SINGER);
    expect(both).toBeGreaterThan(10);
    expect(sat).toBe(0);
  });

  it('is heard by those under a Mist Veil', () => {
    const w = new World(3);
    army(w, 0, ROLE_SINGER, 1, at(w, 40, 0));
    const foes = army(w, 1, ROLE_KIN, 2, at(w, 40, 5));
    foes.forEach((u) => (u.veilT = w.tick + 2000));
    run(w, 150);
    expect(foes.every((u) => u.village === 0)).toBe(true);
  });
});

describe('Step 152: Shades', () => {
  it('one that is not disguised unmasks enemy Shades near it, not far ones', () => {
    const w = new World(3);
    const guard = army(w, 0, ROLE_SHADE, 1, at(w, 40, 0))[0];
    const near = army(w, 1, ROLE_SHADE, 1, at(w, 40, 7))[0], far = army(w, 1, ROLE_SHADE, 1, at(w, 40, 25))[0];
    for (const u of [near, far]) w.issue({ kind: 'disguise', id: u.id, tribe: 0 });
    run(w, 8);
    expect(near.disguisedAs).toBe(-1);
    expect(far.disguisedAs).toBe(0);
    expect(guard.role).toBe(ROLE_SHADE);
  });
});

describe('Step 152: Emberthrowers', () => {
  it('strikes an enemy at arm\'s length', () => {
    const w = new World(3);
    const e = army(w, 0, ROLE_EMBER, 1, at(w, 40, 0))[0];
    const s = army(w, 1, ROLE_SHIELD, 1, at(w, 40, 1.2))[0];
    let blows = 0, last = s.hp;
    run(w, 120, () => {
      if (s.hp < last && last - s.hp === COMBAT.meleeDmg[ROLE_EMBER]) blows++;
      last = s.hp;
    });
    expect(e.role).toBe(ROLE_EMBER);
    expect(blows).toBeGreaterThan(2);
  });

  it('keeps out of the chant of Truthsingers coming at it', () => {
    let lost = 0, singers = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = new World(seed);
      const e = army(w, 0, ROLE_EMBER, 6, at(w, 40, 0)), s = army(w, 1, ROLE_SINGER, 3, at(w, 40, 22));
      for (let k = 0; k < 900 && s.some((u) => u.hp > 0) && e.some((u) => u.hp > 0 && u.village === 0); k++) {
        if (k % 40 === 0) w.issue({ kind: 'attackMove', ids: s.map((u) => u.id), target: [...e[0].p] as V });
        w.step();
      }
      lost += e.filter((u) => u.village !== 0 || u.hp <= 0).length;
      singers += s.filter((u) => u.hp > 0).length;
    }
    console.log('Emberthrowers lost', lost, 'of 24; Truthsingers left', singers, 'of 12');
    expect(lost).toBeLessThan(8);
    expect(singers).toBeLessThan(4);
  }, 60000);
});

describe('Step 152: Watch Towers', () => {
  it('an Emberthrower stays up while enemies come, and throws 4 m further', () => {
    const w = matchWorld(1, 0, 0);
    const t = put(w, TOWER, 0);
    const door = w.units.info(t).door;
    const e = army(w, 0, ROLE_EMBER, 1, from(door, 3, 3))[0];
    w.issue({ kind: 'postTower', ids: [e.id], tower: t.id });
    run(w, 100);
    expect(e.onTower).toBe(true);
    const foe = army(w, 1, ROLE_EMBER, 1, from(door, 20.5, 0))[0];
    w.issue({ kind: 'holdGround', ids: [foe.id], on: true });
    let off = 0, threw = false;
    run(w, 200, () => {
      if (e.state === ALIVE && !e.onTower) off++;
      threw ||= w.units.balls.some((b) => b.owner === e.id);
    });
    expect(threw).toBe(true);
    expect(off).toBe(0);
    expect(e.tower).toBe(t.id);
  });
});

describe('Step 152: attacking a building', () => {
  it('a Shieldbearer that is hit fights back, then goes back to the building', () => {
    const w = matchWorld(1, 0, 0);
    const hut = put(w, HUT, 1);
    const c = w.units.info(hut).c;
    const s = army(w, 0, ROLE_SHIELD, 1, from(c, 5, 0))[0];
    w.issue({ kind: 'attack', ids: [s.id], building: hut.id });
    run(w, 60);
    const foe = army(w, 1, ROLE_KIN, 1, from(s.p, 1.5, 0))[0];
    w.issue({ kind: 'attack', ids: [foe.id], unit: s.id });
    let turned = false;
    run(w, 260, () => (turned ||= s.foeU === foe.id));
    expect(turned).toBe(true);
    expect(foe.hp).toBeLessThanOrEqual(0);
    expect(s.order).toBe(ORDER_ATTACK);
    expect(s.foeB).toBe(hut.id);
  });
});

describe('Step 152: the Spiritcaller', () => {
  it('with no Spirit Circle when her time comes, she returns once one stands', () => {
    const w = matchWorld(1, 4, 0);
    w.issue({ kind: 'spawnCaller', village: 0 });
    w.step();
    const her = caller(w, 0)!, circle = w.units.circleOf(0)!, whole = circle.state;
    w.issue({ kind: 'hurt', id: circle.id, amount: 5000 } as never);
    run(w, 3);
    expect(w.units.circleOf(0)).toBeUndefined();
    const k = army(w, 1, ROLE_SHIELD, 6, from(her.p, 2, 0));
    run(w, 400, () => her.state === ALIVE && w.tick % 20 === 0 && w.issue({ kind: 'attack', ids: k.map((u) => u.id), unit: her.id }));
    expect(her.hp).toBeLessThanOrEqual(0);
    run(w, 300);
    expect(caller(w, 0)).toBeUndefined();
    expect(w.units.callerReturn(0)).toBe(0);
    circle.state = whole;
    circle.health = 1000;
    if (!w.buildings.list.includes(circle)) w.buildings.list.push(circle);
    run(w, 5);
    expect(caller(w, 0)).toBeDefined();
  });

  it('her guards follow her, fight who comes near her, and come back', () => {
    const w = matchWorld(1, 0, 0);
    w.issue({ kind: 'spawnCaller', village: 0 });
    w.step();
    const her = caller(w, 0)!;
    const g = army(w, 0, ROLE_SHIELD, 4, from(her.p, 6, 0));
    w.issue({ kind: 'guard', ids: g.map((u) => u.id), target: [...her.p] as V, her: true });
    run(w, 80);
    for (const u of g) expect(m(u.p, her.p)).toBeLessThan(6);
    w.issue({ kind: 'moveUnits', ids: [her.id], target: from(her.p, 25, 10) });
    const p0 = [...her.p];
    run(w, 200);
    expect(m(her.p, p0)).toBeGreaterThan(15);
    for (const u of g) expect(m(u.p, her.p)).toBeLessThan(7);
    const foe = army(w, 1, ROLE_SHADE, 1, from(her.p, 8, 0))[0];
    run(w, 250);
    expect(foe.hp).toBeLessThanOrEqual(0);
    for (const u of g.filter((x) => x.state === ALIVE)) {
      expect(u.order).toBe(ORDER_GUARD);
      expect(m(u.p, her.p)).toBeLessThan(7);
    }
  });

  it('whoever fells her takes a quarter of her tribe\'s mana', () => {
    const w = matchWorld(1, 0, 0);
    w.issue({ kind: 'spawnCaller', village: 0 });
    w.step();
    const her = caller(w, 0)!, T = w.units.spells.tribes[0], W = w.units.spells.tribes[1];
    T.charges[SPELL_BOLT] = 4;
    const cost = SPELLS[SPELL_BOLT].cost * 1000, start = T.start, had = W.start;
    const k = army(w, 1, ROLE_SHIELD, 6, from(her.p, 2, 0));
    w.issue({ kind: 'attack', ids: k.map((u) => u.id), unit: her.id });
    for (let t = 0; t < 400 && her.state !== DEAD; t++) w.step();
    expect(her.state).toBe(DEAD);
    const took = cost + Math.trunc(start / 4);
    expect(W.start - had).toBe(took);
    expect(T.charges[SPELL_BOLT]).toBe(3);
    expect(w.units.plunders[0]).toMatchObject({ by: 1, from: 0, milli: took });
  });

  it('her Spirit Bolt hits Kin who keep walking', () => {
    let hit = 0;
    for (let k = 0; k < 6; k++) {
      const w = new World(1 + k);
      w.issue({ kind: 'spawnCaller', village: 0 });
      w.issue({ kind: 'fillSpells', village: 0 });
      w.step();
      const her = caller(w, 0)!;
      const foe = army(w, 1, ROLE_KIN, 1, from(her.p, 14, -8))[0];
      w.issue({ kind: 'moveUnits', ids: [foe.id], target: from(her.p, 14, 25) });
      run(w, 15);
      w.issue({ kind: 'cast', id: her.id, spell: SPELL_BOLT, target: [...foe.p] as V, unit: foe.id });
      run(w, 45);
      if (foe.hp <= 0) hit++;
    }
    expect(hit).toBeGreaterThanOrEqual(5);
  });
});

describe('Step 152: Huts', () => {
  it('Kin sent inside come out when a raider comes, fight, and go back in', () => {
    const w = matchWorld(1, 6, 0);
    const hut = w.buildings.list.find((b) => b.type === HUT)!;
    const door = w.units.info(hut).door;
    const kin = live(w, 0, ROLE_KIN).slice(0, 3);
    w.issue({ kind: 'enterHut', ids: kin.map((u) => u.id), hut: hut.id });
    for (let k = 0; k < 900 && !kin.every((u) => u.inside); k++) w.step();
    expect(kin.every((u) => u.inside)).toBe(true);
    const foe = army(w, 1, ROLE_SHADE, 1, from(door, 4, 0))[0];
    let out = 0;
    run(w, 100, () => (out = Math.max(out, kin.filter((u) => !u.inside && u.foeU === foe.id).length)));
    expect(out).toBe(3);
    run(w, 700);
    expect(foe.hp).toBeLessThanOrEqual(0);
    const alive = kin.filter((u) => u.state === ALIVE);
    expect(alive.length).toBeGreaterThan(0);
    expect(alive.every((u) => u.order === ORDER_STAY)).toBe(true);
  });

  it('idle Kin put out a burning Hut unasked, after it has taken some damage', () => {
    const w = matchWorld(1, 8, 0);
    const hut = w.buildings.list.find((b) => b.type === HUT)!;
    w.issue({ kind: 'burn', id: hut.id } as never);
    let low = 1000;
    run(w, 400, () => (low = Math.min(low, hut.health)));
    console.log('Hut health at the worst', low);
    expect(hut.state).not.toBe(DESTROYED);
    expect(hut.fire).toBe(0);
    expect(low).toBeLessThan(950);
  });
});
void unitsFromCm;
