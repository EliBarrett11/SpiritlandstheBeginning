/**
 * Step 221: a match starts, unless the player chooses otherwise, with only the Spirit Circle: Kin and a stack of logs, no
 * homes and no Storehouse. The new match window keeps the last choices.
 */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nearestSide, Rival } from '../src/ai/rival';
import { HUT, STOREHOUSE } from '../src/sim/buildings';
import { World } from '../src/sim/world';
import { globeOf, PRESET_GROUPS } from '../src/ui/planetChoices';
import { openingSetup, readSetup, rememberSetup, START_SIZES, startOf } from '../src/ui/matchSetup';
import { landColour } from '../src/ui/setupPreview';

const match = (start: number, seed = 1): World => {
  const w = new World(seed);
  for (const v of [0, 1]) { w.issue(startOf(v, start)); w.issue({ kind: 'spawnCaller', village: v }); }
  w.issue({ kind: 'startMatch', villages: [0, 1], popCap: 150, food: 1, night: 1 });
  return w;
};
const count = (w: World, v: number, type: number): number => w.buildings.list.filter((b) => b.type === type && w.units.villageOfSite(b) === v).length;

describe('step 221: starting with the Spirit Circle', () => {
  it('is what an address without a choice means; the others are named in it', () => {
    expect(START_SIZES[readSetup(new URLSearchParams('')).start].key).toBe('circle');
    expect(START_SIZES[readSetup(new URLSearchParams('village=small')).start].key).toBe('small');
    expect(START_SIZES[readSetup(new URLSearchParams('village=large')).start].key).toBe('large');
  });

  it('gives every tribe Kin, logs and a Storehouse, but no Hut; a village has some', () => {
    for (const [start, x] of START_SIZES.entries()) {
      const w = match(start);
      for (let t = 0; t < 12; t++) w.step(); // (people are counted once a second)
      for (const v of [0, 1]) {
        expect(w.units.population[v]).toBe(x.kin);
        expect(count(w, v, HUT)).toBe(x.huts);
        expect(count(w, v, STOREHOUSE)).toBe(1); // (The Food web: every start has one, on its Food Source.)
        expect(w.woods.wood[v]).toBe(x.wood);
      }
    }
  });

  it('a computer tribe has homes for all and a first child within a few minutes', () => {
    const w = match(0), rivals = [0, 1].map((v) => new Rival(w, v, 2, nearestSide(w, v, [0, 1])));
    for (let t = 0; t < 3600; t++) { for (const r of rivals) r.step(); w.step(); }
    for (const v of [0, 1]) {
      expect(w.units.housing[v]).toBeGreaterThanOrEqual(w.units.population[v]);
      expect(w.units.population[v]).toBeGreaterThan(START_SIZES[0].kin);
    }
    expect(w.units.births.length).toBeGreaterThan(0);
  }, 60000);

  it('keeps the last match\'s choices for the next, but an address with choices of its own comes first', () => {
    const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    expect(openingSetup('', store)).toEqual(readSetup(new URLSearchParams('')));
    const last = { ...readSetup(new URLSearchParams('')), seed: 42, tribe: 2, ais: 2, pop: 200, start: 1, fog: false, planet: PRESET_GROUPS[1].presets[1].settings };
    rememberSetup({ ...last, luck: 9 }, store);
    expect(openingSetup('?perf=1', store)).toEqual(last);
    expect(openingSetup('?seed=5', store)).toEqual(readSetup(new URLSearchParams('seed=5')));
  });

  it('every ready-made planet has its small globe, and every terrain a colour of its own', () => {
    for (const p of PRESET_GROUPS.flatMap((g) => g.presets)) expect(existsSync(`public/ui/planets/${globeOf(p.name)}`), p.name).toBe(true);
    expect(new Set(Array.from({ length: 10 }, (_, k) => landColour(10, k).join())).size).toBe(10);
  });
});
