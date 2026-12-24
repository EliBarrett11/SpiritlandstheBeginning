import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { crown } from '../src/render/tribeCloth';

describe('the Bison Emberthrower\'s horn crown (?proof=1)', () => {
  const head = new THREE.SphereGeometry(0.1, 24, 16).translate(0, 1.65, 0);
  const near = crown([head], 3, true), far = crown([head], 3, false);

  it('sits round the head: nothing inside it, the spikes above the band, the tallest in front', () => {
    const b = near.band.attributes.position, s = near.spikes.attributes.position;
    for (let i = 0; i < b.count; i++) expect(Math.hypot(b.getX(i), b.getZ(i))).toBeGreaterThan(0.07);
    let top = 0;
    for (let i = 0; i < s.count; i++) if (s.getY(i) > s.getY(top)) top = i;
    expect(s.getY(top)).toBeGreaterThan(1.8);
    expect(s.getZ(top)).toBeGreaterThan(0.05);
    expect(Math.abs(s.getX(top))).toBeLessThan(0.02);
  });

  it('is light from far away, whole, and fixed to the head', () => {
    const tris = (c: typeof near): number => (c.band.attributes.position.count + c.spikes.attributes.position.count) / 3;
    expect(tris(far)).toBeLessThan(tris(near) / 3);
    for (const g of [near.band, near.spikes, far.band, far.spikes]) {
      for (const k of ['position', 'normal', 'uv']) expect(Array.from(g.attributes[k].array).every(Number.isFinite)).toBe(true);
      for (let i = 0; i < g.attributes.pI.count; i++) { expect(g.attributes.pI.getX(i)).toBe(3); expect(g.attributes.pW.getX(i)).toBe(1); }
    }
  });
});
