/** Step 156: thunderstorms: one front in three, the same share for every village; gentle lightning, never where people play. */
import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { Weather, WEATHER, WEATHER_CALM, WEATHER_WILD, type Front } from '../src/sim/weather';
import { boltMayHit, FLASH_S, flashAt, GAP_S } from '../src/render/stormFx';
import { frontAt, stormAt } from '../src/render/weatherLook';

const TWO_HOURS = 72000;
function run(seed: number, n: number, level: number): Front[] {
  const w = new Weather(seed);
  w.start(level, generateTerrain(seed).villages.slice(0, n).map((site, village) => ({ village, site })), 5);
  const all = new Map<number, Front>();
  for (let t = 5; t < TWO_HOURS; t++) {
    w.step(t);
    for (const f of w.fronts) all.set(f.id, f);
  }
  return [...all.values()];
}

describe('thunderstorms (step 156)', () => {
  for (const [seed, n, level] of [[1, 2, WEATHER_CALM], [2, 3, WEATHER_CALM], [7, 4, WEATHER_CALM], [1, 2, WEATHER_WILD], [2, 3, WEATHER_WILD], [7, 4, WEATHER_WILD]] as const)
    it(`seed ${seed}, ${n} tribes, level ${level}: every village gets one storm in every three fronts`, () => {
      const all = run(seed, n, level);
      for (let v = 0; v < n; v++) {
        const mine = all.filter((f) => f.village === v);
        for (let k = 0; k + WEATHER.stormEvery <= mine.length; k++) expect(mine.slice(k, k + WEATHER.stormEvery).filter((f) => f.storm).length).toBe(1);
      }
    }, 60000);

  it('a storm grows to full strength whatever its round, and is felt inside its rain only', () => {
    const f = run(1, 2, WEATHER_CALM).find((x) => x.storm)!;
    const mid = frontAt(f, f.startTick + WEATHER.lifeTicks / 2);
    expect(mid.storm).toBe(1);
    expect(mid.strength).toBe(1);
    expect(frontAt(f, f.startTick).storm).toBe(0);
    expect(frontAt({ ...f, storm: false }, f.startTick + WEATHER.lifeTicks / 2).storm).toBe(0);
    expect(stormAt([mid], mid.dir)).toBe(1);
    expect(stormAt([mid], mid.dir.map((x) => -x))).toBe(0);
  });

  it('flashes are gentle and bolts keep to the open sea and the high peaks', () => {
    expect(GAP_S[0]).toBeGreaterThanOrEqual(2);
    expect(flashAt(-1)).toBe(0);
    expect(flashAt(FLASH_S)).toBe(0);
    // No more than two strokes a flash.
    let ups = 0, rising = false;
    for (let t = 0; t < FLASH_S; t += 0.005) {
      const up = flashAt(t + 0.005) > flashAt(t) + 1e-6;
      if (up && !rising) ups++;
      rising = up;
    }
    expect(ups).toBeLessThanOrEqual(2);
    expect([-7, 0.5, 12, 35].map(boltMayHit)).toEqual([true, false, false, true]);
  });
});
