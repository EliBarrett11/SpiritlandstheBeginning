import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { cubePos, spherifyInt, SPHERE_UNITS } from '../src/sim/cube';
import {
  CLASSIC, cleanSettings, isClassic, landmarkCount, parsePlanetCode, planetCode, TERRAIN_COUNT, TERRAINS, type PlanetSettings,
} from '../src/sim/planetSettings';
import { dealTerrain, patchCounts, PATCHES, RING_M, SECTORS, startTerrains } from '../src/sim/terrainMap';
import { World } from '../src/sim/world';

/** Terrain types update, step P1: Planet settings, planet codes, the settings in planet making, the fair terrain deal. */

const landShare = (t: ReturnType<typeof generateTerrain>): number => {
  let land = 0, all = 0;
  for (const h of t.heights) for (let k = 0; k < FACE_POINTS; k++) { all++; if (h[k] > 0) land++; }
  return land / all;
};
const highest = (t: ReturnType<typeof generateTerrain>): number => Math.max(...t.heights.map((h) => Math.max(...h)));

describe('planet settings and codes', () => {
  it('cleans values into range and keeps unbuilt terrains out', () => {
    // (Step 96: all nine terrains are built now, so Stonecrown is marked unbuilt just for this check of the guard.)
    const stone = TERRAINS[8] as { built: boolean };
    expect(TERRAINS.every((t) => t.built)).toBe(true);
    expect(cleanSettings({ mix: [0, 0, 0, 0, 0, 0, 0, 0, 3] }).mix[8]).toBe(3);
    stone.built = false;
    let s: PlanetSettings;
    try {
      s = cleanSettings({ mix: [0, 0, 0, 0, 0, 0, 0, 0, 3], water: 9, mountains: -2, landmarks: 1.7 });
    } finally {
      stone.built = true;
    }
    expect(s.water).toBe(4);
    expect(s.mountains).toBe(0);
    expect(s.landmarks).toBe(1);
    // An unbuilt terrain's share is dropped and Greenwood fills in.
    expect(s.mix[0]).toBe(10);
    expect(s.mix.slice(1).every((x) => x === 0)).toBe(true);
    expect(cleanSettings({ mix: [0, 7, 3] }, true).mix.slice(0, 3)).toEqual([0, 7, 3]);
  });

  it('writes and reads planet codes', () => {
    expect(planetCode(42, CLASSIC)).toBe('42');
    expect(parsePlanetCode('42')).toEqual({ seed: 42, settings: CLASSIC });
    const s: PlanetSettings = { ...CLASSIC, water: 4, mountains: 0, landmarks: 3 };
    const code = planetCode(7, s);
    expect(code).toBe('7-4030-a000000000');
    const back = parsePlanetCode(code)!;
    expect(back.seed).toBe(7);
    expect(isClassic(back.settings)).toBe(false);
    expect(back.settings).toEqual(cleanSettings(s));
    expect(parsePlanetCode('4030-a00000000')!.seed).toBeNull();
    for (const bad of ['', 'x', '1-2', '1-22-a', '1-2220-a00000000-3', '1-9999999-a']) expect(parsePlanetCode(bad)).toBeNull();
  });

  it('scales landmark counts', () => {
    expect([0, 1, 2, 3].map((l) => landmarkCount({ ...CLASSIC, landmarks: l }, 6))).toEqual([0, 3, 6, 9]);
  });
});

describe('the settings shape the planet', () => {
  it('Classic makes the planet exactly as before', () => {
    const a = generateTerrain(3);
    const b = generateTerrain(3, { ...CLASSIC });
    expect(b.checksum()).toBe(a.checksum());
    expect(a.map.kind[0].every((x) => x === 0)).toBe(true);
  });

  it('more water means less land; huge mountains stand higher than flat ones', () => {
    const dry = generateTerrain(3, { ...CLASSIC, water: 0 });
    const wet = generateTerrain(3, { ...CLASSIC, water: 4 });
    const mid = generateTerrain(3);
    expect(landShare(dry)).toBeGreaterThan(landShare(mid) + 0.05);
    expect(landShare(wet)).toBeLessThan(landShare(mid) - 0.05);
    const flat = generateTerrain(3, { ...CLASSIC, mountains: 0 });
    const huge = generateTerrain(3, { ...CLASSIC, mountains: 4 });
    expect(highest(huge)).toBeGreaterThan(highest(flat) + 1000);
    for (const t of [dry, wet, flat, huge]) expect(t.villages.length).toBe(4);
  });

  it('Landmarks Off leaves out the carved and placed landmarks', () => {
    const w = new World(1, { ...CLASSIC, landmarks: 0 });
    const t = w.terrain;
    expect([t.crown, t.gorge, t.hotSprings, t.hollow]).toEqual([null, null, null, null]);
    expect(w.bones.count).toBe(0);
    expect(w.blowholes.count).toBe(0);
    let giants = 0;
    for (let k = 0; k < w.trees.count; k++) if (w.trees.giant[k]) giants++;
    expect(giants).toBe(0);
    let marks = 0;
    for (let k = 0; k < w.boulders.count; k++) if (w.boulders.kind[k] >= 5) marks++;
    expect(marks).toBe(0);
  });
});

describe('the fair terrain deal', () => {
  const all = cleanSettings({ mix: [6, 10, 8, 4, 2, 3, 0, 5, 7] }, true);

  it('counts patches by share', () => {
    const c = patchCounts(all.mix, 28);
    expect(c.reduce((a, b) => a + b, 0)).toBe(28);
    expect(c[6]).toBe(0);
    expect(c[1]).toBeGreaterThanOrEqual(c[2]);
    expect(startTerrains(all, 4)).toEqual([0, 0, 0, 0]);
    expect(new Set(startTerrains({ ...all, mixedStarts: true }, 4)).size).toBe(4);
  });

  it('paints every point from the mix, the village sites in their start terrain', () => {
    for (const seed of [1, 2, 5]) {
      const t = generateTerrain(seed);
      const m = dealTerrain(seed, t.villages, all);
      expect(m.ring.length).toBe(SECTORS);
      expect(m.patches.length).toBe(PATCHES);
      for (const p of t.villages) expect(m.kind[p.face][p.j * (GRID_N + 1) + p.i]).toBe(0);
      const seen = new Set<number>();
      for (const f of m.kind) for (const x of f) seen.add(x);
      expect([...seen].every((x) => all.mix[x] > 0)).toBe(true);
      expect(seen.size).toBe(all.mix.filter((x) => x > 0).length);
      const mixed = dealTerrain(seed, t.villages, { ...all, mixedStarts: true });
      expect(new Set(t.villages.map((p) => mixed.kind[p.face][p.j * (GRID_N + 1) + p.i])).size).toBe(4);
    }
  });

  it('every village has the same terrain round it, out to its near ring', () => {
    let worst = 0;
    for (const seed of [1, 2, 3, 5, 8])
      for (const mix of [all.mix, cleanSettings({ mix: [5, 5, 5, 5] }, true).mix, cleanSettings({ mix: [2, 10, 10] }, true).mix]) {
        const t = generateTerrain(seed);
        const m = dealTerrain(seed, t.villages, cleanSettings({ mix }, true));
        const R = ((RING_M * SPHERE_UNITS) / PLANET_RADIUS_M) ** 2;
        const share = t.villages.map((v) => {
          const c = spherifyInt(cubePos(v.face, v.i, v.j));
          const n = new Array<number>(TERRAIN_COUNT).fill(0);
          let total = 0;
          for (let f = 0; f < 6; f++)
            for (let j = 0; j <= GRID_N; j++)
              for (let i = 0; i <= GRID_N; i++) {
                const s = spherifyInt(cubePos(f, i, j));
                if ((s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2 > R) continue;
                n[m.kind[f][j * (GRID_N + 1) + i]]++;
                total++;
              }
          return n.map((x) => x / total);
        });
        for (let k = 0; k < TERRAIN_COUNT; k++) {
          const xs = share.map((s) => s[k]);
          worst = Math.max(worst, Math.max(...xs) - Math.min(...xs));
        }
      }
    // At most 10% of the area differs (the borders wobble), as the design promises.
    expect(worst).toBeLessThan(0.1);
    expect(TERRAINS.length).toBe(TERRAIN_COUNT);
  });
});
