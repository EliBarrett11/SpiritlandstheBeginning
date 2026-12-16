/**
 * Step 16b: the Spiritcaller's death timer (each death doubles her time away), Watch Towers opening land round them
 * (outposts), and the stronger computer rival.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, CALLER } from '../src/sim/units';
import { BUILD, COMBAT } from '../src/sim/economy';
import { TOWER } from '../src/sim/buildings';
import { matchWorld } from './train10b.helpers';

/** The tower plot furthest out from village 0's centre that the rules allow. */
function edgeSpot(w: World): { face: number; i: number; j: number; facing: number } {
  const c = w.terrain.villages[0];
  for (let r = 30; r >= 5; r--)
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const f = (((Math.round(Math.atan2(-dj, -di) / (Math.PI / 4)) % 8) + 8) % 8);
        if (w.units.canPlaceHut(0, c.face, c.i + di, c.j + dj, f, TOWER) !== 'ok') continue;
        if (w.buildings.check(c.face, c.i + di, c.j + dj, f, false, TOWER).result !== 'ok') continue;
        return { face: c.face, i: c.i + di, j: c.j + dj, facing: f };
      }
  throw new Error('no spot');
}

const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
const callerOf = (w: World, v: number) => w.units.list.find((u) => u.type === CALLER && u.village === v && u.state === ALIVE);

describe('step 16b: the Spiritcaller death timer', () => {
  it('her first return is quick, and each later death doubles the wait, up to the cap', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: 0 });
    run(w, 5);
    const waits: number[] = [];
    for (let death = 0; death < 3; death++) {
      const c = callerOf(w, 0)!;
      expect(c).toBeTruthy();
      w.issue({ kind: 'blast', centre: [c.p[0], c.p[1], c.p[2]] });
      run(w, 40);
      expect(callerOf(w, 0)).toBeUndefined();
      const back = w.units.callerReturn(0);
      waits.push(back);
      run(w, back + 5);
      expect(callerOf(w, 0)).toBeTruthy();
    }
    // 20 s, 40 s, 80 s (less the ticks the blast took to kill her).
    expect(waits[0]).toBeGreaterThan(COMBAT.callerBack - 40);
    expect(waits[0]).toBeLessThanOrEqual(COMBAT.callerBack);
    expect(waits[1]).toBeGreaterThan(2 * COMBAT.callerBack - 40);
    expect(waits[2]).toBeGreaterThan(4 * COMBAT.callerBack - 40);
    expect(w.units.callerDeaths[0]).toBe(3);
    w.units.callerDeaths[0] = 20;
    expect(w.units.callerWait(0)).toBe(COMBAT.callerBackMax);
  });
});

describe('step 16b: Watch Towers open land for outposts', () => {
  it('a finished tower adds land round it to its village area; losing it takes the land back', () => {
    const w = matchWorld(1, 12, 30, 0);
    run(w, 3);
    const count = (): number => w.units.zone.reduce((n, z) => n + (z === 0 ? 1 : 0), 0);
    const before = count();
    const s = edgeSpot(w);
    const n0 = w.buildings.list.length;
    w.issue({ kind: 'place', ...s, progress: 1000, type: TOWER });
    w.step();
    const b = w.buildings.list[n0];
    expect(b.type).toBe(TOWER);
    b.village = 0;
    run(w, 25);
    const after = count();
    expect(after).toBeGreaterThan(before);
    expect(BUILD.towerSteps).toBeGreaterThan(BUILD.areaSteps);
    w.buildings.apply({ kind: 'hurt', id: b.id, amount: 100000 });
    run(w, 25);
    expect(count()).toBe(before);
  });
});
