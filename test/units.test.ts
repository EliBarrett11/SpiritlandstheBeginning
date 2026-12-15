import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { IDLE, ORDER_NONE, RUNNING, UNIT_RULES, unitsFromCm } from '../src/sim/units';
import { isqrt } from '../src/sim/cube';

const cm = (units: number): number => (units * 100) / unitsFromCm(100);
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

describe('Kin rules (step 7b)', () => {
  it('two worlds given the same commands stay identical', () => {
    const a = new World(7);
    const b = new World(7);
    for (const w of [a, b]) w.issue({ kind: 'spawnKin', village: 0, count: 60, wander: true });
    for (let t = 0; t < 300; t++) {
      if (t === 50) for (const w of [a, b]) w.issue({ kind: 'moveUnits', ids: [1, 2, 3, 4, 5], target: w.units.villagePos(0) });
      if (t === 80) for (const w of [a, b]) w.issue({ kind: 'toggleCarry', ids: [3, 9] });
      a.step();
      b.step();
      expect(a.checksum()).toBe(b.checksum());
    }
    expect(a.units.list.length).toBe(60);
  });

  it('400 wandering Kin never overlap each other or obstacles over 60 s', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 400, wander: true });
    let worstPair = Infinity, worstObstacle = 0;
    const t0 = performance.now();
    for (let t = 0; t < 600; t++) {
      w.step();
      if (t % 10 === 9) {
        const r = w.units.overlapReport();
        worstPair = Math.min(worstPair, r.minPair);
        worstObstacle = Math.max(worstObstacle, r.worstObstacle);
      }
    }
    const msPerTick = (performance.now() - t0) / 600;
    const moving = w.units.list.filter((u) => u.action !== IDLE).length;
    console.log(`400 Kin: ${w.units.list.length} spawned, closest pair ${cm(worstPair).toFixed(1)} cm apart (bodies 60 cm), deepest into an obstacle ${cm(worstObstacle).toFixed(1)} cm, ${moving} moving at the end, ${msPerTick.toFixed(2)} ms per tick`);
    expect(w.units.list.length).toBe(400);
    // Two bodies of 30 cm radius: centres at least 58 cm apart (2 cm of slack for the last push of a tick).
    expect(cm(worstPair)).toBeGreaterThanOrEqual(58);
    expect(cm(worstObstacle)).toBeLessThanOrEqual(2);
    expect(moving).toBeGreaterThan(40);
  });

  it('a group sent to a point arrives as a loose cluster round it', () => {
    const w = new World(3);
    w.issue({ kind: 'spawnKin', village: 1, count: 20 });
    w.step();
    const ids = w.units.list.map((u) => u.id);
    // A point about 20 m from the village centre: the first wander-free spot of the group's own village.
    const centre = w.units.villagePos(1);
    const far = w.units.list.reduce((a, u) => (dist(u.p, centre) > dist(a.p, centre) ? u : a));
    const dir = [far.p[0] - centre[0], far.p[1] - centre[1], far.p[2] - centre[2]];
    const l = dist(dir, [0, 0, 0]);
    const target = [0, 1, 2].map((k) => centre[k] - Math.trunc((dir[k] * unitsFromCm(2000)) / l)) as [number, number, number];
    w.issue({ kind: 'moveUnits', ids, target });
    for (let t = 0; t < 300; t++) w.step();
    const us = w.units.list;
    const stillGoing = us.filter((u) => u.order !== ORDER_NONE).length;
    const spread = Math.max(...us.map((u) => cm(dist(u.p, target))));
    const report = w.units.overlapReport();
    console.log(`group of 20: ${stillGoing} still on the way after 30 s, all within ${spread.toFixed(0)} cm of the target, closest pair ${cm(report.minPair).toFixed(1)} cm`);
    expect(stillGoing).toBe(0);
    expect(spread).toBeLessThan(450);
    expect(cm(report.minPair)).toBeGreaterThanOrEqual(58);
  });

  it('jogs at 3.3 m/s on the flat when ordered (step 7b2: every order runs; step 10b: 3.3, from 2.5)', () => {
    expect(cm(UNIT_RULES.walk)).toBeCloseTo(33, 0);
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 1 });
    w.step();
    const u = w.units.list[0];
    const start = [...u.p];
    const target = [0, 1, 2].map((k) => u.p[k] + Math.trunc((u.h[k] * unitsFromCm(3000)) / 1024)) as [number, number, number];
    w.issue({ kind: 'moveUnits', ids: [u.id], target });
    for (let t = 0; t < 31; t++) {
      w.step();
      if (t > 5) expect(u.action).toBe(RUNNING);
    }
    const metres = cm(dist(u.p, start)) / 100;
    console.log(`one Kin walked ${metres.toFixed(2)} m in 3 s`);
    // 3 s at 3.3 m/s, less the start (about 0.5 s to full speed), the turn and any slope or obstacle.
    expect(metres).toBeGreaterThan(6.6);
    expect(metres).toBeLessThan(10);
  });
});
