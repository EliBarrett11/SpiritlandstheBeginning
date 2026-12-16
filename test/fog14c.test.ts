// Step 14c: the fog map's texel layout matches the terrain's cube maps (volcanic.ts cubeTexel), so the post pass
// finds the right texel for each ground point.
import { describe, expect, it } from 'vitest';
import { texelDir, FOG_N } from '../src/render/fogMap';
import { cubeTexel } from '../src/render/volcanic';

describe('Step 14c: fog map layout', () => {
  it('texelDir is the inverse of cubeTexel on every face', () => {
    for (let f = 0; f < 6; f++)
      for (const [i, j] of [[0, 0], [5, 77], [63, 64], [127, 127], [100, 3]]) {
        const d = texelDir(f, i, j);
        expect(Math.hypot(...d)).toBeCloseTo(1, 9);
        const [g, ti, tj] = cubeTexel(d[0], d[1], d[2], FOG_N);
        expect(g).toBe(f);
        expect(ti).toBeCloseTo(i, 6);
        expect(tj).toBeCloseTo(j, 6);
      }
  });
});
