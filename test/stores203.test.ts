/**
 * Step 203 (Elliott): the Storehouses' work. Kin gather food and chop wood for each by themselves. (Trade: outposts251.)
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { STOREHOUSE, type Building } from '../src/sim/buildings';
import { FOOD } from '../src/sim/economy';
import { HEAP_ID } from '../src/sim/food';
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
  it('Kin gather and chop by themselves until both stores are full', () => {
    const w = match(10), U = w.units, own = U.food.groves.find((g) => g.owner === 0)!;
    build(w, own.p, 1700, 3000);
    run(w, 700);
    const all = doing(w);
    expect(all.food).toBeGreaterThan(0);
    expect(all.wood).toBeGreaterThan(0);
    // Full, and no child to feed or home to build: nobody goes on.
    U.popCap = U.population[0];
    for (let k = 0; k < 60; k++) {
      for (const b of stores(w)) { U.food.stock.set(b.id, FOOD.storeMax); w.woods.pile.set(b.id, FOOD.woodFull); }
      run(w, 10);
    }
    expect(doing(w)).toEqual({ food: 0, wood: 0 });
  }, 60000);

  it('told not to work on their own, they leave the stores alone', () => {
    const w = match(10);
    w.issue({ kind: 'setBusy', village: 0, on: false });
    run(w, 300);
    expect(doing(w)).toEqual({ food: 0, wood: 0 });
  }, 60000);
});
