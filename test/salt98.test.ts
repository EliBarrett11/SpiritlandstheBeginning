import { beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC, cleanSettings, parsePlanetCode, PLANET_PRESETS, planetCode, SALTSHORE, settingsCode, TERRAINS } from '../src/sim/planetSettings';
import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { cubePos, SPHERE_UNITS, spherifyInt } from '../src/sim/cube';
import { PATHING } from '../src/sim/economy';
import { SHORE, SHORE_RULES } from '../src/sim/shore';
import { generateTerrain } from '../src/sim/terrain';
import { DRUMLEAF, SALTPALM, SIGHWOOD } from '../src/sim/trees';
import { World } from '../src/sim/world';
import { dockWalks } from './dockWalk';

const preset = (name: string): (typeof PLANET_PRESETS)[number]['settings'] => (name === 'Great Land' ? { ...CLASSIC, water: 0 } : PLANET_PRESETS.find((p) => p.name === name)!.settings);
const COAST = preset('Golden Coast');
const S = GRID_N + 1;

describe('step 98: Saltshore (settings)', () => {
  it('has a tenth place in the planet code, and the old nine-place codes still read', () => {
    expect(TERRAINS[SALTSHORE].key).toBe('saltshore');
    expect(parsePlanetCode(planetCode(7, COAST))).toEqual({ seed: 7, settings: COAST });
    expect(settingsCode(COAST)).toBe('2320-a00000000a'.replace('2320', `${COAST.water}220`));
    expect(parsePlanetCode('5-2220-000000050')!.settings.mix).toEqual([0, 0, 0, 0, 0, 0, 0, 5, 0, 0]);
    // Only the coast: there is always a terrain behind it.
    expect(cleanSettings({ mix: [0, 0, 0, 0, 0, 0, 0, 0, 0, 7] }).mix).toEqual([10, 0, 0, 0, 0, 0, 0, 0, 0, 7]);
  });
});

describe('step 98: a fair beach by every village', () => {
  it('the Classic planet has none and is as it was', () => {
    const t = generateTerrain(1, CLASSIC);
    expect(t.shore).toBeNull();
    // (Its heights as they were before step 98.)
    expect(t.checksum()).toBe(3816758031);
  });

  it('puts a Dock the same walk from every village, whatever the planet', () => {
    for (const [name, seed] of [['Balanced', 1], ['Golden Coast', 4], ['Mire Lands', 2], ['Stone Heights', 2], ['Great Land', 2], ['Dune World', 4]] as const) {
      const r = dockWalks(new World(seed, preset(name)));
      const walks = r.map((x) => x.walk);
      for (const x of r) expect(x.spots, `${name} ${seed}`).toBeGreaterThan(8);
      expect(Math.max(...walks), `${name} ${seed}: ${walks.map((x) => x.toFixed(0))}`).toBeLessThan(95);
      expect(Math.max(...walks) - Math.min(...walks), `${name} ${seed}: ${walks.map((x) => x.toFixed(0))}`).toBeLessThanOrEqual(20);
    }
  });

  it('its cove floats a canoe out to the open sea', () => {
    const w = new World(2, preset('Great Land'));
    const g = w.units.graph;
    const cm = (p: number): number => w.terrain.heights[g.face[p]][g.idx[p]];
    // Every point a canoe can float over, joined to the deepest sea.
    let deep = 0;
    for (let p = 0; p < g.count; p++) if (cm(p) < cm(deep)) deep = p;
    const sea = new Uint8Array(g.count);
    sea[deep] = 1;
    const q = [deep];
    for (let n = 0; n < q.length; n++) for (let k = g.nStart[q[n]]; k < g.nStart[q[n] + 1]; k++) { const b = g.nList[k]; if (!sea[b] && cm(b) <= -45) { sea[b] = 1; q.push(b); } }
    for (const { at } of dockWalks(w)) {
      let near = false;
      const c = [g.pos[at * 3], g.pos[at * 3 + 1], g.pos[at * 3 + 2]], r = ((9 * SPHERE_UNITS) / PLANET_RADIUS_M) ** 2;
      for (let p = 0; p < g.count; p++) if (sea[p] && (g.pos[p * 3] - c[0]) ** 2 + (g.pos[p * 3 + 1] - c[1]) ** 2 + (g.pos[p * 3 + 2] - c[2]) ** 2 < r) near = true;
      expect(near).toBe(true);
    }
  });

  it('keeps cliffs: village 0 still stands on its rocky headland beside its beach', () => {
    const w = generateTerrain(1, COAST);
    const v = spherifyInt(cubePos(w.villages[0].face, w.villages[0].i, w.villages[0].j));
    const R = ((95 * SPHERE_UNITS) / PLANET_RADIUS_M) ** 2;
    let walls = 0;
    for (let f = 0; f < 6; f++)
      for (let j = 0; j < GRID_N; j++)
        for (let i = 0; i < GRID_N; i++) {
          const s = spherifyInt(cubePos(f, i, j));
          if ((s[0] - v[0]) ** 2 + (s[1] - v[1]) ** 2 + (s[2] - v[2]) ** 2 > R) continue;
          const h = w.heights[f], k = j * S + i;
          if (Math.min(h[k], h[k + 1], h[k + S]) < 0 && Math.max(Math.abs(h[k] - h[k + 1]), Math.abs(h[k] - h[k + S])) > 400) walls++;
        }
    expect(walls).toBeGreaterThan(15);
  });
});

describe('step 98: Saltshore (rules)', () => {
  let green: World, w: World;
  beforeAll(() => {
    green = new World(1, { ...COAST, mix: CLASSIC.mix });
    w = new World(1, COAST);
  });

  it('is the same planet every time', () => {
    const b = new World(1, COAST);
    expect(b.checksum()).toBe(w.checksum());
    expect(b.terrain.shore!.beaches).toEqual(w.terrain.shore!.beaches);
  });

  it('is a strip along the coast; the slider sets how much, and some always stays rocky', () => {
    const share = (salt: number): number => {
      const t = generateTerrain(1, { ...COAST, mix: [10, 0, 0, 0, 0, 0, 0, 0, 0, salt] });
      let on = 0, all = 0;
      const c = t.shore!.coastCm;
      for (let g = 0; g < c.length; g++) {
        const salty = t.map.kind[Math.floor(g / FACE_POINTS)][g % FACE_POINTS] === SALTSHORE;
        if (salty) { expect(c[g]).toBeLessThan(6500); expect(c[g]).toBeGreaterThan(-6500); }
        if (Math.abs(c[g]) < 300) { all++; if (salty) on++; }
      }
      return on / all;
    };
    const [none, some, full] = [share(0), share(4), share(10)];
    expect(none).toBe(0);
    expect(some).toBeGreaterThan(0.2);
    expect(full).toBeGreaterThan(some + 0.2);
    expect(full).toBeLessThan(0.85);
  });

  it('has dunes with gaps, shallows to wade in, and coves too deep to stand in', () => {
    const T = w.terrain, c = T.shore!.coastCm, st = T.shore!.strip!;
    let dune = 0, gap = 0, wade = 0, deep = 0;
    for (let g = 0; g < c.length; g++) {
      if (st[g] < 700) continue;
      const h = T.heights[Math.floor(g / FACE_POINTS)][g % FACE_POINTS];
      if (c[g] > 2000 && c[g] < 2400) { if (h > 330) dune++; else if (h < 260) gap++; }
      if (c[g] < -900 && c[g] > -1500) { if (h > -PATHING.deepCm) wade++; else deep++; }
    }
    expect(dune).toBeGreaterThan(80);
    expect(gap).toBeGreaterThan(20);
    expect(wade).toBeGreaterThan(deep * 2);
    expect(deep).toBeGreaterThan(20);
  });

  it('firm sand by the water, loose sand on the dunes, neither in a village nor on other planets', () => {
    const n = [0, 0, 0, 0];
    for (const x of w.units.shore) n[x]++;
    for (const k of [1, 2, 3]) expect(n[k]).toBeGreaterThan(150);
    expect(green.units.shore.some((x) => x !== 0)).toBe(false);
    expect([SHORE_RULES.firmPct, SHORE_RULES.loosePct, SHORE_RULES.sightPct]).toEqual([110, 85, 120]);
  });

  it('grows its own three trees, about half as many as the same ground has in the woods', () => {
    for (const sp of [SALTPALM, SIGHWOOD, DRUMLEAF]) expect(w.trees.perSpecies[sp]).toBeGreaterThan(15);
    expect(green.trees.perSpecies.slice(SALTPALM).reduce((a, b) => a + b, 0)).toBe(0);
    const on = (x: World): number => {
      let n = 0;
      for (let t = 0; t < x.trees.count - x.trees.wild; t++) if (w.terrain.map.kind[x.trees.face[t]][x.trees.j[t] * S + x.trees.i[t]] === SALTSHORE) n++;
      return n;
    };
    const share = on(w) / on(green);
    console.info('trees on the strip', on(w), 'of', on(green), 'per species', w.trees.perSpecies.slice(SALTPALM));
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.75);
    expect(SHORE.maxPct).toBe(80);
  });
});
