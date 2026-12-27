/** Step 185: every fall is a ragdoll that comes to rest where the rules land it, and the person gets up from there (drawing only). */
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { startFall, stepFall, drawFall, poseOf, where, type Fall } from '../src/render/fall';
import type { PeopleAssets } from '../src/render/people';
import { tumbleRig } from '../src/render/tumble';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { ALIVE, DEAD, DOWN, FLYING } from '../src/sim/units';

const BODY: Record<string, [string | null, number, number, number]> = {
  pelvis: [null, 0, 0.95, 0], spine_01: ['pelvis', 0, 1.0, 0], spine_02: ['spine_01', 0, 1.08, 0], spine_03: ['spine_02', 0, 1.18, 0],
  neck_01: ['spine_03', 0, 1.46, 0], neck_02: ['neck_01', 0, 1.51, 0.01], head: ['neck_02', 0, 1.56, 0.02],
};
for (const [s, k] of [['l', 1], ['r', -1]] as const) {
  BODY['clavicle_' + s] = ['spine_03', 0.03 * k, 1.42, 0];
  BODY['upperarm_' + s] = ['clavicle_' + s, 0.18 * k, 1.41, 0];
  BODY['lowerarm_' + s] = ['upperarm_' + s, 0.32 * k, 1.17, -0.02];
  BODY['hand_' + s] = ['lowerarm_' + s, 0.42 * k, 0.94, 0.05];
  BODY['thigh_' + s] = ['pelvis', 0.1 * k, 0.92, 0];
  BODY['calf_' + s] = ['thigh_' + s, 0.11 * k, 0.5, 0.02];
  BODY['foot_' + s] = ['calf_' + s, 0.12 * k, 0.09, -0.02];
  BODY['ball_' + s] = ['foot_' + s, 0.13 * k, 0.03, 0.12];
}
const names = Object.keys(BODY), cols = names.length, FRAMES = 38;
/** A stand-in for the people's data: standing, and a get-up clip whose body travels 1.56 m backwards, as the real one does. */
const row = (back: number): number[] => names.flatMap((b) => [0, 0, 0, 1, BODY[b][1], BODY[b][2], BODY[b][3] - back, 0]);
const data = Float32Array.from([...row(0), ...Array.from({ length: FRAMES }, (_, f) => row((1.56 * f) / (FRAMES - 1))).flat()]);
const assets = {
  cols, rowBase: { man: 0 }, boneTex: { image: { data } },
  sexes: { man: { cols, start: { idle: 0, 'knocked-down': 1 }, rig: tumbleRig(names, (b) => BODY[b][0]), file: { clips: { idle: { frames: 1, fps: 30 }, 'knocked-down': { frames: FRAMES, fps: 30 } } } } },
} as unknown as PeopleAssets;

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

describe('step 185: falls', () => {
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
