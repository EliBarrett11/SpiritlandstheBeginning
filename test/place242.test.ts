/** Step 242 (Elliott, after the first online match): plots across the joins of the planet's faces, and slopes the Kin flatten first. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { BUILDING_RULES, CAMPFIRE, CIRCLE, WOODPILE, foldSpot, HUT, LODGE_SHIELD, PROGRESS_FULL, STOREHOUSE, typeCells, type Building } from '../src/sim/buildings';
import { copiesOf, cubePos, foldCell, foldDir, foldPoint, spherifyInt } from '../src/sim/cube';
import { GRID_N } from '../src/sim/planetConstants';
import { PATHING } from '../src/sim/economy';
import { gridToDir } from '../src/render/terrainMath';
import { hutFrame } from '../src/render/hutFrame';

const N = GRID_N;
const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
const corners = (c: readonly number[]): [number, number][] => {
  const m = new Map<string, [number, number]>();
  for (let k = 0; k < c.length; k += 2) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) m.set(`${c[k] + a},${c[k + 1] + b}`, [c[k] + a, c[k + 1] + b]);
  return [...m.values()];
};
const match = (seed: number): World => {
  const w = new World(seed);
  for (const v of [0, 1]) w.issue({ kind: 'setupVillage', village: v, huts: 1, kin: 14, wood: 40 });
  run(w, 3);
  return w;
};
const h = (w: World, p: number): number => w.terrain.heights[w.units.graph.face[p]][w.units.graph.idx[p]];
const range = (w: World, face: number, cells: readonly number[]): number => {
  const hs = corners(cells).map(([i, j]) => h(w, w.units.graph.at(face, i, j)));
  return Math.max(...hs) - Math.min(...hs);
};
/** Lays a plot for village 0 and has six of its people build it (put down beside it: the walk is not the point). */
function raise(w: World, s: { face: number; i: number; j: number; facing: number }, type: number): Building {
  const n = w.buildings.list.length, us = w.units.list.filter((u) => u.village === 0).slice(0, 6);
  w.issue({ kind: 'placeHut', village: 0, ...s, type, ids: us.map((u) => u.id) });
  w.step();
  const b = w.buildings.list[n];
  expect(b?.type).toBe(type);
  return b;
}

describe('step 242: the grid goes on over the joins', () => {
  it('names each point, cell and direction past an edge as the next face does', () => {
    for (let f = 0; f < 6; f++)
      for (const [i, j, di, dj] of [[-1, 30, 1, 0], [N + 1, 30, -1, 0], [30, -1, 0, 1], [30, N + 1, 0, -1]]) {
        const p = foldPoint(f, i, j), edge = cubePos(f, i + di, j + dj);
        expect(p.face).not.toBe(f);
        // One step in from the edge the two share, straight across from this side's.
        const e = copiesOf(edge).find((c) => c.face === p.face)!;
        expect(Math.abs(e.i - p.i) + Math.abs(e.j - p.j)).toBe(1);
        expect(foldDir(f, i, j, di, dj)).toEqual([e.i - p.i, e.j - p.j]);
        const c = foldCell(f, i > N ? N : i, j > N ? N : j);
        expect(c.face).toBe(p.face);
        expect(Math.min(c.i, c.j, N - 1 - c.i, N - 1 - c.j)).toBe(0);
        const d = [0, 0, 0], s = spherifyInt(cubePos(p.face, p.i, p.j)), l = Math.hypot(...s);
        gridToDir(f, i, j, d);
        for (let k = 0; k < 3; k++) expect(d[k]).toBeCloseTo(s[k] / l, 4);
      }
  });

  it('Kin build a Hut, a lodge and a Storehouse on a join, and its cells are taken on both faces', () => {
    // Map 2: both villages lie on a join.
    let across = 0;
    for (const type of [HUT, LODGE_SHIELD, STOREHOUSE]) {
      const w = match(2), c = w.terrain.villages[0], U = w.units;
      let s: ReturnType<typeof foldSpot> | null = null;
      for (let r = 4; r < 16 && !s; r++)
        for (let a = -r; a <= r && !s; a++)
          for (const [x, y] of [[r, a], [-r, a], [a, r], [a, -r]]) {
            const at = foldSpot(c.face, c.i + x, c.j + y, 0);
            const cells = typeCells(type, at.i, at.j, at.facing);
            if (cells.some((q) => q < 0 || q >= N) && cells.some((_, k) => k % 2 === 0 && cells[k] >= 0 && cells[k + 1] >= 0 && cells[k] < N && cells[k + 1] < N) && U.canPlaceHut(0, at.face, at.i, at.j, at.facing, type) === 'ok') { s = at; break; }
          }
      expect(s, `type ${type}`).toBeTruthy();
      const b = raise(w, s!, type), faces = new Set<number>();
      for (let k = 0; k < b.cells.length; k += 2) {
        const q = foldCell(b.face, b.cells[k], b.cells[k + 1]);
        faces.add(q.face);
        expect(w.buildings.occupiedAt(q.face, q.i, q.j)).toBe(true);
      }
      expect(faces.size).toBe(2);
      for (let t = 0; t < 6000 && b.progress < PROGRESS_FULL; t++) w.step();
      expect(b.progress, `type ${type}`).toBe(PROGRESS_FULL);
      expect(range(w, b.face, b.cells)).toBe(0);
      // Paths go round it: its middle is blocked; drawn and ruled it faces the same way.
      const mid = corners(b.cells).filter(([i, j]) => [[0, 0], [-1, 0], [0, -1], [-1, -1]].every(([x, y]) => { for (let k = 0; k < b.cells.length; k += 2) if (b.cells[k] === i + x && b.cells[k + 1] === j + y) return true; return false; }));
      for (const [i, j] of mid) expect(U.paths.blocked[U.graph.at(b.face, i, j)]).toBe(1);
      const f = hutFrame(b), door = U.info(b).door, l = Math.hypot(...door), out = door.map((x, k) => x / l - f.dir[k]), ol = Math.hypot(...out);
      expect((out[0] * f.fwd[0] + out[1] * f.fwd[1] + out[2] * f.fwd[2]) / ol).toBeGreaterThan(0.97);
      for (let k = 0; k < b.cells.length; k += 2) across++;
      const cells = b.cells.slice(), face = b.face;
      w.issue({ kind: 'remove', id: b.id });
      w.step();
      for (let k = 0; k < cells.length; k += 2) expect(w.buildings.occupiedAt(face, cells[k], cells[k + 1])).toBe(false);
    }
    expect(across).toBeGreaterThan(0);
  }, 60000);
});

describe('step 242: villages on a join', () => {
  it('every village starts with its Campfire, Spirit Circle and woodpile (map 2 had no Campfires)', () => {
    for (const seed of [2, 5, 6]) {
      const w = new World(seed);
      for (let v = 0; v < 4; v++) for (const type of [CAMPFIRE, CIRCLE, WOODPILE]) expect(w.buildings.list.some((b) => b.type === type && w.units.villageOfSite(b) === v), `map ${seed} village ${v} type ${type}`).toBe(true);
    }
  });
});

describe('step 242: slopes', () => {
  it('lets a plot on a slope be laid, levels it flat, and leaves no bank round it too steep to walk that was not before', () => {
    let done = 0, refused = 0;
    for (const seed of [1, 3, 5, 9]) {
      const w = new World(seed), g = w.units.graph;
      for (let p = 0; p < g.count && done < 60; p += 23) {
        const face = g.face[p], i = g.idx[p] % (N + 1), j = Math.trunc(g.idx[p] / (N + 1)), type = [HUT, LODGE_SHIELD, STOREHOUSE][p % 3];
        const c = w.buildings.check(face, i, j, 0, false, type), r = range(w, face, typeCells(type, i, j, 0));
        if (c.result === 'steep') refused++;
        if (c.result !== 'ok' || r <= BUILDING_RULES.maxRangeCm) continue;
        const before = w.terrain.heights.map((h) => h.slice());
        const b = w.buildings.placeSite(face, i, j, 0, 0, type) as Building;
        expect(b.levelSteps).toBeGreaterThanOrEqual(4);
        for (let n = 1; n <= b.levelSteps; n++) w.buildings.levelSite(b, n);
        expect(range(w, face, b.cells)).toBe(0);
        done++;
        const near = (q: number): boolean => Math.abs(g.pos[q * 3] - g.pos[p * 3]) + Math.abs(g.pos[q * 3 + 1] - g.pos[p * 3 + 1]) + Math.abs(g.pos[q * 3 + 2] - g.pos[p * 3 + 2]) < 100000;
        for (let q = 0; q < g.count; q++) {
          if (!near(q)) continue;
          for (let k = g.nStart[q]; k < g.nStart[q + 1]; k++) {
            const o = g.nList[k], run = Math.hypot(g.pos[q * 3] - g.pos[o * 3], g.pos[q * 3 + 1] - g.pos[o * 3 + 1], g.pos[q * 3 + 2] - g.pos[o * 3 + 2]) * 0.0581;
            // (Straight steps along the grid: the slanting ones are only short cuts.)
            const same = g.face[q] === g.face[o] && (g.idx[q] % (N + 1) === g.idx[o] % (N + 1) || Math.trunc(g.idx[q] / (N + 1)) === Math.trunc(g.idx[o] / (N + 1)));
            if (!same) continue;
            const was = Math.abs(before[g.face[q]][g.idx[q]] - before[g.face[o]][g.idx[o]]), now = Math.abs(h(w, q) - h(w, o));
            if (now > was + 2 * BUILDING_RULES.bankSlackCm) expect((now * 1000) / run, `seed ${seed} point ${q}`).toBeLessThan(PATHING.maxGradePerMille);
          }
        }
        w.buildings.apply({ kind: 'remove', id: b.id });
      }
    }
    expect(done).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(0);
  }, 60000);

  it('the Kin jump the slope flat, taking longer than on level ground, then build', () => {
    const w = match(1), U = w.units, g = U.graph, at = U.villagePos(0);
    let best = -1, bd = Infinity;
    for (let p = 0; p < g.count; p++) {
      const d = g.d2(p, at), i = g.idx[p] % (N + 1), j = Math.trunc(g.idx[p] / (N + 1));
      if (d >= bd || w.buildings.check(g.face[p], i, j, 0, true, STOREHOUSE).result !== 'ok' || U.canPlaceHut(0, g.face[p], i, j, 0, STOREHOUSE) !== 'ok') continue;
      if (range(w, g.face[p], typeCells(STOREHOUSE, i, j, 0)) < 350) continue;
      bd = d;
      best = p;
    }
    expect(best).toBeGreaterThanOrEqual(0);
    const b = raise(w, { face: g.face[best], i: g.idx[best] % (N + 1), j: Math.trunc(g.idx[best] / (N + 1)), facing: 0 }, STOREHOUSE);
    expect(b.levelNeed).toBeGreaterThan(200);
    for (let t = 0; t < 8000 && b.progress < PROGRESS_FULL; t++) w.step();
    expect(b.progress).toBe(PROGRESS_FULL);
    expect(range(w, b.face, b.cells)).toBe(0);
  }, 60000);
});
