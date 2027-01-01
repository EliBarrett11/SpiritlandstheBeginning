/** The leaf gale (Emberleaf's rare event): only where there is one, over the trees and under the clouds. */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { galeU, setLeafGale, SHEETS_M } from '../src/render/leafGale';
import { R } from '../src/render/terrainMath';
import { galeAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 0.4, snow: 0, storm: 0, rare: 1, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 1, hail: 0, squall: 0, ...o });

describe('the leaf gale', () => {
  it('is over its own land only', () => {
    expect(galeAt([front()], [0, 1, 0])).toBe(1);
    expect(galeAt([front({ gale: 0, hail: 0, squall: 0 })], [0, 1, 0])).toBe(0);
    expect(galeAt([front()], [0, -1, 0])).toBe(0);
  });

  it('runs with the wind, only on the side of the planet looked at, and not on the simplest graphics', () => {
    const cam = new Vector3(0, 260, 0), focus = new Vector3(0, R + 3, 0);
    setLeafGale([front()], 10, cam, focus, 60, true);
    const at = galeU.what.value.clone();
    expect(at.x).toBe(1);
    setLeafGale([front()], 11, cam, focus, 60, true);
    expect(galeU.what.value.z - at.z).toBeGreaterThan(5);
    for (const [f, on] of [[[], true], [[front({ gale: 0, hail: 0, squall: 0 })], true], [[front({ dir: [0, -1, 0] })], true], [[front()], false]] as const) {
      setLeafGale(f, 0, cam, focus, 60, on);
      expect(galeU.what.value.x).toBe(0);
    }
    expect(Math.min(...SHEETS_M)).toBeGreaterThan(11);
    expect(Math.max(...SHEETS_M)).toBeLessThan(40);
  });
});
