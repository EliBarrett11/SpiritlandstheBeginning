/**
 * Step 203 (Elliott): the Storehouses' work. Kin gather food and chop wood for each by themselves. (Trade: outposts251.)
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { HEAP_ID } from '../src/sim/food';
import { ORDER_CHOP, ORDER_GATHER, ORDER_HAUL } from '../src/sim/units';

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
const doing = (w: World): { food: number; wood: number } => {
  const us = w.units.list.filter((u) => u.village === 0 && u.self === 1);
  return { food: us.filter((u) => u.order === ORDER_GATHER && u.grove < HEAP_ID).length, wood: us.filter((u) => u.order === ORDER_CHOP || u.order === ORDER_HAUL).length };
};

describe('step 203: Kin at the Storehouses', () => {
  it('Kin gather and chop by themselves', () => {
    const w = match(10);
    run(w, 700);
    const all = doing(w);
    expect(all.food).toBeGreaterThan(0);
    expect(all.wood).toBeGreaterThan(0);
  }, 60000);

  it('told not to work on their own, they leave the stores alone', () => {
    const w = match(10);
    w.issue({ kind: 'setBusy', village: 0, on: false });
    run(w, 300);
    expect(doing(w)).toEqual({ food: 0, wood: 0 });
  }, 60000);
});
