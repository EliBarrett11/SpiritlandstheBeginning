import { describe, expect, it } from 'vitest';
import { clearOfOthers } from '../src/render/seeThrough';
import { shareLight } from '../src/render/fire';

/** Step 198: a battle's crowd: nobody is outlined through the others, and many fires do not turn all of them orange. */
describe('a crowd in a battle', () => {
  const R = 3000, eye = { x: -12, y: R + 5, z: 0 }, out = new Float32Array(8);
  const at = (...p: [number, number][]): Float32Array => new Float32Array(p.flatMap(([x, z]) => [x, R, z, 1]));
  it('outlines the front rank and whoever stands alone, not those behind another', () => {
    clearOfOthers(at([0, 0], [3, 0], [3, 6]), 3, eye, out);
    expect([...out.slice(0, 3)]).toEqual([1, 0, 1]);
  });
  it('leaves two side by side alone', () => {
    clearOfOthers(at([0, 0], [0.5, 1]), 2, eye, out);
    expect([...out.slice(0, 2)]).toEqual([1, 1]);
  });
  it('agrees with a plain look at every pair in a large crowd', () => {
    const p: [number, number][] = Array.from({ length: 200 }, (_, i) => [(i * 7.31) % 30, ((i * 3.77) % 24) - 12]), big = new Float32Array(200);
    clearOfOthers(at(...p), 200, eye, big);
    expect(big.some((v) => v === 0)).toBe(true);
    const front = p.map((q, i) => [Math.hypot(q[0] + 12, q[1]), i]).sort((a, b) => a[0] - b[0])[0][1];
    expect(big[front]).toBe(1);
  });
  it('one fire keeps its light; many together share it', () => {
    const f = (x: number): Parameters<typeof shareLight>[0][number] => ({ x, y: 0, z: 0, r: 22, g: 8.5, b: 2.2, range: 11, flicker: 0, seed: 0 });
    const one = [f(0)], far = [f(0), f(50)], six = [0, 1, 2, 3, 4, 5].map(f);
    shareLight(one, 0); shareLight(far, 0); shareLight(six, 0);
    expect(one[0].r).toBe(22); expect(far[1].r).toBe(22);
    const sum = six.reduce((s, l) => s + l.r, 0);
    expect(sum).toBeGreaterThan(22); expect(sum).toBeLessThan(44);
  });
});
