import { describe, expect, it } from 'vitest';
import { DOOR_H, LODS } from '../src/render/hutKit';
import { buildSerpentModels, buildTribeBuildings, DRESSED_MODELS, DRESSED_TRIBES } from '../src/render/tribeDress';
import { MODEL } from '../src/render/hutKit';

const NAMES = ['campfire', 'circle', 'shield', 'ember', 'truth', 'shade', 'tower', 'dock', 'balloonHut'] as const;
// (The Serpent's come after its three Huts, apart from the finished tribes'.)
const finished = buildTribeBuildings(), all = [...finished, ...buildSerpentModels().slice(3)];
const row = (tribe: number, name: (typeof NAMES)[number]) => all[tribe * NAMES.length + NAMES.indexOf(name)];

describe('the Bison, Lion and Serpent lodges and other buildings', () => {
  it('stand in the order buildings.ts looks them up in', () => {
    expect(finished.length).toBe(DRESSED_TRIBES * DRESSED_MODELS.length);
    expect(all.length).toBe((DRESSED_TRIBES + 1) * DRESSED_MODELS.length);
    expect(NAMES.map((n) => MODEL[n])).toEqual([...DRESSED_MODELS]);
  });

  it('every detail level is lighter than the one before, and none has a broken corner', () => {
    all.forEach((models, m) => {
      expect(models.length).toBe(LODS);
      const tris = models.map((h) => h.opaque.triangles + h.cutout.triangles + h.decal.triangles);
      console.info(`[tribe buildings]`, Math.floor(m / NAMES.length), NAMES[m % NAMES.length], tris.join(' / '));
      for (let l = 1; l < LODS; l++) expect(tris[l], `${m} level ${l}`).toBeLessThan(tris[l - 1]);
      for (const h of models) for (const g of [h.opaque, h.cutout, h.decal]) for (const a of Object.values(g)) if (a instanceof Float32Array) expect(a.every(Number.isFinite)).toBe(true);
    });
  });

  it('nothing floats: every grounded part is sunk into the ground', () => {
    all.forEach((models, m) => {
      for (const h of models) for (const p of h.parts) {
        if (!p.grounded) continue;
        expect(p.minY, `${m} ${p.name}`).toBeLessThanOrEqual(0.001);
        if (p.sink >= 0.1) expect(p.minY, `${m} ${p.name} sunk`).toBeLessThan(-0.06);
      }
    });
  });

  it('the lodges keep a door one person high, and each wears its tribe\'s skull or head and banner', () => {
    for (let t = 0; t <= DRESSED_TRIBES; t++) {
      for (const n of ['shield', 'ember', 'truth'] as const) expect(row(t, n)[0].parts.find((p) => p.name === ['crossbar', 'lintel', 'lintel'][t])!.minY, n).toBeGreaterThan(DOOR_H);
      for (const n of NAMES) for (const want of [['great skull', 'lion head', 'carved snake head'][t], 'banner']) expect(row(t, n)[0].parts.some((p) => p.name === want), `${n} ${want}`).toBe(true);
    }
  });
});
