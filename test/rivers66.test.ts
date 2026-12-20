import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { RIVERS } from '../src/sim/rivers';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const S = GRID_N + 1;

/** Step 66: rivers from the hills to the sea: wading-deep, with fords and deep pools. */
describe('step 66: rivers', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}: rivers run from a spring to the sea, clear of villages, wadeable with fords and pools`, () => {
      const t = generateTerrain(seed);
      expect(t.rivers.length).toBeGreaterThanOrEqual(seed === 3 ? 1 : 2);
      expect(t.rivers.length).toBeLessThanOrEqual(RIVERS.count[1]);
      const vill = t.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
      for (const r of t.rivers) {
        const hs = t.heights[r.face];
        // Reaches the shore; the water never runs uphill.
        expect(hs[r.path[r.path.length - 1]]).toBeLessThan(30);
        for (let n = 1; n < r.surface.length; n++) expect(r.surface[n]).toBeLessThanOrEqual(r.surface[n - 1]);
        expect(r.surface[0]).toBeGreaterThan(500);
        for (const k of r.path) {
          const p = spherifyInt(cubePos(r.face, k % S, (k / S) | 0));
          for (const v of vill) expect(Math.hypot(p[0] - v[0], p[1] - v[1], p[2] - v[2]) / M).toBeGreaterThan(RIVERS.villageM - 3);
        }
        // Fords are shallow across; somewhere there is wading water and somewhere a deep pool.
        for (const f of r.fords) {
          const k = r.path[f];
          if (r.surface[f] <= 0) continue;
          expect(t.wet(r.face, k)).toBeGreaterThanOrEqual(-RIVERS.fordCm - 15);
        }
        let wade = 0, deep = 0;
        for (const k of r.points) {
          const w = t.wet(r.face, k);
          if (w < 0 && w >= -90) wade++;
          if (w < -90) deep++;
        }
        expect(wade).toBeGreaterThan(10);
        expect(deep).toBeGreaterThan(0);
      }
    });
  }

  it('walkers can cross at a ford, nothing grows in the water, deep pools block walking', () => {
    const w = new World(1);
    const t = w.terrain, U = w.units, g = U.graph;
    w.step();
    for (let k = 0; k < w.trees.count; k++) {
      const f = w.trees.face[k], q = pointIndex(w.trees.i[k], w.trees.j[k]);
      expect(t.lakes.under(f, q, t.heights[f][q])).toBe(false);
    }
    let fordsOpen = 0, deepBlocked = 0;
    for (const r of t.rivers) {
      for (const f of r.fords) if (U.paths.blocked[g.idOf[r.face][r.path[f]]] === 0) fordsOpen++;
      for (const k of r.points) if (t.wet(r.face, k) < -120) { deepBlocked++; expect(U.paths.blocked[g.idOf[r.face][k]]).toBe(1); }
    }
    expect(fordsOpen).toBeGreaterThan(0);
    expect(deepBlocked).toBeGreaterThan(0);
  }, 60000);
});
