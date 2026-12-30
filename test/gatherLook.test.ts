/**
 * Last Gathering's new look (step 262): when its parts happen, and that the ring comes and goes with the rules'.
 */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { FireSource } from '../src/render/fireLight';
import { GatherFx, type GatherCast, type GatherRing } from '../src/render/gatherFx';
import { BURST, CALL_S, FIRST, FLY, LAST, RISE, SINK, beam, curtain, eyeCall, eyeOver, fill, inrush, left, pillar, reach, risen, starts, sunk, torn } from '../src/render/gatherRun';
import { spellSight } from '../src/render/spellSight';
import { stepBody } from '../src/render/stepFx';
import { LAND } from '../src/sim/spells';

const spot = (x: number, z: number): THREE.Vector3 => new THREE.Vector3(x / 200, 1, z / 200).normalize();
const at = spot(0, 0), her = spot(90, 0).multiplyScalar(203);
function made(): { fx: GatherFx; sparks: number[]; step: (casts: GatherCast[], ring: GatherRing | null, dt?: number) => FireSource[] } {
  const sparks = [0], fx = new GatherFx(() => { sparks[0]++; }, () => 3, null), cam = new THREE.PerspectiveCamera();
  cam.position.set(30, 225, 30); cam.lookAt(0, 203, 0); cam.updateMatrixWorld();
  return { fx, sparks, step: (c, r, dt = 0.1) => { const src: FireSource[] = []; fx.update(dt, cam, c, r, src); return src; } };
}
const ring = (t: number, ended = -1, wear = 0): GatherRing => ({ id: 7, at, r: 18, t, ended, wear });

describe('Last Gathering: its timing', () => {
  it('the eye is open and the rope has reached it before the staff comes down', () => {
    expect(eyeCall(0.5)).toBe(0);
    expect(eyeCall(CALL_S)).toBe(1);
    expect(reach(CALL_S - 0.5)).toBe(1);
  });
  it('the eye over the ring opens before anyone comes down out of it; they stand solid before the fight begins', () => {
    expect(eyeOver(FLY - 0.5)).toBe(1);
    expect(FLY).toBeLessThan(LAND.gather.holdTicks / 10);
    expect(stepBody(FLY + 0.2, FLY).there).toBe(1);
  });
  it('the stones break out one after another, stand a moment past their height, then still; fire climbs in them after that', () => {
    expect(starts(0, 26)).toBe(FIRST);
    expect(starts(13, 26)).toBeCloseTo(FIRST + LAST);
    expect(risen(1, 1)).toBe(0);
    expect(risen(1 + RISE, 1)).toBeGreaterThan(1);
    expect(risen(5, 1)).toBeCloseTo(1, 3);
    expect(fill(FIRST + LAST + 1.4)).toBe(1);
    expect(curtain(3)).toBe(1);
    expect(beam(20)).toBeLessThan(0.2);
  });
  it('at the end the light runs in, goes up, the sky tears open and the stones are gone', () => {
    expect(left(-1)).toBe(1);
    expect(left(BURST)).toBe(0);
    expect(inrush(BURST)).toBe(1);
    expect(pillar(BURST - 0.01)).toBe(0);
    expect(pillar(BURST + 0.07)).toBeGreaterThan(0.9);
    expect(torn(BURST + 2.6)).toBe(1);
    for (const own of [0, 0.5, 1]) expect(sunk(SINK, own)).toBeGreaterThan(0.99 - own);
    expect(sunk(1, 0)).toBe(0);
  });
});

describe('Last Gathering: what is drawn', () => {
  it('goes from her call to the ring to nothing', () => {
    const { fx, step } = made();
    for (let t = 0; t < CALL_S; t += 0.1) step([{ key: 1, feet: her, t, k: t / CALL_S }], null);
    expect(fx.counts.eyes).toBe(1);
    expect(fx.shake).toBeGreaterThan(0);
    expect(fx.blasts).toHaveLength(0);
    step([], ring(0));
    // The front runs out from where she struck; the eye over her and the one over the ring are both there.
    expect(fx.blasts).toHaveLength(1);
    expect(fx.counts.stones).toBeGreaterThanOrEqual(26);
    for (let t = 0.1; t < 8; t += 0.1) step([], ring(t));
    expect(fx.counts.eyes).toBe(1);
    const calm = step([], ring(8.1)), worn = step([], ring(130, -1, 1));
    expect(calm.length).toBeGreaterThan(4);
    expect(Math.max(...worn.map((s) => s.g / s.r))).toBeLessThan(Math.min(...calm.map((s) => s.g / s.r)));
    for (let d = 0; d < SINK + 0.2; d += 0.1) step([], ring(131 + d, d, 1));
    expect(fx.counts.stones).toBe(0);
    step([], null);
    for (let i = 0; i < 80; i++) step([], null);
    expect(fx.gloom).toBeLessThan(0.02);
    expect(fx.counts.eyes).toBe(0);
  });
  it('a call that is broken off brings no blow', () => {
    const { fx, step } = made();
    for (let t = 0; t < 2.5; t += 0.1) step([{ key: 1, feet: her, t, k: t / CALL_S }], null);
    step([], null);
    expect(fx.blasts).toHaveLength(0);
    expect(fx.counts.eyes).toBe(0);
  });
  it('shows, lights and shakes nothing where the player cannot see', () => {
    const { fx, sparks, step } = made(), sees = spellSight.sees;
    try {
      spellSight.sees = () => false;
      for (let t = 0; t < CALL_S; t += 0.1) expect(step([{ key: 1, feet: her, t, k: t / CALL_S }], null)).toHaveLength(0);
      for (let t = 0; t < 4; t += 0.1) { expect(step([], ring(t))).toHaveLength(0); expect(fx.blasts).toHaveLength(0); expect(fx.shake).toBe(0); }
      expect(fx.counts.eyes).toBe(0);
      expect(sparks[0]).toBe(0);
    } finally { spellSight.sees = sees; }
  });
});
