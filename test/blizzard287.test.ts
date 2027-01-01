/** The blizzard (Frostmoor's rare event by day): its cloud wheels only while there is one on this side of the planet. */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { setWheel, wheelU } from '../src/render/clouds';
import { fallAt, whiteAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 1, snow: 1, storm: 0, rare: 1, sand: 0, north: 0, soot: 0, white: 1, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });

describe('the blizzard', () => {
  it('is over the land its snow falls on, and nowhere else', () => {
    expect(whiteAt([front()], [0, 1, 0])).toBe(1);
    expect(whiteAt([front({ white: 0 })], [0, 1, 0])).toBe(0);
    for (let a = 0; a < 0.5; a += 0.02) {
      const d = [Math.sin(a), Math.cos(a), 0];
      expect(whiteAt([front()], d)).toBeCloseTo(fallAt([front()], d));
    }
  });

  it('wheels only for a front on the side of the planet looked at', () => {
    const cam = new Vector3(0, 260, 0);
    setWheel([front()], cam, 5);
    expect(wheelU.what.value.toArray()).toEqual([1, 75]);
    for (const f of [[], [front({ white: 0 })], [front({ dir: [0, -1, 0] })]]) {
      setWheel(f, cam, 5);
      expect(wheelU.what.value.x).toBe(0);
    }
  });
});
