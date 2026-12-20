import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { LAKES, restingLevel } from '../src/sim/lakes';
import { cubePos, pointIndex, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { classifyWater, LAKE } from '../src/sim/water';
import { ALIVE, DROWNED } from '../src/sim/units';

const M = SPHERE_UNITS / PLANET_RADIUS_M;
const S = GRID_N + 1;

/** Step 65: hill lakes: hollows above the sea holding their own water level. */
describe('step 65: hill lakes', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}: 1-3 lakes, above the sea, away from villages, shallow edge and deep middle`, () => {
      const t = generateTerrain(seed);
      // (Step 71: the Riven Gorge's stream lakes are held at a fixed level; they are tested in gorge71.)
      const lakes = t.lakes.list.filter((l) => !l.fixed);
      expect(lakes.length).toBeGreaterThanOrEqual(1);
      expect(lakes.length).toBeLessThanOrEqual(LAKES.count[1]);
      const vill = t.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
      const sea = classifyWater(t.heights);
      let shallow = 0, deep = 0;
      for (const l of lakes) {
        expect(l.level).toBeGreaterThan(0);
        expect(l.level).toBe(restingLevel(t.heights[l.face], l));
        const hs = t.heights[l.face];
        for (const k of l.points) {
          // Every lake point is above the sea (the sea's water map doesn't see it) and clear of the villages.
          expect(hs[k]).toBeGreaterThan(0);
          expect(sea.kind[l.face][k]).not.toBe(LAKE);
          const p = spherifyInt(cubePos(l.face, k % S, (k / S) | 0));
          for (const v of vill) expect(Math.hypot(p[0] - v[0], p[1] - v[1], p[2] - v[2]) / M).toBeGreaterThan(45 + 10);
          const w = t.wet(l.face, k);
          if (w < 0 && w >= -90) shallow++;
          if (w < -90) deep++;
        }
      }
      expect(shallow).toBeGreaterThan(0);
      expect(deep).toBeGreaterThan(0);
      // Lakes keep apart and off each other's points.
      for (let f = 0; f < 6; f++) for (let k = 0; k < FACE_POINTS; k++) if (t.lakes.owner[f][k]) expect(t.lakes.level[f][k]).toBeGreaterThan(0);
    });
  }

  it('nothing grows or stands in a lake; walkers keep out of its deep water; canoes never float on it', () => {
    const w = new World(1);
    const t = w.terrain;
    const U = w.units, g = U.graph;
    for (let k = 0; k < w.trees.count; k++) expect(t.lakes.level[w.trees.face[k]][pointIndex(w.trees.i[k], w.trees.j[k])]).toBe(0);
    for (let k = 0; k < w.boulders.count; k++) expect(t.lakes.level[w.boulders.face[k]][pointIndex(w.boulders.i[k], w.boulders.j[k])]).toBe(0);
    w.step();
    let deepPts = 0;
    for (const l of t.lakes.list)
      for (const k of l.points) {
        const id = g.idOf[l.face][k];
        if (t.wet(l.face, k) < -100) {
          deepPts++;
          expect(U.paths.blocked[id]).toBe(1);
        }
        expect(U.vessels.floats(id)).toBe(false);
      }
    expect(deepPts).toBeGreaterThan(0);
  }, 60000);

  it('a Kin pushed into deep lake water drowns', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 1, wander: false });
    w.step();
    const u = w.units.list.find((x) => x.type === 0 && x.state === ALIVE);
    expect(u).toBeTruthy();
    if (!u) return;
    const t = w.terrain, g = w.units.graph;
    const l = t.lakes.list[0];
    let best = l.points[0];
    for (const k of l.points) if (t.wet(l.face, k) < t.wet(l.face, best)) best = k;
    const id = g.idOf[l.face][best];
    u.p[0] = g.pos[id * 3]; u.p[1] = g.pos[id * 3 + 1]; u.p[2] = g.pos[id * 3 + 2];
    u.point = id;
    w.step();
    expect(u.state).toBe(DROWNED);
  }, 60000);

  it('the water follows the land: a lake filled in with earth dries up within a few seconds', () => {
    const w = new World(1);
    const t = w.terrain;
    const l = t.lakes.list[0];
    const was = l.level;
    expect(was).toBeGreaterThan(0);
    // Fill the whole bowl to its old water level plus a metre.
    for (const k of l.points.slice()) if (t.heights[l.face][k] < was + 100) t.setHeight({ face: l.face, i: k % S, j: (k / S) | 0 }, was + 100);
    let ticks = 0;
    while (l.level > 0 && ticks < 100) {
      w.step();
      ticks++;
    }
    expect(l.level).toBe(0);
    expect(ticks).toBeLessThanOrEqual(60);
    for (let k = 0; k < FACE_POINTS; k++) expect(t.lakes.level[l.face][k] === 0 || t.lakes.owner[l.face][k] !== 1).toBe(true);
  }, 60000);

  it('cutting a notch in the rim lowers the lake to the notch', () => {
    const w = new World(1);
    const t = w.terrain;
    const l = t.lakes.list[0];
    const hs = t.heights[l.face];
    const was = l.level;
    // A trench from the bowl's middle straight out past the search area, 1.5 m below the old water level.
    const cut = was - 150;
    for (let d = 0; d <= l.regionCells + 2; d++) {
      const k = pointIndex(l.ci + d, l.cj);
      if (hs[k] > cut) t.setHeight({ face: l.face, i: l.ci + d, j: l.cj }, cut);
    }
    for (let n = 0; n < 80; n++) w.step();
    expect(l.level).toBeLessThan(was - 100);
  }, 60000);
});
