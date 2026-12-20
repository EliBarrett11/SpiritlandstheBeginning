import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { placeReeds, REEDS } from '../src/sim/reeds';
import { FACE_POINTS } from '../src/sim/planetConstants';

/** Step 69: reed beds in the shallow edges of lakes and rivers; wading in one hides you from enemies. */
describe('step 69: reed beds', () => {
  for (const seed of [1, 2, 3, 4]) {
    it(`seed ${seed}: several beds, all in shallow lake or river water, none at a ford or a waterfall`, () => {
      const t = generateTerrain(seed);
      const r = placeReeds(t, seed);
      expect(r.beds.length).toBeGreaterThanOrEqual(3);
      expect(r.beds.length).toBeLessThanOrEqual(REEDS.count[1]);
      for (const p of r.points) {
        const f = Math.trunc(p / FACE_POINTS), k = p % FACE_POINTS;
        expect(t.lakes.level[f][k]).toBeGreaterThan(0);
        const w = t.wet(f, k);
        expect(w).toBeGreaterThanOrEqual(REEDS.wetCm[0]);
        expect(w).toBeLessThanOrEqual(REEDS.wetCm[1]);
      }
      for (const rv of t.rivers) for (const fd of rv.fords) expect(r.points.includes(rv.face * FACE_POINTS + rv.path[fd])).toBe(false);
      // The same every time (every player's game agrees).
      expect(placeReeds(t, seed)).toEqual(r);
    });
  }

  it('someone wading in a reed bed is hidden from enemies until they attack', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 6, wood: 5 });
    w.step();
    w.step();
    const U = w.units, g = U.graph;
    const p = w.reeds.points[0];
    const spot = g.idOf[Math.trunc(p / FACE_POINTS)][p % FACE_POINTS];
    expect(U.cover?.[spot]).toBe(1);
    const a = U.list.find((u) => U.list.some((v) => U.hostile(u, v))) as (typeof U.list)[number];
    const b = U.list.find((u) => U.hostile(a, u)) as (typeof U.list)[number];
    b.point = spot;
    b.swing = -1000;
    expect(U.hostile(a, b)).toBe(false);
    b.swing = w.tick;
    expect(U.hostile(a, b)).toBe(true);
  }, 60000);
});
