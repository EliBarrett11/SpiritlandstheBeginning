/** Dry lightning (Goldgrass's rare event): far off over the horizon, never down on the land, and only where it is. */
import { describe, expect, it } from 'vitest';
import { CubeTexture, Vector3, type InstancedBufferGeometry, type Mesh } from 'three/webgpu';
import { CRAWL, StormView } from '../src/render/stormFx';
import { R } from '../src/render/terrainMath';
import { DRY_FLASH, setSoot, uFlashTint, uGloom, uSoot } from '../src/render/weather';
import { dryAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 0, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 1, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 1, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });
const focus = new Vector3(0, 1, 0), sun = new Vector3(1, 0, 0);
const hooks = { ground: () => 3, taken: () => false, rain: () => 0 };

describe('dry lightning', () => {
  it('is over its own land only, and darkens the day there, not the night', () => {
    expect(dryAt([front()], [0, 1, 0])).toBe(1);
    expect(dryAt([front({ dry: 0 })], [0, 1, 0])).toBe(0);
    expect(dryAt([front()], [0, -1, 0])).toBe(0);
    setSoot([front()], new Vector3(0, 230, 0), 1);
    expect([uSoot.value, uGloom.value]).toEqual([0, 1]);
    setSoot([front()], new Vector3(0, 230, 0), 0);
    expect(uGloom.value).toBe(0);
  });

  it('runs beyond the horizon and dies out high up, from every height it is seen from', () => {
    for (const [up, back] of [[12, 14], [25, 40], [45, 55], [90, 90]]) for (let n = 0; n < 30; n++) {
      const view = new StormView(hooks, new CubeTexture()), cam = new Vector3(back, R + 3 + up, 0);
      view.flashNow(true);
      view.update([front()], focus, cam, sun, 1, true, 0);
      view.update([front()], focus, cam, sun, 1, true, 0);
      expect(view.info.bolt).toBe(true);
      expect(uFlashTint.value.r).toBeCloseTo(DRY_FLASH[0]);
      const g = (view.group.children[0] as Mesh).geometry as InstancedBufferGeometry, b = g.getAttribute('to').array;
      expect(g.instanceCount).toBeGreaterThan(100);
      // (The first is the glow.)
      for (let k = 1; k < g.instanceCount; k++) {
        const x = b[k * 4], h = Math.hypot(x, b[k * 4 + 1], b[k * 4 + 2]) - R;
        expect(h).toBeGreaterThan(3);
        expect(x).toBeLessThan(-30);
      }
    }
  });

  it('is a flash in the cloud from high up, and nothing with the setting off', () => {
    const view = new StormView(hooks, new CubeTexture()), cam = new Vector3(0, R + CRAWL.near + 40, 30);
    view.flashNow(true);
    for (let k = 0; k < 2; k++) view.update([front()], focus, cam, sun, 1, true, 0);
    expect(view.info.bolt).toBe(false);
    expect(view.info.flash).toBeGreaterThan(0.5);
    view.update([front()], focus, cam, sun, 1, false, 0);
    expect(view.info.flash).toBe(0);
  });
});
