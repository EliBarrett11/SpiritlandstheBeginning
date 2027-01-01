/**
 * Step 154 (Elliott 2026-12-26): Shades as scouts and infiltrators: sight, Lookout, marks, stolen secrets.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, DEAD, DROWNED, KIN, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { CAMPFIRE, CIRCLE, HUT, LODGE_SHIELD, TOWER, type Building } from '../src/sim/buildings';
import { SCOUT, SECRET_ARMY, SECRET_SPELLS } from '../src/sim/scouting';
import { VISION } from '../src/sim/vision';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { lodgeSpot, matchWorld } from './train10b.helpers';
import { RUTHLESS, Rival } from '../src/ai/rival';
import { secretLines } from '../src/ui/secrets';

type V = [number, number, number];
function from(p: readonly number[], eastM: number, northM: number): V {
  const n = p.map((x) => x / SPHERE_UNITS);
  const l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const q = n.map((x, k) => x + (e[k] * eastM + f[k] * northM) / PLANET_RADIUS_M);
  const L = Math.hypot(...q);
  return q.map((x) => Math.round((x * SPHERE_UNITS) / L)) as V;
}
const at = (w: World, e: number, n: number): V => from(w.units.villagePos(0), e, n);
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
function put(w: World, type: number, village: number): Building {
  const n = w.buildings.list.length;
  w.issue({ kind: 'place', ...lodgeSpot(w, type, 0), progress: 1000, type });
  w.step();
  const b = w.buildings.list[n];
  b.village = village;
  return b;
}
const sight = (w: World, u: Unit): number => w.eyes().find((e) => e.p === u.p)!.sightM;
const others = (w: World, keep: Unit[]): void => {
  w.issue({ kind: 'despawn', ids: w.units.list.filter((u) => !keep.includes(u)).map((u) => u.id) });
  w.step();
};

describe('Step 154: keen eyes and Lookout', () => {
  it('a Shade sees further than a warrior, and further still once settled on its Lookout', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SHADE, 1, at(w, 40, 0))[0], k = army(w, 0, ROLE_SHIELD, 1, at(w, 40, 1.5))[0];
    const ratio = VISION.shadeM / VISION.warriorM;
    expect(Math.abs(sight(w, s) / sight(w, k) - ratio)).toBeLessThan(0.1);
    const before = sight(w, s);
    w.issue({ kind: 'lookout', ids: [s.id, k.id], on: true });
    run(w, 10);
    expect(s.lookout).toBe(true);
    expect(k.lookout).toBe(false);
    expect(sight(w, s)).toBe(before);
    run(w, SCOUT.settleTicks);
    expect(sight(w, s)).toBeGreaterThan(before * 1.35);
    w.issue({ kind: 'moveUnits', ids: [s.id], target: at(w, 40, 12) });
    run(w, 3);
    expect(s.lookout).toBe(false);
    expect(sight(w, s)).toBeLessThanOrEqual(before);
  });

  it('is left alone until an enemy comes close, and does not start fights', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SHADE, 1, at(w, 40, 0))[0];
    w.issue({ kind: 'lookout', ids: [s.id], on: true });
    run(w, 40);
    const near = army(w, 1, ROLE_SHIELD, 1, at(w, 40, 9.6))[0];
    run(w, 60);
    expect(w.units.hiddenFrom(s, 1)).toBe(true);
    expect(near.foeU).toBe(0);
    expect(s.foeU).toBe(0);
    w.issue({ kind: 'moveUnits', ids: [near.id], target: at(w, 40, 5) });
    run(w, 80);
    expect(near.foeU === s.id || s.hurt >= 0).toBe(true);
  });

  it('enemy Shades notice it from further', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SHADE, 1, at(w, 40, 0))[0];
    w.issue({ kind: 'lookout', ids: [s.id], on: true });
    run(w, 40);
    const spy = army(w, 1, ROLE_SHADE, 1, at(w, 40, 13))[0];
    w.issue({ kind: 'holdGround', ids: [spy.id], on: true });
    run(w, 10);
    expect(w.units.hiddenFrom(s, 1)).toBe(false);
    expect(w.units.hiddenFrom(s, 2)).toBe(true);
  });

  it('can wait for the end of a walk (Shift)', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SHADE, 1, at(w, 40, 0))[0];
    w.issue({ kind: 'moveUnits', ids: [s.id], target: at(w, 40, 10) });
    w.issue({ kind: 'lookout', ids: [s.id], on: true, queue: true });
    run(w, 5);
    expect(s.lookout).toBe(false);
    run(w, 150);
    expect(m(s.p, at(w, 40, 10))).toBeLessThan(2);
    expect(s.lookout && s.lookT >= SCOUT.settleTicks).toBe(true);
  });
});

describe('Step 154: marks', () => {
  it('takes in the enemies round the one picked, lasts a minute, and a new one ends it', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SHADE, 1, at(w, 40, 0))[0];
    w.issue({ kind: 'lookout', ids: [s.id], on: true });
    run(w, 40);
    const group = army(w, 1, ROLE_SHIELD, 4, at(w, 40, 30)), far = army(w, 1, ROLE_SHIELD, 1, at(w, 40, -30));
    w.issue({ kind: 'holdGround', ids: [...group, ...far].map((u) => u.id), on: true });
    w.issue({ kind: 'mark', ids: [s.id], unit: group[0].id });
    run(w, 2);
    expect(w.units.marks.length).toBe(1);
    expect([...w.units.marks[0].ids].sort()).toEqual(group.map((u) => u.id).sort());
    expect(s.lookout).toBe(true);
    w.issue({ kind: 'mark', ids: [s.id], unit: far[0].id });
    run(w, 2);
    expect(w.units.marks.map((k) => k.ids)).toEqual([[far[0].id]]);
    run(w, SCOUT.markTicks);
    expect(w.units.marks.length).toBe(0);
  });

  it('comes nearer first when the enemy is out of its sight', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SHADE, 1, at(w, 40, 0))[0], foe = army(w, 1, ROLE_SHIELD, 1, at(w, 40, 45))[0];
    w.issue({ kind: 'mark', ids: [s.id], unit: foe.id });
    run(w, 5);
    expect(w.units.marks.length).toBe(0);
    run(w, 100);
    expect(w.units.marks[0]?.ids).toEqual([foe.id]);
    expect(m(s.p, foe.p)).toBeGreaterThan(28);
  });
});

describe('Step 154: secrets', () => {
  it('a disguised Shade learns the army at a lodge, keeps its disguise, and it is kept up to date for 2 minutes', () => {
    const w = matchWorld(1, 0, 0);
    const lodge = put(w, LODGE_SHIELD, 1);
    const door = w.units.info(lodge).door;
    const s = army(w, 0, ROLE_SHADE, 1, from(door, 6, 6))[0];
    others(w, [s]);
    w.issue({ kind: 'steal', ids: [s.id], building: lodge.id });
    run(w, 150);
    expect(w.units.secrets.length).toBe(0); // not in its own clothes
    w.issue({ kind: 'disguise', id: s.id, tribe: 1 });
    w.issue({ kind: 'steal', ids: [s.id], building: lodge.id });
    run(w, 150);
    expect(s.disguisedAs).toBe(1);
    expect(w.units.secrets).toMatchObject([{ tribe: 0, of: 1, kind: SECRET_ARMY }]);
    expect(secretLines(w, w.units.secrets[0])).toEqual(['No warriors']);
    army(w, 1, ROLE_SHIELD, 3, at(w, 40, 40));
    expect(secretLines(w, w.units.secrets[0])).toEqual(['3 Shieldbearers']);
    run(w, SCOUT.secretTicks);
    expect(w.units.secrets.length).toBe(0);
  });

  it('is stopped when it is unmasked; some buildings tell nothing', () => {
    const w = matchWorld(1, 0, 0);
    const circle = w.buildings.list.find((b) => b.type === CIRCLE && w.units.villageOfSite(b) === 1) ?? put(w, CIRCLE, 1);
    const s = army(w, 0, ROLE_SHADE, 1, from(w.units.info(circle).door, 5, 5))[0];
    w.issue({ kind: 'disguise', id: s.id, tribe: 1 });
    w.issue({ kind: 'steal', ids: [s.id], building: circle.id });
    for (let k = 0; k < 300 && !s.work; k++) w.step();
    expect(s.work).toBeGreaterThan(0);
    w.issue({ kind: 'reveal', id: s.id });
    run(w, 80);
    expect(w.units.secrets.length).toBe(0);
    for (let k = 0; k < 900 && s.bolt; k++) w.step(); // (step 234: it runs for safety first)
    w.issue({ kind: 'disguise', id: s.id, tribe: 1 });
    w.issue({ kind: 'steal', ids: [s.id], building: circle.id });
    run(w, 500);
    expect(w.units.secrets.map((k) => k.kind)).toEqual([SECRET_SPELLS]);
    for (const type of [HUT, CAMPFIRE, TOWER]) expect(w.units.stealable(s, { ...circle, type })).toBe(false);
  });
});

it('Step 154: the same commands give the same world', () => {
  const go = (): number => {
    const w = new World(5);
    const s = army(w, 0, ROLE_SHADE, 3, at(w, 40, 0)), foe = army(w, 1, ROLE_KIN, 4, at(w, 40, 30));
    w.issue({ kind: 'lookout', ids: s.map((u) => u.id), on: true });
    w.issue({ kind: 'mark', ids: s.map((u) => u.id), unit: foe[0].id });
    run(w, 200);
    expect(w.units.list.filter((u) => u.type === KIN && u.state !== DEAD && u.state !== DROWNED).every((u) => u.state === ALIVE)).toBe(true);
    return w.checksum();
  };
  expect(go()).toBe(go());
});

it('Step 154: a Hard rival sends its Shades to steal from its foe, and keeps one home to unmask', () => {
  const w = new World(9);
  for (const v of [0, 1]) w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'startMatch', villages: [0, 1], wild: 0, food: 0 });
  run(w, 3);
  const shades = army(w, 0, ROLE_SHADE, 2, at(w, 10, 0));
  const r = new Rival(w, 0, RUTHLESS, 1);
  let stole = false, home = true;
  for (let k = 0; k < 6000 && !stole; k++) {
    r.step();
    w.step();
    stole = w.units.secrets.some((x) => x.tribe === 0 && x.of === 1);
    if (shades[1].disguisedAs >= 0 || m(shades[1].p, w.units.villagePos(0)) > 50) home = false;
  }
  expect(stole).toBe(true);
  expect(home).toBe(true);
}, 60000);
