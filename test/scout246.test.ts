/** Step 246 (Elliott 2026-12-29): Auto-Scout: Shades that explore the unexplored land by themselves, from the Spirit Circle outwards. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { ORDER_ATTACK, ORDER_MOVE, ORDER_NONE, ROLE_SHADE, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { allowed } from '../src/net/orders';
import { idleSpies } from '../src/ui/disguise';
import { ScoutFinds, STALE_TICKS, type Foe } from '../src/ui/scoutFinds';
import { World } from '../src/sim/world';

type V = [number, number, number];
const m = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
const run = (w: World, n: number, each?: () => void): void => { for (let k = 0; k < n; k++) { w.step(); each?.(); } };
function army(w: World, village: number, role: number, count: number, p: readonly number[]): Unit[] {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village, role, count, at: p as V });
  w.step();
  return w.units.list.filter((u) => !had.has(u.id));
}
function start(seed: number, n = 1): { w: World; us: Unit[]; home: readonly number[] } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 10 });
  run(w, 2);
  const home = w.units.villagePos(0), us = army(w, 0, ROLE_SHADE, n, home);
  run(w, 10);
  return { w, us, home };
}
/** Dry land that can be walked to from the village: how much of it there is, and how much is still unexplored. */
function land(w: World, at: number): { all: number; left: number } {
  const r = w.units.paths.reachFrom(at), exp = w.vision.explored[0];
  let all = 0, left = 0;
  for (let p = 0; p < r.length; p++) if (r[p] && w.units.paths.isDry(p)) { all++; if (!exp[p]) left++; }
  return { all, left };
}


const go = (w: World, us: readonly Unit[], on = true): void => { w.issue({ kind: 'autoScout', ids: us.map((u) => u.id), on }); w.step(); };
const placeOf = (w: World, p: number): V => [w.units.graph.pos[p * 3], w.units.graph.pos[p * 3 + 1], w.units.graph.pos[p * 3 + 2]];

describe('Step 246: Auto-Scout', () => {
  it('goes to unexplored land only, nearest the Spirit Circle first, and works outwards', () => {
    const { w, us, home } = start(1), u = us[0], far: number[] = [];
    go(w, us);
    let was = -1;
    run(w, 3000, () => {
      if (u.scoutTo === was) return;
      was = u.scoutTo;
      expect(w.units.paths.isDry(was)).toBe(true);
      far.push(m(placeOf(w, was), home));
    });
    expect(far.length).toBeGreaterThan(20);
    const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length, q = Math.floor(far.length / 4);
    expect(mean(far.slice(0, q))).toBeLessThan(90);
    expect(mean(far.slice(-q))).toBeGreaterThan(mean(far.slice(0, q)) + 20);
  });

  it('three of them see all the land there is to walk to, then go home and stand idle', () => {
    const { w, us, home } = start(1, 3), at = us[0].point, before = land(w, at);
    go(w, us);
    for (let k = 0; k < 30 && us.some((u) => u.scout); k++) run(w, 600);
    expect(us.every((u) => !u.scout && u.scouted > 0)).toBe(true);
    expect(land(w, at).left).toBeLessThan(before.all * 0.01);
    run(w, 2400);
    for (const u of us) {
      expect(u.order).toBe(ORDER_NONE);
      expect(m(u.p, home)).toBeLessThan(25);
    }
  });

  it('any other order ends it, and so does pressing again', () => {
    for (const order of ['moveUnits', 'lookout', 'stop', 'guard', 'off'] as const) {
      const { w, us, home } = start(2), ids = [us[0].id], target: V = [home[0], home[1], home[2]];
      go(w, us);
      run(w, 60);
      expect(us[0].scout && us[0].order === ORDER_MOVE).toBe(true);
      if (order === 'off') go(w, us, false);
      else if (order === 'lookout') w.issue({ kind: 'lookout', ids, on: true });
      else if (order === 'stop') w.issue({ kind: 'stop', ids });
      else w.issue({ kind: order, ids, target });
      run(w, 2);
      expect(us[0].scout).toBe(false);
      run(w, 100);
      expect(us[0].scout).toBe(false);
    }
  });

  it('goes on with its search when attacked, and keeps going in disguise', () => {
    const { w, us } = start(3), u = us[0];
    go(w, us);
    w.issue({ kind: 'disguise', id: u.id, tribe: 1 });
    run(w, 80);
    expect(u.disguisedAs).toBe(1);
    w.issue({ kind: 'disguise', id: u.id, tribe: -1 });
    const foes = army(w, 1, ROLE_SHIELD, 2, u.p);
    w.issue({ kind: 'attack', ids: foes.map((f) => f.id), unit: u.id });
    const from: V = [...u.p], hp = u.hp;
    let fought = false;
    run(w, 100, () => { if (u.order === ORDER_ATTACK || u.foeU) fought = true; });
    expect(u.hp).toBeLessThan(hp);
    expect(fought).toBe(false);
    if (u.state === 0) {
      expect(u.scout).toBe(true);
      expect(m(u.p, from)).toBeGreaterThan(10);
    }
  });

  it('is the same on every machine, and online only for your own', () => {
    const sum = (): number => { const { w, us } = start(2, 2); go(w, us); run(w, 900); return w.checksum(); };
    expect(sum()).toBe(sum());
    // (A saved match: its commands written down and played again.)
    const a = new World(2), kept: string[] = [];
    a.onIssue = (q) => kept.push(JSON.stringify(q));
    a.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 10 });
    run(a, 2);
    go(a, army(a, 0, ROLE_SHADE, 1, a.units.villagePos(0)));
    run(a, 600);
    const b = new World(2), cmds = kept.map((k) => JSON.parse(k) as { tick: number; cmd: Parameters<World['issue']>[0] });
    while (b.tick < a.tick) { for (const c of cmds) if (c.tick === b.tick + 1) b.issue(c.cmd); b.step(); }
    expect(b.checksum()).toBe(a.checksum());
    const { w, us } = start(2), cmd = { kind: 'autoScout', ids: [us[0].id], on: true } as const;
    expect(allowed(w, 0, cmd)).toEqual(cmd);
    expect(allowed(w, 1, cmd)).toBeNull();
  });

  it('offers its button over an idle Shade and over a scouting one', () => {
    const { w, us } = start(2), chosen = new Set([us[0].id]);
    w.issue({ kind: 'stop', ids: [us[0].id] });
    run(w, 2);
    const shown = (): number => idleSpies(w.units.list, chosen, 0, () => true).length;
    expect(shown()).toBe(1);
    go(w, us);
    run(w, 30);
    expect(shown()).toBe(1);
  });
});

describe('Step 246: what scouts find', () => {
  const far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const foe = (id: number, x: number): Foe => ({ id, p: [x, 0, 0], point: x, tribe: 1, role: 1, caller: false });
  it('tells of a thing once, only when a scout found it, and not of what was known before', () => {
    const f = new ScoutFinds(), food = (k: string, x: number) => ({ key: k, p: [x, 0, 0], what: 'food' });
    expect(f.update(0, [[0, 0, 0]], [], [food('a', 5)], () => true, far)).toEqual([]);
    expect(f.update(5, [[0, 0, 0]], [], [food('a', 5), food('b', 20)], () => true, far).length).toBe(1);
    expect(f.update(500, [[0, 0, 0]], [], [food('b', 20), food('c', 200)], () => true, far)).toEqual([]);
  });
  it('keeps enemies marked where a scout last saw them, together, until looked at again or too old', () => {
    const f = new ScoutFinds(), foes = [foe(1, 10), foe(2, 14), foe(3, 50)];
    f.update(0, [], [], [], () => false, far);
    expect(f.update(5, [[0, 0, 0]], foes, [], () => true, far).length).toBe(1);
    expect(f.sightings).toEqual([]);
    f.update(10, [], [], [], () => false, far);
    expect(f.sightings.map((s) => s.ids)).toEqual([[1, 2], [3]]);
    f.update(15, [], [], [], (p) => p === 50, far);
    expect(f.sightings.length).toBe(1);
    f.update(20 + STALE_TICKS, [], [], [], () => false, far);
    expect(f.sightings).toEqual([]);
    // (Seen by others only: no mark.)
    f.update(5000, [], foes, [], () => true, far);
    f.update(5005, [], [], [], () => false, far);
    expect(f.sightings).toEqual([]);
  });
});
