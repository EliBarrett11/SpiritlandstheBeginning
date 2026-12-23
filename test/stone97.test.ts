import { beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC, PLANET_PRESETS, STONECROWN } from '../src/sim/planetSettings';
import { FACE_POINTS } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';
import { GORGE } from '../src/sim/gorge';
import { STONE_MARKS } from '../src/sim/highlands';
import { KIND_CARVED, KIND_PERCH, KIND_STACK } from '../src/sim/boulders';
import { generateTerrain, walkReach } from '../src/sim/terrain';
import { World } from '../src/sim/world';

const HEIGHTS = PLANET_PRESETS.find((p) => p.name === 'Stone Heights')!.settings;
const count = (w: World, kind: number): number => Array.from(w.boulders.kind).filter((k) => k === kind).length;

describe('step 97: Stonecrown landmarks (rules)', () => {
  const worlds: World[] = [];
  beforeAll(() => {
    for (const seed of [1, 2, 3, 4]) worlds.push(new World(seed, HEIGHTS));
  }, 90000);

  it('a Classic planet has none of them, and keeps its gorge', () => {
    const w = new World(1, CLASSIC);
    expect(w.terrain.highland).toBeNull();
    for (const k of [KIND_STACK, KIND_CARVED, KIND_PERCH]) expect(count(w, k)).toBe(0);
    expect(w.terrain.gorge).toBeTruthy();
  });

  it("Eagle's Perch stands high over the land, sheer all round, and its top is reached on foot by the ledge", () => {
    for (const w of worlds) {
      const t = w.terrain, p = t.highland!.perch!;
      expect(p, `seed ${w.seed}`).toBeTruthy();
      const hs = t.heights[p.face];
      expect(t.terrainAt(p.face, pointIndex(p.ci, p.cj))).toBe(STONECROWN);
      expect(hs[pointIndex(p.ci, p.cj)]).toBe(p.topCm);
      for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) expect(p.topCm - hs[pointIndex(p.ci + a * (p.rCells + 1), p.cj + b * (p.rCells + 1))]).toBeGreaterThan(1000);
      const reach = walkReach(t.heights, t.villages);
      expect(reach[p.face * FACE_POINTS + pointIndex(p.ci, p.cj)], `seed ${w.seed} top`).toBe(1);
      // Only by the ledge: with the first half of the ledge cut away, the top is cut off.
      const walled = t.heights.map((h) => h.slice());
      for (let b = -7; b <= 7; b++)
        for (let a = -7; a <= 7; a++) {
          const y = b * p.di - a * p.dj;
          if (y >= 0 && a * a + b * b > 6) walled[p.face][pointIndex(p.ci + a, p.cj + b)] = -300;
        }
      expect(walkReach(walled, t.villages)[p.face * FACE_POINTS + pointIndex(p.ci, p.cj)], `seed ${w.seed} walled`).toBe(0);
    }
  });

  it('people on the top see twice as far, and one rock fang stands up there', () => {
    for (const w of worlds) {
      const p = w.terrain.highland!.perch!, g = w.units.graph;
      const id = g.idOf[p.face][pointIndex(p.ci, p.cj)];
      expect(w.units.stone[id]).toBe(3);
      expect(count(w, KIND_PERCH)).toBe(1);
      for (let t = 0; t < w.trees.count; t++) if (w.trees.face[t] === p.face) expect((w.trees.i[t] - p.ci) ** 2 + (w.trees.j[t] - p.cj) ** 2).toBeGreaterThan((p.rCells + 1) ** 2);
    }
    expect(STONE_MARKS.sightPct).toBe(200);
  });

  it('rock stacks and wind-carved boulders stand on the highlands; none at Landmarks "None"', () => {
    for (const w of worlds) {
      expect(count(w, KIND_STACK)).toBeGreaterThanOrEqual(STONE_MARKS.stacks - 2);
      expect(count(w, KIND_CARVED)).toBeGreaterThanOrEqual(STONE_MARKS.carved - 2);
      for (let k = 0; k < w.boulders.count; k++)
        if (w.boulders.kind[k] >= KIND_STACK) expect(w.terrain.terrainAt(w.boulders.face[k], pointIndex(w.boulders.i[k], w.boulders.j[k]))).toBe(STONECROWN);
    }
    const none = new World(1, { ...HEIGHTS, landmarks: 0 });
    expect(none.terrain.highland!.perch).toBeNull();
    for (const k of [KIND_STACK, KIND_CARVED, KIND_PERCH]) expect(count(none, k)).toBe(0);
  });

  it("the Riven Gorge's rock bridge can be walked over from rim to rim", () => {
    for (const w of worlds) {
      const t = w.terrain, g = t.gorge!;
      expect(g, `seed ${w.seed}`).toBeTruthy();
      const at = (p: number): number => pointIndex(g.ci + Math.round((-p * g.dy) / 1024), g.cj + Math.round((p * g.dx) / 1024));
      for (let p = -GORGE.deckCells; p < GORGE.deckCells; p++) expect(Math.abs(t.heights[g.face][at(p)] - t.heights[g.face][at(p + 1)]), `seed ${w.seed} ${p}`).toBeLessThan(200);
      expect(t.heights[g.face][at(0)] - g.floorCm).toBeGreaterThan(GORGE.minDepthCm);
      const reach = walkReach(t.heights, t.villages);
      for (const p of [-GORGE.deckCells, 0, GORGE.deckCells]) expect(reach[g.face * FACE_POINTS + at(p)]).toBe(1);
    }
  });

  it('on a mixed planet the Riven Gorge is cut in Stonecrown', () => {
    const mix = [4, 0, 0, 0, 0, 0, 0, 0, 6];
    let have = 0, inside = 0;
    for (const seed of [1, 2, 3, 4]) {
      const t = generateTerrain(seed, { ...CLASSIC, mix });
      if (!t.gorge) continue;
      have++;
      if (t.terrainAt(t.gorge.face, pointIndex(t.gorge.ci, t.gorge.cj)) === STONECROWN) inside++;
    }
    expect(have).toBeGreaterThanOrEqual(3);
    expect(inside).toBeGreaterThanOrEqual(have - 1);
  });

  it('same seed, same landmarks', () => {
    const a = generateTerrain(2, HEIGHTS), b = generateTerrain(2, HEIGHTS);
    expect(a.highland!.perch).toEqual(b.highland!.perch);
  });
});
