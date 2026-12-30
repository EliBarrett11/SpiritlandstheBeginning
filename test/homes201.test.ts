/** Step 201: people heal at home. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { HUT, type Building } from '../src/sim/buildings';
import { KIN } from '../src/sim/units';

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
