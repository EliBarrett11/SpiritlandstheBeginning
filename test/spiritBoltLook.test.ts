/** Spirit Bolt's new look: what it throws up comes to rest on the ground, a blast is handed over and cleared, night is dark. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { BoltFx, daylight } from '../src/render/boltFx';
import { stepPiece, type Piece } from '../src/render/debris';
import { BOLT_LOOK, lookNum } from '../src/render/spellLooks';

const flat = (): number => 3;
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 2000);
camera.position.set(0, R + 20, 30);
camera.lookAt(0, R, 0);
camera.updateMatrixWorld();

describe('Spirit Bolt look', () => {
  it('a clod flies, bounces and comes to rest on the ground, never under it', () => {
    const p: Piece = { x: new THREE.Vector3(0, R + 3.2, 0), v: new THREE.Vector3(4, 8, 1), q: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), spin: 9, size: new THREE.Vector3(0.2, 0.2, 0.2), age: 0, life: 10, rest: false, bounce: 0.38, drag: 0.15 };
    let top = 0;
    for (let k = 0; k < 60 * 6; k++) {
      stepPiece(p, 1 / 60, flat);
      top = Math.max(top, p.x.length() - R);
      expect(p.x.length()).toBeGreaterThanOrEqual(R + 3 + 0.2 * 0.3 - 1e-6);
    }
    expect(top).toBeGreaterThan(4.5);
    expect(p.rest).toBe(true);
    expect(p.x.length()).toBeCloseTo(R + 3.06, 2);
  });

  it('flies, bursts after the dark beat, marks the ground, and leaves nothing behind', () => {
    let sparks = 0;
    const fx = new BoltFx(null as never, () => { sparks++; }, flat);
    const from = new THREE.Vector3(-20, R, 0).setLength(R + 5), to = new THREE.Vector3(0, R + 3.3, 0);
    for (let k = 0; k <= 30; k++) fx.update(1 / 60, camera, [{ id: 1, from, to, k: k / 30, r: 3.2 }], []);
    expect(fx.counts.flights).toBe(1);
    expect(fx.counts.points).toBeGreaterThan(60);
    const lights: { r: number }[] = [];
    fx.update(1 / 60, camera, [], []);
    expect(fx.counts.hits).toBe(1);
    const crater = fx.group.children.filter((o) => (o as THREE.Mesh).material && ((o as THREE.Mesh).material as THREE.Material).name === 'bolt-crater');
    expect(crater.every((o) => !o.visible)).toBe(true);
    for (let k = 0; k < 8; k++) fx.update(1 / 60, camera, [], lights as never);
    expect(crater.filter((o) => o.visible).length).toBe(1);
    expect(fx.shake).toBeGreaterThan(0);
    expect(lights.length).toBeGreaterThan(0);
    expect(sparks).toBeGreaterThan(80);
    for (let k = 0; k < (lookNum(BOLT_LOOK, 'craterTime') + 2) * 60; k++) fx.update(1 / 60, camera, [], []);
    expect(fx.counts).toEqual({ flights: 0, hits: 0, points: 0 });
    const shown: string[] = [];
    fx.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) shown.push(o.name); });
    expect(shown).toEqual([]);
  });

  it('more landings than marks: the oldest gives way', () => {
    const fx = new BoltFx(null as never, () => {}, flat);
    for (let id = 1; id <= 9; id++) {
      const to = new THREE.Vector3(id * 4, R, 0).setLength(R + 3.3);
      fx.update(1 / 60, camera, [{ id, from: new THREE.Vector3(0, R + 5, 9), to, k: 0.5, r: 3.2 }], []);
      fx.update(1 / 60, camera, [], []);
    }
    expect(fx.counts.hits).toBe(6);
  });

  it('dust and burnt earth are dark at night', () => {
    expect(daylight(0)).toBe(1);
    expect(daylight(0.4)).toBeLessThan(0.3);
  });
});
