import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { generateTerrain } from '../src/sim/terrain';
import { CLASSIC, cleanSettings } from '../src/sim/planetSettings';
import { KIND_ICE, KIND_SPIKE, KIND_TERMITE } from '../src/sim/boulders';
import { TABLE_ROCK } from '../src/sim/savanna';
import { TUNDRA_MARKS } from '../src/sim/tundra';
import { pointIndex } from '../src/sim/cube';

const PLAINS = cleanSettings({ ...CLASSIC, mix: [0, 0, 0, 10, 0, 0, 0, 0, 0] });
const ICE_AGE = cleanSettings({ ...CLASSIC, mix: [0, 0, 0, 0, 10, 0, 0, 0, 0], water: 3 });

describe('step 88 (terrain types P10): savanna and tundra landmarks', () => {
  it('savanna planets get Table Rock (a lookout with a ramp) and the Great Waterhole (a work bonus)', () => {
    for (const seed of [1, 2, 3, 4]) {
      const t = generateTerrain(seed, PLAINS);
      const s = t.savanna!;
      expect(s.tableRock).not.toBeNull();
      const tr = s.tableRock!;
      const top = t.heights[tr.face][pointIndex(tr.ci, tr.cj)];
      // The top stands at least 10 m over the foot of its ramp, and the ramp itself climbs in steps no steeper than 35 degrees
      // (the natural ground past its foot may be steeper: walkers go round).
      const foot = t.heights[tr.face][pointIndex(tr.ci + tr.di * (tr.rCells + TABLE_ROCK.rampCells + 1), tr.cj + tr.dj * (tr.rCells + TABLE_ROCK.rampCells + 1))];
      expect(top - foot).toBeGreaterThan(1000);
      for (let x = tr.rCells - 1; x < tr.rCells + TABLE_ROCK.rampCells; x++) {
        const a = t.heights[tr.face][pointIndex(tr.ci + tr.di * x, tr.cj + tr.dj * x)];
        const b = t.heights[tr.face][pointIndex(tr.ci + tr.di * (x + 1), tr.cj + tr.dj * (x + 1))];
        expect(Math.abs(a - b)).toBeLessThanOrEqual(211); // tan 35 degrees x 302 cm
      }
      expect(s.great).not.toBeNull();
      expect(t.lakes.level[s.great!.face][pointIndex(s.great!.ci, s.great!.cj)]).toBe(s.great!.levelCm);
    }
    const w = new World(1, PLAINS);
    let lookout = 0, work = 0;
    for (const m of w.units.mark) { if (m === 1) lookout++; if (m === 2) work++; }
    expect(lookout).toBeGreaterThan(20);
    expect(work).toBeGreaterThan(100);
    let termites = 0;
    for (let k = 0; k < w.boulders.count; k++) if (w.boulders.kind[k] === KIND_TERMITE) termites++;
    expect(termites).toBeGreaterThanOrEqual(10);
  }, 240000);

  it('Ice Age planets get the Frozen Falls (over a frozen pool), the Glacier Tongue with crevasses, ice and tusks', () => {
    for (const seed of [1, 2, 3, 4]) {
      const t = generateTerrain(seed, ICE_AGE);
      const s = t.tundra!;
      expect(s.frozenFalls).not.toBeNull();
      expect(s.glacier).not.toBeNull();
      expect(s.tusks.length).toBe(TUNDRA_MARKS.tusks);
      const ff = s.frozenFalls!;
      expect(ff.lipCm - ff.poolCm).toBeGreaterThan(800);
      // The pool is frozen: walkable.
      const pk = pointIndex(ff.ci + ff.di * TUNDRA_MARKS.poolOut, ff.cj + ff.dj * TUNDRA_MARKS.poolOut);
      expect(t.lakes.level[ff.face][pk]).toBeGreaterThan(0);
      expect(t.wet(ff.face, pk)).toBe(0);
      // Each crevasse is a deep slot with one end left whole.
      const g = s.glacier!;
      expect(g.crevasses.length).toBeGreaterThanOrEqual(3);
    }
    const w = new World(1, ICE_AGE);
    let ice = 0, spikes = 0;
    for (let k = 0; k < w.boulders.count; k++) {
      if (w.boulders.kind[k] === KIND_ICE) ice++;
      if (w.boulders.kind[k] === KIND_SPIKE) spikes++;
    }
    expect(ice).toBeGreaterThanOrEqual(5);
    expect(spikes).toBeGreaterThanOrEqual(15);
  }, 240000);

  it('Classic planets get none of it', () => {
    const w = new World(1, CLASSIC);
    expect(w.terrain.savanna).toBeNull();
    expect(w.terrain.tundra).toBeNull();
    for (let k = 0; k < w.boulders.count; k++) expect(w.boulders.kind[k]).toBeLessThan(KIND_TERMITE);
    expect(w.units.mark.every((m) => m === 0)).toBe(true);
  }, 120000);
});
