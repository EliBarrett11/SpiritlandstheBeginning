/**
 * Step 43: the match setup picks your tribe, one to three computer rivals (two or three take the sites nearest yours)
 * and each tribe's population limit (50, 100, 150 or 200), sent with the match start.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { cubeToDir } from '../src/render/terrainMath';
import { byDistanceFrom, POP_LIMITS, rivalsOf } from '../src/ui/matchScreens';

const dirs = (w: World): number[][] => w.terrain.villages.map((v) => { const d = [0, 0, 0]; cubeToDir(v.face, v.i, v.j, d); return d; });

describe('step 43: match setup', () => {
  it('the rivals: the chosen village with one, the nearest sites with two or three, never your own', () => {
    const v = dirs(new World(1));
    for (const tribe of [0, 1, 2, 3]) {
      const order = byDistanceFrom(v, tribe);
      expect(order).toHaveLength(3);
      expect(order).not.toContain(tribe);
      expect(rivalsOf(v, { tribe, ais: 1, rival: order[2] })).toEqual([order[2]]);
      expect(rivalsOf(v, { tribe, ais: 1, rival: tribe })).toEqual([order[0]]);
      expect(rivalsOf(v, { tribe, ais: 2, rival: -1 })).toEqual(order.slice(0, 2));
      expect(rivalsOf(v, { tribe, ais: 3, rival: -1 }).sort()).toEqual([0, 1, 2, 3].filter((k) => k !== tribe));
    }
  });

  it('the population limit comes with the match start and stops births there', () => {
    expect([...POP_LIMITS]).toEqual([50, 100, 150, 200]);
    const run = (popCap?: number): { cap: number; most: number } => {
      const w = new World(1);
      for (const v of [0, 1]) w.issue({ kind: 'setupVillage', village: v, huts: 5, kin: 20, wood: 20 });
      w.issue({ kind: 'startMatch', villages: [0, 1], ...(popCap !== undefined ? { popCap } : {}) });
      let most = 0;
      for (let t = 0; t < 4000; t++) { w.step(); most = Math.max(most, w.units.population[0]); }
      return { cap: w.units.popCap, most };
    };
    const free = run();
    expect(free.cap).toBe(100);
    const capped = run(21);
    expect(capped.cap).toBe(21);
    expect(free.most).toBeGreaterThan(21);
    expect(capped.most).toBeLessThanOrEqual(21);
  });
});
