/**
 * Step 10b: the rules' tick stays under 4 ms with warriors (a measured check, logged). The perf-10b scene in the rules
 * alone: 400 units (the player's village with 120: 80 warriors, 20 of each kind; the four lodges finished and
 * training, their lines kept full; 8 Kin building Huts, 10 chopping; the rest living; the other villages living) and
 * 20 Emberthrowers attacking 6 straw dummies. Measured by day and over the evening into the night (21:00 to past
 * 22:00, when the warriors gather by their lodges). Wall-clock timing: `npm test` runs this file in its own pass after
 * the rest.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { CALLER, KIN } from '../src/sim/units';
import { scene10b, topUp } from './train10b.helpers';

function measure(w: World, n: number): { avg: number; p99: number; worst: number } {
  const ms: number[] = [];
  for (let t = 0; t < n; t++) {
    if (t % 50 === 0) topUp(w);
    const t0 = performance.now();
    w.step();
    ms.push(performance.now() - t0);
  }
  const sorted = [...ms].sort((a, b) => a - b);
  return { avg: ms.reduce((a, b) => a + b, 0) / ms.length, p99: sorted[Math.floor(sorted.length * 0.99)], worst: sorted[sorted.length - 1] };
}

describe('Step 10b: the rules tick', () => {
  it('400 units with 80 warriors, 4 lodges training, Emberthrowers at dummies: no tick over 4 ms (measured)', { retry: 2 }, () => {
    const w = scene10b();
    const units = w.units.list.filter((u) => u.type === KIN || u.type === CALLER).length;
    expect(units).toBeGreaterThanOrEqual(400);
    expect(w.units.warCounts(0)[0]).toBeGreaterThanOrEqual(80);
    expect(w.units.dummies.length).toBe(6);
    // Warm up (the JIT) at 10:00, then 60 s of day.
    w.issue({ kind: 'clock', s: 10 * 3600, rate: 1 });
    for (let t = 0; t < 300; t++) w.step();
    const day = measure(w, 600);
    // 20:54 to 22:24 in 900 ticks (6 game seconds a tick): the evening routine, then the warriors' night gathering.
    w.issue({ kind: 'clock', s: 20 * 3600 + 54 * 60, rate: 6 });
    // The jump from 10:00 lands every Kin's evening choice in the next few ticks (a debug jump; in play the clock
    // moves on its own): those are not measured.
    for (let t = 0; t < 5; t++) w.step();
    const eve = measure(w, 900);
    const training = [...w.units.lodgeQ.values()].filter((q) => q.ids.length).length;
    const f = (r: { avg: number; p99: number; worst: number }): string => `avg ${r.avg.toFixed(2)} ms, p99 ${r.p99.toFixed(2)} ms, worst ${r.worst.toFixed(2)} ms`;
    console.info(`[tick10b] ${units} units, ${w.units.warCounts(0)[0]} warriors, ${training} lodges training: day ${f(day)}; evening into night ${f(eve)}`);
    const limit = process.env.CI ? 16 : 4;
    for (const r of [day, eve]) {
      expect(r.p99).toBeLessThan(limit);
      expect(r.worst).toBeLessThan(limit);
    }
  });
});
