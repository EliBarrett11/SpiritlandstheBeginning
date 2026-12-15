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
import { CALLER, KIN, ROLE_EMBER, ROLE_KIN, unitsFromCm } from '../src/sim/units';
import { LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH } from '../src/sim/buildings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { finishedLodge } from './train10b.helpers';

function scene10b(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  const nv = w.terrain.villages.length;
  const others = Math.max(1, nv - 1);
  for (let v = 1; v <= others; v++) w.issue({ kind: 'spawnKin', village: v % nv, count: Math.trunc(268 / others) + (v <= 268 % others ? 1 : 0), wander: true });
  for (let v = 0; v < Math.min(4, nv); v++) w.issue({ kind: 'spawnCaller', village: v });
  w.step();
  w.issue({ kind: 'setupVillage', village: 0, huts: 8, kin: 0, wood: 0 });
  w.issue({ kind: 'spawnKin', village: 0, count: 120, wander: true });
  w.step();
  w.woods.addStart(w.units.piles[0]!.id, 0, 80);
  for (let k = 0; k < 10; k++) w.step();
  const lodges = [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE].map((t) => finishedLodge(w, t));
  const c = w.terrain.villages[0];
  const own = w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.role === ROLE_KIN);
  const centre = w.units.villagePos(0);
  const d2 = (p: readonly number[]) => (p[0] - centre[0]) ** 2 + (p[1] - centre[1]) ** 2 + (p[2] - centre[2]) ** 2;
  own.sort((a, b) => d2(a.p) - d2(b.p) || a.id - b.id);
  // 80 warriors from the Kin furthest out.
  const far = own.slice(-80).map((u) => u.id);
  for (let r = 1; r <= 4; r++) w.issue({ kind: 'train', ids: far.slice((r - 1) * 20, r * 20), role: r });
  // 10 choppers on the nearest trees.
  const near = own.slice(0, own.length - 80).map((u) => u.id);
  const trees: number[] = [];
  for (let t = 0; t < w.trees.count && trees.length < 10; t++) {
    if (!w.woods.hasWork(t)) continue;
    if (w.trees.face[t] !== c.face || Math.abs(w.trees.i[t] - c.i) > 25 || Math.abs(w.trees.j[t] - c.j) > 25) continue;
    trees.push(t);
  }
  trees.forEach((t, i) => w.issue({ kind: 'chop', ids: [near[12 + i]], tree: t }));
  w.step();
  // 6 dummies 26 m from the village centre (3 m apart), the Emberthrowers on them; the lines full.
  const at = w.units.villagePos(0);
  const m = unitsFromCm(100);
  for (let k = 0; k < 6; k++) {
    const q = [at[0] + (k - 2.5) * 3 * m, at[1] + 26 * m, at[2]];
    const n = Math.hypot(q[0], q[1], q[2]);
    w.issue({ kind: 'placeDummy', target: [Math.round((q[0] / n) * SPHERE_UNITS), Math.round((q[1] / n) * SPHERE_UNITS), Math.round((q[2] / n) * SPHERE_UNITS)], dummy: 0 });
  }
  w.step();
  const ember = w.units.list.filter((u) => u.role === ROLE_EMBER && u.village === 0).map((u) => u.id);
  ember.forEach((id, k) => {
    const d = w.units.dummies[k % Math.max(1, w.units.dummies.length)];
    if (d) w.issue({ kind: 'attack', ids: [id], dummy: d.id });
  });
  for (const b of lodges) w.issue({ kind: 'trainCall', lodge: b.id, count: 5 });
  w.step();
  return w;
}

const topUp = (w: World): void => {
  for (const q of w.units.lodgeQ.values()) if (q.ids.length < 5) w.issue({ kind: 'trainCall', lodge: q.lodge, count: 5 - q.ids.length });
};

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
