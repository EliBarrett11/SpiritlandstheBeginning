import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { DrakeHide, drakeShapes, type DrakePose } from '../src/render/drakeModel';

const pose = (o: Partial<DrakePose> = {}): DrakePose => ({ head: new THREE.Vector3(0, 0.9, 4), face: new THREE.Vector3(0, 0, 1), arm: [0.2, 0.2], hand: [0, 0], fold: 0, belly: 0.2, swing: 0, lift: 0, wave: 0, ...o });
const box = (h: DrakeHide): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(h.geometry.getAttribute('position') as THREE.BufferAttribute);

describe('step 170: the Night Drake’s body', () => {
  it('is about 15 m across the wings and lays whole over any pose', () => {
    const h = new DrakeHide(), n = h.geometry.getAttribute('position').count;
    h.pose(pose());
    const s = box(h).getSize(new THREE.Vector3());
    expect(s.x).toBeGreaterThan(13);
    expect(s.x).toBeLessThan(17);
    for (const p of [pose({ arm: [1, -0.6], hand: [0.6, -0.5], fold: 0.5, belly: -0.6, swing: 1.1, lift: -0.5, wave: 3 }), pose({ head: new THREE.Vector3(1.5, -1.6, 3), face: new THREE.Vector3(0.3, -0.9, 0.3).normalize() }), pose({ head: new THREE.Vector3(0, 1.9, 3.3), face: new THREE.Vector3(0, 0.95, 0.3).normalize() })]) {
      h.pose(p);
      expect(h.geometry.getAttribute('position').count).toBe(n);
      for (const k of ['position', 'normal']) expect((h.geometry.getAttribute(k).array as Float32Array).every(Number.isFinite)).toBe(true);
    }
    expect(Math.max(...(h.geometry.index!.array as Uint16Array))).toBeLessThan(n);
  });
  it('its wings mirror each other', () => {
    const h = new DrakeHide();
    h.pose(pose());
    const b = box(h);
    expect(b.max.x).toBeCloseTo(-b.min.x, 4);
  });
  it('its fixed parts are whole', () => {
    for (const g of Object.values(drakeShapes())) {
      expect((g.getAttribute('position').array as Float32Array).every(Number.isFinite)).toBe(true);
      expect(g.getAttribute('dI').count).toBe(g.getAttribute('position').count);
    }
  });
});
