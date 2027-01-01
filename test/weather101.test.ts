/**
 * Step 101 (weather step 2): rain falls inside a front, the land gets wet as it comes over and dries behind it in about
 * two minutes, and the clouds clear away as the camera comes down.
 */
import { describe, expect, it } from 'vitest';
import { WEATHER, type Front } from '../src/sim/weather';
import { cloudFade, billows } from '../src/render/clouds';
import { MAX_ALTITUDE } from '../src/render/cameraRig';
import { frontAt, rainAt, wetAt, type FrontNow } from '../src/render/weatherLook';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

const R = PLANET_RADIUS_M;
/** A front at the top of the world travelling along +x. */
const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 1, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 0, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });
/** The direction x metres along its way and y across. */
const at = (x: number, y = 0): number[] => [Math.sin(x / R), Math.cos(x / R) * Math.cos(y / R), Math.sin(y / R)];

describe('rain and wet ground (step 101)', () => {
  it('rains in the middle of a front and not at its rim or outside', () => {
    expect(rainAt([front()], at(0))).toBe(1);
    expect(rainAt([front()], at(72))).toBe(0);
    expect(rainAt([front({ strength: 0.2 })], at(0))).toBe(0);
    expect(rainAt([front({ rain: 0 })], at(0))).toBe(0);
  });

  it('wet under the rain, drying behind over about two minutes, dry ahead and to the sides', () => {
    const f = [front()];
    expect(wetAt(f, at(0))).toBeCloseTo(1, 2);
    expect(wetAt(f, at(65))).toBe(0);
    const behind = [70, 100, 130, 160].map((m) => wetAt(f, at(-m)));
    for (let k = 1; k < behind.length; k++) expect(behind[k]).toBeLessThan(behind[k - 1]);
    expect(behind[0]).toBeGreaterThan(0.8);
    expect(behind[1]).toBeGreaterThan(0.3);
    expect(wetAt(f, at(-205))).toBeLessThan(0.05);
    expect(wetAt(f, at(0, 65))).toBe(0);
    expect(wetAt(f, [0, -1, 0])).toBe(0); // the far side of the planet
  });

  it('nothing jumps as a front lives and dies', () => {
    const way = Array.from({ length: WEATHER.points }, (_, k) => { const a = (k * 22.5) / R; return [Math.sin(a) * 1e6, Math.cos(a) * 1e6, 0] as [number, number, number]; });
    const f: Front = { id: 0, village: -1, startTick: 0, radiusM: 80, strength: 100, storm: false, rare: false, way };
    const mid = [Math.sin(180 / R), Math.cos(180 / R), 0];
    let last = 0, most = 0;
    for (let t = 0; t <= WEATHER.lifeTicks; t += 5) {
      const w = wetAt([frontAt(f, t)], mid);
      expect(Math.abs(w - last)).toBeLessThan(0.1);
      most = Math.max(most, w);
      last = w;
    }
    expect(most).toBeGreaterThan(0.95);
    expect(last).toBeLessThan(0.02);
  });

  it('clouds are whole from the planet view and gone near the ground', () => {
    expect(cloudFade(MAX_ALTITUDE)).toBe(1);
    expect(cloudFade(120)).toBe(0);
    expect(cloudFade(200)).toBeGreaterThan(0);
  });

  it('the billows fill their range', () => {
    const b = billows(16);
    expect(Math.max(...b)).toBeGreaterThan(200);
    expect(Math.min(...b)).toBeLessThan(80);
  });
});
