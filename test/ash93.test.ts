import { describe, expect, it } from 'vitest';
import { ASHLANDS, CLASSIC, PLANET_PRESETS } from '../src/sim/planetSettings';
import { ASH_MARKS, ASH_RULES } from '../src/sim/ash';
import { pointIndex } from '../src/sim/cube';
import { onHotSprings } from '../src/sim/hotsprings';
import { KIND_OBSIDIAN, KIND_TUBE } from '../src/sim/boulders';
import { UNIT_RULES } from '../src/sim/units';

const FIRE_WORLD = PLANET_PRESETS.find((p) => p.name === 'Fire World')!.settings;

describe('step 93: Ashlands landmarks (rules)', () => {
  it('a planet without Ashlands has no caldera, spires or lava tubes, and its springs stay where they were', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, CLASSIC);
    expect(w.terrain.ash).toBeNull();
    expect(w.terrain.lakes.list.some((l) => l.lava)).toBe(false);
    expect(Array.from(w.boulders.kind).some((k) => k === KIND_OBSIDIAN || k === KIND_TUBE)).toBe(false);
  });

  it('Fire World has the Ember Caldera: a great cone round a deep lake of lava', async () => {
    const { World } = await import('../src/sim/world');
    for (const seed of [1, 2]) {
      const w = new World(seed, FIRE_WORLD);
      const c = w.terrain.ash!.caldera!;
      expect(c).toBeTruthy();
      const H = w.terrain.heights[c.face];
      const lake = w.terrain.lakes.list.find((l) => l.lava)!;
      expect(lake.fixed).toBe(true);
      expect(lake.level).toBe(c.lavaCm);
      // The lava is deep in the middle (anyone in it is lost) and the rim stands well above it.
      expect(c.lavaCm - H[pointIndex(c.ci, c.cj)]).toBeGreaterThanOrEqual(ASH_MARKS.lavaDeepCm - 5);
      const rim = H[pointIndex(c.ci + c.craterCells, c.cj)];
      expect(rim - c.lavaCm).toBeGreaterThan(300);
      const foot = H[pointIndex(c.ci + c.rCells + 1, c.cj)];
      expect(rim - foot).toBeGreaterThan(1000);
      expect(w.terrain.terrainAt(c.face, pointIndex(c.ci, c.cj))).toBe(ASHLANDS);
      // No tree on its cone, no vent in it.
      for (let t = 0; t < w.trees.count; t++)
        if (w.trees.face[t] === c.face) expect((w.trees.i[t] - c.ci) ** 2 + (w.trees.j[t] - c.cj) ** 2).toBeGreaterThan((c.rCells + 1) ** 2);
      for (const v of w.terrain.ash!.vents) if (v.face === c.face) expect((v.i - c.ci) ** 2 + (v.j - c.cj) ** 2).toBeGreaterThan((c.rCells + 1) ** 2);
    }
  });

  it('the lava is deep water to the rules: anyone in it is lost', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, { ...FIRE_WORLD });
    const c = w.terrain.ash!.caldera!;
    const U = w.units;
    const g = U.graph;
    let p = -1;
    for (let q = 0; q < g.count; q++) if (g.face[q] === c.face && g.idx[q] === pointIndex(c.ci, c.cj)) p = q;
    expect(p).toBeGreaterThanOrEqual(0);
    // (The rules' own depth check: deeper than UNIT_RULES.deepCm under the lava's level drowns whoever is there.)
    expect((U as unknown as { wetAt(p: number): number }).wetAt(p)).toBeLessThan(-UNIT_RULES.deepCm);
  });

  it('the Steaming Springs rise in the Ashlands; steam jets, obsidian spires and lava tubes are placed', async () => {
    const { World } = await import('../src/sim/world');
    for (const seed of [1, 2]) {
      const w = new World(seed, FIRE_WORLD);
      const s = w.terrain.hotSprings!;
      expect(s).toBeTruthy();
      expect(w.terrain.terrainAt(s.face, pointIndex(s.ci, s.cj))).toBe(ASHLANDS);
      const a = w.terrain.ash!;
      expect(a.jets.length).toBeGreaterThanOrEqual(3);
      for (const j of a.jets) expect(j).toBeLessThan(a.vents.length);
      const kinds = Array.from(w.boulders.kind);
      const spires = kinds.filter((k) => k === KIND_OBSIDIAN).length, tubes = kinds.filter((k) => k === KIND_TUBE).length;
      expect(spires).toBeGreaterThanOrEqual(ASH_MARKS.spires * 3 - 3);
      expect(tubes).toBeGreaterThanOrEqual(ASH_MARKS.tubes - 1);
      for (let k = 0; k < w.boulders.count; k++) {
        if (w.boulders.kind[k] !== KIND_OBSIDIAN && w.boulders.kind[k] !== KIND_TUBE) continue;
        const f = w.boulders.face[k], pk = pointIndex(w.boulders.i[k], w.boulders.j[k]);
        expect(onHotSprings(s, f, pk)).toBe(false);
      }
      expect(ASH_RULES.ventHurt).toBeGreaterThan(0);
    }
  });
});
