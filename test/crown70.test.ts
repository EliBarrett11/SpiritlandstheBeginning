import { describe, expect, it } from 'vitest';
import { generateTerrain, walkReach } from '../src/sim/terrain';
import { CROWN } from '../src/sim/crown';
import { FACE_POINTS, GRID_N } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';

const S = GRID_N + 1;

describe('step 70: the Broken Crown', () => {
  it('most planets get one, with a crater lake, a dry floor and a jagged rim well above it', () => {
    let have = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const t = generateTerrain(seed);
      const c = t.crown;
      if (!c) continue;
      have++;
      const lake = t.lakes.list[0];
      expect(lake.face).toBe(c.face);
      expect(lake.level).toBeGreaterThan(0);
      const hs = t.heights[c.face];
      // Lake water in the middle, deep.
      const mid = pointIndex(c.ci, c.cj);
      expect(lake.level - hs[mid]).toBeGreaterThan(300);
      // The floor ring (between lake and rim) is dry, the crest stands 8 m or more over it (teeth included).
      const rFloor = c.lakeCells + 2;
      let dry = 0, high = 0, ring = 0;
      for (let a = 0; a < 16; a++) {
        const ang = (a * Math.PI) / 8;
        const fk = pointIndex(c.ci + Math.round(Math.cos(ang) * rFloor), c.cj + Math.round(Math.sin(ang) * rFloor));
        if (hs[fk] >= lake.level) dry++;
        const ck = pointIndex(c.ci + Math.round(Math.cos(ang) * c.crestCells), c.cj + Math.round(Math.sin(ang) * c.crestCells));
        ring++;
        if (hs[ck] - c.floorCm >= 800) high++;
      }
      expect(dry).toBe(16);
      expect(high).toBeGreaterThanOrEqual(ring - 3); // the breach
    }
    expect(have).toBeGreaterThanOrEqual(6);
  });

  it('the breach is the only way in: the floor reaches the villages, and not once the breach is walled up', () => {
    const t = generateTerrain(1);
    const c = t.crown;
    expect(c).not.toBeNull();
    if (!c) return;
    const floorPt = { face: c.face, i: c.ci + c.lakeCells + 2, j: c.cj };
    const reach = walkReach(t.heights, [floorPt]);
    const v = t.villages[0];
    expect(reach[v.face * FACE_POINTS + pointIndex(v.i, v.j)]).toBe(1);
    // Wall up the breach.
    const hs = t.heights[c.face];
    const R = c.crestCells + CROWN.reachCells;
    for (let dj = -R; dj <= R; dj++)
      for (let di = -R; di <= R; di++) {
        const along = di * c.gx + dj * c.gy, perp = Math.abs(di * c.gy - dj * c.gx);
        const q = di * di + dj * dj;
        if (along > 0 && perp * 256 <= (CROWN.gapHalf256 + 256) * 1024 && q >= (c.crestCells - 2) ** 2 && q <= (c.crestCells + 1) ** 2)
          hs[pointIndex(c.ci + di, c.cj + dj)] = c.crestCm;
      }
    const shut = walkReach(t.heights, [floorPt]);
    expect(shut[v.face * FACE_POINTS + pointIndex(v.i, v.j)]).toBe(0);
    void S;
  });
});
