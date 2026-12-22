import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { CLASSIC, GREENWILD, SUNSCAR, cleanSettings } from '../src/sim/planetSettings';
import { KIND_ARCH, KIND_FIG, KIND_HOODOO, KIND_LOG, KIND_ROOT } from '../src/sim/boulders';
import { JUNGLE_MARKS, jungleCover } from '../src/sim/jungle';
import { SALT_PANS, SINGING_DUNE } from '../src/sim/desert';
import { pointIndex } from '../src/sim/cube';

const DUNE_WORLD = cleanSettings({ ...CLASSIC, mix: [0, 10, 0, 0, 0, 0, 0, 0, 0], water: 1 });
const WILD_GREEN = cleanSettings({ ...CLASSIC, mix: [0, 0, 10, 0, 0, 0, 0, 0, 0], water: 3 });

describe('step 87 (terrain types P9): desert and jungle landmarks', () => {
  it('desert planets: hoodoos and the Sky Arch stand on Sunscar; the Singing Dune and salt pans are carved', () => {
    let dunes = 0, pans = 0;
    for (const seed of [1, 2, 3, 4]) {
      const t = generateTerrain(seed, DUNE_WORLD);
      const d = t.desert!;
      if (d.singing) {
        dunes++;
        expect(d.singing.crest.length).toBeGreaterThan(0);
      }
      pans += d.saltPans.length;
      // A pan's floor is flat at its level.
      for (const p of d.saltPans) {
        for (let b = -p.rCells + 1; b < p.rCells; b++)
          for (let a = -p.rCells + 1; a < p.rCells; a++) {
            if (a * a + b * b >= (p.rCells - 1) ** 2) continue;
            expect(Math.abs(t.heights[p.face][pointIndex(p.ci + a, p.cj + b)] - p.levelCm)).toBeLessThanOrEqual(SALT_PANS.flatCm);
          }
      }
    }
    expect(dunes).toBeGreaterThanOrEqual(3);
    expect(pans).toBeGreaterThanOrEqual(4);
    const w = new World(1, cleanSettings({ ...CLASSIC, mix: [5, 5, 0, 0, 0, 0, 0, 0, 0] }));
    const b = w.boulders;
    let hoodoos = 0;
    for (let k = 0; k < b.count; k++)
      if (b.kind[k] === KIND_HOODOO || b.kind[k] === KIND_ARCH) {
        hoodoos++;
        expect(w.terrain.terrainAt(b.face[k], pointIndex(b.i[k], b.j[k]))).toBe(SUNSCAR);
      }
    expect(hoodoos).toBeGreaterThan(0);
    // Nothing grows on a salt pan.
    for (const p of w.terrain.desert!.saltPans)
      for (let k = 0; k < w.trees.count - w.trees.wild; k++)
        if (w.trees.face[k] === p.face) expect((w.trees.i[k] - p.ci) ** 2 + (w.trees.j[k] - p.cj) ** 2).toBeGreaterThan(p.rCells * p.rCells);
    expect(SINGING_DUNE.sightPct).toBeGreaterThan(100);
  }, 240000);

  it('Classic planets keep their landmarks where they always were (no desert or jungle landmarks)', () => {
    const t = generateTerrain(1, CLASSIC);
    expect(t.desert).toBeNull();
    expect(t.jungle).toBeNull();
    const w = new World(1, CLASSIC);
    let hoodoos = 0;
    for (let k = 0; k < w.boulders.count; k++) {
      if (w.boulders.kind[k] === KIND_HOODOO) hoodoos++;
      expect(w.boulders.kind[k]).toBeLessThan(KIND_LOG);
    }
    expect(hoodoos).toBeGreaterThan(0);
  }, 120000);

  it('jungle planets: the Green Spires, the Strangler Fig (a hollow with one way in), mossy trunks, root arches and flowers', () => {
    const w = new World(1, WILD_GREEN);
    const j = w.terrain.jungle!;
    expect(j.spires).not.toBeNull();
    expect(j.fig).not.toBeNull();
    expect(j.logs.length).toBe(JUNGLE_MARKS.logs);
    expect(j.roots.length).toBe(JUNGLE_MARKS.roots);
    expect(j.flowers.length).toBe(JUNGLE_MARKS.flowers);
    for (const f of j.flowers) expect(w.terrain.terrainAt(f.face, pointIndex(f.ci, f.cj))).toBe(GREENWILD);
    // The spires stand tall over the ground between them.
    const sp = j.spires!;
    const mid = w.terrain.heights[sp.face][pointIndex(sp.ci, sp.cj)];
    for (const p of sp.parts) expect(w.terrain.heights[sp.face][pointIndex(p.ci, p.cj)] - mid).toBeGreaterThan(1500);
    // Obstacles: the fig's wall has one slot open, each trunk a row of pieces, each root arch two feet.
    const count = (kind: number): number => { let n = 0; for (let k = 0; k < w.boulders.count; k++) if (w.boulders.kind[k] === kind) n++; return n; };
    expect(count(KIND_FIG)).toBe(JUNGLE_MARKS.figPieces - 1);
    expect(count(KIND_ROOT)).toBe(2 * JUNGLE_MARKS.roots);
    expect(count(KIND_LOG)).toBe(JUNGLE_MARKS.logs * (JUNGLE_MARKS.logCells * 2 + 1));
    // No tree in the fig's clearing; its hollow and the spires' spray hide people.
    const fg = j.fig!;
    for (let k = 0; k < w.trees.count - w.trees.wild; k++)
      if (w.trees.face[k] === fg.face) expect((w.trees.i[k] - fg.ci) ** 2 + (w.trees.j[k] - fg.cj) ** 2).toBeGreaterThan(JUNGLE_MARKS.figClearCells ** 2);
    const cover = jungleCover(j);
    expect(cover.some((c) => c.face === fg.face && c.k === pointIndex(fg.ci, fg.cj))).toBe(true);
    const g = w.units.graph;
    for (const c of cover) {
      const id = g.idOf[c.face][c.k];
      if (id >= 0) expect(w.units.cover![id]).toBe(1);
    }
    // The same every time.
    const again = generateTerrain(1, WILD_GREEN).jungle!;
    expect(again.fig).toEqual(j.fig);
    expect(again.spires).toEqual(j.spires);
  }, 240000);
});
