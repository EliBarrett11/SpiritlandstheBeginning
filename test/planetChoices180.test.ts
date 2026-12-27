import { describe, expect, it } from 'vitest';
import { cleanSettings, parsePlanetCode, PLANET_PRESETS, planetCode, SALTSHORE, sameSettings, TERRAINS } from '../src/sim/planetSettings';
import { generateTerrain } from '../src/sim/terrain';
import { PRESET_GROUPS, presetOf, randomPlanet, suits, terrainLine, terrainNames } from '../src/ui/planetChoices';

/** Step 180: the presets in groups, the Random planet, and the terrains in words. */

const all = PRESET_GROUPS.flatMap((g) => g.presets);
/** Repeatable picks. */
const picker = (seed: number) => (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };

describe('step 180: choosing a planet', () => {
  it('offers every preset once, each with settings of its own that a planet code keeps', () => {
    for (const p of PLANET_PRESETS) expect(all.filter((x) => x.name === p.name).length, p.name).toBe(1);
    expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
    for (const p of all) {
      expect(sameSettings(cleanSettings(p.settings), p.settings), p.name).toBe(true);
      expect(presetOf(parsePlanetCode(planetCode(7, p.settings))!.settings)?.name).toBe(p.name);
    }
  });

  it('Random gives two to four terrains that all suit each other, and every terrain turns up', () => {
    const pick = picker(1), sizes = new Set<number>(), seen = new Set<number>(), sets = new Set<string>();
    for (let n = 0; n < 3000; n++) {
      const s = randomPlanet(pick);
      expect(sameSettings(cleanSettings(s), s)).toBe(true);
      const on = s.mix.map((_, k) => k).filter((k) => s.mix[k] > 0);
      expect(on.length).toBeGreaterThanOrEqual(2);
      expect(on.length).toBeLessThanOrEqual(4);
      for (const a of on) for (const b of on) if (a !== b) expect(suits(a, b)).toBe(true);
      if (on.includes(SALTSHORE)) expect(s.water).toBeGreaterThanOrEqual(2);
      sizes.add(on.length);
      on.forEach((k) => seen.add(k));
      sets.add(on.join());
    }
    expect([...sizes].sort()).toEqual([2, 3, 4]);
    expect(seen.size).toBe(TERRAINS.length);
    expect(sets.size).toBeGreaterThan(40);
  });

  it('says which terrains a planet has, the largest share first', () => {
    const s = cleanSettings({ mix: [3, 0, 0, 0, 8] });
    expect(terrainNames(s)).toEqual(['Frostmoor', 'Greenwood']);
    expect(terrainLine(s).replaceAll('\u00a0', ' ')).toBe('Frostmoor (tundra) · Greenwood (woods)');
  });

  it('the new presets and random planets hold every terrain they name, with four villages', () => {
    const pick = picker(5);
    const planets = [
      ...['Tropics', 'Badlands', 'Fire and Ice', 'Four Seasons', 'All Ten'].map((n) => all.find((p) => p.name === n)!.settings),
      ...Array.from({ length: 6 }, () => randomPlanet(pick)),
    ];
    for (const s of planets)
      for (const seed of [1, 42]) {
        const t = generateTerrain(seed, s);
        expect(t.villages.length).toBe(4);
        const kinds = new Set<number>();
        for (const f of t.map.kind) for (const k of f) kinds.add(k);
        expect([...kinds].sort(), planetCode(seed, s)).toEqual(s.mix.map((_, k) => k).filter((k) => s.mix[k] > 0));
      }
  }, 240000);
});
