import { describe, expect, it } from 'vitest';
import { landLoops, smoothLoop } from '../src/render/borderLine';
import { World } from '../src/sim';

/** Step 194: the border of a tribe's land: closed, smooth, over the seams of the faces too. */
describe('step 194: the border line', () => {
  const g = new World(1).units.graph;
  const disc = (x: number, y: number, z: number, cos: number) => (p: number): boolean => {
    const l = Math.hypot(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]);
    return (g.pos[p * 3] * x + g.pos[p * 3 + 1] * y + g.pos[p * 3 + 2] * z) / l > cos;
  };
  // 30 m round, on a planet of 200 m: in the middle of a face, over an edge, over a corner.
  const cos = Math.cos(30 / 200), e = Math.SQRT1_2, c = 1 / Math.sqrt(3);
  it.each([['a face', 0, 0, 1], ['an edge', 0, e, e], ['a corner', c, c, c]] as const)('one closed ring round a patch over %s', (_n, x, y, z) => {
    const loops = landLoops(g, disc(x, y, z, cos));
    expect(loops.length).toBe(1);
    const s = smoothLoop(loops[0], 200, 1), n = s.length / 3;
    expect(n).toBeGreaterThan(150);
    let worst = 0;
    for (let k = 0; k < n; k++) {
      const at = (q: number): number[] => s.slice((q % n) * 3, (q % n) * 3 + 3);
      const [a, b, d] = [at(k), at(k + 1), at(k + 2)];
      expect(Math.acos(Math.min(1, a[0] * x + a[1] * y + a[2] * z)) * 200).toBeGreaterThan(27);
      expect(Math.acos(Math.min(1, a[0] * x + a[1] * y + a[2] * z)) * 200).toBeLessThan(32);
      const u = b.map((v, q) => v - a[q]), v = d.map((w, q) => w - b[q]);
      expect(Math.hypot(...u) * 200).toBeLessThan(1.3);
      worst = Math.max(worst, Math.acos(Math.min(1, u.reduce((t, w, q) => t + w * v[q], 0) / (Math.hypot(...u) * Math.hypot(...v)))));
    }
    // No corners: never more than about 10 degrees from one metre to the next.
    expect(worst).toBeLessThan(0.18);
  });
  it('two patches: two rings; a lone point is not drawn', () => {
    const a = disc(0, 0, 1, cos), b = disc(0, 0, -1, cos);
    expect(landLoops(g, (p) => a(p) || b(p)).length).toBe(2);
    const one = landLoops(g, (p) => p === 5000);
    expect(one.length).toBe(1);
    expect(smoothLoop(one[0], 200, 1)).toEqual([]);
  });
});
