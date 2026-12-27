/** step 193: a match has only the tribes chosen: nothing stands and nobody lives in the villages not playing. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';

const start = (sides: number[]): World => {
  const w = new World(1);
  for (const v of sides) {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: sides, food: 1, night: 1 });
  for (let k = 0; k < 50; k++) w.step();
  return w;
};

describe('step 193: only the tribes playing are in the match', () => {
  for (const sides of [[0, 1], [0, 3], [2, 1], [0, 1, 2], [0, 1, 2, 3]])
    it(`villages ${sides.join(', ')}`, () => {
      const w = start(sides), playing = [...sides].sort();
      const owners = (list: number[]): number[] => [...new Set(list)].sort();
      expect(owners(w.units.list.map((u) => u.village))).toEqual(playing);
      expect(owners(w.buildings.list.map((b) => w.units.villageOfSite(b)))).toEqual(playing);
      // Each still has its Campfire, Spirit Circle, woodpile and 3 Huts.
      for (const v of sides) expect(w.buildings.list.filter((b) => w.units.villageOfSite(b) === v).length).toBe(6);
      expect(w.match.winner).toBe(-1);
    });
});
