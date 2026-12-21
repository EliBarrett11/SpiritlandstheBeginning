import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { CLASSIC, GREENWILD, PLANET_PRESETS, cleanSettings } from '../src/sim/planetSettings';
import { SWAMPS, TOWERS } from '../src/sim/jungle';
import { pointIndex } from '../src/sim/cube';

const WILD_GREEN = PLANET_PRESETS.find((p) => p.name === 'Wild Green')!.settings;

describe('step 82: Greenwild land', () => {
  it('a planet without jungle has no jungle shapes', () => {
    expect(generateTerrain(1, CLASSIC).jungle).toBeNull();
    expect(generateTerrain(1, cleanSettings({ ...CLASSIC, mix: [5, 5, 0, 0, 0, 0, 0, 0, 0] })).jungle).toBeNull();
  });

  it('Wild Green is all jungle, with stone towers and wadeable swamps on every seed tried', () => {
    for (const seed of [1, 2, 3]) {
      const t = generateTerrain(seed, WILD_GREEN);
      const j = t.jungle!;
      expect(j.towers.length).toBe(TOWERS.count);
      expect(j.swampPoints).toBeGreaterThan(100);
      for (const tw of j.towers) {
        expect(t.map.kind[tw.face][pointIndex(tw.ci, tw.cj)]).toBe(GREENWILD);
        // Standing well above the ground around it (out of reach), never reachable by a ramp: 9 m and more.
        const hs = t.heights[tw.face];
        const ring = Math.max(hs[pointIndex(tw.ci + tw.rCells + 3, tw.cj)], hs[pointIndex(tw.ci - tw.rCells - 3, tw.cj)]);
        expect(hs[pointIndex(tw.ci, tw.cj)] - ring).toBeGreaterThan(900);
      }
    }
  });

  it('swamp water stays wadeable (its floor never below SWAMPS.deepestCm, well above the drowning depth)', () => {
    for (const seed of [1, 2, 3]) expect(generateTerrain(seed, WILD_GREEN).jungle!.swampFloorCm).toBeGreaterThanOrEqual(SWAMPS.deepestCm);
    expect(SWAMPS.deepestCm).toBeGreaterThan(-90);
  });
});
