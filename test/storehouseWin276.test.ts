/**
 * Step 276 (Elliott): a tribe whose last Storehouse falls has 3 minutes to finish another, or it is out. Its place is
 * shown to all only once it has lost one before.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { WIN } from '../src/sim/match';
import { ALIVE, KIN } from '../src/sim/units';
import { DESTROYED, HEALTH_FULL, PROGRESS_FULL, STOREHOUSE, type Building } from '../src/sim/buildings';

const start = (villages: number[], seed = 1): World => {
  const w = new World(seed);
  for (const village of villages) w.issue({ kind: 'setupVillage', village, huts: 0, kin: 16, wood: 15, store: 0 });
  w.issue({ kind: 'startMatch', villages, food: 1 });
  for (let k = 0; k < 30; k++) w.step();
  return w;
};
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const stores = (w: World, v: number): Building[] => w.buildings.list.filter((b) => b.type === STOREHOUSE && b.state !== DESTROYED && w.units.villageOfSite(b) === v);
const raze = (w: World, b: Building): void => w.buildings.apply({ kind: 'hurt', id: b.id, amount: HEALTH_FULL });
/** A finished Storehouse on the free Food Source nearest its village (at the n-th). */
const extra = (w: World, v: number, n = 0): Building => {
  const U = w.units, h = U.villagePos(v), d = (p: readonly number[]): number => (p[0] - h[0]) ** 2 + (p[1] - h[1]) ** 2 + (p[2] - h[2]) ** 2;
  const g = U.food.groves.filter((x) => U.sourceFree(v, x.id) === 'ok').sort((a, b) => d(a.p) - d(b.p))[n];
  w.issue({ kind: 'placeHut', village: v, face: g.face, i: g.i, j: g.j, facing: g.facing, ids: [], type: STOREHOUSE, source: g.id });
  run(w, 1);
  return stores(w, v).at(-1)!;
};
const finish = (w: World, b: Building): void => { w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL }); run(w, 11); };

describe('step 276: winning by Storehouses', () => {
  it('every tribe starts with one, and nobody is told where', () => {
    const w = start([0, 1]);
    for (const v of [0, 1]) expect(stores(w, v).length).toBe(1);
    expect(w.match.shown).toEqual([]);
    expect(w.match.timeLeft(1, w.tick)).toBe(-1);
  });

  it('with the last one gone the time runs, and at its end the tribe is out, whoever it has left', () => {
    const w = start([0, 1]);
    w.units.list.filter((u) => u.village === 1 && u.type === KIN).forEach((u) => (u.self = 0));
    raze(w, stores(w, 1)[0]);
    run(w, 11);
    const left = w.match.timeLeft(1, w.tick);
    expect(left).toBeGreaterThan(WIN.storeTicks - 20);
    expect(w.match.on).toBe(true);
    run(w, WIN.storeTicks - 60);
    expect(w.match.on).toBe(true);
    run(w, 70);
    expect(w.units.list.some((u) => u.village === 1 && u.type === KIN && u.state === ALIVE)).toBe(true);
    expect(w.match.winner).toBe(0);
    expect(w.match.fell).toEqual([1]);
  });

  it('a new one finished in time saves it; it shows while it is built and as long as it is the only one', () => {
    const w = start([0, 1]);
    raze(w, stores(w, 1)[0]);
    run(w, 11);
    const b = extra(w, 1);
    run(w, 10);
    expect(w.match.shown).toEqual([b.id]);
    finish(w, b);
    expect(w.match.timeLeft(1, w.tick)).toBe(-1);
    expect(w.match.shown).toEqual([b.id]);
    finish(w, extra(w, 1));
    expect(stores(w, 1).length).toBe(2);
    expect(w.match.shown).toEqual([]);
    run(w, WIN.storeTicks + 20);
    expect(w.match.on).toBe(true);
  });

  it('losing one of two shows the other, and starts no time', () => {
    const w = start([0, 1]);
    const first = stores(w, 1)[0];
    finish(w, extra(w, 1));
    raze(w, stores(w, 1).find((b) => b.id !== first.id)!);
    run(w, 11);
    expect(w.match.shown).toEqual([first.id]);
    expect(w.match.timeLeft(1, w.tick)).toBe(-1);
  });

  it('among three the others play on', () => {
    const w = start([0, 1, 2]);
    raze(w, stores(w, 1)[0]);
    run(w, WIN.storeTicks + 40);
    expect(w.match.isOut(1)).toBe(true);
    expect(w.match.on).toBe(true);
    expect(w.match.timeLeft(1, w.tick)).toBe(-1);
  });

  it('Kin with nothing on the pile can finish one in time (the nearest free Food Source)', () => {
    const w = start([0, 1]);
    raze(w, stores(w, 1)[0]);
    run(w, 100);
    const b = extra(w, 1);
    const ids = w.units.list.filter((u) => u.village === 1 && u.type === KIN && u.state === ALIVE).map((u) => u.id);
    w.issue({ kind: 'build', ids, site: b.id });
    run(w, WIN.storeTicks);
    expect(b.progress).toBe(PROGRESS_FULL);
    expect(w.match.on).toBe(true);
  });
});
