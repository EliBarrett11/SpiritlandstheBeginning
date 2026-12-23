import { describe, expect, it } from 'vitest';
import { CLASSIC, EMBERLEAF, PLANET_PRESETS } from '../src/sim/planetSettings';
import { EMBER_MARKS } from '../src/sim/ember';
import { pointIndex } from '../src/sim/cube';
import { KIND_OLD_GIANT } from '../src/sim/boulders';
import { EMBERWOOD, isElder, OLD_GIANT, PINE } from '../src/sim/trees';
import { World } from '../src/sim/world';

const AUTUMN = PLANET_PRESETS.find((p) => p.name === 'Autumn Woods')!.settings;

describe('step 95: Emberleaf landmarks (rules)', () => {
  it('a planet without Emberleaf has none, and keeps its Old Giant pine', () => {
    const w = new World(1, CLASSIC);
    expect(w.terrain.ember).toBeNull();
    expect(w.trees.old).toBeGreaterThanOrEqual(0);
    expect(w.trees.species[w.trees.old]).toBe(PINE);
    expect(isElder(w.trees)).toBe(false);
  });

  for (const seed of [1, 2])
    it(`Autumn Woods ${seed}: the Crimson Elder in its clearing, hollows and rings`, () => {
      const w = new World(seed, AUTUMN);
      const T = w.trees, o = T.old;
      expect(isElder(T)).toBe(true);
      expect(T.species[o]).toBe(EMBERWOOD);
      expect(w.terrain.terrainAt(T.face[o], pointIndex(T.i[o], T.j[o]))).toBe(EMBERLEAF);
      // It can't be felled, its roots block the way, and no other tree stands under its crown.
      expect(w.units.woods.hasWork(o)).toBe(false);
      expect(Array.from(w.boulders.kind).filter((k) => k === KIND_OLD_GIANT).length).toBe(1);
      const u = (OLD_GIANT.elderClearM * Math.hypot(T.pos[o * 3], T.pos[o * 3 + 1], T.pos[o * 3 + 2])) / 200;
      for (let t = 0; t < T.count - T.wild; t++) if (t !== o) expect(Math.hypot(T.pos[t * 3] - T.pos[o * 3], T.pos[t * 3 + 1] - T.pos[o * 3 + 1], T.pos[t * 3 + 2] - T.pos[o * 3 + 2])).toBeGreaterThan(u * 0.98);

      const E = w.terrain.ember!;
      expect(E.hollows.length).toBe(EMBER_MARKS.hollows);
      expect(E.rings.length).toBe(EMBER_MARKS.rings);
      const g = w.units.graph;
      for (const m of E.hollows) {
        const H = w.terrain.heights[m.face];
        const c = H[pointIndex(m.ci, m.cj)];
        const rim = [[3, 0], [-3, 0], [0, 3], [0, -3]].map(([a, b]) => H[pointIndex(m.ci + a, m.cj + b)]);
        // (Step 98: the land moved a little with the village beaches; one hollow here now lies on a gentle rise.)
        expect(rim.reduce((a, b) => a + b) / 4 - c).toBeGreaterThan(80);
        // People in the leaves are hidden, and can walk in and out.
        const id = g.idOf[m.face][pointIndex(m.ci, m.cj)];
        expect(id).toBeGreaterThanOrEqual(0);
        expect(w.units.cover![id]).toBe(1);
        expect(w.units.cover![g.idOf[m.face][pointIndex(m.ci + 4, m.cj)]] ?? 0).toBe(0);
      }
      for (const m of [...E.hollows, ...E.rings]) {
        for (let t = 0; t < T.count - T.wild; t++) if (T.face[t] === m.face) expect((T.i[t] + 0.5 - m.ci) ** 2 + (T.j[t] + 0.5 - m.cj) ** 2).toBeGreaterThan((m.rCells + 0.4) ** 2);
        expect(w.terrain.lakes.level[m.face][pointIndex(m.ci, m.cj)]).toBe(0);
      }
    });

  it('the same seed makes the same landmarks; the Landmarks setting scales them', () => {
    const a = new World(3, AUTUMN), b = new World(3, AUTUMN);
    expect(a.checksum()).toBe(b.checksum());
    const none = new World(3, { ...AUTUMN, landmarks: 0 });
    expect(none.terrain.ember!.hollows.length + none.terrain.ember!.rings.length).toBe(0);
    expect(none.trees.old).toBe(-1);
  });
});
