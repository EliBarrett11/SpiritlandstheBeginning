/** Step 188: every fall is a ragdoll that comes to rest where the rules land it, and the person gets up from there (drawing only). */
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { startFall, stepFall, drawFall, poseOf, where, type Fall } from '../src/render/fall';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { ALIVE, DEAD, DOWN, FLYING } from '../src/sim/units';
import { assets } from './falls.helpers';

/** A throw of `far` m from the top of the planet, over ground that rises by `slope` (m a m) the way they fly; every frame's hips in the world. */
function thrown(far: number, flyS: number, slope: number, seed: number, high = 0, fine = true, turns = 1) {
  let s = seed;
  const rnd = (): number => ((s = (s * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const ground = (_x: number, y: number, z: number): number => -Math.atan2(z, y) * R * slope;
  const at = (m: number): THREE.Vector3 => new THREE.Vector3(0, Math.cos(m / R), -Math.sin(m / R));
  const on = (d: THREE.Vector3): THREE.Vector3 => d.clone().multiplyScalar(R + ground(d.x, d.y, d.z));
  // Facing the way they came from, their feet on the ground.
  const frame = (d: THREE.Vector3): THREE.Quaternion => {
    const fwd = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(d, fwd), d, fwd));
  };
  const land = at(far), from = at(0);
  const feet0 = from.clone().multiplyScalar(R + high);
  const f: Fall = startFall(assets, 'man', { why: 'thrown', pose: poseOf(assets, 'man', null), q: frame(from), feet: feet0, scale: 1, land, flyS, wind: false, front: false, speed: 0, high, rnd });
  const hips: THREE.Vector3[] = [];
  const down = 2.2, dt = 1 / 60;
  let restAt = 0, over = 0;
  for (let k = 0; k < 600; k++) {
    const t = k * dt, state = t < flyS ? FLYING : t < flyS + down ? DOWN : ALIVE;
    const d = at(far * Math.min(1, t / flyS)), feet = on(d), q = frame(d);
    if (!stepFall(f, dt, state, Math.max(0, flyS + down - t), 0, feet, 1, ground, fine, turns > 1 && k % turns !== 0)) { over = k; break; }
    const p = drawFall(f, assets, 'man', q, feet, 1);
    hips.push(new THREE.Vector3(p[4], p[5], p[6]).applyQuaternion(q).add(feet));
    if (f.riseT > 0 && !restAt) restAt = k;
  }
  const flat = (v: THREE.Vector3): number => v.clone().normalize().angleTo(land) * R;
  return { f, hips, restAt, over, flat, stand: on(land).addScaledVector(land, 0.95) };
}

describe('step 188: falls', () => {
  it('they come to rest on the spot the rules land them, near or far, on the flat and on slopes', () => {
    for (const [far, flyS] of [[2.5, 0.7], [4.5, 1.1], [9, 1.1]] as const) for (const slope of [0, 0.35, -0.35]) for (const fine of [true, false]) for (let seed = 1; seed <= 6; seed++) {
      const r = thrown(far, flyS, slope, seed, 0, fine);
      expect(r.flat(r.hips[r.restAt]), `${far} m, slope ${slope}, seed ${seed}`).toBeLessThan(0.2);
    }
  });

  it('from there on nobody is moved: they stand up over the same spot, without a jump', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = thrown(4.5, 1.1, 0, seed);
      expect(r.over).toBeGreaterThan(r.restAt);
      for (let k = r.restAt; k < r.hips.length; k++) {
        expect(r.flat(r.hips[k])).toBeLessThan(0.45);
        if (k > r.restAt) expect(r.hips[k].distanceTo(r.hips[k - 1])).toBeLessThan(0.1);
      }
      expect(r.hips[r.hips.length - 1].distanceTo(r.stand)).toBeLessThan(0.03);
    }
  });

  it('never flies back: the way along the throw only grows, but for the give of the body', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = thrown(9, 1.1, 0, seed);
      let best = Infinity;
      for (const h of r.hips) {
        best = Math.min(best, r.flat(h));
        expect(r.flat(h) - best).toBeLessThan(0.45);
      }
    }
  });

  it('knocked off a tower they fall from up there', () => {
    const r = thrown(4.5, 1.1, 0, 3, 6);
    expect(r.hips[0].length() - R).toBeGreaterThan(6);
    expect(r.flat(r.hips[r.restAt])).toBeLessThan(0.2);
    expect(r.hips[r.restAt].length() - R).toBeLessThan(0.5);
  });

  it('taking turns in a crowd changes nothing about where they end up', () => {
    for (const turns of [2, 4]) {
      const r = thrown(4.5, 1.1, 0, 5, 0, false, turns);
      expect(r.flat(r.hips[r.restAt])).toBeLessThan(0.2);
    }
  });

  it('a body at rest is not worked out again', () => {
    const r = thrown(2.5, 0.7, 0, 2);
    const q = new THREE.Quaternion(), feet = new THREE.Vector3(0, R, 0);
    r.f.riseT = 0;
    drawFall(r.f, assets, 'man', q, feet, 1);
    r.f.pose[4] = 99;
    expect(drawFall(r.f, assets, 'man', q, feet, 1)[4]).toBe(99);
    r.f.t.still = 9;
    stepFall(r.f, 1 / 60, DEAD, 5, 0, feet, 1, () => 0, true);
    expect(drawFall(r.f, assets, 'man', q, feet, 1)[4]).toBe(99);
  });

  it('the way of a throw begins at its start and ends at its landing place', () => {
    expect(where(0, 1)).toBe(0);
    expect(where(0.5, 1)).toBe(0.5);
    expect(where(1.25, 1)).toBeCloseTo(1);
    expect(where(9, 1)).toBeCloseTo(1);
    expect(where(0.1, 0)).toBe(1);
  });

  it('no roll clip is left to fall back on', () => {
    for (const f of ['kin.ts', 'caller.ts', 'peopleClips.ts']) {
      const src = readFileSync(new URL('../src/render/' + f, import.meta.url), 'utf8');
      expect(src).not.toMatch(/knockDownTime|clip: 'knocked-down/);
    }
  });
});
