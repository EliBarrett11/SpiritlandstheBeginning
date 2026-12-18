/**
 * Step 44: the planet grows with the tribes in the match (1v1 200 m, 3 tribes 245 m, 4 tribes 285 m), set at boot before
 * the game's modules load. Each size: villages a tetrahedron apart (about 1.91 radii), the rules and the AI run.
 */
import { describe, expect, it, vi } from 'vitest';

describe('step 44: planet size by tribes', () => {
  it('planetFor: 1v1 stays 200 m; cells stay about 3 m; grids fit the terrain LOD and tree buckets', async () => {
    const { planetFor, PLANET_SIZES } = await import('../src/sim/planetConstants');
    expect(planetFor(2)).toMatchObject({ radiusM: 200, grid: 104 });
    expect(planetFor(1).radiusM).toBe(200);
    expect(planetFor(3).radiusM).toBe(245);
    expect(planetFor(4).radiusM).toBe(285);
    expect(planetFor(9).radiusM).toBe(285);
    for (const p of PLANET_SIZES) {
      const cell = (Math.PI / 2) * p.radiusM / p.grid;
      expect(cell).toBeGreaterThan(2.85);
      expect(cell).toBeLessThan(3.1);
      expect(p.grid % 8).toBe(0);
      expect(p.grid % 4).toBe(0);
      // about the same land per tribe as the 1v1 planet
      expect(p.radiusM ** 2 / p.tribes).toBeGreaterThan(19000);
      expect(p.radiusM ** 2 / p.tribes).toBeLessThan(21000);
    }
  });

  for (const tribes of [3, 4]) {
    it(`the ${tribes}-tribe planet: villages spread with the radius, and a free-for-all plays`, async () => {
      vi.resetModules();
      const pc = await import('../src/sim/planetConstants');
      const p = pc.planetFor(tribes);
      pc.setPlanetSize(p.radiusM, p.grid);
      const { World } = await import('../src/sim/world');
      const { Rival, NORMAL, nearestSide } = await import('../src/ai/rival');
      const { cubeToDir } = await import('../src/render/terrainMath');
      const w = new World(1);
      expect(w.terrain.villages).toHaveLength(4);
      expect(w.terrain.heights[0].length).toBe((p.grid + 1) ** 2);
      const d = w.terrain.villages.map((v) => { const o = [0, 0, 0]; cubeToDir(v.face, v.i, v.j, o); return o; });
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
        const arc = Math.acos(Math.max(-1, Math.min(1, d[a][0] * d[b][0] + d[a][1] * d[b][1] + d[a][2] * d[b][2]))) * p.radiusM;
        expect(arc / p.radiusM).toBeGreaterThan(1.6);
        expect(arc / p.radiusM).toBeLessThan(2.2);
      }
      const sides = [0, 1, 2, 3].slice(0, tribes);
      for (const v of sides) { w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 }); w.issue({ kind: 'spawnCaller', village: v }); }
      w.issue({ kind: 'startMatch', villages: sides });
      w.step();
      const rs = sides.map((v) => new Rival(w, v, NORMAL, nearestSide(w, v, sides)));
      for (let t = 0; t < 1200; t++) { for (const r of rs) r.step(); w.step(); }
      for (const r of rs) expect(r.log.placed.length).toBeGreaterThanOrEqual(1);
      pc.setPlanetSize(200, 104);
    });
  }
});
