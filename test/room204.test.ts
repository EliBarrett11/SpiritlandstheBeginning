import { describe, expect, it } from 'vitest';
import { EASE, FOOD, START } from '../src/sim/economy';
import { World } from '../src/sim/world';
import { landmarkSpots } from '../src/sim/ease';
import { unitsFromCm } from '../src/sim/units';
import { PLANET_PRESETS } from '../src/sim/planetSettings';

/* eslint-disable @typescript-eslint/no-explicit-any */
const begin = (seed: number, food = 1, settings = PLANET_PRESETS[0].settings): World => {
  const w = new World(seed, settings);
  for (const village of [0, 1]) w.issue({ kind: 'setupVillage', village, huts: 4, kin: 16, wood: 5 } as any);
  w.issue({ kind: 'startMatch', villages: [0, 1], food } as any);
  w.step();
  return w;
};
/** How many Huts fit within 33 m of a place. */
const homes = (w: World, c: readonly number[]): number => {
  const g = w.units.graph, r = unitsFromCm(3300), N1 = Math.round(Math.sqrt(g.idOf[0].length));
  let n = 0;
  for (let p = 0; p < g.count; p++) {
    if (g.d2(p, c) > r * r) continue;
    const i = g.idx[p] % N1, j = Math.trunc(g.idx[p] / N1);
    if (i < N1 - 1 && j < N1 - 1 && typeof w.buildings.placeSite(g.face[p], i, j, 0, 0) !== 'string') n++;
  }
  return n;
};
const mid = (x: number[]): number => [...x].sort((a, b) => a - b)[x.length >> 1];

describe('step 204: open ground near food', () => {
  it('leaves room for an outpost beside the food, own and shared', () => {
    const own: number[] = [], rest: number[] = [];
    for (const seed of [1, 4, 7, 9]) {
      const w = begin(seed), F = w.units.food;
      for (const o of F.groves) (o.owner >= 0 ? own : rest).push(homes(w, o.p));
    }
    expect(Math.min(...own)).toBeGreaterThanOrEqual(8);
    expect(mid(own)).toBeGreaterThanOrEqual(12);
    expect(mid(rest)).toBeGreaterThanOrEqual(8);
  }, 60_000);

  it('eases only the ground round food: water, landmarks, homes and the land further off stay as they were', () => {
    for (const settings of [PLANET_PRESETS[0].settings, PLANET_PRESETS[1].settings]) {
      const a = begin(3, 0, settings), b = begin(3, 1, settings), g = a.units.graph;
      const far = unitsFromCm(EASE.outerCm + 100), cell = Math.sqrt(g.d2(0, [g.pos[3], g.pos[4], g.pos[5]]));
      const marks = landmarkSpots(a.terrain).map((s) => ({ r: s.r * cell, p: g.idOf[s.face][s.j * Math.round(Math.sqrt(g.idOf[0].length)) + s.i] }));
      expect(b.units.easedSpots.length).toBe(b.units.food.groves.length + b.units.food.groves.filter((o) => o.kind === 2).length + b.units.springs.list.length); // (A fishing one's shore is shaped too, behind it; step 280: and the springs' ground.)
      const shore = b.units.food.groves.filter((o) => o.kind === 2).map((o) => o.p);
      const near = (d: number): boolean => d <= unitsFromCm(START.outerCm + 100) ** 2;
      let moved = 0;
      for (let p = 0; p < g.count; p++) {
        const was = (a.units as any).heightAt(p), now = (b.units as any).heightAt(p);
        if (was === now) continue;
        moved++;
        if (shore.some((c) => g.d2(p, c) <= unitsFromCm(6000) ** 2)) continue; // (Step 270: the whole sandy bay.)
        expect(was).toBeGreaterThanOrEqual(FOOD.minHeightCm);
        expect(now).toBeGreaterThanOrEqual(FOOD.minHeightCm);
        // (Step 247: or round a start.)
        expect(b.units.easedSpots.some((c) => g.d2(p, c) <= far * far) || [0, 1].some((v) => near(g.d2(p, a.units.villagePos(v))))).toBe(true);
        for (const v of [0, 1]) if (!near(g.d2(p, a.units.villagePos(v))) && b.units.easedSpots.some((c) => g.d2(p, c) <= far * far)) expect(g.d2(p, a.units.villagePos(v))).toBeGreaterThanOrEqual(unitsFromCm(EASE.homeCm) ** 2);
        for (const m of marks) expect(g.d2(p, [g.pos[m.p * 3], g.pos[m.p * 3 + 1], g.pos[m.p * 3 + 2]])).toBeGreaterThan(m.r * m.r);
      }
      expect(moved).toBeGreaterThan(100);
      expect(a.units.clearedStones).toHaveLength(0);
    }
  }, 60_000);

  it('takes only loose boulders away, and one can walk and build where they lay', () => {
    const w = begin(2), g = w.units.graph, B = w.boulders, N1 = Math.round(Math.sqrt(g.idOf[0].length));
    expect(w.units.clearedStones.length).toBeGreaterThan(10);
    for (const k of w.units.clearedStones) {
      expect(B.kind[k]).toBeLessThanOrEqual(4);
      expect(B.liftCm[k]).toBe(0);
    }
    const blocked = (w.units as any).paths.blocked as Uint8Array;
    const free = w.units.clearedStones.filter((k) => !blocked[g.idOf[B.face[k]][B.j[k] * N1 + B.i[k]]]).length;
    expect(free / w.units.clearedStones.length).toBeGreaterThan(0.8);
  }, 60_000);

  it('is the same for everyone who plays the map', () => {
    expect(begin(5).checksum()).toBe(begin(5).checksum());
  }, 60_000);
});
