import { describe, expect, it } from 'vitest';
import { generateTerrain, walkReach } from '../src/sim/terrain';
import { HOLLOW } from '../src/sim/hollow';
import { FACE_POINTS } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';

describe('step 73: the Drowned Hollow', () => {
  it('most planets get one: sheer sides down to deep water, no way in or out on foot', () => {
    let have = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const t = generateTerrain(seed);
      const h = t.hollow;
      if (!h) continue;
      have++;
      const hs = t.heights[h.face];
      const mid = pointIndex(h.ci, h.cj);
      // Deep water in the middle, over anyone's head.
      expect(t.wet(h.face, mid)).toBeLessThan(-400);
      const lake = t.lakes.list.find((l) => l.fixed && l.face === h.face && l.ci === h.ci && l.cj === h.cj);
      expect(lake).toBeDefined();
      expect((lake as NonNullable<typeof lake>).points.length).toBeGreaterThan(30);
      // The rim stands 4 m or more over the water all round.
      for (const [di, dj] of [[h.rCells + 2, 0], [-h.rCells - 2, 0], [0, h.rCells + 2], [0, -h.rCells - 2]])
        expect(hs[pointIndex(h.ci + di, h.cj + dj)] - h.levelCm).toBeGreaterThanOrEqual(HOLLOW.dropCm[0]);
      // On foot: the rim is reached from the villages, the water inside is not (sheer sides).
      const reach = walkReach(t.heights, t.villages);
      const base = h.face * FACE_POINTS;
      expect(reach[base + mid]).toBe(0);
    }
    expect(have).toBeGreaterThanOrEqual(6);
  });
});
