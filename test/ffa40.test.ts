/**
 * Step 40: four tribes in one match. Computer rivals play any village (Serpent and Owl as well as Bison and Lion),
 * and in a match of more than two sides each goes for the nearest side, then the next nearest once that one is out.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { NORMAL, nearestSide, Rival } from '../src/ai/rival';

function ffaWorld(villages: number[], seed = 1): World {
  const w = new World(seed);
  for (const v of villages) {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages });
  w.step();
  return w;
}

describe('step 40: four tribes in a match', () => {
  it('the nearest side is another village, the same whichever order the sides come in', () => {
    const w = ffaWorld([0, 1, 2, 3]);
    for (const v of [0, 1, 2, 3]) {
      const n = nearestSide(w, v, [0, 1, 2, 3]);
      expect(n).not.toBe(v);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(nearestSide(w, v, [3, 2, 1, 0])).toBe(n);
    }
  });

  it('Serpent and Owl rivals play in their own villages from the start (pray, build)', () => {
    const w = ffaWorld([2, 3]);
    const rs = [new Rival(w, 2, NORMAL, 3), new Rival(w, 3, NORMAL, 2)];
    for (let t = 0; t < 1500; t++) {
      for (const r of rs) r.step();
      w.step();
    }
    for (const r of rs) expect(r.log.placed.length).toBeGreaterThanOrEqual(1);
    expect(w.units.spells.tribes[2].on.some((x) => x)).toBe(true);
    expect(w.units.spells.tribes[3].on.some((x) => x)).toBe(true);
  });

  it('a rival turns on the nearest side still in when its foe is out', () => {
    const w = ffaWorld([0, 1, 2, 3]);
    const r = new Rival(w, 1, NORMAL, nearestSide(w, 1, [0, 1, 2, 3]));
    const first = r.foe;
    // Its foe goes out (as the match would mark it).
    w.match.outAt[w.match.sides.indexOf(first)] = w.tick;
    for (let t = 0; t < 200; t++) {
      r.step();
      w.step();
    }
    expect(r.foe).not.toBe(first);
    expect(r.foe).not.toBe(1);
    expect(r.foe).toBe(nearestSide(w, 1, [0, 2, 3].filter((v) => v !== first)));
  });
});
