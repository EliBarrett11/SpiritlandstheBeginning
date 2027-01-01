/** Step 281: rare weather events: the same share for every village, never in a thunderstorm; the wall of sand keeps the fight in view. */
import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { Weather, WEATHER, WEATHER_CALM, WEATHER_WILD, type Front } from '../src/sim/weather';
import { clearWidth, WALL_M, wallOf } from '../src/render/sandWall';
import { frontAt, wallAt, type FrontNow } from '../src/render/weatherLook';

const FOUR_HOURS = 144000;
function run(seed: number, n: number, level: number): Front[] {
  const w = new Weather(seed);
  w.start(level, generateTerrain(seed).villages.slice(0, n).map((site, village) => ({ village, site })), 5);
  const all = new Map<number, Front>();
  for (let t = 5; t < FOUR_HOURS; t += 5) {
    w.step(t);
    for (const f of w.fronts) all.set(f.id, f);
  }
  return [...all.values()];
}

describe('rare weather events (step 281)', () => {
  for (const [seed, n, level] of [[1, 2, WEATHER_CALM], [2, 3, WEATHER_CALM], [7, 4, WEATHER_CALM], [1, 2, WEATHER_WILD], [2, 3, WEATHER_WILD], [7, 4, WEATHER_WILD]] as const)
    it(`seed ${seed}, ${n} tribes, level ${level}: the same share for every village, never a thunderstorm`, () => {
      const all = run(seed, n, level), every = WEATHER.stormEvery * WEATHER.rareRounds[level];
      expect(all.filter((f) => f.rare && f.storm)).toEqual([]);
      for (let v = 0; v < n; v++) {
        const mine = all.filter((f) => f.village === v);
        const blocks = Math.floor(mine.length / every);
        expect(blocks).toBeGreaterThan(2);
        for (let b = 0; b < blocks; b++) expect(mine.slice(b * every, (b + 1) * every).filter((f) => f.rare).length).toBe(1);
      }
      if (level === WEATHER_CALM) {
        // A wanderer never brings a second one.
        const rare = all.filter((f) => f.rare);
        for (const f of rare.filter((x) => x.village < 0)) expect(rare.some((g) => g.id < f.id && f.startTick < g.startTick + WEATHER.lifeTicks)).toBe(false);
      }
    }, 60000);

  const now = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 1, sand: 1, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });

  it('stands only over sand, on the near side, and grows and fades with its front', () => {
    const cam = { x: 0, y: 260, z: 0 };
    expect(wallOf([now()], cam)).not.toBeNull();
    expect(wallOf([now({ sand: 0 })], cam)).toBeNull();
    expect(wallOf([now({ rare: 0 })], cam)).toBeNull();
    expect(wallOf([now({ dir: [0, -1, 0] })], cam)).toBeNull();
    expect(wallAt([now()], [0, 1, 0])).toBe(1);
    expect(wallAt([now()], [0, -1, 0])).toBe(0);
    const f = run(1, 2, WEATHER_WILD).find((x) => x.rare)!;
    expect(frontAt(f, f.startTick).rare).toBe(0);
    expect(frontAt(f, f.startTick + WEATHER.lifeTicks / 2).rare).toBe(1);
  });

  it('keeps the land looked at clear at every playing height, and stays below the clouds', () => {
    for (const alt of [15, 30, 60, 100, 130]) expect(clearWidth(alt)).toBeGreaterThan(10 + alt * 0.2);
    expect(clearWidth(300)).toBe(0);
    expect(WALL_M).toBeLessThan(40);
  });
});
