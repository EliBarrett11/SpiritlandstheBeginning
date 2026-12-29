import { describe, expect, it } from 'vitest';
import { EYES, FORE, HIND, mothGeometry, perch, wingAt } from '../src/render/mothShape';
import { APART, apart, BEATS, CRUMBLE_S, flap, flown, FLIGHT, GONE, hold, HOLD_S, lift, OVER, pressed, ring, settles, SING, SUNG, SWAY_S, sway, WAKES, woven } from '../src/render/tranceRun';

describe("Trance Song's look", () => {
  it('the notes fly as moths and are all in their places when the great one beats its wings', () => {
    expect(flown(SING, 0)).toBe(0);
    expect(flown(SUNG + FLIGHT, 1)).toBeCloseTo(1, 6);
    expect(woven(SING)).toBe(0);
    expect(woven(BEATS[0])).toBe(1);
    for (const b of BEATS) {
      expect(flap(b - 0.1)).toBeGreaterThan(flap(b + 0.05) + 0.8); // (raised, then driven down)
      expect(lift(b + 0.15)).toBeGreaterThan(lift(b - 0.08) + 0.3);
    }
    expect(apart(APART)).toBe(0);
    expect(apart(GONE)).toBe(1);
  });
  it('each beat sends a ring out and presses the pattern further; both are gone in the end', () => {
    BEATS.forEach((b, i) => {
      expect(ring(b, i).k).toBe(0);
      expect(ring(b + 0.2, i).k).toBeGreaterThan(0.4);
      expect(ring(b + 0.6, i).out).toBeGreaterThan(ring(b + 0.2, i).out);
      expect(ring(b + 1.2, i).k).toBe(0);
    });
    expect(pressed(BEATS[0] - 0.1).k).toBe(0);
    expect(pressed(BEATS[1]).drawn).toBeLessThan(pressed(BEATS[2] + 0.4).drawn);
    expect(pressed(BEATS[2] + 0.4).drawn).toBeCloseTo(1, 6);
    expect(pressed(OVER).k).toBe(0);
  });
  it('a moth sits on every head within two and a half seconds and holds until the last three', () => {
    for (const h of [0, 0.5, 1]) {
      expect(settles(0.5, h).way).toBe(0);
      expect(settles(2.5, h)).toEqual({ way: 1, shut: 1 });
      expect(hold(WAKES, h)).toBe(1);
      for (let l = 0; l < WAKES; l += 0.1) { expect(hold(l, h)).toBeGreaterThan(0); expect(hold(l, h)).toBeLessThanOrEqual(1); }
    }
    expect(HOLD_S).toBeGreaterThan(20);
    expect(CRUMBLE_S).toBeLessThan(WAKES);
  });
  it('they sway to both sides while the rules hold them still, and stand straight after', () => {
    const s = Array.from({ length: 24 }, (_, i) => sway((i / 24) * (SWAY_S + 0.4)));
    expect(Math.max(...s)).toBeGreaterThan(0.08);
    expect(Math.min(...s)).toBeLessThan(-0.08);
    expect(Math.abs(sway(0))).toBe(0);
    expect(Math.abs(sway(SWAY_S + 0.5))).toBe(0);
  });
  it('the moth is whole: its eyes lie on its wings, its places too, and no corner is lost', () => {
    for (const k of [FORE, HIND]) {
      const [x, z, r] = EYES[k], edge = Array.from({ length: 60 }, (_, i) => wingAt(k, i / 59, 1));
      expect(Math.min(...edge.map(([a, b]) => Math.hypot(a - x, b - z)))).toBeGreaterThan(r * 0.9);
    }
    let right = 0;
    for (let i = 0; i < 200; i++) { const [x, z] = perch(i, 200); expect(Math.hypot(x, z)).toBeLessThan(1.3); if (x > 0) right++; }
    expect(right).toBeGreaterThan(70);
    expect(right).toBeLessThan(130);
    const g = mothGeometry(3, 11, 5);
    for (const a of ['position', 'kind']) expect((g.attributes[a].array as Float32Array).every(Number.isFinite)).toBe(true);
    expect(g.index!.count / 3).toBeLessThan(500);
  });
});
