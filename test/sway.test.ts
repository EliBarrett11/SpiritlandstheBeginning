import { describe, expect, it } from 'vitest';
import { newSway, stepSway, SWAY_MAX } from '../src/render/sway';

const UP = { x: 0, y: 0, z: 0, w: 1 };
/** Runs a person along +Z (the way they face) at `speed` for `n` frames. */
function run(s = newSway(), speed = 0, n = 60, dt = 1 / 60, from = { f: 0, z: 0 }, q = UP): { s: ReturnType<typeof newSway>; f: number; z: number; peak: number; low: number } {
  let { f, z } = from, peak = -9, low = 9;
  for (let i = 0; i < n; i++) {
    z += speed * dt;
    stepSway(s, ++f, dt, 0, 0, z, q, 0, 0, 0);
    peak = Math.max(peak, s.lz);
    low = Math.min(low, s.lz);
  }
  return { s, f, z, peak, low };
}

describe('swinging clothes', () => {
  it('hang still on someone standing still', () => {
    const { s } = run(newSway(), 0, 120);
    expect(s.lx).toBe(0);
    expect(s.lz).toBe(0);
  });

  it('ease back in a run without jerks, and settle gently when they stop', () => {
    const a = run(newSway(), 0, 30);
    const b = run(a.s, 3.3, 180, 1 / 60, a);
    expect(b.s.lz).toBeLessThan(-0.25);
    expect(b.s.lz).toBeGreaterThan(-0.45);
    expect(Math.abs(b.s.lx)).toBeLessThan(1e-9);
    const c = run(b.s, 0, 60, 1 / 60, b);
    expect(c.peak).toBeLessThan(0.05); // hardly past straight down
    const d = run(c.s, 0, 300, 1 / 60, c);
    expect(Math.abs(d.s.lz)).toBeLessThan(0.01);
  });

  it('never jump: from standing to a run and back, no frame changes the lean\'s speed by much', () => {
    const s = newSway();
    let z = 0, last = 0, speed = 0, worst = 0;
    for (let i = 0; i < 360; i++) {
      // The rules move people ten times a second; a little unevenness between frames must not show.
      z += (i > 60 && i < 240 ? 3.3 : 0) * (1 / 60) * (i % 6 === 0 ? 1.3 : 0.94);
      stepSway(s, i, 1 / 60, 0, 0, z, UP, 0, 0, 0);
      const v = (s.lz - last) * 60;
      if (i > 0) worst = Math.max(worst, Math.abs(v - speed));
      speed = v;
      last = s.lz;
    }
    expect(worst).toBeLessThan(0.2);
  });

  it('lean in the person\'s own frame: running sideways to where they face swings the cloth to the side', () => {
    const h = Math.SQRT1_2; // turned to face +X, moving along +Z: to their right (-x)
    const { s } = run(newSway(), 3.3, 180, 1 / 60, { f: 0, z: 0 }, { x: 0, y: h, z: 0, w: h });
    expect(Math.abs(s.lz)).toBeLessThan(0.01);
    expect(s.lx).toBeGreaterThan(0.25);
  });

  it('stay steady and bounded at 10 frames a second and through sudden starts', () => {
    let r = run(newSway(), 0, 5, 0.1);
    for (let k = 0; k < 20; k++) {
      r = run(r.s, k % 2 ? 0 : 12, 4, 0.1, r);
      expect(Math.hypot(r.s.lx, r.s.lz)).toBeLessThanOrEqual(SWAY_MAX + 1e-9);
    }
  });

  it('start again at rest after a jump to a new place or a while out of sight', () => {
    const a = run(newSway(), 3.3, 120);
    stepSway(a.s, a.f + 1, 1 / 60, 50, 0, a.z, UP, 0, 0, 0);
    expect(a.s.lz).toBe(0);
    const b = run(newSway(), 3.3, 120);
    stepSway(b.s, b.f + 40, 1 / 60, 0, 0, b.z + 2, UP, 0, 0, 0);
    expect(b.s.lz).toBe(0);
  });
});
