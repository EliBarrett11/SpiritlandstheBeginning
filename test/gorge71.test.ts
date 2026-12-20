import { describe, expect, it } from 'vitest';
import { generateTerrain, walkReach } from '../src/sim/terrain';
import { GORGE } from '../src/sim/gorge';
import { FACE_POINTS } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';

// Which villages village 0 walks to on seeds 1-8 without the gorge (step 70 land).
const LINKS: Record<number, string> = { 1: '1110', 2: '1111', 3: '1111', 4: '1110', 5: '1000', 6: '1111', 7: '1110', 8: '1111' };

describe('step 71: the Riven Gorge', () => {
  it('most planets get one: a deep floor with a stream, one rock bridge, walls on both sides, and a way out at the ends', () => {
    let have = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const t = generateTerrain(seed);
      const g = t.gorge;
      if (!g) continue;
      have++;
      const hs = t.heights[g.face];
      const at = (a: number, p: number): number => pointIndex(g.ci + Math.round((a * g.dx - p * g.dy) / 1024), g.cj + Math.round((a * g.dy + p * g.dx) / 1024));
      // The stream lakes hold water.
      // (Its own: the fixed lakes along it; step 73's Drowned Hollow is a fixed lake too.)
      const streams = t.lakes.list.filter((l) => l.fixed && l.face === g.face && (l.ci - g.ci) ** 2 + (l.cj - g.cj) ** 2 <= g.halfLen * g.halfLen);
      expect(streams.length).toBe(2);
      for (const l of streams) expect(l.points.length).toBeGreaterThan(5);
      // Floor well below the land beside it, on both sides of the bridge.
      for (const a of [-(g.halfFloor - 1), g.halfFloor - 1]) {
        const floor = hs[at(a, 0)];
        expect(floor).toBeLessThanOrEqual(g.floorCm);
        for (const p of [-5, 5]) expect(hs[at(a, p)] - floor).toBeGreaterThanOrEqual(GORGE.minDepthCm - 200);
      }
      // The bridge stands up out of the gorge.
      expect(hs[at(0, 0)] - g.floorCm).toBeGreaterThanOrEqual(GORGE.minDepthCm - 200);
      // On foot: from the villages, the bridge top and the floor on both sides are all reachable (ramps at the ends).
      // (From all the villages: on some seeds village 0 stands on an island.)
      const reach = walkReach(t.heights, t.villages);
      const reach0 = walkReach(t.heights, [t.villages[0]]);
      const base = g.face * FACE_POINTS;
      expect(reach[base + at(0, 0)], `seed ${seed} bridge`).toBe(1);
      expect(reach[base + at(-(g.halfFloor - 1), 1)] | reach[base + at(-(g.halfFloor - 1), -1)], `seed ${seed} floor -`).toBe(1);
      expect(reach[base + at(g.halfFloor - 1, 1)] | reach[base + at(g.halfFloor - 1, -1)], `seed ${seed} floor +`).toBe(1);
      // The villages reach each other just as they did before the gorge (some seeds have island villages).
      expect(t.villages.map((w) => reach0[w.face * FACE_POINTS + pointIndex(w.i, w.j)]).join(''), `seed ${seed} villages`).toBe(LINKS[seed]);
    }
    expect(have).toBeGreaterThanOrEqual(6);
  });
});
