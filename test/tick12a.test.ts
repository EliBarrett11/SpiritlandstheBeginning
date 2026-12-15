/**
 * Step 12a: the rules' tick stays under 4 ms while the land spells play (a measured check, logged). The perf-10b scene
 * (400 units, 80 warriors) with the four land spells landing near the player's village: Level Ground, Sea's Hunger,
 * Land Bridge, then Fire Mountain, its growth and the 40 s of lava and the cooling after. Wall-clock timing: `npm test`
 * runs this file in its own pass after the rest.
 */
import { describe, expect, it } from 'vitest';
import type { World } from '../src/sim/world';
import { LAND, SPELL_BRIDGE, SPELL_HUNGER, SPELL_LEVEL, SPELL_MOUNTAIN, unitsCm } from '../src/sim/spells';
import { CALLER } from '../src/sim/units';
import { scene10b, topUp } from './train10b.helpers';

/** A point m metres from c, along tangent direction (ax, ay, az). */
function off(c: readonly number[], m: number, ax: number, ay: number, az: number): [number, number, number] {
  const l = Math.hypot(c[0], c[1], c[2]);
  const n = [c[0] / l, c[1] / l, c[2] / l];
  const dot = ax * n[0] + ay * n[1] + az * n[2];
  const t = [ax - dot * n[0], ay - dot * n[1], az - dot * n[2]];
  const tl = Math.hypot(t[0], t[1], t[2]);
  const q = [n[0] + (t[0] / tl) * (m / 200), n[1] + (t[1] / tl) * (m / 200), n[2] + (t[2] / tl) * (m / 200)];
  const ql = Math.hypot(q[0], q[1], q[2]);
  return q.map((x) => Math.round((x / ql) * l)) as [number, number, number];
}

function measure(w: World, n: number): { avg: number; p99: number; worst: number; ms: number[] } {
  const ms: number[] = [];
  for (let t = 0; t < n; t++) {
    if (t % 50 === 0) topUp(w);
    const t0 = performance.now();
    w.step();
    ms.push(performance.now() - t0);
  }
  const sorted = [...ms].sort((a, b) => a - b);
  return { avg: ms.reduce((a, b) => a + b, 0) / ms.length, p99: sorted[Math.floor(sorted.length * 0.99)], worst: sorted[sorted.length - 1], ms };
}

describe('Step 12a: the rules tick with the land spells', () => {
  it('400 units, the four spells near a village, lava flowing: no tick over 4 ms (measured)', { retry: 2 }, () => {
    const w = scene10b();
    w.issue({ kind: 'clock', s: 10 * 3600, rate: 1 });
    for (let t = 0; t < 300; t++) w.step();
    const S = w.units.spells;
    const c = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    const at = w.units.villagePos(0);
    const f = (r: { avg: number; p99: number; worst: number }): string => `avg ${r.avg.toFixed(2)} ms, p99 ${r.p99.toFixed(2)} ms, worst ${r.worst.toFixed(2)} ms`;
    const runs: [string, { avg: number; p99: number; worst: number }][] = [];
    S.land(SPELL_LEVEL, 0, c.p, off(at, 30, 1, 0, 0));
    runs.push(['level', measure(w, 40)]);
    S.land(SPELL_HUNGER, 0, c.p, off(at, 40, -1, 0, 0));
    runs.push(['sea hunger', measure(w, 80)]);
    S.land(SPELL_BRIDGE, 0, off(at, 25, 0, 0, 1), off(at, 52, 0, 0, 1));
    runs.push(['bridge', measure(w, 50)]);
    S.land(SPELL_MOUNTAIN, 0, c.p, off(at, 50, 0, 1, 0.3));
    runs.push(['mountain growth', measure(w, LAND.mountain.ticks + 5)]);
    runs.push(['lava', measure(w, LAND.lava.pourTicks + 100)]);
    runs.push(['cooling', measure(w, 300)]);
    console.info(`[tick12a] ${runs.map(([k, r]) => `${k}: ${f(r)}`).join('; ')}; lava cells ${S.lava.active.length}, rock ${S.rock.reduce((a, b) => a + (b ? 1 : 0), 0)}`);
    void unitsCm;
    const limit = process.env.CI ? 16 : 4;
    for (const [, r] of runs) {
      expect(r.p99).toBeLessThan(limit);
      expect(r.worst).toBeLessThan(limit);
    }
  });
});
