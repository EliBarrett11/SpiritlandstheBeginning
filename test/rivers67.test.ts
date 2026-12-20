import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { RIVERS } from '../src/sim/rivers';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const S = GRID_N + 1;

/** Steps 66-67: rivers from the hills to the sea: a deep round channel, banks above the water, fords to cross. */
describe('step 67: deep rivers', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}: rivers run from a spring to the sea, clear of villages, deep with shallow fords`, () => {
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
        let wade = 0, deep = 0, over = 0;
        for (const k of r.points) {
          const w = t.wet(r.face, k);
          if (w < 0 && w >= -90) wade++;
          if (w < -150) deep++;
        }
        // The middle of the channel is out of a man's depth along most of the river.
        for (let n = RIVERS.springCells; n < r.path.length - RIVERS.mouthCells; n++) {
          if (r.surface[n] <= 0) continue;
          let nearFord = false;
          for (const f of r.fords) if (Math.abs(f - n) <= RIVERS.fordHalfLen + 1) nearFord = true;
          if (!nearFord) expect(t.wet(r.face, r.path[n])).toBeLessThan(-90);
        }
        expect(wade).toBeGreaterThan(4);
        expect(deep).toBeGreaterThan(r.path.length / 2);
        // No spilling: water never stands over a dry neighbour beside it (the banks are above the water). Only a
        // few points where the river drops fast (rapids, the water steps between line points) may touch lower land.
        const lv = t.lakes.level[r.face];
        const held = new Set(r.points);
        let inWater = 0;
        for (const k of r.points) {
          if (hs[k] >= lv[k] - 10) continue;
          inWater++;
          const i = k % S, j = (k / S) | 0;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const q = pointIndex(i + di, j + dj);
            if (held.has(q) || hs[q] <= 0 || t.lakes.owner[r.face][q] !== 0) continue;
            if (hs[q] < lv[k] - 10) over++;
          }
        }
        expect(over).toBeLessThanOrEqual(Math.max(2, Math.trunc(inWater / 25)));
      }
    });
  }

  it('walkers can cross only at the fords, nothing grows in the water', () => {
    const w = new World(1);
    const t = w.terrain, U = w.units, g = U.graph;
    w.step();
    for (let k = 0; k < w.trees.count; k++) {
      const f = w.trees.face[k], q = pointIndex(w.trees.i[k], w.trees.j[k]);
      expect(t.lakes.under(f, q, t.heights[f][q])).toBe(false);
    }
    let fordsOpen = 0, fords = 0, deepBlocked = 0;
    for (const r of t.rivers) {
      for (const f of r.fords) {
        if (r.surface[f] <= 0) continue;
        fords++;
        if (U.paths.blocked[g.idOf[r.face][r.path[f]]] === 0) fordsOpen++;
      }
      // Between the spring and the mouth, the line is blocked everywhere but at the fords: a wall to walkers.
      for (let n = RIVERS.springCells; n < r.path.length - RIVERS.mouthCells; n++) {
        if (r.surface[n] <= 0) continue;
        let nearFord = false;
        for (const f of r.fords) if (Math.abs(f - n) <= RIVERS.fordHalfLen + 1) nearFord = true;
        if (nearFord) continue;
        expect(U.paths.blocked[g.idOf[r.face][r.path[n]]]).toBe(1);
        deepBlocked++;
      }
    }
    expect(fordsOpen).toBe(fords);
    expect(deepBlocked).toBeGreaterThan(20);
  }, 60000);
});
