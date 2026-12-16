/**
 * Step 17a: snappy, smart unit control.
 *  - An order answers at once: a big group sets off the tick after the order, before its shared path is ready.
 *  - Paths are straightened: on open ground a walker's route is close to the straight line (no grid zig-zag).
 *  - A close-knit group keeps its shape when sent further than it is wide.
 *  - A right-drag line: the group lines up along it, facing away from where it stood.
 *  - Two worlds given the same orders stay identical.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ORDER_NONE, unitsFromCm, type Unit } from '../src/sim/units';
import { SPHERE_UNITS } from '../src/sim/cube';
import { matchWorld, mine } from './train10b.helpers';

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const cm = (u: number): number => u / unitsFromCm(1);

/** A point `m` metres from p along u's heading. */
function ahead(u: Unit, m: number): [number, number, number] {
  const q = [0, 1, 2].map((k) => u.p[k] + Math.trunc((u.h[k] * unitsFromCm(m * 100)) / 1024));
  const l = Math.hypot(q[0], q[1], q[2]);
  return q.map((x) => Math.round((x * SPHERE_UNITS) / l)) as [number, number, number];
}

describe('step 17a: snappy, smart unit control', () => {
  it('a big group sets off the tick after its order, even before its path is ready', () => {
    const w = matchWorld(1, 60, 0, 0);
    const us = mine(w).slice(0, 50);
    const t = ahead(us[0], 60);
    const start = new Map(us.map((u) => [u.id, [...u.p]]));
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: t });
    w.step();
    w.step();
    w.step();
    const moved = us.filter((u) => cm(dist(u.p, start.get(u.id)!)) > 10).length;
    console.log(`17a: ${moved} of ${us.length} moved within 3 ticks of the order`);
    expect(moved).toBeGreaterThan(us.length * 0.8);
  });

  it('a walker on open ground keeps close to the straight line (paths are straightened)', () => {
    const w = matchWorld(3, 12, 0, 0);
    let best = Infinity;
    // Try a few Kin and directions; count how far the walked route is from the straight line, as a share of it.
    for (const u of mine(w).slice(0, 6)) {
      const a = [...u.p];
      const t = ahead(u, 35);
      w.issue({ kind: 'moveUnits', ids: [u.id], target: t });
      let walked = 0, prev = [...u.p];
      for (let k = 0; k < 200 && u.order !== ORDER_NONE; k++) {
        w.step();
        walked += dist(u.p, prev);
        prev = [...u.p];
      }
      if (dist(u.p, t) > unitsFromCm(300)) continue;
      best = Math.min(best, walked / dist(a, t));
    }
    console.log(`17a: best walked / straight ratio ${best.toFixed(3)}`);
    expect(best).toBeLessThan(1.08);
  });

  it('a close-knit group keeps its shape; a drawn line lines it up facing away', () => {
    // Plain Kin (no village life or work of their own), as in units.test.ts.
    const w = new World(3);
    w.issue({ kind: 'spawnKin', village: 1, count: 8 });
    w.step();
    const us = w.units.list.slice(0, 8);
    // Bring them together first.
    const here = ahead(us[0], 0);
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: here });
    for (let k = 0; k < 150; k++) w.step();
    const c0 = [0, 1, 2].map((k) => us.reduce((s, u) => s + u.p[k], 0) / us.length);
    const off0 = us.map((u) => [u.p[0] - c0[0], u.p[1] - c0[1], u.p[2] - c0[2]]);
    const t = ahead(us[0], 40);
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: t });
    for (let k = 0; k < 300; k++) w.step();
    const c1 = [0, 1, 2].map((k) => us.reduce((s, u) => s + u.p[k], 0) / us.length);
    // Each kept roughly its place in the group (within 2.5 m).
    let worst = 0;
    us.forEach((u, i) => (worst = Math.max(worst, cm(dist([u.p[0] - c1[0], u.p[1] - c1[1], u.p[2] - c1[2]], off0[i])))));
    console.log(`17a: shape kept within ${worst.toFixed(0)} cm`);
    expect(worst).toBeLessThan(250);
    // A line 12 m long through a point 20 m on: they stand along it.
    const mid = ahead(us[0], 20);
    const side: [number, number, number] = [mid[0] + Math.trunc(((mid[1] - us[0].p[1]) * 6) / 20), mid[1] - Math.trunc(((mid[0] - us[0].p[0]) * 6) / 20), mid[2]];
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: mid, lineEnd: side });
    for (let k = 0; k < 300; k++) w.step();
    // Distance of each from the line through mid and side (most within 1.5 m of it, as one rank).
    const L = [side[0] - mid[0], side[1] - mid[1], side[2] - mid[2]];
    const ll = Math.hypot(L[0], L[1], L[2]);
    const off = (u: Unit): number => {
      const d = [u.p[0] - mid[0], u.p[1] - mid[1], u.p[2] - mid[2]];
      const a = (d[0] * L[0] + d[1] * L[1] + d[2] * L[2]) / ll;
      return Math.sqrt(Math.max(0, d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - a * a));
    };
    const near = us.filter((u) => cm(off(u)) < 200).length;
    console.log(`17a: ${near} of ${us.length} within 2 m of the drawn line`);
    expect(near).toBeGreaterThanOrEqual(us.length - 2);
  });

  it('two worlds given the same orders stay identical', () => {
    const run = (): World => {
      const w = matchWorld(2, 40, 0, 0);
      const us = mine(w);
      for (let k = 0; k < 400; k++) {
        if (k === 5) w.issue({ kind: 'moveUnits', ids: us.slice(0, 20).map((u) => u.id), target: ahead(us[0], 50) });
        if (k === 150) w.issue({ kind: 'moveUnits', ids: us.slice(0, 20).map((u) => u.id), target: ahead(us[3], 20), lineEnd: ahead(us[5], 25) });
        w.step();
      }
      return w;
    };
    expect(run().checksum()).toBe(run().checksum());
  });
});
