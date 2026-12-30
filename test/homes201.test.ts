/** Step 201: people heal at home, and food goes by itself to the Storehouses whose homes are short of it. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { HUT, STOREHOUSE, type Building } from '../src/sim/buildings';
import { FOOD } from '../src/sim/economy';
import { KIN, unitsFromCm } from '../src/sim/units';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
/** A match with food whose first village has `kin` people. */
function match(kin: number, huts = 8): World {
  const w = new World(1);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : huts, kin: v ? 4 : kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  run(w, 20);
  return w;
}
const homes = (w: World): Building[] => w.buildings.list.filter((b) => b.type === HUT && w.units.villageOfSite(b) === 0);
const store = (w: World): Building => w.buildings.list.find((b) => b.type === STOREHOUSE && w.units.villageOfSite(b) === 0)!;

describe('step 201: what homes give', () => {
  it('hurt people heal at home, twice as fast in a large one', () => {
    const gain = [0, 2].map((size) => {
      const w = match(20), U = w.units, b = homes(w)[0];
      b.size = size;
      const u = U.list.find((x) => x.village === 0 && x.type === KIN)!;
      w.issue({ kind: 'enterHut', ids: [u.id], hut: b.id });
      for (let t = 0; t < 900 && !u.inside; t++) w.step();
      expect(u.inside).toBe(true);
      u.hp = 5;
      u.hurt = -1000;
      run(w, 100);
      return u.hp - 5;
    });
    expect(gain[0]).toBe(10);
    expect(gain[1]).toBe(20);
  });
});

describe('step 201: trade between Storehouses runs itself', () => {
  function pair(): { w: World; a: Building; b: Building } {
    const w = match(38), U = w.units, a = store(w), g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length)), c = U.info(a).c;
    let b: Building | undefined;
    for (let p = 0; p < g.count && !b; p++) {
      const d = g.d2(p, c);
      if (d < unitsFromCm(6000) ** 2 || d > unitsFromCm(7500) ** 2) continue;
      const s = { face: g.face[p], i: g.idx[p] % side, j: Math.trunc(g.idx[p] / side) };
      if (U.canPlaceHut(0, s.face, s.i, s.j, 0, STOREHOUSE) !== 'ok') continue;
      w.issue({ kind: 'placeHut', village: 0, ...s, facing: 0, ids: [], type: STOREHOUSE });
      w.step();
      const n = w.buildings.list[w.buildings.list.length - 1];
      if (n.type !== STOREHOUSE || n.id === a.id) continue;
      w.issue({ kind: 'advance', id: n.id, amount: 1000 });
      w.step();
      b = n;
    }
    return { w, a, b: b! };
  }

  it('the one with food and nobody round it sends it to the one with the homes; told to stop, it keeps it', () => {
    const { w, a, b } = pair(), F = w.units.food;
    // (Step 253: nothing grows beside it, as a second source now lies that far from every start.)
    F.groves.length = F.herds.list.length = 0;
    F.stock.set(b.id, 60);
    run(w, FOOD.tradeEvery + 10);
    expect(F.routes.get(b.id)).toMatchObject({ to: a.id, auto: true });
    for (let t = 0; t < 4000 && F.stored(b.id) > 40; t++) w.step();
    expect(F.stored(b.id)).toBeLessThanOrEqual(40);
    w.issue({ kind: 'link', village: 0, from: b.id, to: b.id, what: 0 });
    run(w, FOOD.tradeEvery * 2);
    expect(F.routes.has(b.id)).toBe(false);
  }, 60000);
});
