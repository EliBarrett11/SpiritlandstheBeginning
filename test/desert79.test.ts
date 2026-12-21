import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/sim/terrain';
import { CLASSIC, cleanSettings } from '../src/sim/planetSettings';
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
