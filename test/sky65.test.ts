/**
 * Step 65: the Sky Stone (Elliott's design): Kin hammer a fallen star in its crater; about 2 minutes with 8 Kin it
 * breaks, an egg, and a Starwyrm hatches that hunts the releaser's enemies all over the planet for 3 minutes.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, pointIndex, SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, KIN, type Unit } from '../src/sim/units';
import { SKY_RULES } from '../src/sim/skystone';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const U = (w: World): any => w.units;
const kinOf = (w: World, v: number): Unit[] => w.units.list.filter((u) => u.type === KIN && u.village === v && u.state === ALIVE && u.role === 0);

function world(seed = 1, kin = 10): World {
  const w = new World(seed);
  for (const v of [0, 1]) w.issue({ kind: 'setupVillage', village: v, huts: 2, kin, wood: 2 });
  w.step();
  w.step();
  return w;
}

const mPer = (u: number): number => (u * PLANET_RADIUS_M) / SPHERE_UNITS;

/** Sends n Kin of village v to hammer (warped next to the stone first). */
function hammer(w: World, v: number, n: number): Unit[] {
  const S = w.units.sky!;
  const ks = kinOf(w, v).slice(0, n);
  w.issue({ kind: 'warp', ids: ks.map((k) => k.id), target: [S.p[0], S.p[1], S.p[2]] as [number, number, number] });
  w.step();
  w.issue({ kind: 'crack', ids: ks.map((k) => k.id) });
  return ks;
}

describe('step 65: the Sky Stone', () => {
  it('lies in a crater far from every village, as far from the first two', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = new World(seed);
      const S = w.units.sky!;
      expect(S).toBeTruthy();
      const g = w.units.graph;
      const ds = w.terrain.villages.map((c) => {
        const id = g.idOf[c.face][pointIndex(c.i, c.j)];
        return mPer(isqrt((g.pos[id * 3] - S.p[0]) ** 2 + (g.pos[id * 3 + 1] - S.p[1]) ** 2 + (g.pos[id * 3 + 2] - S.p[2]) ** 2));
      });
      for (const d of ds) expect(d).toBeGreaterThan(SKY_RULES.awayFromVillageCm / 100);
      expect(Math.abs(ds[0] - ds[1])).toBeLessThan(35);
      // The crater's middle is lower than its rim.
      expect(U(w).heightAt(S.point)).toBeLessThan(U(w).heightAt(g.nList[g.nStart[S.point]]) + 1);
    }
  });

  it('cracks in about 2 minutes with 8 Kin, then a Starwyrm hatches for them and hunts', () => {
    const w = world();
    const S = w.units.sky!;
    w.units.popCap = 1; // (no children: the people are counted)
    hammer(w, 0, 8);
    for (let k = 0; k < 1100; k++) w.step();
    expect(S.hatchedAt).toBe(-1);
    expect(S.work).toBeGreaterThan(SKY_RULES.needKinTicks * 0.8);
    for (let k = 0; k < 300 && S.hatchedAt < 0; k++) w.step();
    expect(S.hatchedAt).toBeGreaterThan(0);
    expect(S.releasedBy).toBe(0);
    expect(w.units.wyrms.length).toBe(1);
    // Asked again: refused.
    const ks = kinOf(w, 0).slice(0, 2);
    w.issue({ kind: 'crack', ids: ks.map((k) => k.id) });
    w.step();
    expect(ks.every((k) => k.actId !== SKY_RULES.actId)).toBe(true);
    // It hunts village 1's people wherever they are, never village 0's.
    const before0 = kinOf(w, 0).length, before1 = kinOf(w, 1).length;
    for (let k = 0; k < 600; k++) w.step();
    expect(w.units.wyrms[0].kills).toBeGreaterThan(0);
    expect(kinOf(w, 1).length).toBeLessThan(before1);
    expect(kinOf(w, 0).length).toBe(before0);
    // Gone after 3 minutes.
    for (let k = 0; k < SKY_RULES.wyrm.ticks; k++) w.step();
    expect(w.units.wyrms.length).toBe(0);
  });

  it('cracks for no one while two tribes hammer, and keeps the cracks', () => {
    const w = world();
    const S = w.units.sky!;
    hammer(w, 0, 4);
    for (let k = 0; k < 300; k++) w.step();
    const done = S.work;
    expect(done).toBeGreaterThan(0);
    void done;
    hammer(w, 1, 4);
    for (let k = 0; k < 30; k++) w.step();
    const both = S.work;
    expect(both).toBeLessThan(done + 200);
    for (let k = 0; k < 200; k++) w.step();
    expect(S.work).toBe(both);
  });
});
