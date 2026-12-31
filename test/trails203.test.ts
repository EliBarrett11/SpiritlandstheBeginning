/** Step 203: trade trails drawn as trampled earth: a narrow footpath along the way walked, deeper with use, gone when it fades. */
import { afterEach, describe, expect, it } from 'vitest';
import { TRADE } from '../src/sim/economy';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { buildingMask, setBuildingSites, SITE_STRIDE } from '../src/render/groundRules';
import { TRAIL_STEPS, TrailGround, trailDepth, trailLine } from '../src/render/trails';

const at = (x: number, y: number): [number, number, number] => {
  const l = Math.hypot(x, y, R);
  return [x / l, y / l, R / l];
};
/** 40 m along x, a point every metre with a sidestep now and then. */
const pts = Array.from({ length: 41 }, (_, k) => at(k, k % 7 === 3 ? 0.4 : 0));
const trail = (wear: number, village = 0) => ({ id: 1, village, a: 3, b: 9, pts, wet: [], wear });
const mean = (y: number): number => { let n = 0; for (let x = 4; x < 36; x += 0.5) n += buildingMask(...at(x, y)); return n / 64; };
afterEach(() => setBuildingSites(new Float32Array(0)));

describe('step 203: trails on the ground', () => {
  it('is an even line from end to end', () => {
    const l = trailLine(pts);
    expect(l[0]).toEqual(pts[0]);
    expect(l[l.length - 1]).toEqual(pts[40]);
    for (let k = 1; k < l.length; k++) expect(Math.hypot(...l[k].map((c, n) => c - l[k - 1][n])) * R).toBeLessThan(7);
  });

  it('is worn deeper with use, only where it runs, and is gone once it fades', () => {
    const T = new TrailGround(), all = () => true;
    expect(T.update([trail(TRADE.trailLoad)], all)).toBe(true);
    expect(T.update([trail(TRADE.trailLoad + 1)], all)).toBe(false);
    const sites = T.withSites(new Float32Array(SITE_STRIDE));
    expect(sites.length % SITE_STRIDE).toBe(0);
    setBuildingSites(sites);
    const fresh = mean(0);
    expect(fresh).toBeGreaterThan(0.1);
    expect(mean(4)).toBe(0);
    expect(T.update([trail(TRADE.trailMax)], all)).toBe(true);
    setBuildingSites(T.withSites(new Float32Array(0)));
    expect(mean(0)).toBeGreaterThan(fresh * 1.5);
    expect(mean(4)).toBe(0);
    expect(T.spots.length).toBeGreaterThan(0);
    expect(T.update([], all)).toBe(true);
    expect(T.withSites(new Float32Array(0)).length).toBe(0);
  });

  it('another tribe’s is drawn as last seen', () => {
    const T = new TrailGround();
    expect(T.update([trail(300, 1)], () => false)).toBe(false);
    expect(T.withSites(new Float32Array(0)).length).toBe(0);
    T.update([trail(300, 1)], () => true);
    const n = T.withSites(new Float32Array(0)).length;
    expect(n).toBeGreaterThan(0);
    T.update([], () => false);
    expect(T.withSites(new Float32Array(0)).length).toBe(n);
  });

  it('has a few depths', () => {
    expect(trailDepth(0)).toBe(0);
    expect(trailDepth(1)).toBe(1);
    expect(trailDepth(TRADE.trailMax)).toBe(TRAIL_STEPS);
  });
});
