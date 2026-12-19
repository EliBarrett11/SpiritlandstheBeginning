/** Step 58: what counts as a cut for dead blending (src/render/deadBlend.ts). */
import { describe, expect, it } from 'vitest';
import { poseCut, type LastPose } from '../src/render/deadBlend';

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
