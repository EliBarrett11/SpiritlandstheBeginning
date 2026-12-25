import { describe, expect, it } from 'vitest';
import { buildBisonHuts } from '../src/render/bisonHut';
import { buildLionHuts } from '../src/render/lionHut';
import { buildOwlHuts } from '../src/render/owlHut';
import { buildSerpentHuts } from '../src/render/serpentHut';
import { DOOR_H, LODS } from '../src/render/hutKit';
import { TRIBE_ARTS, TRIBE_ATLAS } from '../src/render/tribeArt';

describe.each([['Bison', buildBisonHuts], ['Lion', buildLionHuts], ['Serpent', buildSerpentHuts], ['Owl', buildOwlHuts]] as const)('the %s Huts: small, annex, large', (tribe, build) => {
  const models = build();

  it('every detail level is lighter than the one before, and none has a broken corner', () => {
    models.forEach((row, m) => {
      expect(row.length).toBe(LODS);
      const tris = row.map((h) => h.opaque.triangles + h.cutout.triangles + h.decal.triangles);
      console.info(`[${tribe} huts]`, m, tris.join(' / '));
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
      const door = models[m][0].parts.find((p) => p.name === (tribe === 'Bison' ? 'crossbar' : 'lintel'))!;
      expect(door.minY).toBeGreaterThan(DOOR_H);
    }
  });
});

it('the tribes\' painted pieces are numbered in the order buildings.ts reads them and lie inside the atlas, clear of each other', () => {
  const all = TRIBE_ARTS.flatMap((a) => Object.values(a));
  all.forEach((a, k) => {
    expect(a.id).toBe(k + 5);
    const [x, y, w, h] = a.rect;
    expect(x + w).toBeLessThanOrEqual(TRIBE_ATLAS[0]);
    expect(y + h).toBeLessThanOrEqual(TRIBE_ATLAS[1]);
    for (const b of all.slice(k + 1)) expect(x + w <= b.rect[0] || b.rect[0] + b.rect[2] <= x || y + h <= b.rect[1] || b.rect[1] + b.rect[3] <= y, `${a.id} on ${b.id}`).toBe(true);
  });
});
