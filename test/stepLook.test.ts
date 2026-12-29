/** Spirit Step's look: the pools, the drop through the water, the way under the ground and the leap out of it. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { SPELL_STEP } from '../src/sim/spells';
import { CAST_SOUNDS, LANDS } from '../src/render/happenings';
import { CAST_S, STEP_GONE, UNDER_S, divesAt, farPool, landsAt, lastDrop, leapsAt, nearPool, ownOf, reaches, river, stepBody, swayAt } from '../src/render/stepRun';
import { StepWorld, type StepScene } from '../src/render/stepWorld';
import { EFFECTS } from '../src/ui/effects';

const R = 200, at = (deg: number, off = 0): THREE.Vector3 => new THREE.Vector3(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), off / R).normalize().multiplyScalar(R + 2);

describe('Spirit Step\'s look', () => {
  it('opens the first pool under them before they go through, and the far one before they come out', () => {
    expect(nearPool(-CAST_S)).toEqual({ drawn: 0, open: 0, there: 0 });
    for (const own of [0, 0.5, 1]) {
      expect(nearPool(divesAt(own)).open).toBeGreaterThan(0.95);
      expect(farPool(leapsAt(own)).open).toBeGreaterThan(0.95);
      expect(farPool(landsAt(own)).open).toBeGreaterThan(0.9);
      expect(reaches(divesAt(own), own)).toBeGreaterThan(0.95); // (the reflection moves first)
    }
    expect(nearPool(1.5).open + farPool(3).open + nearPool(STEP_GONE).there + farPool(STEP_GONE).there + river(STEP_GONE).there).toBe(0);
  });
  it('takes each one down before the rules move them, hides them under the ground, and sets them down on it', () => {
    for (let i = 0; i <= 10; i++) {
      const own = i / 10;
      expect(stepBody(-CAST_S, own)).toEqual({ light: 0, there: 1, y: -0 });
      expect(stepBody(-0.001, own).there).toBe(0);
      expect(stepBody(0, own)).toMatchObject({ there: 0, y: -2.5 });
      let top = -9;
      for (let t = 0; t < 3; t += 0.01) { const b = stepBody(t, own); top = Math.max(top, b.y); expect(Math.abs(stepBody(t + 0.01, own).y - b.y)).toBeLessThan(0.15); }
      expect(top).toBeGreaterThan(0.3); expect(top).toBeLessThan(0.8);
      expect(stepBody(landsAt(own) + 0.01, own).y).toBe(0);
      expect(stepBody(STEP_GONE, own)).toEqual({ light: 0, there: 1, y: 0 });
    }
    expect(new Set([1, 2, 3, 4].map(ownOf)).size).toBe(4);
  });
  it('winds between the pools but leaves and meets each in its middle', () => {
    for (const L of [20, 50, 80]) { expect(Math.abs(swayAt(0, L))).toBe(0); expect(Math.abs(swayAt(L, L))).toBe(0); for (let s = 0; s <= L; s++) expect(Math.abs(swayAt(s, L))).toBeLessThan(1.75); }
    expect(lastDrop(0, false)).toBeNull();
    expect(lastDrop(1.5, false)).toBeGreaterThan(0);
  });
  it('clears the plants from the water, and leaves nothing behind when it is over or broken off', () => {
    const W = new StepWorld(6.3, () => 2, null, () => 1), cam = new THREE.PerspectiveCamera(), fire: never[] = [];
    cam.position.copy(at(5)).multiplyScalar(1.1);
    const scene = (t: number): StepScene => ({ key: 7, from: at(0), to: at(12), fwd: new THREE.Vector3(0, 1, 0), t, ones: [1, 2, 3].map((id) => ({ id, a: at(0, id), b: t < 0 ? null : at(12, id), now: t < 0 ? null : at(12, id), figure: null })) });
    const run = (from: number, to: number): void => { for (let t = from; t < to; t += 0.05) W.update(0.05, cam, [scene(t)], fire); };
    run(-CAST_S, -0.05);
    expect(W.hollows.length).toBe(2);
    expect(W.ways.length).toBe(1);
    run(0, UNDER_S);
    expect(W.blasts.length).toBe(1);
    run(UNDER_S, STEP_GONE);
    expect([W.hollows.length, W.ways.length, W.blasts.length]).toEqual([0, 0, 0]);
    // Broken off in the middle of the cast: it draws shut within a second.
    run(-CAST_S, -0.6);
    for (let i = 0; i < 20; i++) W.update(0.05, cam, [], fire);
    expect(W.counts.scenes).toBe(0);
    expect(W.hollows.length).toBe(0);
    W.group.traverse((o) => { if (/pool|river/.test(o.name)) expect(o.visible).toBe(false); });
  });
  it('has sounds of its own', () => {
    expect(CAST_SOUNDS[SPELL_STEP]).toBe('stillpool');
    expect(LANDS[SPELL_STEP]).toBe('upwater');
    for (const n of ['stillpool', 'upwater'] as const) expect(EFFECTS[n]).toBeDefined();
  });
});
