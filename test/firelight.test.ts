/**
 * Step 8: the shared fire light. The falloff is exactly zero at the range (and smooth on the way there); the CPU
 * keeps only lights that can light the screen, nearest first, at most 32.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { FireLights, MAX_FIRE_LIGHTS, fireFalloff, flickerAt, type FireSource } from '../src/render/fireLight';

const src = (x: number, y: number, z: number, range = 14): FireSource => ({ x, y, z, r: 10, g: 4, b: 1, range, flicker: 0, seed: 0 });

describe('fire light (step 8)', () => {
  it('falls smoothly to exactly zero at the range and stays zero beyond', () => {
    const r = 14;
    expect(fireFalloff(r, r)).toBe(0);
    expect(fireFalloff(r * 1.5, r)).toBe(0);
    let prev = Infinity;
    for (let d = 0; d <= r; d += 0.25) {
      const v = fireFalloff(d, r);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
    // Smooth at the edge: the last step before the range is tiny.
    expect(fireFalloff(r - 0.1, r)).toBeLessThan(1e-4);
    // Near the fire it is close to the inverse square (1 / (d^2 + 1)).
    expect(fireFalloff(2, r)).toBeCloseTo(1 / 5, 2);
  });

  it('flickers within its amount', () => {
    for (let t = 0; t < 20; t += 0.37) {
      const f = flickerAt(t, 3.1, 0.25);
      expect(f).toBeGreaterThanOrEqual(0.75);
      expect(f).toBeLessThanOrEqual(1.25);
    }
  });

  it('culls lights off screen and far away, keeps the 32 nearest', () => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
    cam.position.set(0, 10, 0);
    cam.lookAt(0, 0, -50);
    cam.updateMatrixWorld();
    const L = new FireLights();
    const list: FireSource[] = [];
    // In front of the camera, in view: 40 lights at 20..59 m.
    for (let k = 0; k < 40; k++) list.push(src(0, 0, -20 - k));
    // Behind the camera, and far off to the side out of view: never used.
    list.push(src(0, 0, 60), src(0, 0, 30), src(400, 0, -10));
    // Far beyond the cut-off.
    list.push(src(0, 0, -900));
    L.update(cam, list, 0);
    const used = L.used();
    expect(used.length).toBe(MAX_FIRE_LIGHTS);
    for (const k of used) expect(k).toBeLessThan(40);
    // Nearest first.
    expect(used[0]).toBe(0);
    expect(used[MAX_FIRE_LIGHTS - 1]).toBe(MAX_FIRE_LIGHTS - 1);
    // A light just behind the camera whose range reaches into view is kept (its light falls on what is seen).
    const L2 = new FireLights();
    L2.update(cam, [src(0, 0, 8, 14)], 0);
    expect(L2.used().length).toBe(1);
    const L3 = new FireLights();
    L3.update(cam, [src(0, 0, 40, 14)], 0);
    expect(L3.used().length).toBe(0);
  });
});
