/** Ghost fog (Mirefen's rare event): only where there is one, and its pale lights keep to the swamp, away from the place looked at. */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { FOG_M, ghostU, KEEP_M, LIGHTS, LOW_M, setGhostFog } from '../src/render/ghostFog';
import { R } from '../src/render/terrainMath';
import { ghostAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 0.1, snow: 0, storm: 0, rare: 1, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 1, gale: 0, hail: 0, squall: 0, ...o });
const cam = new Vector3(0, R + 60, 50), focus = new Vector3(0, R + 3, 0);
const set = (f: FrontNow[], t = 0, light = 0, steps = 24, high = 3, mire = 1): void => setGhostFog(f, t, cam, focus, 60, light, steps, () => high, () => mire);

describe('ghost fog', () => {
  it('is there only with its front, on this side of the planet, and not at 0 steps', () => {
    expect(ghostAt([front()], [0, 1, 0])).toBe(1);
    expect(ghostAt([front({ ghost: 0, gale: 0, hail: 0, squall: 0 })], [0, 1, 0])).toBe(0);
    set([front()]);
    expect(ghostU.what.value.toArray()).toEqual([1, 75]);
    for (const [f, steps] of [[[], 24], [[front({ ghost: 0, gale: 0, hail: 0, squall: 0 })], 24], [[front({ dir: [0, -1, 0] })], 24], [[front()], 0]] as const) {
      set([...f], 0, 0, steps);
      expect(ghostU.what.value.x).toBe(0);
    }
  });

  it('has lights that come and go in the fog, never near the place looked at, never jumping', () => {
    let lit = 0;
    const last = ghostU.lights.map(() => new Vector3());
    for (let n = 0; n < 1200; n++) {
      set([front()], n / 10);
      ghostU.lights.forEach((L, k) => {
        const at = new Vector3(L.x, L.y, L.z);
        if (L.w > 0.01) {
          lit++;
          expect(at.distanceTo(focus)).toBeGreaterThan(KEEP_M - 1);
          expect(at.length() - R - 3).toBeGreaterThan(1);
          expect(at.length() - R - 3).toBeLessThan(FOG_M);
        }
        expect(L.w).toBeLessThanOrEqual(1);
        if (n) expect(at.distanceTo(last[k])).toBeLessThan(0.3);
        last[k].copy(at);
      });
    }
    expect(lit / 1200).toBeGreaterThan(4);
    expect(lit / 1200).toBeLessThan(LIGHTS);
  });

  it('has no lights off the swamp or on high land, and fainter ones by day', () => {
    const sum = (): number => ghostU.lights.reduce((a, L) => a + L.w, 0);
    set([front()], 20, 0);
    const night = sum();
    set([front()], 20, 1);
    expect(sum()).toBeLessThan(night * 0.6);
    set([front()], 20, 0, 24, 3, 0);
    expect(sum()).toBe(0);
    set([front()], 20, 0, 24, LOW_M[1] + 1);
    expect(sum()).toBe(0);
  });
});
