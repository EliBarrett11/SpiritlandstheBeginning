/** A child is born: shown once, only when it is fresh, and its light swells and is gone again (Elliott, 2026-12-31). */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BIRTH_LOOK, BirthFx, hearthFlare, newBirths } from '../src/render/birthFx';
import type { FireSource } from '../src/render/fireLight';

const b = (tick: number) => ({ id: tick, hut: 1, tick });

describe('births shown at the Hut', () => {
  it('each once, and none of long ago (a saved match played forward)', () => {
    expect(newBirths([b(10), b(100), b(105)], 100, 106).map((x) => x.tick)).toEqual([105]);
    expect(newBirths([b(10), b(100)], 0, 5000)).toEqual([]);
  });
  it('the doorway swells, and is dark before and after', () => {
    expect(hearthFlare(0)).toBe(0);
    expect(hearthFlare(BIRTH_LOOK.light)).toBe(0);
    expect(hearthFlare(0.9)).toBeCloseTo(1);
    for (let t = 1; t < BIRTH_LOOK.light; t += 0.1) expect(hearthFlare(t + 0.1)).toBeLessThanOrEqual(hearthFlare(t));
  });
  it('one draw that is always there; it lights the doorway for its time only', () => {
    const fx = new BirthFx(), cam = new THREE.PerspectiveCamera(), geom = fx.mesh.geometry as THREE.InstancedBufferGeometry;
    const lights: FireSource[] = [];
    fx.update(0.1, cam, lights);
    expect([fx.mesh.visible, geom.instanceCount, lights.length]).toEqual([true, 1, 0]);
    for (let k = 0; k < BIRTH_LOOK.births + 3; k++) fx.born(new THREE.Vector3(0, 200, 0), new THREE.Vector3(1.5, 200, 0), k % 4, 4);
    fx.update(0.5, cam, lights);
    expect(geom.instanceCount).toBeGreaterThan(1);
    expect(lights.length).toBeGreaterThan(0);
    for (const l of lights) expect(l.g).toBeLessThan(l.r);
    for (let t = 0; t < 6; t += 0.5) fx.update(0.5, cam, []);
    lights.length = 0;
    fx.update(0.1, cam, lights);
    expect([geom.instanceCount, lights.length]).toEqual([1, 0]);
  });
});
