/**
 * Step 57 (Elliott): the Campfire and the Spirit Circle on the build bar. Campfires: as many as you like, a small wood
 * cost. The Spirit Circle: one per player at a time; its large area spreads from where it stands; the Spiritcaller
 * comes back there.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { BUILD } from '../src/sim/economy';
import { BALLOON_HUT, CAMPFIRE, CIRCLE, DESTROYED, PROGRESS_FULL, woodNeedOf, type Building } from '../src/sim/buildings';
import { CALLER } from '../src/sim/units';
import { lodgeSpot, matchWorld, mine } from './train10b.helpers';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const d = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * (200 / Math.hypot(b[0], b[1], b[2]));

function buildIt(w: World, type: number, skip = 0, ticks = 4000): Building {
  // (A Spirit Circle's 3 x 3 plot is the Balloon Hut's: lodgeSpot asks canPlaceHut, which refuses a second Circle.)
  const s = lodgeSpot(w, type === CIRCLE ? BALLOON_HUT : type, 0, skip);
  const before = w.buildings.list.length;
  w.issue({ kind: 'placeHut', village: 0, ...s, type, ids: mine(w).slice(0, 6).map((u) => u.id) });
  w.step();
  const b = w.buildings.list[before];
  expect(b?.type).toBe(type);
  for (let k = 0; k < ticks && b.progress < PROGRESS_FULL; k++) w.step();
  return b;
}

describe('step 57: Campfire and Spirit Circle from the build bar', () => {
  it('Campfires cost a little wood and you can build several', () => {
    expect(woodNeedOf(CAMPFIRE, 0)).toBe(BUILD.campfireWood);
    expect(BUILD.campfireWood).toBeLessThanOrEqual(3);
    const w = matchWorld(1, 12, 30, 0);
    const a = buildIt(w, CAMPFIRE);
    expect(a.progress).toBe(PROGRESS_FULL);
    expect(a.woodUsed).toBe(BUILD.campfireWood);
    const b = buildIt(w, CAMPFIRE, 3);
    expect(b.progress).toBe(PROGRESS_FULL);
    expect(w.buildings.list.filter((x) => x.type === CAMPFIRE && x.state !== DESTROYED).length).toBeGreaterThanOrEqual(3);
  });

  it('one Spirit Circle at a time; a lost one can be rebuilt, its area spreads from its spot and she comes back there', () => {
    const w = matchWorld(1, 12, 30, 0);
    const s = lodgeSpot(w, BALLOON_HUT, 0, 4);
    expect(w.units.canPlaceHut(0, s.face, s.i, s.j, s.facing, CIRCLE)).toBe('circle');
    const old = w.units.circleOf(0)!;
    w.buildings.apply({ kind: 'hurt', id: old.id, amount: 100000 });
    run(w, 12);
    expect(old.state).toBe(DESTROYED);
    expect(w.units.circleOf(0)).toBeUndefined();
    const c = buildIt(w, CIRCLE, 4, 8000);
    expect(c.progress).toBe(PROGRESS_FULL);
    expect(w.units.circleOf(0)).toBe(c);
    // No second one while it stands.
    const s2 = lodgeSpot(w, BALLOON_HUT, 0, 9);
    expect(w.units.canPlaceHut(0, s2.face, s2.i, s2.j, s2.facing, CIRCLE)).toBe('circle');
    run(w, 12);
    // Its large area: points ~35 m from it are yours.
    const g = w.units.graph, at = w.units.info(c).c;
    let n = 0, mine0 = 0;
    for (let p = 0; p < g.count; p++) {
      const q = [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
      const dm = d(q, at);
      if (dm < 30 || dm > 32) continue;
      n++;
      if (w.units.zone[p] & 1) mine0++;
    }
    expect(n).toBeGreaterThan(20);
    expect(mine0 / n).toBeGreaterThan(0.6);
    // The Spiritcaller comes back by it.
    w.issue({ kind: 'spawnCaller', village: 0 });
    w.step();
    const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    expect(d(her.p, at)).toBeLessThan(16);
  });
});
