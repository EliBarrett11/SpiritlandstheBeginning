import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { sharedCorners } from '../src/render/sharedCorners';

describe('shapes with shared corners', () => {
  it('are the same triangles, in the same order, to the last bit', () => {
    const g = new THREE.TorusKnotGeometry(1, 0.3, 60, 9).toNonIndexed();
    const s = sharedCorners(g);
    expect(s.attributes.position.count).toBeLessThan(g.attributes.position.count / 3);
    expect(Object.keys(s.attributes)).toEqual(Object.keys(g.attributes));
    for (const k of Object.keys(g.attributes)) expect(s.toNonIndexed().attributes[k].array).toEqual(g.attributes[k].array);
    expect(sharedCorners(g)).toBe(s);
  });
  it('keeps corners apart that differ in anything', () => {
    const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    expect(sharedCorners(g).attributes.position.count).toBe(24);
  });
});
