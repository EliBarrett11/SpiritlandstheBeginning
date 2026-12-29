/** Step 58: what counts as a cut for dead blending (src/render/deadBlend.ts). */
import { describe, expect, it } from 'vitest';
import { BoneFade, poseCut, type LastPose } from '../src/render/deadBlend';

const side = (clip: string, t: number, hold = false) => ({ clip, t, hold });
const last = (a: string, at: number, b: string, bt: number, w: number, ah = false, bh = false): LastPose => ({ a, at, ah, b, bt, bh, w });
const dt = 1 / 60;

describe('step 58: dead blending spots cuts, not cross-fades', () => {
  it('a smooth cross-fade (weight moving a little each frame) is not a cut', () => {
    expect(poseCut(last('idle', 1, 'walk', 0.2, 0.3), { a: side('idle', 1 + dt), b: side('walk', 0.2 + dt), w: 0.33 }, dt)).toBe(false);
    // a loop wrapping round is fine
    expect(poseCut(last('walk', 1.09, 'walk', 1.09, 0), { a: side('walk', 0.01), b: side('walk', 0.01), w: 0 }, dt)).toBe(false);
  });
  it('a showing clip gone at once is a cut', () => {
    expect(poseCut(last('walk', 0.4, 'walk', 0.4, 0), { a: side('knocked-down', 0, true), b: side('knocked-down', 0, true), w: 0 }, dt)).toBe(true);
    expect(poseCut(last('idle', 2, 'chop', 0.5, 1), { a: side('idle', 2), b: side('idle', 2), w: 0 }, dt)).toBe(true);
  });
  it('a one-shot clip restarting is a cut; one running on is not', () => {
    expect(poseCut(last('idle', 1, 'shield-attack', 0.9, 1, false, true), { a: side('idle', 1), b: side('shield-attack', 0, true), w: 1 }, dt)).toBe(true);
    expect(poseCut(last('idle', 1, 'shield-attack', 0.5, 1, false, true), { a: side('idle', 1), b: side('shield-attack', 0.5 + dt, true), w: 1 }, dt)).toBe(false);
  });
  it('a clip with almost no weight leaving is not a cut', () => {
    expect(poseCut(last('idle', 1, 'walk', 0.2, 0.97), { a: side('run', 0.2), b: side('walk', 0.2 + dt), w: 0.99 }, dt)).toBe(false);
  });
});

describe('Step 207: what is held fades with the hand', () => {
  const pose = (turn: number, x: number): Float64Array => Float64Array.of(0, Math.sin(turn / 2), 0, Math.cos(turn / 2), x, 1, 0);
  const DT = 1 / 60, DUR = 0.18;
  it('starts where it was, never jumps, and ends in the new move', () => {
    const f = new BoneFade();
    let n = 0;
    for (; n < 5; n++) expect(f.step(pose(0, 0), n, 9, DUR, false, DT)).toBe(false);
    let x = 0, most = 0;
    for (let k = 0; k < 14; k++, n++) {
      f.step(pose(2, 1), n, k * DT, DUR, k === 0, DT);
      if (k === 0) expect(f.out[4]).toBeCloseTo(0, 6);
      most = Math.max(most, f.out[4] - x);
      x = f.out[4];
      expect(Math.hypot(f.out[0], f.out[1], f.out[2], f.out[3])).toBeCloseTo(1, 6);
    }
    expect(most).toBeLessThan(0.25);
    expect(x).toBeCloseTo(1, 6);
    expect(f.out[1]).toBeCloseTo(Math.sin(1), 6);
  });
  it('carries the old motion on, and turns the way it was turning', () => {
    const f = new BoneFade();
    for (let n = 0; n < 4; n++) f.step(pose(n * 0.05, n * 0.02), n, 9, DUR, false, DT);
    f.step(pose(0, 0), 4, 0, DUR, true, DT);
    f.step(pose(0, 0), 5, DT, DUR, false, DT);
    expect(f.out[4]).toBeGreaterThan(0.06);
    expect(f.out[1]).toBeGreaterThan(Math.sin(0.075));
  });
  it('does not fade from a pose it did not see', () => {
    const f = new BoneFade();
    f.step(pose(0, 0), 0, 9, DUR, false, DT);
    expect(f.step(pose(1, 1), 7, 0, DUR, true, DT)).toBe(false);
    expect(f.out[4]).toBe(1);
  });
});
