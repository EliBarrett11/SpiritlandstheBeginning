import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DrakeHide } from '../src/render/drakeModel';

describe('the drake\'s normals', () => {
  it('are the ones Three works out', () => {
    const hide = new DrakeHide();
    hide.pose({ head: new THREE.Vector3(0.3, 1, 3.9), face: new THREE.Vector3(0.1, -0.2, 1).normalize(), arm: [0.5, 0.3], hand: [-0.2, 0.1], fold: 0.3, belly: 0.25, swing: 0.4, lift: 0.1, wave: 1.7 });
    const mine = Float32Array.from(hide.geometry.getAttribute('normal').array as Float32Array);
    hide.geometry.computeVertexNormals();
    const three = hide.geometry.getAttribute('normal').array as Float32Array;
    let worst = 0;
    for (let i = 0; i < three.length; i++) worst = Math.max(worst, Math.abs(three[i] - mine[i]));
    expect(three.length).toBeGreaterThan(3000);
    expect(worst).toBeLessThan(1e-6);
  });
});
