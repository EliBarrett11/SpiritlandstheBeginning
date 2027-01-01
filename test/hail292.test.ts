/** The hailstorm (Stonecrown's rare event): only where there is one; its stones fall, bounce twice and lie still. */
import { describe, expect, it } from 'vitest';
import { CubeTexture, Vector3 } from 'three/webgpu';
import { FALL, HailView, ROUND_S, stoneHigh } from '../src/render/hailFx';
import { hailAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 1, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 1, squall: 0, ...o });

describe('the hailstorm', () => {
  it('is over its own land only', () => {
    expect(hailAt([front()], [0, 1, 0])).toBe(1);
    expect(hailAt([front({ hail: 0, squall: 0 })], [0, 1, 0])).toBe(0);
    expect(hailAt([front()], [0, -1, 0])).toBe(0);
  });

  it('falls, bounces twice, lower the second time, and lies still, never under the ground', () => {
    const tops: number[] = [];
    for (let t = 0.01; t < ROUND_S; t += 0.01) {
      const h = stoneHigh(t);
      expect(h).toBeGreaterThanOrEqual(0);
      if (t > FALL.s && h > stoneHigh(t - 0.01) && h >= stoneHigh(t + 0.01)) tops.push(h);
    }
    expect(tops).toHaveLength(2);
    expect(tops[0]).toBeGreaterThan(tops[1] * 2);
    expect(stoneHigh(ROUND_S - 0.1)).toBe(0);
  });

  it('is drawn only near the ground and while there is one', () => {
    const view = new HailView(() => 3, new CubeTexture()), at = new Vector3(0, 1, 0), wind = new Vector3(1, 0, 0);
    for (const [alt, hail, on] of [[30, 1, true], [30, 0, false], [200, 1, false]] as const) {
      view.update(at, alt, hail, wind, 1);
      expect(view.mesh.visible).toBe(on);
    }
  });
});
