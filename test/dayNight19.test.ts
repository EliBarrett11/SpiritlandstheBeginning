import { describe, expect, it } from 'vitest';
import { World } from '../src/sim';
import { cubeToDir } from '../src/render/terrainMath';
import { MATCH_DAY_TICKS, dayPart, frameMoon, frameSun, localHour, matchHour, matchSkyFrame } from '../src/render/timeOfDay';

const worlds = new Map<number, World>();
const worldOf = (seed: number): World => worlds.get(seed) ?? worlds.set(seed, new World(seed)).get(seed)!;
const villagesOf = (seed: number): number[][] =>
  worldOf(seed).terrain.villages.map((v) => { const d = [0, 0, 0]; cubeToDir(v.face, v.i, v.j, d); const l = Math.hypot(d[0], d[1], d[2]); return d.map((x) => x / l); });
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('step 19: the running day', () => {
  it('a day lasts 10 minutes at 1x (6000 ticks) and starts in the morning', () => {
    expect(MATCH_DAY_TICKS).toBe(6000);
    expect(matchHour(0)).toBeCloseTo(8);
    expect(matchHour(MATCH_DAY_TICKS)).toBeCloseTo(8);
    expect(matchHour(MATCH_DAY_TICKS / 2)).toBeCloseTo(20);
  });

  it('every village gets a real day and night (none near a pole) on several maps', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const vs = villagesOf(seed);
      const F = matchSkyFrame(vs, worldOf(seed).night.axis);
      for (const v of vs) {
        // Latitude under 50 degrees: the sun climbs well above and sinks well below every village.
        expect(Math.abs(dot(F.pole, v))).toBeLessThan(Math.sin((50 * Math.PI) / 180));
        let hi = -1, lo = 1;
        for (let h = 0; h < 24; h += 0.25) {
          const s = dot(frameSun(F, h), v);
          hi = Math.max(hi, s);
          lo = Math.min(lo, s);
        }
        expect(hi).toBeGreaterThan(0.6);
        expect(lo).toBeLessThan(-0.6);
      }
    }
  });

  it("the local hour at home is home's hour; places to the east are later; parts of the day follow the sun", () => {
    const vs = villagesOf(1);
    const F = matchSkyFrame(vs, worldOf(1).night.axis);
    for (const h of [0.5, 6, 9.25, 12, 15, 21.75]) expect(localHour(F, frameSun(F, h), vs[0])).toBeCloseTo(h, 5);
    const sun = frameSun(F, 12);
    const eastward = [vs[0][0] + 0.3 * F.east[0], vs[0][1] + 0.3 * F.east[1], vs[0][2] + 0.3 * F.east[2]];
    expect(localHour(F, sun, eastward)).toBeGreaterThan(12);
    expect(dayPart(frameSun(F, 12), vs[0], 12)).toBe('day');
    expect(dayPart(frameSun(F, 0), vs[0], 0)).toBe('night');
    // The moon is across the sky from the sun.
    expect(dot(frameMoon(F, 12), frameSun(F, 12))).toBeLessThan(-0.8);
  });
});
