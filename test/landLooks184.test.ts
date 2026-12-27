import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CellCache } from '../src/render/groundcover';
import { FireFx } from '../src/render/fire';
import { QuakeFx } from '../src/render/quakeFx';
import { R } from '../src/render/terrainMath';

/** A flat planet: the least a cell cache asks of the height field. */
const flat = new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : () => 0) }) as never;

function cache(): CellCache {
  const c = new CellCache('test', 11, 60000, flat, [], () => 0, (_cell, out) => {
    for (let k = 0; k < 11; k++) out.push(0);
  });
  c.reach = 14;
  return c;
}

describe('step 184: how the land spells look', () => {
  it('takes plants off the ground that is about to drop, and only there, until they may grow again', () => {
    const c = cache(), eye = new THREE.Vector3(0, R + 3, 0), out = new Float32Array(11 * 60000);
    c.update(eye, out, 1e6);
    const all = c.count;
    expect(all).toBeGreaterThan(50);
    // (Also cells that are waiting to be planted again just then.)
    c.invalidate(0, R, 0, 4);
    c.uproot(new THREE.Vector3(0, 1, 0), 6);
    c.update(eye, out, 1e6);
    const left = c.count;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(all);
    // They stay away while the ground moves...
    c.invalidate(0, R, 0, 8);
    c.update(eye, out, 1e6);
    expect(c.count).toBe(left);
    expect(c.pendingCells).toBe(0);
    // ...and come back after.
    c.letGrow();
    c.update(eye, out, 1e6);
    expect(c.count).toBe(all);
  });

  it('gives every puff its own ragged shape, fades it out, and knows the ground (or sea) under it', () => {
    const fire = new FireFx((_x, y) => (y > 0 ? 5 : -30));
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, R + 20, 0);
    const col = new THREE.Color(1, 1, 1);
    fire.cloud(new THREE.Vector3(0, R + 6, 0), new THREE.Vector3(), 1, 0, 1, col, col);
    fire.cloud(new THREE.Vector3(0, -R - 1, 0), new THREE.Vector3(), 1, 0, 1, col, col);
    const mesh = fire.group.children.find((m) => m.name === 'fire-smoke') as THREE.InstancedMesh;
    const puff = mesh.geometry.getAttribute('puff');
    fire.update(0.3, cam);
    expect(puff.getX(1)).not.toBe(puff.getX(2));
    expect(puff.getZ(1)).toBeCloseTo(R + 5, 3);
    expect(puff.getZ(2)).toBeCloseTo(R, 3); // never under the sea
    const solid = puff.getY(1);
    fire.update(0.6, cam);
    expect(puff.getY(1)).toBeLessThan(solid * 0.5);
  });

  it('never raises a ribbon\'s edge below zero to a power (the bloom smears it into a white ball)', () => {
    const dir = new URL('../src/render/', import.meta.url);
    let ribbons = 0;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts')) continue;
      const src = readFileSync(new URL(f, dir), 'utf8');
      if (!/across\.pow\(/.test(src)) continue;
      ribbons++;
      expect(src, f).toMatch(/const across = .*\.max\(0\);/);
    }
    expect(ribbons).toBeGreaterThanOrEqual(5);
  });

  it('lays an Earthshake\'s cracks on the torn ground, with no long piece over a dip', () => {
    // Ground in waves 3 m high and 6 m long.
    const height = (x: number, y: number, _z: number): number => 5 + 1.5 * Math.sin(x * R) * Math.cos(y * R);
    const quake = new QuakeFx(new FireFx(height), height);
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 0, R + 30);
    const point = (m: number): THREE.Vector3 => new THREE.Vector3(m / R, 0.3 * (m / R), 1).normalize().multiplyScalar(R + 5);
    const now = (t: number) => [{ id: 1, at: new THREE.Vector3(0, 0, 1), t, last: 10, riftAt: 1, arms: [[0, 2.8, 5.6, 8.4].map(point)], r: 12, wave: 2 }];
    for (let t = 0.1; t < 4; t += 0.1) quake.update(0.1, cam, [], now(t), () => [], []);
    let seen = 0;
    quake.group.traverse((m) => {
      const g = (m as THREE.Mesh).geometry;
      if (!g || !Number.isFinite(g.drawRange.count)) return;
      const p = g.getAttribute('position'), v = new THREE.Vector3(), mid = new THREE.Vector3();
      for (let i = 0; i < g.drawRange.count; i += 6) {
        mid.fromBufferAttribute(p, i + 2).add(v.fromBufferAttribute(p, i + 1)).multiplyScalar(0.5);
        const l = mid.length();
        mid.divideScalar(l);
        expect(Math.abs(l - R - height(mid.x, mid.y, mid.z))).toBeLessThan(0.5); // (was over 1.1)
        seen++;
      }
    });
    expect(seen).toBeGreaterThan(200);
  });
});
