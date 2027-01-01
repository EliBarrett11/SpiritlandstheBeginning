/** The ash storm (the Ashlands' rare event): the badge, the cloud and the red lightning go with a rare front over ash only. */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { RED_FLASH, setSoot, uSoot } from '../src/render/weather';
import { fallAt, sootAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 1, sand: 0, north: 0, soot: 1, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });

describe('the ash storm', () => {
  it('is over the land its ash falls on, and nowhere else', () => {
    expect(sootAt([front()], [0, 1, 0])).toBe(1);
    expect(sootAt([front({ soot: 0 })], [0, 1, 0])).toBe(0);
    for (let a = 0; a < 0.5; a += 0.02) {
      const d = [Math.sin(a), Math.cos(a), 0];
      expect(sootAt([front()], d)).toBeCloseTo(fallAt([front()], d));
    }
  });

  it('darkens only for a front on the side of the planet looked at', () => {
    const cam = new Vector3(0, 260, 0);
    setSoot([front()], cam);
    expect(uSoot.value).toBe(1);
    setSoot([front({ dir: [0, -1, 0] })], cam);
    expect(uSoot.value).toBe(0);
    setSoot([front({ soot: 0 })], new Vector3(0, 260, 0));
    expect(uSoot.value).toBe(0);
  });

  it('flashes red', () => expect(RED_FLASH[0]).toBeGreaterThan(5 * RED_FLASH[1]));
});
