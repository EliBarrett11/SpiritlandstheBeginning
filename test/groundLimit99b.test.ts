import { describe, expect, it } from 'vitest';
import { dirToFace } from '../src/render/terrainMath';
import { TerrainKindMap } from '../src/render/terrainKinds';
import { cleanSettings } from '../src/sim/planetSettings';
import { generateTerrain } from '../src/sim/terrain';

// Step 99b: all the terrains' weights live in one texture (three cube maps took the ground shader over WebGPU's limit
// of 16 textures, and the ground of a random planet was not drawn at High and Ultra).
describe('the terrain map in one texture', () => {
  const t = generateTerrain(3, cleanSettings({ mix: [2, 2, 2, 2, 2, 1, 1, 1, 1, 1] }));
  const m = new TerrainKindMap(t.map, t.shore);
  const img = m.map.image as unknown as { data: Uint8Array; width: number; depth: number };

  it('has six layers for each of the three groups', () => {
    expect(img.depth).toBe(18);
    expect(Object.values(m).filter((v) => (v as { isTexture?: boolean } | null)?.isTexture)).toHaveLength(1);
  });

  /** The shader's lookup (TerrainKindMap.spot and read), with the texture unit's bilinear filter. */
  const lookup = (d: number[], group: number, ch: number): number => {
    const x = -d[0], y = d[1], z = d[2], ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let face: number, sc: number, tc: number, ma: number;
    if (ax >= ay && ax >= az) [face, sc, tc, ma] = [x >= 0 ? 0 : 1, x >= 0 ? -z : z, -y, ax];
    else if (ay >= az) [face, sc, tc, ma] = [y >= 0 ? 2 : 3, x, y >= 0 ? z : -z, ay];
    else [face, sc, tc, ma] = [z >= 0 ? 4 : 5, z >= 0 ? x : -x, -y, az];
    const n = img.width, c = n - 2;
    const u = ((sc / ma) * 0.5 + 0.5) * c + 0.5, v = ((tc / ma) * 0.5 + 0.5) * c + 0.5;
    const i = Math.min(n - 2, Math.floor(u)), j = Math.min(n - 2, Math.floor(v)), fu = u - i, fv = v - j;
    const at = (a: number, b: number): number => img.data[(((group * 6 + face) * n + b) * n + a) * 4 + ch] / 255;
    return at(i, j) * (1 - fu) * (1 - fv) + at(i + 1, j) * fu * (1 - fv) + at(i, j + 1) * (1 - fu) * fv + at(i + 1, j + 1) * fu * fv;
  };

  it('gives back every terrain where the rules put it, across the cube edges too', () => {
    const N = 20000;
    const worst = [0, 0, 0];
    for (let k = 0; k < N; k++) {
      const y = 1 - (2 * k + 1) / N, r = Math.sqrt(1 - y * y), a = k * 2.399963;
      const d = [r * Math.cos(a), y, r * Math.sin(a)];
      const q = dirToFace(d[0], d[1], d[2], { face: 0, s: 0, t: 0 });
      worst[0] = Math.max(worst[0], Math.abs(lookup(d, 0, 0) - m.desertAt(q.face, q.s, q.t)));
      worst[1] = Math.max(worst[1], Math.abs(lookup(d, 1, 3) - m.stoneAt(q.face, q.s, q.t)));
      worst[2] = Math.max(worst[2], Math.abs(lookup(d, 2, 0) - m.saltAt(q.face, q.s, q.t)));
    }
    // (The terrains' own borders are baked per face, so a step of a few percent at a cube edge is in the source too.)
    for (const w of worst) expect(w).toBeLessThan(0.3);
    expect(worst[0]).toBeGreaterThan(0);
  });

  it('has no seam: the two sides of a cube edge read the same', () => {
    let worst = 0;
    for (let k = 0; k < 400; k++) {
      const s = -0.98 + (1.96 * k) / 399, e = 1e-6;
      for (const [p, q] of [[[1 + e, s, 1], [1, s, 1 + e]], [[1 + e, 1, s], [1, 1 + e, s]], [[s, 1 + e, -1], [s, 1, -1 - e]]]) {
        const u = (v: number[]): number[] => v.map((c) => c / Math.hypot(...v));
        for (const g of [0, 1, 2]) worst = Math.max(worst, Math.abs(lookup(u(p), g, 0) - lookup(u(q), g, 0)));
      }
    }
    expect(worst).toBeLessThan(0.06);
  });
});
