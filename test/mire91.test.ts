import { describe, expect, it } from 'vitest';
import { CLASSIC, MIREFEN, PLANET_PRESETS } from '../src/sim/planetSettings';
import { pointIndex } from '../src/sim/cube';
import { MIRE_MARKS } from '../src/sim/mire';
import { KIND_BOGOAK } from '../src/sim/boulders';

const MIRE_LANDS = PLANET_PRESETS.find((p) => p.name === 'Mire Lands')!.settings;

describe('step 91: Mirefen landmarks (rules)', () => {
  it('Classic keeps its hollow where it was and has no swamp landmarks', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, CLASSIC);
    expect(w.terrain.mire).toBeNull();
    expect(Array.from(w.boulders.kind).includes(KIND_BOGOAK)).toBe(false);
    // (Its Drowned Hollow, where one fits, still has its own fixed lake.)
    if (w.terrain.hollow) expect(w.terrain.hollow.levelCm).toBeGreaterThan(0);
  });

  it('moves the Drowned Hollow into the fen: a deep pit in the fen water, ringed by a bank', async () => {
    const { World } = await import('../src/sim/world');
    for (const seed of [1, 2]) {
      const w = new World(seed, MIRE_LANDS);
      const h = w.terrain.hollow!;
      expect(h).not.toBeNull();
      expect(h.levelCm).toBe(0);
      expect(w.terrain.terrainAt(h.face, pointIndex(h.ci, h.cj))).toBe(MIREFEN);
      // Too deep to wade in the middle: anyone in it drowns.
      expect(w.terrain.heights[h.face][pointIndex(h.ci, h.cj)]).toBeLessThan(-400);
      const p = w.units.graph.idOf[h.face][pointIndex(h.ci, h.cj)];
      if (p >= 0) {
        const g = w.units.graph;
        const pos = [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
        expect(w.units.deep(pos, p)).toBe(true);
      }
    }
  });

  it('carves the Lily Lagoon: a shallow round pool where people walk on the pads, unhidden, at full speed', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, MIRE_LANDS);
    const lg = w.terrain.mire!.lagoon!;
    expect(lg).not.toBeNull();
    expect(w.terrain.heights[lg.face][pointIndex(lg.ci, lg.cj)]).toBe(MIRE_MARKS.lagoonFloorCm);
    const g = w.units.graph;
    let pads = 0;
    for (let p = 0; p < g.count; p++) if (w.units.mire[p] === 2) pads++;
    expect(pads).toBeGreaterThan(40);
    // No trees on the pool or its bank.
    for (let t = 0; t < w.trees.count; t++)
      if (w.trees.face[t] === lg.face) expect((w.trees.i[t] - lg.ci) ** 2 + (w.trees.j[t] - lg.cj) ** 2).toBeGreaterThan((lg.rCells + 2) ** 2);
  });

  it('places bog-oak stumps on the fen, and mud pots and ghost-light spots', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, MIRE_LANDS);
    const B = w.boulders;
    let n = 0;
    for (let k = 0; k < B.count; k++) {
      if (B.kind[k] !== KIND_BOGOAK) continue;
      n++;
      expect(w.terrain.terrainAt(B.face[k], pointIndex(B.i[k], B.j[k]))).toBe(MIREFEN);
    }
    expect(n).toBeGreaterThanOrEqual(10);
    expect(w.terrain.mire!.pots.length).toBeGreaterThanOrEqual(5);
    expect(w.terrain.mire!.lights.length).toBeGreaterThanOrEqual(5);
  });

  it('is the same planet every time (same seed, same landmarks)', async () => {
    const { World } = await import('../src/sim/world');
    const a = new World(3, MIRE_LANDS), b = new World(3, MIRE_LANDS);
    expect(a.checksum()).toBe(b.checksum());
    expect(JSON.stringify(a.terrain.mire)).toBe(JSON.stringify(b.terrain.mire));
  });
});
