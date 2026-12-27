import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { discGeometry, layDisc } from '../src/render/groundDisc';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';

describe('step 175: patches laid on the ground', () => {
  it('sits the same height above a steep slope everywhere, for every patch that shares the grid', () => {
    // A hillside: 1 m up for every 2 m along x, with bumps.
    const ground = (x: number, y: number, z: number): number => 20 + x * R * 0.5 + Math.sin(z * R) * 0.3 + y * 0;
    const g = discGeometry(), a = new THREE.Mesh(g), b = new THREE.Mesh(g);
    const d = new THREE.Vector3(0.2, 0.9, 0.3).normalize();
    layDisc([a, b], d.clone().multiplyScalar(R + ground(d.x, d.y, d.z)), 9, 0.13, ground);
    const p = new THREE.Vector3(), pos = g.attributes.position as THREE.BufferAttribute;
    for (const m of [a, b]) {
      m.updateMatrixWorld(true);
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        const h = p.length();
        p.normalize();
        expect(h - R - ground(p.x, p.y, p.z)).toBeCloseTo(0.13, 2);
      }
    }
  });
});
