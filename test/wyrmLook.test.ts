import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { R } from '../src/render/terrainMath';
import { WyrmFx, type WyrmNow } from '../src/render/wyrmFx';
import { LONG, WyrmHide, wyrmShapes } from '../src/render/wyrmModel';

/** A hunt as the rules make it: hatched at the pole, prey `far` m off, 25 m/s, ten ticks a second. */
function hunt(far: number) {
  const fx = new WyrmFx(() => { /* no motes */ }, () => 2, () => 1), cam = new THREE.PerspectiveCamera();
  cam.position.set(0, R + 60, 60); cam.updateMatrixWorld(true);
  const dir = (m: number): THREE.Vector3 => new THREE.Vector3(0, Math.cos(m / R), Math.sin(m / R)).multiplyScalar(R + 2);
  const on = (from: number, at: number, k: number, more: Partial<WyrmNow>): WyrmNow => ({ id: 7, village: 1, from: dir(from), at: dir(at), k, foe: null, rise: 1, struck: -1, prey: 0, ...more });
  const body = (): THREE.Object3D => fx.group.children.find((o) => o.name === 'starwyrm-body')!;
  const finite = (): boolean => { let ok = true; body().traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g) for (const a of ['position', 'normal']) ok &&= (g.getAttribute(a).array as Float32Array).every(Number.isFinite); }); return ok; };
  const head = (): THREE.Vector3 => new THREE.Vector3(0, -0.2, 1.75).applyMatrix4(body().children[1].matrixWorld);
  return { fx, cam, dir, on, body, finite, head, far };
}

describe('the Starwyrm drawn', () => {
  it('has a whole body: no broken corner, and as long as it says', () => {
    for (const g of [new WyrmHide().geometry, ...Object.values(wyrmShapes())]) {
      const P = g.getAttribute('position'), idx = g.index!;
      expect((P.array as Float32Array).every(Number.isFinite)).toBe(true);
      expect((g.getAttribute('normal').array as Float32Array).every(Number.isFinite)).toBe(true);
      expect(g.getAttribute('dI').count).toBe(P.count);
      for (let i = 0; i < idx.count; i++) expect(idx.getX(i)).toBeLessThan(P.count);
    }
    const g = new WyrmHide().geometry;
    g.computeBoundingBox();
    expect(-g.boundingBox!.min.z).toBeGreaterThan(LONG - 1);
    expect(g.boundingBox!.max.x).toBeGreaterThan(8);
    // (Left as right.)
    expect(Math.abs(g.boundingBox!.max.x + g.boundingBox!.min.x)).toBeLessThan(0.3);
  });

  it('comes out of the stone, is at its prey when the rules strike, takes them up, and goes when its time is up', () => {
    const { fx, cam, dir, on, body, finite, head, far } = hunt(120), dt = 1 / 60;
    for (let t = 0; t < 3; t += dt) fx.update(dt, cam, [on(0, 0, 0, { rise: t / 3 })]);
    expect(finite()).toBe(true);
    expect(fx.counts.height).toBeGreaterThan(8);
    let high = 0;
    const T = (far - 2) / 25;
    for (let t = 0; t < T; t += dt) {
      const k = Math.floor(t * 10), m = (x: number): number => Math.min(far, Math.max(0, x) * 2.5);
      fx.update(dt, cam, [on(m(k - 1), m(k), t * 10 - k, { foe: dir(far) })]);
      high = Math.max(high, fx.counts.height);
    }
    expect(high).toBeGreaterThan(17);
    expect(fx.counts.puffs).toBeGreaterThan(40);
    let up = 0, near = 99;
    for (let t = 0; t < 4; t += dt) {
      const k = Math.floor(t * 10), m = (x: number): number => far + Math.max(0, x) * 2.5;
      fx.update(dt, cam, [on(m(k - 1), m(k), t * 10 - k, { struck: t, prey: 55 })]);
      if (t < 0.2) near = Math.min(near, head().distanceTo(dir(far)));
      if (t > 0.7 && t < 0.75) { expect(fx.held.get(55)!.k).toBeGreaterThan(0.9); up = fx.held.get(55)!.p.length(); }
    }
    // (Its jaws are at them as the rules strike.)
    expect(near).toBeLessThan(2.5);
    expect(up).toBeGreaterThan(R + 4);
    // (Swallowed: not seen again though the rules keep them lying a while.)
    expect(fx.held.get(55)!.k).toBeLessThan(0.01);
    expect(finite()).toBe(true);
    for (let t = 0; t < 5.5; t += dt) fx.update(dt, cam, []);
    expect(fx.counts.wyrms).toBe(0);
    expect(body().visible).toBe(false);
  });

  it('lays its body in little time', () => {
    const { fx, cam, on } = hunt(100);
    for (let i = 0; i < 60; i++) fx.update(1 / 60, cam, [on(i * 0.4, i * 0.4 + 0.4, 0, {})]);
    const t0 = performance.now();
    for (let i = 60; i < 260; i++) fx.update(1 / 60, cam, [on(i * 0.4, i * 0.4 + 0.4, 0, {})]);
    const ms = (performance.now() - t0) / 200;
    console.log(`Starwyrm: ${ms.toFixed(2)} ms a frame`);
    expect(ms).toBeLessThan(4);
  });
});
