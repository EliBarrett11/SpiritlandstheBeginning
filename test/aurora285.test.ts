/** Step 285: the northern lights: only a rare front over Frostmoor, only by night, high above the land and out of the way. */
import { describe, expect, it } from 'vitest';
import { auroraU, HEM_M, HIGH_M, northOf, setAurora } from '../src/render/aurora';
import { shareOf } from '../src/render/weatherKinds';
import type { FrontNow } from '../src/render/weatherLook';
import { Vector3 } from 'three/webgpu';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 1, snow: 1, storm: 0, rare: 1, sand: 0, north: 1, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });
const night = { x: 0, y: -1, z: 0 }, noon = { x: 0, y: 1, z: 0 };

describe('the northern lights (step 285)', () => {
  it('are a rare front over Frostmoor by night, and nothing else', () => {
    expect(northOf(front(), 1, night)).toBe(1);
    expect(northOf(front(), 1, noon)).toBe(0);
    expect(northOf(front(), 1, { x: 1, y: 0, z: 0 })).toBe(0); // the sun on the horizon
    expect(northOf(front(), 0, night)).toBe(0);
    expect(northOf(front({ rare: 0 }), 1, night)).toBe(0);
    expect(northOf(front({ rare: 0.5 }), 1, night)).toBeCloseTo(0.5);
  });

  it('are not for the snowy peaks of other lands', () => {
    const peak = shareOf({ desert: 0, jungle: 0, savanna: 0, tundra: 0, plain: 1 }, 55), frost = shareOf({ desert: 0, jungle: 0, savanna: 0, tundra: 1, plain: 0 }, 5);
    expect(peak.snow).toBe(1);
    expect(peak.frost).toBe(0);
    expect(frost.frost).toBe(1);
  });

  it('are drawn only while there are some on the near side, and left out at 0 steps with their glow kept', () => {
    const cam = new Vector3(0, 260, 0), focus = new Vector3(0, 203, 0);
    setAurora([front()], 0, cam, focus, 60, 44);
    expect(auroraU.what.value.toArray()).toEqual([1, 75, 1]);
    setAurora([front()], 0, cam, focus, 60, 0);
    expect([auroraU.what.value.x, auroraU.what.value.z]).toEqual([1, 0]);
    for (const f of [[], [front({ north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0 })], [front({ dir: [0, -1, 0] })]]) {
      setAurora(f, 0, cam, focus, 60, 44);
      expect([auroraU.what.value.x, auroraU.what.value.z]).toEqual([0, 0]);
    }
  });

  it('hang above the villages and the balloons', () => {
    expect(HEM_M).toBeGreaterThan(24 + 10);
    expect(HIGH_M).toBeGreaterThan(HEM_M + 30);
  });
});
