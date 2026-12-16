// Step 14c: sight and the fog of war in the rules (each tribe sees near its people and buildings; seen land stays explored).
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { pointIndex } from '../src/sim/cube';
import { VISION } from '../src/sim/vision';
import { CALLER } from '../src/sim/units';
import { matchWorld } from './train10b.helpers';

const centrePoint = (w: World, v: number): number => {
  const c = w.terrain.villages[v];
  return w.units.graph.idOf[c.face][pointIndex(c.i, c.j)];
};
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };

describe('Step 14c: vision', () => {
  it('a tribe sees its own village and not a rival one', () => {
    const w = matchWorld(1, 12, 0, 2);
    run(w, VISION.every * 2);
    expect(w.vision.sees(0, centrePoint(w, 0))).toBe(true);
    expect(w.vision.sees(0, centrePoint(w, 1))).toBe(false);
    expect(w.vision.knows(0, centrePoint(w, 1))).toBe(false);
    // Each tribe sees its own centre (every village has its Circle and Campfire and a Spiritcaller).
    for (let t = 0; t < 4; t++) expect(w.vision.sees(t, centrePoint(w, t))).toBe(true);
  });

  it('sight reaches about its radius, no further', () => {
    const w = matchWorld(1, 12, 0, 0);
    run(w, VISION.every * 2);
    const g = w.units.graph;
    const eyes = w.eyes().filter((e) => e.tribe === 0);
    const maxM = Math.max(VISION.kinM, VISION.warriorM, VISION.callerM, VISION.circleM, VISION.hutM, VISION.lodgeM);
    const R = w.units.graph.pos.length ? (g.pos[0] ** 2 + g.pos[1] ** 2 + g.pos[2] ** 2) ** 0.5 : 1;
    const mPer = 200 / R;
    for (let p = 0; p < g.count; p += 7) {
      if (!w.vision.sees(0, p)) continue;
      let best = Infinity;
      for (const e of eyes) best = Math.min(best, Math.hypot(g.pos[p * 3] - e.p[0], g.pos[p * 3 + 1] - e.p[1], g.pos[p * 3 + 2] - e.p[2]) * mPer);
      expect(best).toBeLessThanOrEqual(maxM + 4);
    }
  });

  it('land seen stays explored after the people leave; what is seen now follows them', () => {
    const w = matchWorld(1, 12, 0, 0);
    run(w, VISION.every * 2);
    const g = w.units.graph;
    const kin = w.units.list.filter((u) => u.village === 0 && u.type !== CALLER);
    // Send everyone 60 m off towards village 1, then look at a point they passed near the start.
    const a = w.units.villagePos(0), b = w.units.villagePos(1);
    const t: [number, number, number] = [a[0] * 0.8 + b[0] * 0.2, a[1] * 0.8 + b[1] * 0.2, a[2] * 0.8 + b[2] * 0.2];
    w.issue({ kind: 'moveUnits', ids: kin.map((u) => u.id), target: t });
    let reached = false;
    for (let k = 0; k < 900 && !reached; k++) {
      w.step();
      const pt = g.locate(t);
      reached = w.vision.sees(0, pt);
    }
    expect(reached).toBe(true);
    const pt = g.locate(t);
    expect(w.vision.knows(0, pt)).toBe(true);
    // Bring them home; the far spot stays explored but is no longer seen.
    w.issue({ kind: 'moveUnits', ids: kin.map((u) => u.id), target: a as [number, number, number] });
    run(w, 600);
    expect(w.vision.knows(0, pt)).toBe(true);
    expect(w.vision.sees(0, pt)).toBe(false);
  });

  it('is deterministic: two worlds see the same', () => {
    const a = matchWorld(3, 30, 0, 2), b = matchWorld(3, 30, 0, 2);
    run(a, 120);
    run(b, 120);
    for (let t = 0; t < 4; t++) {
      expect(Buffer.from(a.vision.visible[t]).equals(Buffer.from(b.vision.visible[t]))).toBe(true);
      expect(Buffer.from(a.vision.explored[t]).equals(Buffer.from(b.vision.explored[t]))).toBe(true);
    }
  });

  it('a pass for 400 people stays cheap (measured, loose bound)', () => {
    const w = matchWorld(1, 40, 0, 0);
    for (let v = 1; v < 4; v++) w.issue({ kind: 'setupVillage', village: v, huts: 0, kin: 100, wood: 0 });
    run(w, 20);
    const eyes = w.eyes();
    expect(eyes.length).toBeGreaterThan(300);
    let worst = 0;
    for (let k = 0; k < 12; k++) {
      const t0 = performance.now();
      w.vision.redo(k % 4, eyes);
      worst = Math.max(worst, performance.now() - t0);
    }
    console.log(`[vision14c] ${eyes.length} eyes, worst pass ${worst.toFixed(2)} ms, ${w.vision.lastVisits} points flooded`);
    expect(worst).toBeLessThan(process.env.CI ? 8 : 2);
  });
});
