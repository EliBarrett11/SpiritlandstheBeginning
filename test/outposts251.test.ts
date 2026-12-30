/**
 * Step 251 (Elliott: building an Outpost determines its trade route): an Outpost and its Storehouse are placed together, up to
 * four Kin of that settlement carry its goods along a path that stays worn, and Kin belong to the settlement of their home.
 */
import { describe, expect, it } from 'vitest';
import { allowed } from '../src/net/orders';
import { BUILDING_TYPE_NAMES, HUT, OUTPOST, STOREHOUSE, type Building } from '../src/sim/buildings';
import { BUILD, FOOD, TRADE } from '../src/sim/economy';
import { ROUTE_ID } from '../src/sim/food';
import { ALIVE, KIN, ORDER_GATHER, ROLE_KIN, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';
import { OutpostPlan, routeRate } from '../src/ui/outpostPlan';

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
/** Plots for a building of village 0, `lo` to `hi` cm from p, nearest index first. */
function* plots(w: World, type: number, p: readonly number[], lo: number, hi: number): Generator<{ face: number; i: number; j: number; facing: number }> {
  const U = w.units, g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length));
  for (let k = 0; k < g.count; k++) {
    const d = g.d2(k, p);
    if (d < unitsFromCm(lo) ** 2 || d > unitsFromCm(hi) ** 2) continue;
    const s = { face: g.face[k], i: g.idx[k] % side, j: Math.trunc(g.idx[k] / side), facing: 0 };
    if (U.canPlaceHut(0, s.face, s.i, s.j, 0, type) === 'ok') yield s;
  }
}
const finish = (w: World, b: Building): void => { w.issue({ kind: 'advance', id: b.id, amount: 1000 }); w.step(); };
/** A finished Outpost that sends to the first Storehouse, `lo` to `hi` cm from it. */
function outpost(w: World, lo = 6000, hi = 8000): { a: Building; o: Building } {
  const a = mine(w, STOREHOUSE)[0], before = mine(w, OUTPOST).length;
  let tries = 0;
  for (const s of plots(w, OUTPOST, w.units.info(a).c, lo, hi)) {
    if (tries++ % 7) continue;
    w.issue({ kind: 'placeOutpost', village: 0, ...s, ids: [], store: a.id });
    w.step();
    const o = mine(w, OUTPOST)[before];
    if (o) {
      finish(w, o);
      run(w, 60);
      return { a, o };
    }
  }
  throw new Error('no place');
}
const traders = (w: World, o: Building): Unit[] => w.units.list.filter((u) => u.state === ALIVE && u.order === ORDER_GATHER && u.grove === ROUTE_ID + o.id);
const raze = (w: World, b: Building): void => { w.issue({ kind: 'hurt', id: b.id, amount: 1e9 }); run(w, 2); };

describe('step 251: placing an Outpost and its route', () => {
  it('both plots or neither, with a way between them; never an Outpost by itself', () => {
    const w = match(12), U = w.units, a = mine(w, STOREHOUSE)[0], c = U.info(a).c;
    const s = [...plots(w, OUTPOST, c, 6000, 8000)];
    expect(BUILDING_TYPE_NAMES[OUTPOST]).toBe('Outpost');
    w.issue({ kind: 'placeHut', village: 0, ...s[0], ids: [], type: OUTPOST });
    w.issue({ kind: 'placeOutpost', village: 0, ...s[0], ids: [] });
    w.issue({ kind: 'placeOutpost', village: 0, ...s[0], ids: [], store: mine(w, HUT)[0].id });
    w.issue({ kind: 'placeOutpost', village: 0, ...s[0], ids: [], at: s[0] });
    // Too near its own Storehouse, or on top of it.
    for (const q of [...plots(w, OUTPOST, c, 400, 1400)].slice(0, 5)) w.issue({ kind: 'placeOutpost', village: 0, ...q, ids: [], store: a.id });
    w.step();
    expect(mine(w, OUTPOST)).toEqual([]);
    const g = U.graph, far = (p: typeof s[0], q: typeof s[0]): boolean => { const k = g.at(q.face, q.i, q.j) * 3; return g.d2(g.at(p.face, p.i, p.j), [g.pos[k], g.pos[k + 1], g.pos[k + 2]]) > unitsFromCm(4000) ** 2; };
    let n = 0;
    for (const q of s) if (!n && far(s[0], q)) {
      w.issue({ kind: 'placeOutpost', village: 0, ...s[0], ids: [], at: q });
      w.step();
      n = mine(w, OUTPOST).length;
    }
    const o = mine(w, OUTPOST)[0], b = mine(w, STOREHOUSE)[1], r = U.food.routes.get(o.id)!;
    expect(r).toMatchObject({ village: 0, from: o.id, to: b.id, cut: false });
    expect(r.pts.length).toBeGreaterThan(20);
    // (Nobody was picked: the nearest free Kin come to both.)
    expect(U.crewOf(o.id) + U.crewOf(b.id)).toBeGreaterThan(0);
    expect(U.food.trails.length).toBe(0);
  }, 60000);

  it('is an order an online player may give for their own village only', () => {
    const w = match(12), c = { kind: 'placeOutpost', village: 0, face: 0, i: 5, j: 5, facing: 0, ids: [], store: 3 } as const;
    expect(allowed(w, 0, c)).toEqual(c);
    expect(allowed(w, 1, c)).toBeNull();
  });
});

describe('step 251: traders', () => {
  it('up to four carry four goods at a time, what the Storehouse is shorter of first, along a trail that stays', () => {
    const w = match(38), U = w.units, F = U.food, { a, o } = outpost(w);
    expect(U.supplied(U['storeById'].get(o.id)!)).toBe(false);
    F.stock.set(o.id, 40);
    F.stock.set(a.id, 10);
    let most = 0, load = 0;
    for (let k = 0; k < 1500; k++) {
      w.step();
      const T = traders(w, o);
      most = Math.max(most, T.length);
      for (const u of T) load = Math.max(load, u.load);
    }
    expect(most).toBe(TRADE.carriers);
    expect(load).toBe(TRADE.load);
    expect(F.stored(o.id)).toBeLessThan(10);
    expect(F.trails.length).toBe(1);
    expect(F.trails[0].wear).toBeGreaterThan(TRADE.trailLeast);
    F.stock.set(o.id, 0);
    U.popCap = 0;
    w.issue({ kind: 'setBusy', village: 0, on: false });
    run(w, TRADE.trailMax * 10);
    expect(F.trails[0].wear).toBe(TRADE.trailLeast);
    raze(w, o);
    expect(F.routes.size).toBe(0);
    run(w, TRADE.trailLeast * 10 + 20);
    expect(F.trails.length).toBe(0);
  }, 120000);

  it('wood goes four logs at a time too; a trader who falls drops all of it', () => {
    const w = match(38), U = w.units, F = U.food, W = w.woods, { a, o } = outpost(w);
    F.stock.set(a.id, FOOD.storeMax);
    for (let k = 0; k < 40; k++) W.deliver(o.id, 0);
    W.pile.set(a.id, 0);
    const pile = (): number => W.pile.get(a.id) ?? 0;
    let u: Unit | undefined;
    for (let k = 0; k < 900 && !u; k++) { F.stock.set(a.id, FOOD.storeMax); w.step(); u = traders(w, o).find((x) => x.log && x.bundle === 3); }
    expect(u).toBeDefined();
    const heaps = F.heaps.length;
    U['hurtUnit'](u!, 100000, null, u!.p);
    run(w, 2);
    expect(F.heaps.length).toBe(heaps + 1);
    expect(F.heaps[heaps].logs.length).toBe(4);
    const had = pile();
    for (let k = 0; k < 600 && pile() < had + 4; k++) { F.stock.set(a.id, FOOD.storeMax); w.step(); }
    expect(pile()).toBeGreaterThanOrEqual(had + 4);
  }, 90000);

  it('its Storehouse gone it waits and nobody gathers; sent to another, it goes on', () => {
    const w = match(38), U = w.units, F = U.food, { a, o } = outpost(w);
    let b: Building | undefined;
    for (const s of plots(w, STOREHOUSE, U.info(o).c, 3000, 6000)) {
      w.issue({ kind: 'placeHut', village: 0, ...s, ids: [], type: STOREHOUSE });
      w.step();
      b = mine(w, STOREHOUSE)[1];
      if (b) break;
    }
    finish(w, b!);
    F.stock.set(o.id, 40);
    raze(w, a);
    expect(F.routes.get(o.id)).toMatchObject({ to: 0 });
    run(w, 300);
    // (What was being carried in still came.)
    expect(F.stored(o.id)).toBeGreaterThanOrEqual(40);
    expect(F.stored(o.id)).toBeLessThan(46);
    expect(traders(w, o)).toEqual([]);
    w.issue({ kind: 'link', village: 1, from: o.id, to: b!.id });
    w.step();
    expect(F.routes.get(o.id)!.to).toBe(0);
    w.issue({ kind: 'link', village: 0, from: o.id, to: b!.id });
    w.step();
    expect(F.routes.get(o.id)).toMatchObject({ to: b!.id, cut: false });
    run(w, 900);
    expect(F.stored(b!.id)).toBeGreaterThan(8);
  }, 90000);

  it('Kin gather for an Outpost only while its Storehouse has room, and cut wood there only while it is short', () => {
    const w = match(38), U = w.units, F = U.food, { a, o } = outpost(w), O = U['storeById'].get(o.id)!;
    const jobs = U as unknown as { wantsFood(s: unknown): boolean; wantsLogs(s: unknown): boolean };
    F.stock.set(a.id, 10);
    w.woods.pile.set(a.id, TRADE.woodLow - 1);
    expect([jobs.wantsFood(O), jobs.wantsLogs(O)]).toEqual([true, true]);
    F.stock.set(a.id, FOOD.storeMax);
    w.woods.pile.set(a.id, TRADE.woodLow);
    expect([jobs.wantsFood(O), jobs.wantsLogs(O)]).toEqual([false, false]);
  }, 60000);
});

describe('step 251: Kin belong to settlements', () => {
  /** A second settlement of village 0 far off: a Storehouse with two homes. */
  function two(kin: number): { w: World; a: Building; b: Building } {
    const w = match(kin), a = mine(w, STOREHOUSE)[0];
    for (const s of plots(w, STOREHOUSE, w.units.info(a).c, 9000, 11000)) {
      w.issue({ kind: 'placeHut', village: 0, ...s, ids: [], type: STOREHOUSE });
      w.step();
      const b = mine(w, STOREHOUSE)[1];
      if (!b) continue;
      finish(w, b);
      return { w, a, b };
    }
    throw new Error('no place');
  }
  const at = (w: World, b: Building): Unit[] => w.units.list.filter((u) => u.type === KIN && u.role === ROLE_KIN && u.state === ALIVE && w.units['posts'].get(u.id)?.store === b.id);

  it('a new Storehouse gets up to four helpers, two for food and two for wood, and more stay home', () => {
    const { w, a, b } = two(38), F = w.units.food;
    let most = 0, some = 0;
    for (let k = 0; k < 1200; k += 10) {
      F.stock.set(b.id, 10);
      w.woods.pile.set(b.id, 5);
      F.stock.set(a.id, FOOD.storeMax);
      w.woods.pile.set(a.id, FOOD.woodFull);
      run(w, 10);
      const n = at(w, b).length;
      most = Math.max(most, n);
      some += n ? 1 : 0;
    }
    expect(some).toBeGreaterThan(10);
    expect(most).toBeLessThanOrEqual(2 * BUILD.helpers);
  }, 90000);

  it('nobody sets out past enemies that were seen on the way in the last minute', () => {
    const { w, a, b } = two(12), U = w.units, p = U.info(a).c, q = U.info(b).c;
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

  it('plays out the same twice', () => {
    const go = (): number => { const w = match(24, 3), { o } = outpost(w); w.units.food.stock.set(o.id, 40); run(w, 900); return w.checksum(); };
    expect(go()).toBe(go());
  }, 90000);
});

describe('step 251: choosing where the goods go', () => {
  it('a longer path brings less, and no more than the food sources give', () => {
    expect([90, 160, 220].map((m) => routeRate(m))).toEqual([15, 9, 7]);
    expect(routeRate(60, 1)).toBe(13);
  });

  it('shows the way the rules will lay, or as far as it goes, and changes nothing in the match', () => {
    const w = match(12), U = w.units, a = mine(w, STOREHOUSE)[0], s = [...plots(w, OUTPOST, U.info(a).c, 6000, 8000)][0], plan = new OutpostPlan(w), before = w.checksum();
    plan.begin(s, 1);
    expect(plan.fits(a)).toBe('ok');
    const way = plan.way(a);
    expect(way.open).toBe(true);
    expect(way.metres).toBeGreaterThan(55);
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
