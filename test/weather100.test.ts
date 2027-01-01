/**
 * Step 100 (weather step 1): the weather's fronts: seeded, fair to every village, never more than six, moving with the
 * wind, and no part of the rules (a match with weather plays out exactly as one without).
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { cubePos, spherifyInt } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { Weather, WEATHER, WEATHER_CALM, WEATHER_OFF, WEATHER_WILD, type Front } from '../src/sim/weather';
import { generateTerrain } from '../src/sim/terrain';
import { coverAt, depthIn, frontAt, skyState } from '../src/render/weatherLook';

const HOUR = 36000;
const sites = new Map<number, { village: number; site: { face: number; i: number; j: number } }[]>();
const villages = (seed: number, n: number) => {
  if (!sites.has(seed)) sites.set(seed, generateTerrain(seed).villages.map((site, village) => ({ village, site })));
  return sites.get(seed)!.slice(0, n);
};
const angle = (a: readonly number[], b: readonly number[]): number => {
  const l = Math.hypot(...a) * Math.hypot(...b);
  return Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / l)));
};
/** Every front of a match of `ticks`, and the most alive at once. */
function run(seed: number, n: number, level: number, ticks = 2 * HOUR): { all: Front[]; most: number; w: Weather } {
  const w = new Weather(seed);
  w.start(level, villages(seed, n), 5);
  const all = new Map<number, Front>();
  let most = 0;
  for (let t = 5; t < ticks; t++) {
    w.step(t);
    most = Math.max(most, w.fronts.length);
    for (const f of w.fronts) all.set(f.id, f);
  }
  return { all: [...all.values()], most, w };
}

describe('weather fronts (step 100)', () => {
  for (const seed of [1, 2, 7])
    for (const n of [2, 3, 4])
      for (const level of [WEATHER_CALM, WEATHER_WILD]) {
        it(`seed ${seed}, ${n} tribes, level ${level}: the same share for every village, never more than six`, () => {
          const { all, most, w } = run(seed, n, level);
          expect(most).toBeLessThanOrEqual(WEATHER.most);
          const by = villages(seed, n).map((v) => all.filter((f) => f.village === v.village));
          const counts = by.map((x) => x.length);
          expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
          expect(Math.min(...counts)).toBeGreaterThanOrEqual(level === WEATHER_WILD ? 24 : 12);
          const rounds = Math.min(...counts);
          for (let r = 0; r < rounds; r++) {
            // One size and strength for everyone in a round, and the same wait between rounds.
            expect(new Set(by.map((x) => `${x[r].radiusM}/${x[r].strength}`)).size).toBe(1);
            if (r) for (const x of by) expect(x[r].startTick - x[r - 1].startTick).toBe(Math.floor(WEATHER.roundTicks[level] / (n + wanderers(n, level))) * (n + wanderers(n, level)));
          }
          // Its own front passes straight overhead at mid-life; wanderers stay off every village.
          for (const v of villages(seed, n)) {
            const home = spherifyInt(cubePos(v.site.face, v.site.i, v.site.j));
            for (const f of all) {
              if (f.village === v.village) expect(angle(frontAt(f, f.startTick + WEATHER.lifeTicks / 2).dir, home) * PLANET_RADIUS_M).toBeLessThan(0.5);
              else if (f.village < 0) expect(Math.min(...f.way.map((p) => angle(p, home))) * PLANET_RADIUS_M).toBeGreaterThan(f.radiusM + WEATHER.clearM - 2);
            }
            // The wind blows across every village, never straight up or down at it.
            expect(Math.abs(Math.cos(angle(w.axis, home)))).toBeLessThan(0.75);
          }
        });
      }

  it('a front takes 2 to 3 minutes over its village, moving with the wind at 1 m a second', () => {
    const { all, w } = run(1, 2, WEATHER_CALM);
    for (const f of all.filter((x) => x.village >= 0)) {
      const home = f.way[(WEATHER.points - 1) / 2];
      let over = 0;
      for (let t = 0; t < WEATHER.lifeTicks; t++) if (depthIn(frontAt(f, f.startTick + t), home) > 0) over++;
      expect(over / 600).toBeGreaterThan(1.9);
      expect(over / 600).toBeLessThan(3.1);
      const a = frontAt(f, f.startTick + 1000).dir, b = frontAt(f, f.startTick + 1100).dir;
      expect(angle(a, b) * PLANET_RADIUS_M).toBeCloseTo(10, 0);
      expect(angle(b, w.axis)).toBeLessThan(angle(a, w.axis)); // towards where the wind blows
    }
  });

  it('the same seed gives the same weather, another seed other weather', () => {
    const key = (x: Front[]) => JSON.stringify(x);
    expect(key(run(3, 2, WEATHER_CALM).all)).toBe(key(run(3, 2, WEATHER_CALM).all));
    expect(key(run(3, 2, WEATHER_CALM).all)).not.toBe(key(run(4, 2, WEATHER_CALM).all));
  });

  it('Off has no fronts and changes nothing; weather leaves the rest of the match alone', () => {
    const play = (weather?: number): World => {
      const w = new World(3);
      for (const v of [0, 1]) { w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 8, wood: 5 }); w.issue({ kind: 'spawnCaller', village: v }); }
      w.step();
      w.issue({ kind: 'startMatch', villages: [0, 1], weather });
      for (let t = 0; t < 600; t++) w.step();
      return w;
    };
    const none = play(), off = play(WEATHER_OFF), wild = play(WEATHER_WILD);
    expect(off.checksum()).toBe(none.checksum());
    expect(off.weather.fronts.length).toBe(0);
    expect(wild.weather.fronts.length).toBeGreaterThan(0);
    expect(wild.checksum()).not.toBe(none.checksum()); // the weather is part of what players must agree on
    expect(wild.rng.getState()).toBe(none.rng.getState());
    expect(wild.units.list.map((u) => u.p)).toEqual(none.units.list.map((u) => u.p));
  }, 60000);

  it('cover and the word for it', () => {
    const f = { dir: [0, 0, 1] as [number, number, number], radiusM: 80, strength: 1, way: [1, 0, 0] as [number, number, number], wet: 1, rain: 1, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 0, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0 };
    const at = (m: number) => coverAt([f], [Math.sin(m / PLANET_RADIUS_M), 0, Math.cos(m / PLANET_RADIUS_M)]);
    expect(at(0)).toBe(1);
    expect(at(70)).toBeGreaterThan(0);
    expect(at(70)).toBeLessThan(at(50));
    expect(at(81)).toBe(0);
    expect(coverAt([], [0, 0, 1])).toBe(0);
    expect([skyState(0, 0), skyState(0, 0.3), skyState(0.9, 0.5), skyState(0.3, 0.1)]).toEqual(['clear', 'gathering', 'overcast', 'clearing']);
  });
});

function wanderers(n: number, level: number): number {
  return Math.max(0, Math.min(n, Math.floor((WEATHER.most * WEATHER.roundTicks[level]) / WEATHER.lifeTicks) - n));
}
