import { describe, expect, it } from 'vitest';
import { onWay, packSpeed, packWays, past } from '../src/render/veilRun';
import { GALLOP, POSES, wolfGeometry, wolfPoses } from '../src/render/wolfShape';

const at = (w: ReturnType<typeof packWays>[number], s: number): { x: number; y: number } => { const p = { x: 0, y: 0 }; onWay(w, s, p); return p; };

describe("Mist Veil's look", () => {
  it('runs the pack from her to those she hides and once right round them, without a jump', () => {
    for (const [sx, sy] of [[30, 0], [-12, 20], [2, 1], [0, 0]]) for (const w of packWays(sx, sy, 6, 7)) {
      let p = at(w, 0), round = 0;
      const n = 600;
      for (let i = 1; i <= n; i++) {
        const q = at(w, (w.all * i) / n);
        expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThan((w.all / n) * 1.6);
        if ((w.all * i) / n > w.straight) round += Math.atan2(p.x * q.y - p.y * q.x, p.x * q.x + p.y * q.y);
        p = q;
      }
      expect(Math.abs(round)).toBeGreaterThan(6.2);
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(w.r, 1); // (round them, never through)
    }
  });

  it('starts round her in a loose arrowhead, no two on one spot', () => {
    const W = packWays(30, 0, 6, 7);
    for (const a of W) {
      expect(Math.hypot(a.sx - 30, a.sy)).toBeLessThan(6);
      for (const b of W) if (a !== b) expect(Math.hypot(a.sx - b.sx, a.sy - b.sy)).toBeGreaterThan(0.7);
    }
    for (const far of [0, 20, 200]) { expect(packSpeed(far)).toBeGreaterThanOrEqual(9); expect(packSpeed(far)).toBeLessThanOrEqual(23); }
  });

  it('goes round trees and leaps rocks', () => {
    const p = { x: 0.3, y: 0 };
    expect(past(p, [{ x: 0, y: 0, r: 0.5, high: 0 }])).toBe(0);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(1.4, 5);
    const q = { x: 0.3, y: 0 };
    expect(past(q, [{ x: 0, y: 0, r: 0.5, high: 0.6 }])).toBeCloseTo(1, 5);
    expect(q).toEqual({ x: 0.3, y: 0 });
    expect(past({ x: 9, y: 0 }, [{ x: 0, y: 0, r: 0.5, high: 0.6 }])).toBe(0);
  });

  it('has a wolf whose gallop goes round without a jump, and every number of it is one', () => {
    const g = wolfGeometry(0.04), n = g.attributes.position.count, P = wolfPoses(g), per = P.length / POSES / n;
    expect(Number.isInteger(per)).toBe(true);
    expect(P.every(Number.isFinite)).toBe(true);
    const apart = (a: number, b: number): number => { let far = 0; for (let i = 0; i < n; i++) { const o = (a * n + i) * per, k = (b * n + i) * per; far = Math.max(far, Math.hypot(P[o] - P[k], P[o + 1] - P[k + 1], P[o + 2] - P[k + 2])); } return far; };
    let most = 0;
    for (let k = 1; k < GALLOP; k++) most = Math.max(most, apart(k - 1, k));
    expect(apart(GALLOP - 1, 0)).toBeLessThan(most * 1.3);
    expect(most).toBeLessThan(0.45);
  });
});
