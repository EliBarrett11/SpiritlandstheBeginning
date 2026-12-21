import { FLEE, FLY, WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';
import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { CLASSIC, SUNSCAR, cleanSettings } from '../src/sim/planetSettings';
import { shapeDesert } from '../src/sim/desert';
import { GRID_N } from '../src/sim/planetConstants';

const DUNE_WORLD = cleanSettings({ ...CLASSIC, mix: [0, 10, 0, 0, 0, 0, 0, 0, 0], water: 1 });
const BALANCED = cleanSettings({ ...CLASSIC, mix: [5, 5, 0, 0, 0, 0, 0, 0, 0] });

describe('step 79: Sunscar land', () => {
  it('a planet without desert has no desert shapes', () => {
    expect(generateTerrain(3, CLASSIC).desert).toBeNull();
  });

  it('carves dunes, mesas, dry beds and oases on desert planets, the same every time', () => {
    const rows: string[] = [];
    for (const [name, s] of [['dune', DUNE_WORLD], ['balanced', BALANCED]] as const)
      for (const seed of [1, 2, 3, 4]) {
        const t = generateTerrain(seed, s);
        const d = t.desert!;
        expect(d).not.toBeNull();
        rows.push(`${name} ${seed}: mesas ${d.mesas.length} wadis ${d.wadis.length} oases ${d.oases.length}`);
        if (name === 'dune') {
          expect(d.mesas.length).toBeGreaterThanOrEqual(2);
          expect(d.wadis.length).toBeGreaterThanOrEqual(1);
          expect(d.oases.length).toBeGreaterThanOrEqual(1);
        }
        // Each oasis holds water at its level.
        for (const o of d.oases) expect(t.lakes.level[o.face][o.cj * (GRID_N + 1) + o.ci]).toBe(o.levelCm);
      }
    console.log(rows.join('\n'));
    const a = generateTerrain(2, BALANCED), b = generateTerrain(2, BALANCED);
    for (let f = 0; f < 6; f++) expect(a.heights[f]).toEqual(b.heights[f]);
  });

  it('keeps dunes walkable (no dune step steeper than 35 degrees) and village floors flat', () => {
    const t = generateTerrain(1, DUNE_WORLD);
    // The desert's shapes alone, on level land 10 m up: every rise between neighbours is the desert's own.
    const level = Array.from({ length: 6 }, () => new Int32Array((GRID_N + 1) * (GRID_N + 1)).fill(1000));
    const d = shapeDesert(level, 1, t.map, t.villages)!;
    const cellCm = Math.round((Math.PI / 2) * 200 * 100 / GRID_N);
    const limit = Math.round(cellCm * Math.tan((35 * Math.PI) / 180));
    const nearMesa = (f: number, i: number, j: number): boolean => d.mesas.some((m) => m.face === f && (m.ci - i) ** 2 + (m.cj - j) ** 2 <= (m.rCells + 4) ** 2);
    let steep = 0, worst = 0, changed = 0;
    for (let f = 0; f < 6; f++)
      for (let j = 0; j < GRID_N; j++)
        for (let i = 0; i < GRID_N; i++) {
          if (nearMesa(f, i, j)) continue;
          const k = j * (GRID_N + 1) + i, h = level[f];
          if (h[k] !== 1000) changed++;
          const rise = Math.max(Math.abs(h[k + 1] - h[k]), Math.abs(h[k + GRID_N + 1] - h[k]));
          worst = Math.max(worst, rise);
          if (rise > limit) steep++;
        }
    console.log(`desert points changed ${changed}, worst rise ${worst} cm over a ${cellCm} cm cell (limit ${limit}); mesas ${d.mesas.length}`);
    expect(changed).toBeGreaterThan(5000);
    expect(steep).toBe(0);
    // Village floors: no desert shape within reach of a village site.
    for (const v of t.villages) expect(level[v.face][v.j * (GRID_N + 1) + v.i]).toBe(1000);
  });
});

describe('step 81: Sunscar life (rules)', () => {
  it('grows about a fifth of the trees in the desert, only desert species there', async () => {
    const { World } = await import('../src/sim/world');
    const { PALM, THORN, SNAG, PINE, BIRCH } = await import('../src/sim/trees');
    const green = new World(1, CLASSIC), dune = new World(1, DUNE_WORLD);
    const nG = green.trees.count - green.trees.wild, nD = dune.trees.count - dune.trees.wild;
    expect(nD).toBeLessThan(nG * 0.33);
    expect(nD).toBeGreaterThan(nG * 0.12);
    expect(dune.trees.perSpecies[PINE] + dune.trees.perSpecies[BIRCH]).toBe(0);
    for (const sp of [PALM, THORN, SNAG]) expect(dune.trees.perSpecies[sp]).toBeGreaterThan(10);
    expect(green.trees.perSpecies[PALM] + green.trees.perSpecies[THORN] + green.trees.perSpecies[SNAG]).toBe(0);
    // Every point of a Dune World is desert; points by an oasis are marked for the work bonus.
    const dry = dune.units.dry;
    expect(dry.every((x) => x > 0)).toBe(true);
    if (dune.terrain.desert!.oases.length) expect(dry.some((x) => x === 2)).toBe(true);
    expect(green.units.dry.every((x) => x === 0)).toBe(true);
  });
});

describe('step 81: Sunscar wildlife (look only)', () => {
  const R = 200;
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env = (kind: number): WildEnv => ({ ground: () => 5, open: () => true, kind: () => kind });
  const frame = (people: number[][] = [], o: Partial<WildFrame> = {}): WildFrame => {
    const P = new Float32Array(people.flat());
    return { focus: [0, 0, 1], radiusM: 80, altitude: 30, people: P, peopleN: people.length, night: false, ...o };
  };
  const at = (m: number): number[] => [Math.sin(m / R), 0, Math.cos(m / R)];

  it('desert ground gets only the desert species, Greenwood only its own', () => {
    const b = new WildlifeBrain(env(SUNSCAR), R, seeded(1));
    for (let i = 0; i < 60; i++) b.update(0.05, frame());
    for (const sp of WILDLIFE_BY_TERRAIN[SUNSCAR]) expect(b.count(sp)).toBeGreaterThan(0);
    for (const a of b.animals) expect(WILDLIFE_BY_TERRAIN[SUNSCAR]).toContain(a.sp);
    const g = new WildlifeBrain(env(0), R, seeded(1));
    for (let i = 0; i < 60; i++) g.update(0.05, frame());
    for (const a of g.animals) expect(WILDLIFE_BY_TERRAIN[0]).toContain(a.sp);
  });

  it('vultures circle high and are never startled; lizards bolt from a person close by', () => {
    const b = new WildlifeBrain(env(SUNSCAR), R, seeded(2));
    b.place('vulture', at(0), 3);
    const v = b.animals.filter((a) => a.sp === 'vulture');
    expect(v.length).toBe(3);
    for (let i = 0; i < 200; i++) b.update(0.1, frame([at(2)], { radiusM: 300 }));
    for (const a of v) {
      expect(a.state).toBe(FLY);
      expect(a.alt).toBeGreaterThan(15);
      expect(b.dist(a.p, at(0))).toBeLessThan(80);
    }
    const lz = new WildlifeBrain(env(SUNSCAR), R, seeded(3));
    lz.place('lizard', at(0), 1);
    for (let i = 0; i < 10; i++) lz.update(0.05, frame([at(2)], { radiusM: 300 }));
    expect(lz.animals[0].state).toBe(FLEE);
  });
});
