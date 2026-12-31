/** Step 264: the shape of the land, chosen apart from its terrains: any shape goes with any terrain. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { cubePos, SPHERE_UNITS, spherifyInt } from '../src/sim/cube';
import { CLASSIC, cleanSettings, isClassic, LAND_SHAPES, parsePlanetCode, planetCode, sameSettings, SALTSHORE } from '../src/sim/planetSettings';
import { SHAPE } from '../src/sim/landShape';
import { generateTerrain, VILLAGE_SPACING_M, walkReach, type Terrain } from '../src/sim/terrain';
import { World } from '../src/sim/world';
import { PRESET_GROUPS, presetOf, shapePicture, withShape } from '../src/ui/planetChoices';
import { dockWalks } from './dockWalk';

const S = GRID_N + 1;
const presets = PRESET_GROUPS.flatMap((g) => g.presets);
const shapeOf = (name: string): number => LAND_SHAPES.findIndex((x) => x.name === name);
const shaped = (name: string, seed: number, more = {}): Terrain => generateTerrain(seed, cleanSettings({ ...CLASSIC, ...more, shape: shapeOf(name) }));
/** Which villages can walk to which: "0011" is two pairs. */
const lands = (t: Terrain): string => {
  const on = [-1, -1, -1, -1];
  let n = 0;
  t.villages.forEach((v, k) => {
    if (on[k] >= 0) return;
    const r = walkReach(t.heights, [v]);
    t.villages.forEach((q, j) => { if (r[q.face * FACE_POINTS + q.j * S + q.i]) on[j] = n; });
    n++;
  });
  return on.join('');
};
const landShare = (t: Terrain): number => t.info().landPer10k / 10000;
const share = (t: Terrain, over: number): number => { let n = 0, all = 0; for (const h of t.heights) for (const x of h) { all++; if (x > over) n++; } return n / all; };

describe('step 264: a terrain and a shape together', () => {
  it('every terrain keeps its name with every shape, and a planet code keeps both', () => {
    expect(SHAPE.length).toBe(LAND_SHAPES.length);
    expect(new Set(LAND_SHAPES.map((x) => x.name)).size).toBe(LAND_SHAPES.length);
    for (const p of presets) for (let shape = 0; shape < LAND_SHAPES.length; shape++) {
      const s = { ...p.settings, shape }, back = parsePlanetCode(planetCode(7, s))!;
      expect(back.seed).toBe(7);
      expect(sameSettings(back.settings, s), `${p.name} ${shape}`).toBe(true);
      expect(presetOf(back.settings)?.name).toBe(p.name);
    }
    expect(withShape('Ice Age', { ...CLASSIC, shape: shapeOf('Four Islands') })).toBe('Ice Age, Four Islands');
    expect(withShape('Ice Age', CLASSIC)).toBe('Ice Age');
  });

  it('codes from before have the natural shape; a shape out of range is made safe', () => {
    expect(parsePlanetCode('5-4220-a000000000')!.settings.shape).toBe(0);
    expect(isClassic({ ...CLASSIC, shape: 1 })).toBe(false);
    expect(cleanSettings({ shape: 99 }).shape).toBe(LAND_SHAPES.length - 1);
    expect(cleanSettings({ shape: -1 }).shape).toBe(0);
  });

  it('every shape has its small picture', () => {
    for (let k = 0; k < LAND_SHAPES.length; k++) expect(existsSync(`public/ui/planets/${shapePicture(k)}`), LAND_SHAPES[k].name).toBe(true);
  });

  it('the terrain is the one asked for, whatever the shape', () => {
    for (const [name, preset] of [['Four Islands', 'Ice Age'], ['Fjords', 'Tropics'], ['Mountain Walls', 'Dune World'], ['Many Islands', 'All Ten']] as const) {
      const s = presets.find((p) => p.name === preset)!.settings, t = generateTerrain(2, { ...s, shape: shapeOf(name) });
      const seen = new Set<number>();
      for (const f of t.map.kind) for (const k of f) seen.add(k);
      // (A village beach is sand on every planet.)
      seen.delete(SALTSHORE);
      expect([...seen].sort(), `${preset} ${name}`).toEqual(s.mix.map((_, k) => k).filter((k) => s.mix[k] > 0 && k !== SALTSHORE));
    }
  });
});

describe('step 264: the shapes are what they say', () => {
  const seeds = [1, 2, 3, 4, 5, 6];

  it('is the same planet every time', () => {
    for (const x of ['Crossroads', 'Fjords']) expect(shaped(x, 9).checksum()).toBe(shaped(x, 9).checksum());
  });

  it('each tribe alone on Four Islands and Lagoon Isles, two and two on Two Continents', () => {
    for (const seed of seeds) {
      expect(lands(shaped('Four Islands', seed)), `four ${seed}`).toBe('0123');
      expect(lands(shaped('Lagoon Isles', seed)), `lagoon ${seed}`).toBe('0123');
      expect(['0011', '0101', '0110'], `two ${seed}`).toContain(lands(shaped('Two Continents', seed)));
    }
  });

  it('every tribe can walk to every other on Great Land, Crossroads, Winding Ring, Lake Country and through Mountain Walls', () => {
    for (const x of ['Great Land', 'Crossroads', 'Winding Ring', 'Lake Country', 'Mountain Walls']) for (const seed of seeds) expect(lands(shaped(x, seed)), `${x} ${seed}`).toBe('0000');
  });

  it('more or less land, and higher or lower, as each says', () => {
    for (const seed of [1, 2, 3]) {
      const natural = shaped('Natural', seed);
      expect(landShare(shaped('Great Land', seed))).toBeGreaterThan(landShare(natural) + 0.1);
      expect(landShare(shaped('Four Islands', seed))).toBeLessThan(landShare(natural) - 0.05);
      expect(share(shaped('High Peaks', seed), 2500)).toBeGreaterThan(share(natural, 2500) * 1.3);
      expect(share(shaped('Gentle Hills', seed), 2500)).toBeLessThan(share(natural, 2500));
    }
  });

  it('Water still counts on every shape', () => {
    for (let k = 1; k < LAND_SHAPES.length; k++) expect(landShare(shaped(LAND_SHAPES[k].name, 2, { water: 0 })), LAND_SHAPES[k].name).toBeGreaterThan(landShare(shaped(LAND_SHAPES[k].name, 2, { water: 4 })) + 0.05);
  });

  it('is fair: villages stand on dry ground, equally far apart, each with its beach', () => {
    for (let k = 1; k < LAND_SHAPES.length; k++) {
      const name = LAND_SHAPES[k].name, w = new World(3, cleanSettings({ ...CLASSIC, shape: k })), t = w.terrain;
      const at = t.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j)));
      for (let a = 0; a < 4; a++) {
        expect(t.heightAt(t.villages[a].face, t.villages[a].i, t.villages[a].j), name).toBeGreaterThan(500);
        for (let b = 0; b < a; b++) {
          const d = 2 * PLANET_RADIUS_M * Math.asin(Math.hypot(...at[a].map((x, q) => x - at[b][q])) / 2 / SPHERE_UNITS);
          expect(d, name).toBeGreaterThan(VILLAGE_SPACING_M[0]);
          expect(d, name).toBeLessThan(VILLAGE_SPACING_M[1]);
        }
      }
      const walks = dockWalks(w);
      for (const x of walks) { expect(x.spots, name).toBeGreaterThan(8); expect(x.walk, name).toBeLessThan(95); }
    }
  }, 120000);
});
