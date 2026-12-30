/**
 * Step 8: the evening routine in the rules. The clock runs "evening into night" (16:30 onwards at 26 game seconds a
 * tick); the Kin gather at their Campfire at dusk, dance now and then, and go home to their Huts late at night.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { CAMPFIRE, CIRCLE, HUT } from '../src/sim/buildings';
import { CLOCK, RATE_EVENING, hm, hutLit } from '../src/sim/dayClock';
import { CALLER, EVE_DANCE, EVE_INSIDE, EVE_SEAT, ORDER_WANDER, unitsFromCm } from '../src/sim/units';
import { isqrt } from '../src/sim/cube';
import { spawnHuts } from '../src/render/hutFrame';

const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

/** Four villages of 100 Kin, 60 Huts, a Spiritcaller each; the clock from 16:30 at the evening rate. */
function eveningWorld(): World {
  const w = new World(1);
  spawnHuts(w, 60);
  for (let v = 0; v < 4; v++) {
    w.issue({ kind: 'spawnKin', village: v, count: 100, wander: true });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'clock', s: CLOCK.start, rate: RATE_EVENING });
  return w;
}

/** Steps until the clock reads at least `s` (it runs 16:30 onwards, so no wrap before 23:59). */
function runTo(w: World, s: number, each?: () => void): void {
  while (w.clock.s < s || w.tick < 2) {
    w.step();
    each?.();
  }
}

describe('The evening routine (step 8)', () => {
  it('every village has one Campfire and one Spirit Circle; Huts keep clear of them', () => {
    const w = new World(1);
    spawnHuts(w, 60);
    for (let k = 0; k < 3; k++) w.step();
    const L = w.buildings.list;
    expect(L.filter((b) => b.type === CAMPFIRE).length).toBe(4);
    expect(L.filter((b) => b.type === CIRCLE).length).toBe(4);
    expect(L.filter((b) => b.type === HUT).length).toBeGreaterThan(50);
    // No two buildings share a cell.
    const seen = new Set<string>();
    for (const b of L)
      for (let k = 0; k < b.cells.length; k += 2) {
        const key = `${b.face},${b.cells[k]},${b.cells[k + 1]}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    // Every village's Campfire stands about 6 m (2-3 cells) from its centre.
    w.terrain.villages.forEach((_v, k) => {
      const fire = [...w.units.hearths.values()].find((h) => h.village === k);
      expect(fire).toBeDefined();
      const m = (dist(fire!.centre, w.units.villagePos(k)) * 100) / unitsFromCm(100) / 100;
      expect(m).toBeGreaterThan(3);
      expect(m).toBeLessThan(11);
    });
  });

  it('is deterministic: two runs give the same checksums all evening', () => {
    const a = eveningWorld(), b = eveningWorld();
    const sums: number[][] = [[], []];
    for (const [k, w] of [a, b].entries()) {
      runTo(w, hm(23, 30), () => {
        if (w.tick % 50 === 0) sums[k].push(w.checksum());
      });
    }
    expect(sums[0].length).toBeGreaterThan(10);
    expect(sums[1]).toEqual(sums[0]);
  });

  it('at 21:00 each Campfire is full of idle Kin (step 247: 20 places), sitting and dancing', () => {
    const w = eveningWorld();
    let danced = 0;
    runTo(w, hm(21), () => {
      for (const u of w.units.list) if (u.eve === EVE_DANCE && u.acting) danced++;
    });
    let seated = 0;
    for (let v = 0; v < 4; v++) {
      const fire = [...w.units.hearths.values()].find((h) => h.village === v)!;
      const kin = w.units.list.filter((u) => u.village === v && u.type !== CALLER);
      const near = kin.filter((u) => dist(u.p, fire.centre) < unitsFromCm(1200)).length;
      seated += kin.filter((u) => u.eve === EVE_SEAT && !u.walking).length;
      // (One or two are on their way there.)
      expect(near).toBeGreaterThanOrEqual(16);
      expect(fire.folk).toBeGreaterThanOrEqual(16);
    }
    expect(seated).toBeGreaterThan(30);
    expect(danced).toBeGreaterThan(0);
  });

  it('at 23:30 most Kin are inside, a few keep watch, and nobody is outside the friendly area', () => {
    const w = eveningWorld();
    runTo(w, hm(23, 30));
    // The timelapse squeezes 22:00-23:30 into 21 real seconds; then the clock holds (as the debug key does at 23:00)
    // and the last walkers get home.
    w.issue({ kind: 'clock', s: w.clock.s, rate: 0 });
    for (let k = 0; k < 300; k++) w.step();
    const kin = w.units.list.filter((u) => u.type !== CALLER);
    const inside = kin.filter((u) => u.eve === EVE_INSIDE).length;
    expect(inside / kin.length).toBeGreaterThan(0.75); // (Step 247: some are still at the Spirit Circle, praying.)
    const outside = kin.filter((u) => u.eve !== EVE_INSIDE && u.order === ORDER_WANDER && w.units.safe[u.point] !== u.village).length;
    expect(outside).toBe(0);
    // Hut lights: about a third of the Huts still burn.
    const huts = w.buildings.list.filter((b) => b.type === HUT);
    const lit = huts.filter((b) => hutLit(b.id, w.clock.s)).length;
    expect(lit / huts.length).toBeGreaterThan(0.2);
    expect(lit / huts.length).toBeLessThan(0.5);
  });
});
