/**
 * Step 205 (Elliott 2026-12-28): warriors guard homes, each kind in its own way; Kin run home from attackers; enemies
 * storm a home by the door, drive its people out one at a time, and can then tear it down.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, DEAD, DOWN, DROWNED, KIN, ORDER_STAY, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';
import { DESTROYED, HUT, type Building } from '../src/sim/buildings';
import { HOME_WAR } from '../src/sim/economy';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { matchWorld } from './train10b.helpers';

type V = [number, number, number];
const live = (w: World, v: number, role: number): Unit[] => w.units.list.filter((u) => u.type === KIN && u.village === v && u.role === role && u.state !== DEAD && u.state !== DROWNED);
const m = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
/** A point so many metres straight out of a home's door. */
function outFrom(w: World, b: Building, metres: number): V {
  const { c, door } = w.units.info(b), d = m(door, c);
  const q = door.map((x, k) => x + ((x - c[k]) * metres) / d), l = Math.hypot(...q);
  return q.map((x) => Math.round((x * SPHERE_UNITS) / l)) as V;
}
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
const home = (w: World): Building => w.buildings.list.find((b) => b.type === HUT && w.units.villageOfSite(b) === 0)!;
/** A match with these warriors of tribe 0 on guard inside a home. */
function guarded(role: number, count = 1): { w: World; b: Building; us: Unit[] } {
  const w = matchWorld(1, 6, 0), b = home(w);
  const us = army(w, 0, role, count, outFrom(w, b, 3));
  w.issue({ kind: 'enterHut', ids: us.map((u) => u.id), hut: b.id });
  run(w, 200);
  expect(us.every((u) => u.inside && u.stay === b.id)).toBe(true);
  return { w, b, us };
}

describe('Step 205: guarding a home', () => {
  it('guards live there; the Kin they push out live somewhere else, and nobody is left out', () => {
    const w = matchWorld(1, 6, 0), b = home(w), U = w.units;
    run(w, 30);
    const folk = (h: number): Unit[] => U.list.filter((u) => u.homeId === h && u.state === ALIVE);
    const us = army(w, 0, ROLE_SHIELD, 2, outFrom(w, b, 30));
    run(w, 30);
    w.issue({ kind: 'enterHut', ids: us.map((u) => u.id), hut: b.id });
    w.step();
    expect(us.every((u) => u.homeId === b.id)).toBe(true);
    expect(folk(b.id).length).toBeLessThanOrEqual(U.capOf(b));
    run(w, 300);
    expect(us.every((u) => u.inside)).toBe(true);
    expect(U.guards(b.id)).toBe(2);
    expect(folk(b.id).length).toBeLessThanOrEqual(U.capOf(b));
    w.issue({ kind: 'leaveHut', hut: b.id });
    run(w, 5);
    expect(us.some((u) => u.inside)).toBe(false);
  });

  it('Shieldbearers charge out at attackers near it, then go back in', () => {
    const { w, b, us } = guarded(ROLE_SHIELD, 2);
    const foe = army(w, 1, ROLE_SHADE, 1, outFrom(w, b, 9))[0];
    let out = 0;
    run(w, 150, () => (out = Math.max(out, us.filter((u) => !u.inside && u.foeU === foe.id).length)));
    expect(out).toBe(2);
    expect(foe.hp).toBeLessThanOrEqual(0);
    run(w, 250);
    expect(us.every((u) => u.inside)).toBe(true);
  });

  it('Emberthrowers throw fire from inside and never come out for it', () => {
    const { w, b, us } = guarded(ROLE_EMBER, 2);
    const foe = army(w, 1, ROLE_SHADE, 1, outFrom(w, b, 13))[0];
    let out = 0;
    run(w, 200, () => (out += us.filter((u) => !u.inside).length));
    expect(out).toBe(0);
    expect(foe.hp).toBeLessThan(foe.state === ALIVE ? 60 : 1);
  });

  it('Truthsingers come out to win attackers over, then go back in', () => {
    const { w, b, us } = guarded(ROLE_SINGER);
    // (Its Kin are elsewhere: they would kill the foe before the song has won it over.)
    for (const k of live(w, 0, ROLE_KIN)) k.state = DEAD;
    const foe = army(w, 1, ROLE_SHIELD, 1, outFrom(w, b, 8))[0];
    run(w, 250);
    expect(foe.village).toBe(0);
    run(w, 200);
    expect(us[0].inside).toBe(true);
  });

  it('with a Shade on guard the home sees further and unmasks enemy Shades', () => {
    const { w, b } = guarded(ROLE_SHADE);
    expect(w.eyes().some((e) => e.tribe === 0 && e.sightM >= HOME_WAR.sightM)).toBe(true);
    const spy = army(w, 1, ROLE_SHADE, 1, outFrom(w, b, 18))[0];
    spy.disguisedAs = 0;
    run(w, 10);
    expect(spy.disguisedAs).toBe(-1);
  });
});

describe('Step 205: Kin and attackers', () => {
  it('Kin near home run in, stay there while attackers are about, and come out when they are gone', () => {
    const w = matchWorld(1, 6, 0), b = home(w), U = w.units;
    run(w, 30);
    const k = U.list.find((u) => u.homeId === b.id && u.role === ROLE_KIN)!;
    const at = outFrom(w, b, 6);
    k.p[0] = at[0]; k.p[1] = at[1]; k.p[2] = at[2];
    k.point = U.graph.locate(at);
    w.issue({ kind: 'wander', ids: [k.id], on: true });
    const foes = army(w, 1, ROLE_SHADE, 1, outFrom(w, b, 14));
    let hid = false;
    run(w, 80, () => (hid ||= k.shelter && k.inside));
    expect(hid).toBe(true);
    for (const f of foes) f.hp = 0;
    for (const f of foes) f.state = DEAD;
    run(w, HOME_WAR.calmTicks + 20);
    expect(k.shelter || k.stay).toBeFalsy();
    expect(k.state).toBe(ALIVE);
  });

  it('attackers go in and drive its people out one at a time, about one every 3 seconds; then they tear it down', () => {
    const w = matchWorld(1, 6, 0), b = home(w), U = w.units;
    const kin = live(w, 0, ROLE_KIN).slice(0, 4);
    w.issue({ kind: 'enterHut', ids: kin.map((u) => u.id), hut: b.id });
    for (let t = 0; t < 900 && !kin.every((u) => u.inside); t++) w.step();
    const foes = army(w, 1, ROLE_SHIELD, 5, outFrom(w, b, 14));
    w.issue({ kind: 'attack', ids: foes.map((u) => u.id), building: b.id });
    const outs: number[] = [];
    let left = kin.filter((u) => u.inside).length, within = 0, whole = true;
    run(w, 260, () => {
      const n = kin.filter((u) => u.inside && u.state === ALIVE).length;
      if (n < left) outs.push(w.tick);
      if (n && b.health < 1000) whole = false;
      left = n;
      within = Math.max(within, foes.filter((u) => u.storm === b.id).length);
    });
    expect(within).toBe(1);
    expect(outs.length).toBe(4);
    for (let k = 1; k < 4; k++) expect(outs[k] - outs[k - 1]).toBeGreaterThanOrEqual(HOME_WAR.stormTicks);
    expect(outs[3] - outs[0]).toBeLessThanOrEqual(4 * HOME_WAR.stormTicks);
    expect(whole).toBe(true);
    for (let t = 0; t < 1500 && b.state !== DESTROYED; t++) w.step();
    expect(b.state).toBe(DESTROYED);
    expect(foes.some((u) => u.inside || u.storm)).toBe(false);
    expect(U.storms.get(b.id)?.by ?? 0).toBe(0);
  });

  it('Emberthrowers storm it too: their fire does not burn a home with people in it', () => {
    const w = matchWorld(1, 6, 0), b = home(w);
    const kin = live(w, 0, ROLE_KIN).slice(0, 2);
    w.issue({ kind: 'enterHut', ids: kin.map((u) => u.id), hut: b.id });
    for (let t = 0; t < 900 && !kin.every((u) => u.inside); t++) w.step();
    const foes = army(w, 1, ROLE_EMBER, 3, outFrom(w, b, 14));
    w.issue({ kind: 'attack', ids: foes.map((u) => u.id), building: b.id });
    let whole = true;
    for (let t = 0; t < 300 && kin.some((u) => u.inside); t++) {
      w.step();
      if (kin.some((u) => u.inside) && (b.health < 1000 || b.fire)) whole = false;
    }
    expect(kin.some((u) => u.inside)).toBe(false);
    expect(whole).toBe(true);
    for (let t = 0; t < 1500 && b.state !== DESTROYED; t++) w.step();
    expect(b.state).toBe(DESTROYED);
  });

  it('an attacker called away comes out at once, and the same order given again does not start the count over', () => {
    const w = matchWorld(1, 6, 0), b = home(w);
    const kin = live(w, 0, ROLE_KIN).slice(0, 3);
    w.issue({ kind: 'enterHut', ids: kin.map((u) => u.id), hut: b.id });
    for (let t = 0; t < 900 && !kin.every((u) => u.inside); t++) w.step();
    const foes = army(w, 1, ROLE_SHIELD, 2, outFrom(w, b, 8));
    for (let t = 0; t < 120; t++) {
      if (t % 10 === 0) w.issue({ kind: 'attack', ids: foes.map((u) => u.id), building: b.id });
      w.step();
    }
    expect(kin.filter((u) => u.inside).length).toBeLessThan(3);
    w.issue({ kind: 'moveUnits', ids: foes.map((u) => u.id), target: outFrom(w, b, 25) });
    run(w, 3);
    expect(foes.some((u) => u.inside)).toBe(false);
    expect(kin.every((u) => u.order !== ORDER_STAY || u.stay > 0)).toBe(true); // (Those driven out may shelter in the Storehouse.)
  });

  it('a tribe whose last people are knocked over is not beaten yet', () => {
    const w = matchWorld(1, 6, 0);
    w.issue({ kind: 'setupVillage', village: 1, huts: 0, kin: 4, wood: 0 });
    run(w, 2);
    w.match.start([0, 1]);
    const last = live(w, 1, ROLE_KIN);
    expect(last.length).toBeGreaterThan(0);
    for (const u of last) { u.state = DOWN; u.stateT = 40; }
    run(w, 25);
    expect(w.match.endedAt).toBe(-1);
  });
});
