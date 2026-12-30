import { describe, expect, it } from 'vitest';
import { PIECES } from '../src/render/quakePlates';
import { back, bare, CAST_S, crests, heat, LAST, loose, OVER, RIFT_S, scars, shaking, sinking, SLAM, SUNK } from '../src/render/quakeRun';
import { PLATES } from '../src/render/swell';

describe("Earthshake's look", () => {
  it('the back reaches the spot just as her staff has struck', () => {
    expect(back(0.3).high).toBe(0);
    expect(back(SLAM).way).toBeGreaterThan(0.9);
    expect(back(CAST_S).way).toBe(1);
    expect(back(CAST_S + 0.4).high).toBe(0);
    for (let c = 0.1, last = 0; c < 2; c += 0.05) { const w = back(c).way; expect(w).toBeGreaterThanOrEqual(last); last = w; }
  });
  it('shakes for as long as the rules do, with a crest for each wave, never more than the ground can show', () => {
    expect(shaking(-0.1)).toBe(0);
    expect(shaking(LAST + 0.1)).toBe(0);
    for (let t = 0; t < LAST + 3; t += 0.05) {
      const c = crests(t, 10);
      expect(c.length).toBeLessThanOrEqual(3);
      for (const [d, h] of c) { expect(d).toBeLessThanOrEqual(13); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThanOrEqual(1); }
    }
  });
  it('breaks from the middle outward, is hot only once the rifts are open, and leaves nothing', () => {
    expect(loose(0, 0.4)).toBeGreaterThan(loose(1, 0.4));
    expect(loose(1, 2)).toBe(1);
    expect(heat(RIFT_S)).toBe(0);
    expect(heat(RIFT_S + 1)).toBeGreaterThan(0.5);
    expect([bare(OVER), scars(OVER), heat(OVER), sinking(SUNK)]).toEqual([0, 0, 0, 1]);
  });
  it('one plate for every row the ground has, and they fill the disc without lying over each other', () => {
    expect(PIECES.length).toBe(PLATES);
    let area = 0;
    for (const p of PIECES) area += Math.abs(p.ring.reduce((s, [x, z], i) => { const [u, v] = p.ring[(i + 1) % p.ring.length]; return s + x * v - u * z; }, 0)) / 2;
    expect(area).toBeGreaterThan(Math.PI * 0.85);
    expect(area).toBeLessThan(Math.PI);
  });
});
