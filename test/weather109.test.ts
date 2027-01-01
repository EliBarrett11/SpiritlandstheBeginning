/**
 * Step 109 (weather step 3): each terrain gets its own weather from a front (rain, snow, blowing sand), snow settles
 * slowly and melts over about three minutes, high peaks get snow, and small animals hide until it has passed.
 */
import { describe, expect, it } from 'vitest';
import { snowAt, wetAt, type FrontNow } from '../src/render/weatherLook';
import { PEAK_M, shareOf, type Weights } from '../src/render/weatherKinds';
import { DEVIL_M } from '../src/render/airFx';
import { FLY, SHELTERS, WildlifeBrain, isBird, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';

const w = (o: Partial<Weights>): Weights => ({ desert: 0, jungle: 0, savanna: 0, tundra: 0, plain: 0, ...o });
const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 1, gaps: 0, cloud: 1, snow: 1, storm: 0, rare: 0, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });
const at = (x: number): number[] => [Math.sin(x / R), Math.cos(x / R), 0];

describe('weather by terrain (step 109)', () => {
  it('rain on woods and jungle, snow on tundra, sand over desert, neither on savanna', () => {
    expect(shareOf(w({ plain: 1 }), 5)).toMatchObject({ rain: 1, snow: 0, sand: 0 });
    expect(shareOf(w({ jungle: 1 }), 5)).toMatchObject({ rain: 1, snow: 0, sand: 0, jungle: 1 });
    expect(shareOf(w({ tundra: 1 }), 5)).toMatchObject({ rain: 0, snow: 1, sand: 0 });
    expect(shareOf(w({ desert: 1 }), 5)).toMatchObject({ rain: 0, snow: 0, sand: 1 });
    expect(shareOf(w({ savanna: 1 }), 5)).toMatchObject({ rain: 0, snow: 0, sand: 0, savanna: 1 });
  });

  it('it rains at sea, but snows on the sea off Frostmoor', () => {
    expect(shareOf(w({ desert: 1 }), -5)).toMatchObject({ rain: 1, sand: 0 });
    expect(shareOf(w({ tundra: 1 }), -5)).toMatchObject({ rain: 0, snow: 1 });
  });

  it('high peaks get snow instead of rain, and it blends in between', () => {
    expect(shareOf(w({ plain: 1 }), PEAK_M[1] + 1)).toMatchObject({ rain: 0, snow: 1 });
    const half = shareOf(w({ plain: 1 }), (PEAK_M[0] + PEAK_M[1]) / 2);
    expect(half.rain + half.snow).toBeCloseTo(1, 5);
    const border = shareOf(w({ tundra: 0.5, plain: 0.5 }), 5);
    expect(border).toMatchObject({ rain: 0.5, snow: 0.5 });
  });

  it('snow settles more slowly than rain wets, and lies longer', () => {
    const f = [front()];
    expect(snowAt(f, at(40))).toBeLessThan(wetAt(f, at(40)));
    expect(snowAt(f, at(0))).toBeCloseTo(1, 2);
    expect(snowAt(f, at(-130))).toBeGreaterThan(wetAt(f, at(-130)) + 0.15);
    expect(snowAt(f, at(-270))).toBeLessThan(0.05);
  });

  it('a dust devil stays under 4 m (a Whirlwind is 26 m)', () => {
    expect(DEVIL_M).toBeLessThan(4);
  });
});

describe('wildlife in a front (step 109)', () => {
  const seeded = (n: number): (() => number) => { let a = n; return () => ((a = (a * 16807) % 2147483647) / 2147483647); };
  const env: WildEnv = { ground: () => 5, open: () => true, kind: () => 0 };
  const fr: WildFrame = { focus: [0, 1, 0], radiusM: 60, altitude: 25, people: new Float32Array(0), peopleN: 0, night: false };
  const small = (b: WildlifeBrain): number => b.animals.filter((a) => SHELTERS.has(a.sp)).length;
  it('small animals hide while it lasts and come back after; the birds that fly come down', () => {
    const b = new WildlifeBrain(env, R, seeded(4));
    for (let k = 0; k < 60; k++) b.update(0.1, fr);
    expect(small(b)).toBeGreaterThan(0);
    b.storm = () => 1;
    b.scareAt([0, 1, 0], 80);
    for (let k = 0; k < 300; k++) b.update(0.1, fr);
    expect(small(b)).toBe(0);
    expect(b.animals.filter((a) => isBird(a.sp) && a.state === FLY).length).toBe(0);
    expect(b.animals.length).toBeGreaterThan(0); // the deer stay
    b.storm = () => 0;
    for (let k = 0; k < 200; k++) b.update(0.1, fr);
    expect(small(b)).toBeGreaterThan(0);
  });
});
