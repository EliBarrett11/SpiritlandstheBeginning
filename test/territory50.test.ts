/**
 * Step 50 (Elliott's territory rules): the Spirit Circle gives a large area, a Watch Tower a smaller one, every other
 * finished building a little round it; Watch Towers may stand anywhere on the map; territories overlap and are shared.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { BUILD } from '../src/sim/economy';
import { HUT, TOWER } from '../src/sim/buildings';
import { matchWorld } from './train10b.helpers';

const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
const count = (w: World, v: number): number => w.units.zone.reduce((n, z) => n + (z & (1 << v) ? 1 : 0), 0);

describe('step 50: territory', () => {
  it('reaches: circle > tower > other buildings', () => {
    expect(BUILD.circleSteps).toBeGreaterThan(BUILD.towerAreaSteps);
    expect(BUILD.towerAreaSteps).toBeGreaterThan(BUILD.areaSteps);
  });

  it('a Watch Tower may stand far from home (where a Hut may not); finished, it gives its own area', () => {
    const w = matchWorld(1, 12, 30, 0);
    run(w, 12);
    const c = w.terrain.villages[0];
    let spot: { face: number; i: number; j: number } | null = null;
    for (let r = 45; r >= 30 && !spot; r--)
      for (let di = -r; di <= r && !spot; di++)
        for (let dj = -r; dj <= r && !spot; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = c.i + di, j = c.j + dj;
          if (i < 2 || j < 2 || i > 100 || j > 100) continue;
          if (w.units.canPlaceHut(0, c.face, i, j, 0, TOWER) !== 'ok' || w.buildings.check(c.face, i, j, 0, false, TOWER).result !== 'ok') continue;
          if (w.units.canPlaceHut(0, c.face, i, j, 0, HUT) !== 'area') continue;
          spot = { face: c.face, i, j };
        }
    expect(spot).not.toBeNull();
    const before = count(w, 0);
    const n0 = w.buildings.list.length;
    w.issue({ kind: 'place', ...spot!, facing: 0, progress: 1000, type: TOWER });
    w.step();
    w.buildings.list[n0].village = 0;
    run(w, 12);
    // A tower's area: about pi x 10^2 grid points (most of it new land).
    expect(count(w, 0) - before).toBeGreaterThan(150);
  });

  it("territories overlap and are shared: a rival's tower inside your land leaves it yours too", () => {
    const w = matchWorld(1, 12, 30, 0);
    run(w, 12);
    const c = w.terrain.villages[0];
    const mine = count(w, 0);
    let placed = false;
    for (let r = 6; r < 14 && !placed; r++)
      for (let di = -r; di <= r && !placed; di++) {
        const i = c.i + di, j = c.j + r;
        if (w.buildings.check(c.face, i, j, 0, false, TOWER).result !== 'ok') continue;
        const n0 = w.buildings.list.length;
        w.issue({ kind: 'place', face: c.face, i, j, facing: 0, progress: 1000, type: TOWER });
        w.step();
        w.buildings.list[n0].village = 1;
        placed = true;
      }
    expect(placed).toBe(true);
    run(w, 12);
    expect(count(w, 0)).toBeGreaterThanOrEqual(mine);
    let both = 0;
    for (const z of w.units.zone) if ((z & 3) === 3) both++;
    expect(both).toBeGreaterThan(20);
  });
});
