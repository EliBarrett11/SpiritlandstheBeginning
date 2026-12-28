/**
 * Step 203 (Elliott): the Storehouses' work. At each the first free Kin gathers food and the second chops; the others fill
 * whichever store is lower. Trade carries wood too, and wears a trail into the ground that fades when nobody walks it.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { STOREHOUSE, type Building } from '../src/sim/buildings';
import { FOOD } from '../src/sim/economy';
import { CARRY_FOOD, CARRY_WOOD, GATHER_NONE, HEAP_ID, STOCK_BOTH } from '../src/sim/food';
import { ORDER_CHOP, ORDER_GATHER, ORDER_HAUL, unitsFromCm } from '../src/sim/units';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
function match(kin: number, seed = 1): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : 8, kin: v ? 4 : kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  w.step();
  return w;
}
const stores = (w: World): Building[] => w.buildings.list.filter((b) => b.type === STOREHOUSE && w.units.villageOfSite(b) === 0);
/** A finished Storehouse for village 0 at the first place that fits, `lo` to `hi` cm from p. */
function build(w: World, p: readonly number[], lo: number, hi: number): Building {
  const U = w.units, g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length));
  for (let k = 0; k < g.count; k++) {
    const d = g.d2(k, p);
    if (d < unitsFromCm(lo) ** 2 || d > unitsFromCm(hi) ** 2) continue;
    const s = { face: g.face[k], i: g.idx[k] % side, j: Math.trunc(g.idx[k] / side) };
    if (U.canPlaceHut(0, s.face, s.i, s.j, 0, STOREHOUSE) !== 'ok') continue;
    w.issue({ kind: 'placeHut', village: 0, ...s, facing: 0, ids: [], type: STOREHOUSE });
    w.step();
    const b = w.buildings.list[w.buildings.list.length - 1];
    w.issue({ kind: 'advance', id: b.id, amount: 1000 });
    w.step();
    return b;
  }
  throw new Error('no place');
}
const doing = (w: World): { food: number; wood: number } => {
  const us = w.units.list.filter((u) => u.village === 0 && u.self === 1);
  return { food: us.filter((u) => u.order === ORDER_GATHER && u.grove < HEAP_ID).length, wood: us.filter((u) => u.order === ORDER_CHOP || u.order === ORDER_HAUL).length };
};

describe('step 203: Kin at the Storehouses', () => {
  it('the first free Kin gathers, the second chops, and the rest fill the lower store until both are full', () => {
    const w = match(10), U = w.units;
    expect(U.woodPct[0]).toBe(STOCK_BOTH);
    const own = U.food.groves.find((g) => g.owner === 0)!;
    build(w, own.p, 1700, 3000);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: 1 });
    run(w, 400);
    // Building first: one of each at a Storehouse, and those the tribe's own aim for food asks for.
    const few = doing(w);
    expect(few.food).toBeGreaterThan(0);
    expect(few.wood).toBeGreaterThan(0);
    w.issue({ kind: 'workPlan', village: 0, woodPct: STOCK_BOTH, keepFree: 0, food: 1 });
    run(w, 300);
    const all = doing(w);
    expect(all.food + all.wood).toBeGreaterThan(few.food + few.wood);
    // Full: nobody goes on.
    for (let k = 0; k < 3; k++) {
      for (const b of stores(w)) { U.food.stock.set(b.id, FOOD.storeMax); w.woods.pile.set(b.id, 60); }
      run(w, 500);
    }
    // (Kept full: what the homes eat would send someone out again.)
    for (let k = 0; k < 20; k++) {
      for (const b of stores(w)) U.food.stock.set(b.id, FOOD.storeMax);
      run(w, 10);
    }
    expect(doing(w)).toEqual({ food: 0, wood: 0 });
  }, 60000);

  it('told to gather none and build first, they leave the stores alone', () => {
    const w = match(10);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_NONE });
    run(w, 300);
    expect(doing(w)).toEqual({ food: 0, wood: 0 });
  }, 60000);
});

describe('step 203: wood trade and trails', () => {
  it('wood goes where the homes are, wears a trail, and the trail fades once the trade is over', () => {
    const w = match(20), U = w.units, F = U.food, a = stores(w)[0];
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_NONE });
    const b = build(w, U.info(a).c, 6000, 7500);
    w.woods.pile.set(b.id, 40);
    w.woods.wood[0] += 40;
    run(w, FOOD.tradeEvery + 10);
    expect(F.routes.get(b.id)).toMatchObject({ to: a.id, what: CARRY_WOOD, auto: true });
    for (let t = 0; t < 4000 && !(F.trails[0]?.wear > FOOD.trailLoad); t++) w.step();
    const t = F.trails[0];
    expect(t).toMatchObject({ village: 0, a: Math.min(a.id, b.id), b: Math.max(a.id, b.id) });
    expect(t.pts.length).toBeGreaterThan(5);
    const worn = t.wear;
    w.issue({ kind: 'link', village: 0, from: b.id, to: b.id, what: 0 });
    run(w, 400);
    const left = F.trails[0]?.wear ?? 0;
    run(w, 200);
    expect(F.trails[0]?.wear ?? 0).toBeLessThan(Math.max(1, left));
    expect(worn).toBeLessThanOrEqual(FOOD.trailMax);
    run(w, (FOOD.trailMax / FOOD.trailFade) * 10);
    expect(F.trails.length).toBe(0);
  }, 90000);

  it('one route takes both kinds to the same place', () => {
    const w = match(38), U = w.units, F = U.food, a = stores(w)[0];
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 38, food: GATHER_NONE });
    const b = build(w, U.info(a).c, 6000, 7500);
    F.stock.set(b.id, 60);
    w.woods.pile.set(b.id, 40);
    w.woods.wood[0] += 40;
    run(w, FOOD.tradeEvery * 2 + 10);
    expect(F.routes.get(b.id)).toMatchObject({ to: a.id, what: CARRY_FOOD | CARRY_WOOD, auto: true });
  }, 60000);
});
