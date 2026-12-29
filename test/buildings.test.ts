import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { DEFAULT_SEED } from '../src/sim/terrain';
import { GRID_N } from '../src/sim/planetConstants';
import { foldCell, foldPoint, pointIndex } from '../src/sim/cube';
import {
  BUILDING_RULES, DAMAGED, DESTROYED, FINISHED, HEALTH_FULL, PLOT, PROGRESS_FULL, SIZE_LARGE, SIZE_MEDIUM,
  STAGE_STARTS, hutCells, stageOf, type Building, type PlaceResult,
} from '../src/sim/buildings';

const N = GRID_N;

/** The first spot (spiralling out from village v's centre) where a Hut facing `facing` may go. */
function findSpot(w: World, v = 0, facing = 0, skip = 0): { face: number; i: number; j: number } {
  const c = w.terrain.villages[v];
  let found = 0;
  for (let r = 0; r < 30; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = c.i + di, j = c.j + dj;
        if (w.buildings.check(c.face, i, j, facing, false, 0, true).result === 'ok' && i > 6 && j > 6 && i < N - 6 && j < N - 6 && found++ === skip) return { face: c.face, i, j };
      }
  throw new Error('no spot');
}

function run(w: World, ticks: number): void {
  for (let k = 0; k < ticks; k++) w.step();
}

function placeNow(w: World, face: number, i: number, j: number, facing: number, extra: Partial<{ size: number; progress: number; health: number }> = {}): Building {
  const before = w.buildings.list.length;
  w.issue({ kind: 'place', face, i, j, facing, ...extra });
  w.step();
  expect(w.buildings.list.length).toBe(before + 1);
  return w.buildings.list[w.buildings.list.length - 1];
}

describe('building rules (step 6b)', () => {
  it('a Hut footprint is 8 distinct cells, centred on its point, for all 8 facings', () => {
    for (let f = 0; f < 8; f++) {
      const cells = hutCells(50, 50, f);
      expect(cells.length).toBe(16);
      const keys = new Set<number>();
      let sx = 0, sy = 0;
      for (let k = 0; k < cells.length; k += 2) {
        keys.add(cells[k + 1] * N + cells[k]);
        sx += cells[k] + 0.5 - 50;
        sy += cells[k + 1] + 0.5 - 50;
      }
      expect(keys.size).toBe(8);
      expect(sx).toBe(0);
      expect(sy).toBe(0);
      // Every cell touches another one along an edge (one piece, walkable round).
      for (let k = 0; k < cells.length; k += 2) {
        let touches = false;
        for (let m = 0; m < cells.length; m += 2) if (Math.abs(cells[k] - cells[m]) + Math.abs(cells[k + 1] - cells[m + 1]) === 1) touches = true;
        expect(touches).toBe(true);
      }
    }
  });

  it('levelling: the plot is flat at the median height, the ring gets half the change, nothing moves over 2 m', () => {
    const w = new World(DEFAULT_SEED);
    const s = findSpot(w, 1, 0);
    const edits0 = w.buildings.edits.length; // step 8: the villages' Campfires and Spirit Circles levelled theirs
    const before = w.terrain.heights[s.face].slice();
    const b = placeNow(w, s.face, s.i, s.j, 0);
    const hs = w.terrain.heights[s.face];
    const pts = new Set<number>();
    for (let k = 0; k < b.cells.length; k += 2)
      for (let y = 0; y <= 1; y++) for (let x = 0; x <= 1; x++) pts.add(pointIndex(b.cells[k] + x, b.cells[k + 1] + y));
    expect(pts.size).toBe(15); // 3 x 5 corners
    const old = [...pts].map((p) => before[p]).sort((a, c) => a - c);
    expect(b.levelCm).toBe(old[7]);
    for (const p of pts) {
      expect(hs[p]).toBe(b.levelCm);
      expect(Math.abs(before[p] - b.levelCm)).toBeLessThanOrEqual(BUILDING_RULES.maxLevelChangeCm);
      expect(w.buildings.plotPoints[s.face][p]).toBe(1);
    }
    // Ring: halfway between the old height and the level.
    let ring = 0;
    for (let j = s.j - 4; j <= s.j + 4; j++)
      for (let i = s.i - 4; i <= s.i + 4; i++) {
        const p = pointIndex(i, j);
        if (pts.has(p)) continue;
        let near = false;
        for (const q of pts) if (Math.abs((q % (N + 1)) - i) <= 1 && Math.abs(Math.floor(q / (N + 1)) - j) <= 1) near = true;
        if (near) {
          ring++;
          // (Step 242: ground that belongs to another building stays.)
          const theirs = [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([x, y]) => w.buildings.occupiedAt(s.face, i + x, j + y));
          expect(hs[p]).toBe(theirs ? before[p] : Math.floor((before[p] + b.levelCm) / 2));
        } else expect(hs[p]).toBe(before[p]);
      }
    expect(ring).toBe(20); // the ring round a 3 x 5 block of points: 5 x 7 - 15
    expect(w.buildings.edits.length).toBe(edits0 + 1);
  });

  it('refuses water, steep ground, face edges, trees, boulders, other plots and the walkway gap', () => {
    const w = new World(DEFAULT_SEED);
    const B = w.buildings;
    const seen = new Set<PlaceResult>();
    // A sweep over every face: whatever the result, an accepted plot never covers a tree, a boulder, water or a steep slope.
    const treeCell = new Set<number>();
    for (let k = 0; k < w.trees.count; k++) treeCell.add((w.trees.face[k] * N + w.trees.j[k]) * N + w.trees.i[k]);
    const boulderCell = new Set<number>();
    for (let k = 0; k < w.boulders.count; k++) boulderCell.add((w.boulders.face[k] * N + w.boulders.j[k]) * N + w.boulders.i[k]);
    let ok = 0;
    for (let f = 0; f < 6; f++)
      for (let j = 0; j <= N; j += 3)
        for (let i = 0; i <= N; i += 3)
          for (const facing of [0, 3, 6]) {
            const c = B.check(f, i, j, facing);
            seen.add(c.result);
            if (c.result !== 'ok') continue;
            ok++;
            let lo = Infinity, hi = -Infinity;
            for (let k = 0; k < c.cells.length; k += 2) {
              const cell = foldCell(f, c.cells[k], c.cells[k + 1]), key = (cell.face * N + cell.j) * N + cell.i;
              expect(treeCell.has(key)).toBe(false);
              expect(boulderCell.has(key)).toBe(false);
              for (let y = 0; y <= 1; y++)
                for (let x = 0; x <= 1; x++) {
                  const p = foldPoint(f, c.cells[k] + x, c.cells[k + 1] + y), h = w.terrain.heightAt(p.face, p.i, p.j);
                  lo = Math.min(lo, h);
                  hi = Math.max(hi, h);
                  expect(c.cells[k] + x).toBeGreaterThanOrEqual(-4);
                  expect(c.cells[k] + x).toBeLessThanOrEqual(N + 4);
                }
            }
            expect(lo).toBeGreaterThanOrEqual(BUILDING_RULES.minHeightCm);
            expect(hi - lo).toBeLessThanOrEqual(BUILDING_RULES.steepRangeCm);
          }
    expect(ok).toBeGreaterThan(200);
    for (const r of ['water', 'steep', 'edge', 'tree', 'boulder'] as PlaceResult[]) expect(seen.has(r), r).toBe(true);
    expect(B.check(0, 50, 50, 8).result).toBe('facing');

    // Other plots: on top of one, and next to one without a free cell between.
    // (A spot whose neighbour three cells over is clear of other buildings: step 8's Campfires and Spirit Circles.)
    let s = findSpot(w, 0, 0);
    for (let k = 1; ['walkway', 'occupied'].includes(B.check(s.face, s.i, s.j + 3, 0).result); k++) s = findSpot(w, 0, 0, k);
    placeNow(w, s.face, s.i, s.j, 0);
    expect(B.check(s.face, s.i, s.j, 0).result).toBe('occupied');
    expect(B.check(s.face, s.i + 1, s.j, 0).result).toBe('occupied');
    // Footprint spans i - 2 .. i + 1 and j - 1 .. j: a plot 2 cells over across j touches it; 3 cells over leaves a gap.
    expect(B.check(s.face, s.i, s.j + 2, 0).result).toBe('walkway');
    const gap = B.check(s.face, s.i, s.j + 3, 0).result;
    expect(['ok', 'water', 'steep', 'level', 'tree', 'boulder']).toContain(gap);
    expect(gap).not.toBe('walkway');
    expect(gap).not.toBe('occupied');
  }, 60000);

  it('debug commands build, grow, damage and burn a Hut; the ruin fades and frees its cells but the plot stays flat', () => {
    const w = new World(DEFAULT_SEED);
    const s = findSpot(w, 2, 2);
    const b = placeNow(w, s.face, s.i, s.j, 2);
    expect(b.state).toBe(PLOT);
    expect(stageOf(b.progress)).toBe(0);
    for (const target of STAGE_STARTS.slice(1)) {
      w.issue({ kind: 'advance', id: b.id, amount: target - b.progress });
      w.step();
      expect(b.progress).toBe(target);
    }
    expect(b.state).toBe(FINISHED);
    expect(stageOf(b.progress)).toBe(5);
    w.issue({ kind: 'grow', id: b.id });
    w.step();
    expect([b.size, b.fromSize, b.progress]).toEqual([SIZE_MEDIUM, 0, 0]);
    w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
    w.issue({ kind: 'grow', id: b.id });
    run(w, 1);
    expect([b.size, b.fromSize]).toEqual([SIZE_LARGE, SIZE_MEDIUM]);
    w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
    w.step();
    w.issue({ kind: 'grow', id: b.id }); // already large: ignored
    w.step();
    expect([b.size, b.state, b.fromSize]).toEqual([SIZE_LARGE, FINISHED, -1]);
    for (let k = 1; k <= 3; k++) {
      w.issue({ kind: 'damage', id: b.id });
      w.step();
      expect(b.health).toBe(HEALTH_FULL - k * BUILDING_RULES.damageStep);
      expect(b.state).toBe(DAMAGED);
    }
    // Fire finishes it in well under a minute.
    w.issue({ kind: 'burn', id: b.id });
    let t = 0;
    while (b.state !== DESTROYED && t < 600) {
      w.step();
      t++;
    }
    expect(b.state).toBe(DESTROYED);
    expect(t).toBeLessThan(400);
    run(w, BUILDING_RULES.ruinTicks + 1);
    expect(w.buildings.byId(b.id)).toBeUndefined();
    expect(w.buildings.check(s.face, s.i, s.j, 2).result).toBe('ok');
    for (let k = 0; k < b.cells.length; k += 2) expect(w.terrain.heights[s.face][pointIndex(b.cells[k], b.cells[k + 1])]).toBe(b.levelCm);
  }, 60000);

  it('is deterministic: the same commands on the same ticks give the same world, another order a different one', () => {
    const play = (swap: boolean): number => {
      const w = new World(DEFAULT_SEED);
      const a = findSpot(w, 0, 0);
      const b = findSpot(w, 3, 4);
      const order = swap ? [b, a] : [a, b];
      w.issue({ kind: 'place', ...order[0], facing: 0 });
      run(w, 3);
      w.issue({ kind: 'place', ...order[1], facing: 4, size: 2, progress: 600 });
      run(w, 2);
      for (const x of w.buildings.list) w.issue({ kind: 'advance', id: x.id, amount: 300 });
      w.issue({ kind: 'burn', id: w.buildings.list[0].id });
      run(w, 120);
      return w.checksum();
    };
    const one = play(false);
    expect(play(false)).toBe(one);
    expect(play(true)).not.toBe(one);
  }, 60000);
});
