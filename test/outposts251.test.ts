/**
 * Step 251 (Elliott: building an Outpost determines its trade route): an Outpost is placed beside Food and sends it to a
 * Storehouse along a path that stays worn. (What it feeds, its gatherers and traders: sources254.test.ts.)
 */
import { describe, expect, it } from 'vitest';
import { allowed } from '../src/net/orders';
import { BUILDING_TYPE_NAMES, HUT, OUTPOST, STOREHOUSE, type Building } from '../src/sim/buildings';
import { BUILD, TRADE } from '../src/sim/economy';
import { ROLE_SHIELD } from '../src/sim/units';
import { World } from '../src/sim/world';
import { nearestFree } from '../src/ui/settling';
import { OutpostPlan } from '../src/ui/outpostPlan';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
function match(kin: number, seed = 1, huts = 8): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : huts, kin: v ? 4 : kin, wood: 30 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  w.step();
  return w;
}
const mine = (w: World, type: number): Building[] => w.buildings.list.filter((b) => b.type === type && w.units.villageOfSite(b) === 0);
const finish = (w: World, b: Building): void => { w.issue({ kind: 'advance', id: b.id, amount: 1000 }); w.step(); };
const raze = (w: World, b: Building): void => { w.issue({ kind: 'hurt', id: b.id, amount: 1e9 }); run(w, 2); };
/** The best plot beside the free Food source nearest to the first Storehouse. */
function plot(w: World, type = OUTPOST): { face: number; i: number; j: number; facing: number; source: number } {
  const U = w.units, source = nearestFree(w, U.sources(), U.info(mine(w, STOREHOUSE)[0]).c), q = U.sourcePlots(0, source, type)[0];
  return { face: q.face, i: q.i, j: q.j, facing: q.facing, source };
}

describe('step 251: placing an Outpost and its route', () => {
  it('stands beside Food and sends to a Storehouse it can walk to; never by itself', () => {
    const w = match(12), U = w.units, a = mine(w, STOREHOUSE)[0], s = plot(w);
    expect(BUILDING_TYPE_NAMES[OUTPOST]).toBe('Outpost');
    w.issue({ kind: 'placeHut', village: 0, ...s, ids: [], type: OUTPOST });
    w.issue({ kind: 'placeOutpost', village: 0, ...s, ids: [], store: mine(w, HUT)[0].id });
    // Beside the source the Storehouse holds, or on top of it.
    w.issue({ kind: 'placeOutpost', village: 0, face: a.face, i: Math.trunc(a.cx16 / 16) + 4, j: Math.trunc(a.cy16 / 16), facing: 0, ids: [], store: a.id });
    w.step();
    expect(mine(w, OUTPOST)).toEqual([]);
    w.issue({ kind: 'placeOutpost', village: 0, ...s, ids: [], store: a.id });
    w.step();
    const o = mine(w, OUTPOST)[0], r = U.food.routes.get(o.id)!;
    expect(r).toMatchObject({ village: 0, from: o.id, to: a.id, cut: false });
    expect(r.pts.length).toBeGreaterThan(20);
    expect(r.metres).toBeGreaterThan(30);
    // (Nobody was picked: the nearest free Kin come.)
    expect(U.crewOf(o.id)).toBeGreaterThan(0);
    expect(U.food.trails.length).toBe(0);
  }, 60000);

  it('is an order an online player may give for their own village only', () => {
    const w = match(12), c = { kind: 'placeOutpost', village: 0, face: 0, i: 5, j: 5, facing: 0, ids: [], store: 3 } as const;
    expect(allowed(w, 0, c)).toEqual(c);
    expect(allowed(w, 1, c)).toBeNull();
  });

  it('its traders wear a trail that stays while it stands, and fades when it is gone', () => {
    const w = match(38), F = w.units.food, a = mine(w, STOREHOUSE)[0];
    w.issue({ kind: 'placeOutpost', village: 0, ...plot(w), ids: [], store: a.id });
    w.step();
    const o = mine(w, OUTPOST)[0];
    finish(w, o);
    run(w, 1500);
    expect(F.trails.length).toBe(1);
    expect(F.trails[0].wear).toBeGreaterThanOrEqual(TRADE.trailLeast);
    raze(w, o);
    expect(F.routes.size).toBe(0);
    run(w, TRADE.trailMax * 10 + 20);
    expect(F.trails.length).toBe(0);
  }, 120000);
});

describe('step 251: Kin belong to settlements', () => {
  it('nobody sets out past enemies that were seen on the way in the last minute', () => {
    const w = match(12), U = w.units, a = mine(w, STOREHOUSE)[0], s = plot(w), p = U.info(a).c, q = U.sourceAt(s.source)[0];
    w.issue({ kind: 'placeOutpost', village: 0, ...s, ids: [], store: a.id });
    w.step();
    finish(w, mine(w, OUTPOST)[0]);
    expect(U.safeWay(0, p, q)).toBe(true);
    const mid = p.map((x, k) => Math.trunc((x + q[k]) / 2)) as [number, number, number], g = U.graph, k = g.nearest(mid, g.locate(mid)) * 3;
    U.sees = () => true;
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 1, at: [g.pos[k], g.pos[k + 1], g.pos[k + 2]] });
    run(w, 20);
    expect(U.safeWay(0, p, q)).toBe(false);
    U.sees = () => false;
    run(w, BUILD.dangerTicks + 20);
    expect(U.safeWay(0, p, q)).toBe(true);
  }, 90000);

});

describe('step 251: choosing where the Food goes', () => {
  it('shows the way the rules will lay, or as far as it goes, and changes nothing in the match', () => {
    const w = match(12), U = w.units, a = mine(w, STOREHOUSE)[0], s = plot(w), plan = new OutpostPlan(w), before = w.checksum();
    plan.begin(s);
    expect(plan.fits(a)).toBe('ok');
    const way = plan.way(a);
    expect(way.open).toBe(true);
    expect(way.metres).toBeGreaterThan(30);
    expect(plan.way(a)).toBe(way);
    expect(plan.fits(s)).toBe('near');
    // A place in the sea: the way ends at the shore.
    const g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length));
    let k = 0;
    while (w.terrain.heightAt(g.face[k], g.idx[k] % side, Math.trunc(g.idx[k] / side)) > -400 || !w.units.tradeApart(s, { face: g.face[k], i: g.idx[k] % side, j: Math.trunc(g.idx[k] / side), facing: 0 })) k++;
    const sea = { face: g.face[k], i: g.idx[k] % side, j: Math.trunc(g.idx[k] / side), facing: 0 };
    expect(plan.fits(sea)).toBe('way');
    expect(plan.way(sea).pts.length).toBeGreaterThan(0);
    expect(w.checksum()).toBe(before);
    w.issue({ kind: 'placeOutpost', village: 0, ...s, ids: [], store: a.id });
    w.step();
    const r = U.food.routes.get(mine(w, OUTPOST)[0].id)!;
    expect(r.pts[0]).toEqual(way.pts[0]);
    expect(Math.abs(r.pts.length - way.pts.length)).toBeLessThan(6);
  }, 60000);
});
