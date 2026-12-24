import { describe, expect, it } from 'vitest';
import { buildBisonHuts } from '../src/render/bisonHut';
import { DOOR_H, LODS } from '../src/render/hutKit';

describe('the Bison Huts (?proof=1): small, annex, large', () => {
  const models = buildBisonHuts();

  it('every detail level is lighter than the one before, and none has a broken corner', () => {
    models.forEach((row, m) => {
      expect(row.length).toBe(LODS);
      const tris = row.map((h) => h.opaque.triangles + h.cutout.triangles + h.decal.triangles);
      console.info('[bison huts]', m, tris.join(' / '));
      for (let l = 1; l < LODS; l++) expect(tris[l], `model ${m} level ${l}`).toBeLessThan(tris[l - 1]);
      for (const h of row) for (const g of [h.opaque, h.cutout, h.decal]) for (const a of Object.values(g)) if (a instanceof Float32Array) expect(a.every(Number.isFinite)).toBe(true);
    });
  });

  it('nothing floats: every grounded part is sunk into the ground', () => {
    for (const row of models) for (const h of row) for (const p of h.parts) {
      if (!p.grounded) continue;
      expect(p.minY, p.name).toBeLessThanOrEqual(0.001);
      if (p.sink >= 0.1) expect(p.minY, `${p.name} sunk`).toBeLessThan(-0.06);
    }
  });

  it('the doors keep their height: one person', () => {
    for (const m of [0, 2]) {
      const door = models[m][0].parts.find((p) => p.name === 'crossbar')!;
      expect(door.minY).toBeGreaterThan(DOOR_H);
    }
  });
});
