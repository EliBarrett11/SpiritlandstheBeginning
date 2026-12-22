import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { CLASSIC, GOLDGRASS, PLANET_PRESETS, cleanSettings, parsePlanetCode } from '../src/sim/planetSettings';
import { OUTCROPS, WATERHOLES } from '../src/sim/savanna';
import { pointIndex } from '../src/sim/cube';

const PLAINS = PLANET_PRESETS.find((p) => p.name === 'Golden Plains')!.settings;

describe('step 84: Goldgrass land', () => {
  it('a planet without savanna has no savanna shapes', () => {
    expect(generateTerrain(1, CLASSIC).savanna).toBeNull();
    expect(generateTerrain(1, cleanSettings({ ...CLASSIC, mix: [0, 0, 10, 0, 0, 0, 0, 0, 0] })).savanna).toBeNull();
  });

  it('the planet code 2220-0001 is all savanna', () => {
    const s = parsePlanetCode('1-1220-0001')!.settings;
    expect(s.mix[GOLDGRASS]).toBe(1);
    const t = generateTerrain(1, s);
    expect(t.savanna).not.toBeNull();
  });

  it('Golden Plains has granite outcrops and waterholes on every seed tried, all on Goldgrass', () => {
    for (const seed of [1, 2, 3]) {
      const t = generateTerrain(seed, PLAINS);
      const sv = t.savanna!;
      expect(sv.outcrops.length).toBeGreaterThanOrEqual(OUTCROPS.count - 1);
      expect(sv.waterholes.length).toBeGreaterThanOrEqual(WATERHOLES.count - 1);
      for (const o of sv.outcrops) {
        expect(t.map.kind[o.face][pointIndex(o.ci, o.cj)]).toBe(GOLDGRASS);
        const hs = t.heights[o.face];
        const ring = Math.min(hs[pointIndex(o.ci + o.rCells + 4, o.cj)], hs[pointIndex(o.ci - o.rCells - 4, o.cj)]);
        expect(hs[pointIndex(o.ci, o.cj)] - ring).toBeGreaterThan(250);
      }
      for (const w of sv.waterholes) {
        expect(t.map.kind[w.face][pointIndex(w.ci, w.cj)]).toBe(GOLDGRASS);
        // Water in the middle, shallow enough to wade.
        const h = t.heights[w.face][pointIndex(w.ci, w.cj)];
        expect(h).toBeLessThan(w.levelCm);
        expect(w.levelCm - h).toBeLessThanOrEqual(WATERHOLES.depthCm);
      }
    }
  });

  it('the savanna is flatter than the same planet in the woods', () => {
    const rough = (seed: number, s: typeof CLASSIC): number => {
      const t = generateTerrain(seed, s);
      let sum = 0, n = 0;
      for (let f = 0; f < 6; f++) for (const h of t.heights[f]) if (h > 0) { sum += h; n++; }
      return sum / n;
    };
    expect(rough(2, PLAINS)).toBeLessThan(rough(2, { ...PLAINS, mix: [10, 0, 0, 0, 0, 0, 0, 0, 0] }));
  });
});
