import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { CLASSIC, FROSTMOOR, PLANET_PRESETS } from '../src/sim/planetSettings';
import { TUNDRA_RULES } from '../src/sim/tundra';
import { FACE_POINTS, GRID_N } from '../src/sim/planetConstants';
import { World } from '../src/sim/world';

const ICE_AGE = PLANET_PRESETS.find((p) => p.name === 'Ice Age')!.settings;

/** Frozen water points (on Frostmoor, under a lake or river's level) of a terrain. */
function iceAt(t: ReturnType<typeof generateTerrain>): { f: number; k: number }[] {
  const out: { f: number; k: number }[] = [];
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < FACE_POINTS; k++) {
      const l = t.lakes.level[f][k];
      if (l > 0 && t.heights[f][k] < l - 60 && t.map.kind[f][k] === FROSTMOOR) out.push({ f, k });
    }
  return out;
}

describe('step 86: Frostmoor land', () => {
  it('a planet without tundra has no tundra shapes and no ice', () => {
    const t = generateTerrain(1, CLASSIC);
    expect(t.tundra).toBeNull();
    expect(t.ice).toBeNull();
  });

  it('Ice Age has frost ridges and frozen lakes on every seed tried', () => {
    for (const seed of [1, 2, 3]) {
      const t = generateTerrain(seed, ICE_AGE);
      expect(t.tundra).not.toBeNull();
      expect(t.tundra!.ridgePoints).toBeGreaterThan(200);
      expect(t.tundra!.maxRiseCm).toBeGreaterThan(250);
      expect(iceAt(t).length).toBeGreaterThan(20);
    }
  });

  it('frozen water is walked on; a change to the ground nearby cracks it, and it freezes again', () => {
    const t = generateTerrain(1, ICE_AGE);
    const deep = iceAt(t)[0];
    expect(t.wet(deep.f, deep.k)).toBe(0);
    const i = deep.k % (GRID_N + 1), j = Math.floor(deep.k / (GRID_N + 1));
    t.setHeight({ face: deep.f, i, j }, t.heights[deep.f][deep.k]);
    expect(t.wet(deep.f, deep.k)).toBeLessThan(0);
    for (let n = 0; n < TUNDRA_RULES.refreezeTicks; n++) t.stepLakes();
    expect(t.wet(deep.f, deep.k)).toBe(0);
  });

  it('snow walking: Frostmoor ground above the snow line is snow, clear of the villages', () => {
    const w = new World(2, ICE_AGE);
    const snow = w.units.snow;
    let n = 0;
    for (let p = 0; p < snow.length; p++) n += snow[p];
    expect(n).toBeGreaterThan(snow.length * 0.03);
    expect(n).toBeLessThan(snow.length * 0.8);
    for (const u of w.units.list) expect(snow[u.point]).toBe(0);
  });
});
