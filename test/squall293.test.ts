/** The sea squall (Saltshore's and the open sea's rare event): only where there is one, darker than a monsoon, on a higher sea. */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { curtainU, setCurtain } from '../src/render/rainCurtain';
import { squallAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 1, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 1, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 1, ...o });
const cam = new Vector3(0, 260, 0), focus = new Vector3(0, 203, 0);

describe('the sea squall', () => {
  it('is over its own front only', () => {
    expect(squallAt([front()], [0, 1, 0])).toBe(1);
    expect(squallAt([front({ squall: 0 })], [0, 1, 0])).toBe(0);
    expect(squallAt([front()], [0, -1, 0])).toBe(0);
  });

  it('hangs its curtains, darker than the monsoon\'s, on this side of the planet only', () => {
    setCurtain([front()], 0, cam, focus, 60, 26);
    expect([curtainU.what.value.x, curtainU.dark.value]).toEqual([1, 1]);
    setCurtain([front({ squall: 0, pour: 1 })], 0, cam, focus, 60, 26);
    expect([curtainU.what.value.x, curtainU.dark.value]).toEqual([1, 0]);
    setCurtain([front({ dir: [0, -1, 0] })], 0, cam, focus, 60, 26);
    expect(curtainU.what.value.x).toBe(0);
  });
});
