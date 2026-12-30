/** Step 216 (Elliott): herds, and the land at the start. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { unitsFromCm } from '../src/sim/units';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
function match(kin: number, huts = 8, seed = 1): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : huts, kin: v ? 4 : kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  run(w, 20);
  return w;
}
describe('step 216: herds and the land at the start', () => {
  it('a herd’s three grazing places lie close together, one herd beside a shared grove', () => {
    for (const seed of [1, 4]) {
      const U = match(8, 4, seed).units, g = U.graph;
      expect(U.food.herds.list.length).toBeGreaterThan(0);
      for (const h of U.food.herds.list) {
        for (const a of h.places) for (const b of h.places) expect(g.d2(a, [g.pos[b * 3], g.pos[b * 3 + 1], g.pos[b * 3 + 2]])).toBeLessThanOrEqual(unitsFromCm(2601) ** 2);
      }
      // One of them grazes beside a shared grove.
      const near = U.food.herds.list.filter((h) => U.food.groves.some((o) => o.owner < 0 && g.d2(h.places[0], o.p) <= unitsFromCm(4600) ** 2));
      expect(near.length).toBeGreaterThan(0);
      // Everyone can walk to the food.
      const c = U.villagePos(0), can = U['paths'].reachFrom(g.nearest(c, g.locate(c))) as Uint8Array;
      expect(can[U.food.groves.find((o) => o.owner === 0)!.point]).toBe(1);
    }
  }, 60_000);
});
