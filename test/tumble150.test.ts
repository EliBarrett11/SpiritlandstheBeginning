/** Step 150: the people's ragdolls (drawing only): bones keep their lengths, bodies stay on the ground and come to rest. */
import { describe, expect, it } from 'vitest';
import { clipPose, risePose, startTumble, stepTumble, tumblePose, tumblePoints, tumbleRadius, tumbleRig, upFor, type TumbleRig } from '../src/render/tumble';

/** A stand-in body: the main joints of a person 1.7 m tall, standing with the arms a little out. */
const BODY: Record<string, [string | null, number, number, number]> = {
  pelvis: [null, 0, 0.95, 0], spine_01: ['pelvis', 0, 1.0, 0], spine_02: ['spine_01', 0, 1.08, 0], spine_03: ['spine_02', 0, 1.18, 0],
  neck_01: ['spine_03', 0, 1.46, 0], neck_02: ['neck_01', 0, 1.51, 0.01], head: ['neck_02', 0, 1.56, 0.02],
  ...Object.fromEntries((['l', 'r'] as const).flatMap((s) => {
    const k = s === 'l' ? 1 : -1;
    return [
      ['clavicle_' + s, ['spine_03', 0.03 * k, 1.42, 0]], ['upperarm_' + s, ['clavicle_' + s, 0.18 * k, 1.41, 0]], ['lowerarm_' + s, ['upperarm_' + s, 0.32 * k, 1.17, -0.02]],
      ['hand_' + s, ['lowerarm_' + s, 0.42 * k, 0.94, 0.05]], ['index_01_' + s, ['hand_' + s, 0.45 * k, 0.86, 0.07]],
      ['thigh_' + s, ['pelvis', 0.1 * k, 0.92, 0]], ['calf_' + s, ['thigh_' + s, 0.11 * k, 0.5, 0.02]], ['foot_' + s, ['calf_' + s, 0.12 * k, 0.09, -0.02]], ['ball_' + s, ['foot_' + s, 0.13 * k, 0.03, 0.12]],
    ];
  })),
} as Record<string, [string | null, number, number, number]>;
const names = Object.keys(BODY);
const rig: TumbleRig = tumbleRig(names, (b) => BODY[b][0]);
const stand = Float32Array.from(names.flatMap((b) => [0, 0, 0, 1, BODY[b][1], BODY[b][2], BODY[b][3], 0]));
const gap = (p: Float32Array, a: number, b: number): number => Math.hypot(p[a * 8 + 4] - p[b * 8 + 4], p[a * 8 + 5] - p[b * 8 + 5], p[a * 8 + 6] - p[b * 8 + 6]);
const throws: [string, number[], number[], number][] = [
  ['thrown back', [0, upFor(0.7), -5], [0, 0, -3], 0.5], ['thrown forward', [0, upFor(0.7), 4], [0, 0, 3], -1], ['swept', [3, upFor(1), 1], [-2, 0, 0], 2],
  ['dies on its back', [0, 0.3, -0.9], [0, 0, -1.2], 0.5], ['dies on its front', [0.1, 0.3, 0.5], [0.1, 0, 1.2], -0.5], ['a Whirlwind', [4, upFor(2.5), 3], [5, 0, 4], 5],
];

describe('step 150: ragdolls', () => {
  const grounds: [string, (x: number, z: number) => number][] = [['flat', () => 0], ['a slope', (x, z) => 0.3 * x - 0.35 * z]];
  for (const [where, ground] of grounds) for (const [name, vel, tip, spin] of throws) it(`${name}, ${where}: no stretching, nothing under the ground, at rest in time`, () => {
    const r = startTumble(rig, stand, vel, tip, spin);
    const out = new Float32Array(stand.length);
    // The first frame is the pose it fell from.
    tumblePose(r, rig, out);
    for (let i = 0; i < out.length; i++) expect(Math.abs(out[i] - stand[i])).toBeLessThan(1e-4);
    let wasX = tumblePoints(r).slice(), jump = 0;
    for (let f = 0; f < 60 * 7; f++) {
      stepTumble(r, ground, null, 0);
      const x = tumblePoints(r);
      if (f > 0) for (let i = 0; i < x.length; i++) jump = Math.max(jump, Math.abs(x[i] - wasX[i]) * 60);
      wasX = x.slice();
      for (let i = 0; i < x.length / 3; i++) {
        expect(Number.isFinite(x[i * 3])).toBe(true);
        expect(x[i * 3 + 1] - ground(x[i * 3], x[i * 3 + 2])).toBeGreaterThan(tumbleRadius(i) - 0.06);
      }
      tumblePose(r, rig, out);
      names.forEach((b, i) => { const p = rig.parents[i]; if (p >= 0) expect(Math.abs(gap(out, i, p) - gap(stand, i, p)), b).toBeLessThan(1e-4); });
    }
    expect(jump).toBeLessThan(30);
    // Lying down: the hips and chest near the ground.
    const x = tumblePoints(r);
    for (const i of [0, 1, 2]) expect(x[i * 3 + 1] - ground(x[i * 3], x[i * 3 + 2])).toBeLessThan(0.45);
    if (where === 'flat') expect(r.still).toBeGreaterThan(0.5);
  });

  it('step 207: nobody lands in the splits, and a robe holds the legs closer', () => {
    for (const [name, vel, tip, spin] of throws) for (let k = 0; k < 6; k++) for (const robe of [false, true]) {
      const r = startTumble(rig, stand, vel, tip, spin, (i) => Math.sin(i * 7.3 + k * 2.1), robe), out = new Float32Array(stand.length);
      for (let f = 0; f < 300; f++) stepTumble(r, () => 0, null, 0);
      tumblePose(r, rig, out);
      const at = (b: string): number => names.indexOf(b);
      expect(gap(out, at('calf_l'), at('calf_r')), name).toBeLessThan(robe ? 0.38 : 0.58);
      expect(gap(out, at('foot_l'), at('foot_r')), name).toBeLessThan(robe ? 0.5 : 0.88);
    }
  });
  it('getting up starts as it lies, ends in the clip, and keeps every bone its length', () => {
    const r = startTumble(rig, stand, [0, 2, -4], [0, 0, -2], 0.4);
    for (let f = 0; f < 90; f++) stepTumble(r, () => 0, null, 0);
    const lying = tumblePose(r, rig, new Float32Array(stand.length));
    const up = clipPose(stand, rig.cols, 0, 0, 0, 0, 0, 0, 0), out = new Float32Array(stand.length);
    risePose(rig, lying, up, 1, out);
    out.forEach((v, i) => expect(Math.abs(v - stand[i])).toBeLessThan(1e-4));
    for (let w = 0; w <= 1; w += 0.05) {
      risePose(rig, lying, up, w, out);
      names.forEach((b, i) => {
        const p = rig.parents[i];
        if (p >= 0) expect(Math.abs(gap(out, i, p) - gap(stand, i, p)), b).toBeLessThan(1e-4);
        expect(out[i * 8 + 5]).toBeGreaterThan(-0.03);
      });
    }
  });

  it('twenty at once cost well under 2 ms a frame', () => {
    const rs = Array.from({ length: 20 }, (_, i) => startTumble(rig, stand, [i % 3, 3, -4], [0, 0, -2], 0.4));
    const out = new Float32Array(stand.length);
    for (let f = 0; f < 60; f++) for (const r of rs) { stepTumble(r, () => 0, null, 0); tumblePose(r, rig, out); }
    let best = Infinity;
    for (let f = 0; f < 60; f++) {
      const t0 = performance.now();
      for (const r of rs) { stepTumble(r, () => 0, null, 0); tumblePose(r, rig, out); }
      best = Math.min(best, performance.now() - t0);
    }
    console.log(`20 ragdolls: ${best.toFixed(2)} ms a frame`);
    expect(best).toBeLessThan(2);
  });
});
