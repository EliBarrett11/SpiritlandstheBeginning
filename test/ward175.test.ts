import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { WardFx } from '../src/render/wardFx';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';

describe('step 175: Spirit Ward shows on everyone it protects', () => {
  it('draws one mantle for each warded person', () => {
    const fx = new WardFx(() => {}, () => 0);
    const wards = [0, 1, 2, 3, 4, 5, 6].map((id) => ({ id, feet: new THREE.Vector3(id * 1.5, R, 0).setLength(R), t: 1, left: 20, tribe: 0 }));
    fx.update(0.05, new THREE.Object3D(), wards, [], [], [], []);
    const mantles = fx.group.getObjectByName('ward-mantles') as THREE.Mesh;
    // The renderer only draws copies of a shape that is marked as an instanced one.
    const g = mantles.geometry as THREE.InstancedBufferGeometry;
    expect(g.isInstancedBufferGeometry).toBe(true);
    expect(g.instanceCount).toBe(7);
    expect(mantles.visible).toBe(true);
  });
});
