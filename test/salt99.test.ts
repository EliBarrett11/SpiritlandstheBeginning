import { beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC, PLANET_PRESETS, SALTSHORE } from '../src/sim/planetSettings';
import { FACE_POINTS, GRID_N } from '../src/sim/planetConstants';
import { pointIndex } from '../src/sim/cube';
import { PATHING } from '../src/sim/economy';
import { KIND_POOL, KIND_RIB, KIND_SHELL, KIND_SKULL, SHELL_WALLS } from '../src/sim/boulders';
import { LEVIATHAN, SHORE_MARKS, shoreMarkClear, type ShoreMark } from '../src/sim/shoreMarks';
import { generateTerrain, walkReach } from '../src/sim/terrain';
import { SALTPALM } from '../src/sim/trees';
import { World } from '../src/sim/world';
import { dockWalks } from './dockWalk';

const COAST = PLANET_PRESETS.find((p) => p.name === 'Golden Coast')!.settings;
const count = (w: World, kind: number): number => Array.from(w.boulders.kind).filter((k) => k === kind).length;
/** The point `a` cells along a mark's axis and `b` across it. */
const off = (m: ShoreMark, a: number, b: number): [number, number] => [m.ci + m.di * a - m.dj * b, m.cj + m.dj * a + m.di * b];

describe('step 99: Saltshore landmarks (rules)', () => {
  const worlds: World[] = [];
  beforeAll(() => {
    for (const seed of [1, 2, 3, 4]) worlds.push(new World(seed, COAST));
    // (The paths' blocked points are worked out on the first tick.)
    for (const w of worlds) w.step();
  }, 90000);

  it('none on a Classic planet, nor with the Saltshore slider at 0 or the landmarks off', () => {
    const c = new World(1, CLASSIC);
    expect(c.terrain.shoreMarks).toBeNull();
    for (const k of [KIND_RIB, KIND_SKULL, KIND_SHELL, KIND_POOL]) expect(count(c, k)).toBe(0);
    expect(generateTerrain(1, { ...COAST, mix: CLASSIC.mix }).shoreMarks).toBeNull();
    const none = generateTerrain(1, { ...COAST, landmarks: 0 }).shoreMarks!;
    expect([none.bar, none.rest, none.shells.length, none.pools.length, none.corals.length]).toEqual([null, null, 0, 0, 0]);
    const few = generateTerrain(1, { ...COAST, landmarks: 1 }).shoreMarks!;
    expect([few.bar, few.rest, few.shells.length]).toEqual([null, null, 2]);
  });

  it('is the same every time', () => {
    const b = new World(2, COAST);
    expect(b.terrain.shoreMarks).toEqual(worlds[1].terrain.shoreMarks);
    b.step();
    expect(b.checksum()).toBe(worlds[1].checksum());
  });

  it('every planet with a coast to spare has all five', () => {
    for (const w of worlds) {
      const m = w.terrain.shoreMarks!;
      expect(m.bar, `seed ${w.seed} bar`).toBeTruthy();
      expect(m.rest, `seed ${w.seed} rest`).toBeTruthy();
      expect(m.shells.length).toBe(SHORE_MARKS.shells);
      expect(m.pools.length).toBeGreaterThanOrEqual(4);
      expect(m.corals.length).toBe(SHORE_MARKS.corals);
      for (const x of [m.bar!, m.rest!, ...m.shells, ...m.pools]) expect(w.terrain.terrainAt(x.face, pointIndex(x.ci, x.cj))).toBe(SALTSHORE);
    }
  });

  it('The Long Bar: ankle-deep all the way, walked from the villages to a dry palm islet, only along the bar', () => {
    for (const w of worlds) {
      const t = w.terrain, b = t.shoreMarks!.bar!, hs = t.heights[b.face];
      const islet = b.face * FACE_POINTS + pointIndex(b.ci, b.cj);
      expect(hs[pointIndex(b.ci, b.cj)]).toBeGreaterThan(120);
      const depth: number[] = [];
      for (let q = 16; q < b.line.length - 16; q += 2) depth.push(-hs[pointIndex((b.line[q] + 128) >> 8, (b.line[q + 1] + 128) >> 8)]);
      expect(Math.max(...depth), `seed ${w.seed}: ${depth}`).toBeLessThan(40);
      expect(depth.filter((d) => d > 0).length, `seed ${w.seed}`).toBeGreaterThan(depth.length / 2);
      expect(walkReach(t.heights, t.villages)[islet], `seed ${w.seed}`).toBe(1);
      // Cut across the middle, the islet is cut off.
      const cut = t.heights.map((h) => h.slice()), mid = b.line.length >> 2;
      const ci = b.line[mid * 2] >> 8, cj = b.line[mid * 2 + 1] >> 8;
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) cut[b.face][pointIndex(ci + x, cj + y)] = Math.min(cut[b.face][pointIndex(ci + x, cj + y)], -300);
      expect(walkReach(cut, t.villages)[islet], `seed ${w.seed} cut`).toBe(0);
      let palms = 0;
      for (let k = 0; k < w.trees.count - w.trees.wild; k++) if (w.trees.face[k] === b.face && (w.trees.i[k] - b.ci) ** 2 + (w.trees.j[k] - b.cj) ** 2 <= 16) { palms++; expect(w.trees.species[k]).toBe(SALTPALM); }
      expect(palms, `seed ${w.seed}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('its far side takes a Dock, on water that floats a canoe out to the open sea', () => {
    for (const w of worlds) {
      const b = w.terrain.shoreMarks!.bar!, g = w.units.graph;
      const facing = [[1, 0], [0, 1], [-1, 0], [0, -1]].findIndex(([x, y]) => x === b.di && y === b.dj) * 2;
      const [i, j] = off(b, SHORE_MARKS.isletCells, 0);
      const buildings = (w.units as unknown as { buildings: { checkDock(f: number, i: number, j: number, d: number): { result: string } } }).buildings;
      expect(buildings.checkDock(b.face, i, j, facing).result, `seed ${w.seed}`).toBe('ok');
      const cm = (p: number): number => w.terrain.heights[g.face[p]][g.idx[p]];
      let deep = 0;
      for (let p = 0; p < g.count; p++) if (cm(p) < cm(deep)) deep = p;
      const sea = new Uint8Array(g.count), q = [deep];
      sea[deep] = 1;
      for (let n = 0; n < q.length; n++) for (let k = g.nStart[q[n]]; k < g.nStart[q[n] + 1]; k++) { const x = g.nList[k]; if (!sea[x] && cm(x) <= -45) { sea[x] = 1; q.push(x); } }
      expect(sea[g.idOf[b.face][pointIndex(...off(b, 6, 0))]], `seed ${w.seed}`).toBe(1);
    }
  });

  it("Leviathan's Rest: nine pairs of ribs and a skull on a level beach, open to walk through from end to end and between the ribs", () => {
    for (const w of worlds) {
      const t = w.terrain, m = t.shoreMarks!.rest!, g = w.units.graph;
      expect(count(w, KIND_RIB)).toBe(LEVIATHAN.ribs.length * 2);
      expect(count(w, KIND_SKULL)).toBe(1);
      const id = (a: number, b: number): number => g.idOf[m.face][pointIndex(...off(m, a, b))];
      for (let a = -5; a <= 3; a++) expect(w.units.paths.blocked[id(a, 0)], `seed ${w.seed} at ${a}`).toBe(0);
      let gaps = 0;
      for (let a = -3; a <= 2; a++) if (!w.units.paths.blocked[id(a, 1)] && !w.units.paths.blocked[id(a, 2)]) gaps++;
      expect(gaps).toBeGreaterThanOrEqual(3);
      expect(walkReach(t.heights, t.villages)[m.face * FACE_POINTS + pointIndex(m.ci, m.cj)], `seed ${w.seed}`).toBe(1);
      const hs = t.heights[m.face], bed: number[] = [];
      for (let a = -7; a <= 7; a++) for (let b = -2; b <= 2; b++) bed.push(hs[pointIndex(...off(m, a, b))]);
      expect(Math.min(...bed)).toBeGreaterThanOrEqual(50);
      expect(Math.max(...bed)).toBeLessThanOrEqual(150);
    }
  });

  it('Kin near it work a tenth faster, nobody further off', () => {
    for (const w of worlds) {
      const m = w.terrain.shoreMarks!.rest!, g = w.units.graph;
      for (let p = 0; p < g.count; p++) {
        const k = g.idx[p], i = k % (GRID_N + 1), j = Math.floor(k / (GRID_N + 1));
        const near = g.face[p] === m.face && (i - m.ci) ** 2 + (j - m.cj) ** 2 <= SHORE_MARKS.workCells ** 2;
        if ((w.units.mark[p] === 2) !== near) expect.fail(`seed ${w.seed} point ${p}: ${w.units.mark[p]} ${near}`);
      }
    }
  });

  it('Great Shells hide who stands in the mouth; their walls stand, their way in is open', () => {
    for (const w of worlds) {
      const g = w.units.graph;
      expect(count(w, KIND_SHELL)).toBe(SHORE_MARKS.shells * SHELL_WALLS.length);
      for (const m of w.terrain.shoreMarks!.shells) {
        const inside = g.idOf[m.face][pointIndex(m.ci, m.cj)], before = g.idOf[m.face][pointIndex(...off(m, -1, 0))];
        expect(w.units.cover![inside]).toBe(1);
        expect(w.units.paths.blocked[inside]).toBe(0);
        expect(w.units.paths.blocked[before]).toBe(0);
        expect(walkReach(w.terrain.heights, w.terrain.villages)[m.face * FACE_POINTS + pointIndex(m.ci, m.cj)]).toBe(1);
      }
    }
  });

  it('coral gardens lie under water shallow enough to see into; pools on dry shore rock', () => {
    for (const w of worlds) {
      for (const m of w.terrain.shoreMarks!.corals) {
        const h = w.terrain.heights[m.face][pointIndex(m.ci, m.cj)];
        expect(h).toBeLessThan(-60);
        expect(h).toBeGreaterThan(-140);
      }
      for (const m of w.terrain.shoreMarks!.pools) expect(w.terrain.heights[m.face][pointIndex(m.ci, m.cj)]).toBeGreaterThan(5);
      expect(count(w, KIND_POOL)).toBe(w.terrain.shoreMarks!.pools.length);
    }
  });

  it('no tree or other rock stands in them', () => {
    for (const w of worlds) {
      const M = w.terrain.shoreMarks!;
      for (let k = 0; k < w.trees.count - w.trees.wild; k++) expect(shoreMarkClear(M, w.trees.face[k], w.trees.i[k], w.trees.j[k])).toBe(false);
      for (let k = 0; k < w.boulders.count; k++) if (w.boulders.kind[k] < KIND_RIB && shoreMarkClear(M, w.boulders.face[k], w.boulders.i[k], w.boulders.j[k])) expect.fail(`seed ${w.seed} boulder kind ${w.boulders.kind[k]}`);
    }
  });

  it('every village keeps its beach and Dock', () => {
    for (const x of dockWalks(worlds[0])) {
      expect(x.spots).toBeGreaterThan(8);
      expect(x.walk).toBeLessThan(95);
    }
    expect(PATHING.deepCm).toBe(90);
  });
});
