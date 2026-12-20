import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { mistPoints, RIVERS } from '../src/sim/rivers';

/** Step 68: waterfalls where a river leaves a cliff's lip: a drop, a deep plunge pool, a wall, and hiding spray. */
describe('step 68: waterfalls', () => {
  it('most planets get a waterfall; each drops 3 m or more onto a deep plunge pool, with no ford at it', () => {
    let withFall = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const t = generateTerrain(seed);
      if (t.rivers.some((r) => r.falls.length > 0)) withFall++;
      for (const r of t.rivers)
        for (const f of r.falls) {
          expect(f.top - f.bottom).toBeGreaterThanOrEqual(RIVERS.fallCm - RIVERS.fallStepCm);
          expect(f.foot).toBeGreaterThan(f.lip);
          // The lip holds the top level; the foot is a pool out of anyone's depth.
          expect(t.lakes.level[r.face][r.path[f.lip]]).toBeGreaterThanOrEqual(f.top);
          expect(t.wet(r.face, r.path[f.foot])).toBeLessThan(-200);
          for (const fd of r.fords) expect(fd < f.lip - 1 || fd > f.foot + RIVERS.plungeCells).toBe(true);
        }
    }
    expect(withFall).toBeGreaterThanOrEqual(6);
  });

  it('the fall is a wall to walkers, and people in its spray are hidden from enemies until they attack', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 6, wood: 5 });
    w.step();
    w.step();
    const t = w.terrain, U = w.units, g = U.graph;
    const r = t.rivers.find((x) => x.falls.length > 0);
    expect(r).toBeDefined();
    const f = (r as NonNullable<typeof r>).falls[0];
    const rv = r as NonNullable<typeof r>;
    for (let n = f.lip; n <= f.foot; n++) expect(U.paths.blocked[g.idOf[rv.face][rv.path[n]]]).toBe(1);
    const mist = mistPoints(t.rivers);
    expect(mist.length).toBeGreaterThan(20);
    expect(U.cover).not.toBeNull();
    // Someone standing in the spray: an enemy doesn't see them as a foe; once they strike, it does.
    const a = U.list.find((u) => U.list.some((v) => U.hostile(u, v))) as (typeof U.list)[number];
    expect(a).toBeDefined();
    const b = U.list.find((u) => U.hostile(a, u)) as (typeof U.list)[number];
    const spot = g.idOf[mist[0].face][mist[0].k];
    const was = b.point;
    b.point = spot;
    b.swing = -1000;
    expect(U.hostile(a, b)).toBe(false);
    b.swing = w.tick;
    expect(U.hostile(a, b)).toBe(true);
    b.point = was;
    expect(U.hostile(a, b)).toBe(true);
  }, 60000);
});
