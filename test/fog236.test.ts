import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { hideInFog, offDepth } from '../src/render/fogTint';
import { CUTOUT_LAYER } from '../src/render/trees';

const clear = (): THREE.MeshBasicNodeMaterial => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
const add = (g: THREE.Group, m: THREE.Material): THREE.Mesh => { const o = new THREE.Mesh(new THREE.BufferGeometry(), m); g.add(o); return o; };

describe('Step 236: spells out of sight', () => {
  it('a piece added later is veiled at the next look, and the others are left as they are', () => {
    const cube = new THREE.CubeTexture(), g = new THREE.Group();
    const look = (): void => { offDepth(g); hideInFog(g, cube, 'live', true); };
    const first = add(g, clear());
    look();
    const m = first.material as THREE.MeshBasicNodeMaterial, mask = m.maskNode, version = m.version;
    expect(mask).toBeTruthy();
    expect(first.layers.mask).toBe(1 << CUTOUT_LAYER);
    const late = add(g, clear());
    look();
    expect((late.material as THREE.MeshBasicNodeMaterial).maskNode).toBeTruthy();
    expect(late.layers.mask).toBe(1 << CUTOUT_LAYER);
    // (Its shader is not built again.)
    expect(m.maskNode).toBe(mask);
    expect(m.version).toBe(version);
  });

  it('a look over a thousand veiled pieces is quick', () => {
    const cube = new THREE.CubeTexture(), g = new THREE.Group();
    for (let k = 0; k < 1000; k++) add(g, clear());
    const look = (): void => { offDepth(g); hideInFog(g, cube, 'live', true); };
    look();
    const t = performance.now();
    for (let k = 0; k < 100; k++) look();
    expect((performance.now() - t) / 100).toBeLessThan(1);
  });
});
