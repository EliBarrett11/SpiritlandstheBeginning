import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { HOTSPRINGS, onHotSprings } from '../src/sim/hotsprings';
import { FLYING } from '../src/sim/units';
import { FACE_POINTS } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';

describe('step 72: the Steaming Springs', () => {
  it('most planets get a field of hot pools and two geysers, bare of trees and rocks', () => {
    let have = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const t = generateTerrain(seed);
      const h = t.hotSprings;
      if (!h) continue;
      have++;
      expect(h.pools.length).toBeGreaterThanOrEqual(HOTSPRINGS.pools[0]);
      expect(h.poolPoints.length).toBeGreaterThanOrEqual(h.pools.length);
      expect(h.geysers.length).toBe(HOTSPRINGS.geysers);
      for (const g of h.geysers) {
        expect(g.period).toBeGreaterThanOrEqual(HOTSPRINGS.periodTicks[0]);
        expect(g.period).toBeLessThanOrEqual(HOTSPRINGS.periodTicks[1]);
      }
      // The pools are knee-deep under their level, the field is dry.
      const hs = t.heights[h.face];
      for (const p of h.pools) {
        const d = p.levelCm - hs[pointIndex(p.i, p.j)];
        expect(d).toBeGreaterThan(40);
        expect(d).toBeLessThan(120);
      }
      // No hill lake or river on it.
      for (let k = 0; k < FACE_POINTS; k++) if (onHotSprings(h, h.face, k)) expect(t.lakes.level[h.face][k]).toBe(0);
    }
    expect(have).toBeGreaterThanOrEqual(6);
    const w = new World(1);
    const h = w.terrain.hotSprings;
    if (!h) return;
    for (let k = 0; k < w.trees.count; k++) if (w.trees.face[k] === h.face) expect(onHotSprings(h, h.face, pointIndex(w.trees.i[k], w.trees.j[k]))).toBe(false);
    for (let k = 0; k < w.boulders.count; k++) if (w.boulders.face[k] === h.face) expect(onHotSprings(h, h.face, pointIndex(w.boulders.i[k], w.boulders.j[k]))).toBe(false);
  }, 60000);

  it('standing in a hot pool heals fast; a geyser throws whoever is on it', () => {
    const w = new World(1);
    const h = w.terrain.hotSprings;
    expect(h).not.toBeNull();
    if (!h) return;
    w.issue({ kind: 'spawnKin', village: 0, count: 2, wander: false });
    w.step();
    const [a, b] = w.units.list.filter((x) => x.type === 0 && x.state === 0);
    const g = w.units.graph;
    const pid = g.idOf[h.face][h.poolPoints[0] % FACE_POINTS];
    expect(w.units.hotPool?.[pid]).toBe(1);
    a.hp = 10;
    const start = a.hp;
    for (let n = 0; n < 50; n++) {
      a.p[0] = g.pos[pid * 3]; a.p[1] = g.pos[pid * 3 + 1]; a.p[2] = g.pos[pid * 3 + 2];
      a.point = pid;
      w.step();
    }
    // About 5 a second for 5 s (not the 1 a second, after 10 s unhurt, everywhere else).
    expect(a.hp - start).toBeGreaterThanOrEqual(20);
    // The geyser.
    const gy = h.geysers[0];
    let thrown = false;
    for (let n = 0; n <= gy.period + 1 && !thrown; n++) {
      b.p[0] = gy.pos[0] + 30; b.p[1] = gy.pos[1]; b.p[2] = gy.pos[2];
      w.step();
      thrown = b.state === FLYING;
    }
    expect(thrown).toBe(true);
  }, 60000);
});
