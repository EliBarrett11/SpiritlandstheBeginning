// Step 181: easier to spot: army badges, last seen herds, the big map's filters and reach, the line round a tree.
import { describe, expect, it } from 'vitest';
import { ArmyGroups, type GroupPoint } from '../src/ui/armyGroups';
import { HerdMemory } from '../src/ui/herdMemory';
import { BIG_CAP_RAD, CAP_RAD, dirToMap, mapFrame, mapToDir, passes } from '../src/ui/minimapMath';
import { cardBalls } from '../src/render/hoverShape';

const band = (from: number, n: number, x: number, y: number, side = 1, role = 1): GroupPoint[] =>
  Array.from({ length: n }, (_, k) => ({ id: from + k, side, role, x: x + (k % 5) * 4, y: y + Math.floor(k / 5) * 4 }));

describe('Step 181: army badges', () => {
  it('a band is one group with everyone in it, at its middle, showing its commonest kind', () => {
    const pts = [...band(1, 10, 100, 100), ...band(50, 4, 104, 104, 1, 2)];
    const g = new ArmyGroups().regroup(pts, 44);
    expect(g).toHaveLength(1);
    expect(g[0].ids).toHaveLength(14);
    expect(g[0].role).toBe(1);
    expect(g[0].x).toBeCloseTo(pts.reduce((t, p) => t + p.x, 0) / 14, 6);
  });

  it('tribes are never mixed, bands far apart stay two, and nobody is counted twice', () => {
    const pts = [...band(1, 8, 100, 100), ...band(20, 8, 102, 102, 2), ...band(40, 6, 400, 100)];
    const g = new ArmyGroups().regroup(pts, 44);
    expect(g.map((a) => a.ids.length).sort()).toEqual([6, 8, 8]);
    expect(new Set(g.flatMap((a) => a.ids)).size).toBe(22);
    for (const a of g) expect(new Set(a.ids.map((id) => pts.find((p) => p.id === id)!.side)).size).toBe(1);
  });

  it('holds together: someone straying a little stays, far off leaves, and the groups then stay as they are', () => {
    const A = new ArmyGroups();
    const pts = band(1, 9, 100, 100);
    A.regroup(pts, 44);
    pts[8].x += 40;
    expect(A.regroup(pts, 44)).toHaveLength(1);
    pts[8].x += 100;
    for (let k = 0; k < 5; k++) expect(A.regroup(pts, 44).map((a) => a.ids.length)).toEqual([8, 1]);
  });

  it('two bands that meet become one, and the dead drop out at once', () => {
    const A = new ArmyGroups();
    const a = band(1, 6, 100, 100), b = band(20, 5, 300, 100);
    expect(A.regroup([...a, ...b], 44)).toHaveLength(2);
    for (const p of b) p.x -= 195;
    expect(A.regroup([...a, ...b], 44)).toHaveLength(1);
    A.follow([...a.slice(2), ...b]);
    expect(A.groups[0].ids).toHaveLength(9);
  });
});

describe('Step 181: herds last seen', () => {
  const herd = (point: number) => ({ id: 1, beasts: [{ id: 1, p: [point, 0, 0] as [number, number, number], point, goal: [0, 0, 0] as [number, number, number], meat: -1, fell: 0, wet: 0 }] });
  it('is marked where it is, then where it was last seen, never where it went; gone once that place is seen empty', () => {
    const M = new HerdMemory();
    let inSight = new Set<number>();
    const sees = (p: number): boolean => inSight.has(p);
    M.update([herd(5)], sees);
    expect(M.sights.size).toBe(0);
    inSight = new Set([5]);
    M.update([herd(5)], sees);
    expect(M.sights.get(1)).toMatchObject({ point: 5, now: true });
    inSight = new Set();
    M.update([herd(9)], sees);
    expect(M.sights.get(1)).toMatchObject({ point: 5, p: [5, 0, 0], now: false });
    inSight = new Set([5]);
    M.update([herd(9)], sees);
    expect(M.sights.size).toBe(0);
  });
});

describe('Step 181: the big map', () => {
  it('reaches further than the small one, and a click on it finds the place under it', () => {
    const F = mapFrame([0.3, 0.8, 0.52], [0, 0.2, -1]);
    const far = mapToDir(F, 0, 0.95, [0, 0, 0], BIG_CAP_RAD)!;
    expect(dirToMap(F, far, CAP_RAD).inside).toBe(false);
    const back = dirToMap(F, far, BIG_CAP_RAD);
    expect(back.inside).toBe(true);
    expect(back.y).toBeCloseTo(0.95, 6);
  });

  it('each button shows its own kind of thing, and always the villages', () => {
    const grove = { kind: 'food', tribe: -1 }, mineWar = { kind: 'warrior', tribe: 0, mine: true }, foeHut = { kind: 'building', tribe: 1, mine: false };
    const store = { kind: 'building', tribe: 0, mine: true, store: true }, wild = { kind: 'unit', tribe: -1 }, kin = { kind: 'unit', tribe: 0, mine: true };
    const all = [grove, mineWar, foeHut, store, wild, kin];
    expect(all.filter((d) => passes('all', d))).toHaveLength(6);
    expect(all.filter((d) => passes('food', d))).toEqual([grove, store]);
    expect(all.filter((d) => passes('warriors', d))).toEqual([mineWar]);
    expect(all.filter((d) => passes('enemies', d))).toEqual([foeHut]);
    expect(passes('food', { kind: 'village', tribe: 1 })).toBe(true);
  });
});

it('Step 181: a leaf card is filled with balls along its longer side; the bare trees\' tiny card gets none', () => {
  const out: number[] = [];
  cardBalls([[0, 0, 0], [1, 0, 0], [0, 3, 0], [1, 3, 0]], out);
  expect(out).toHaveLength(12);
  expect([out[0], out[1], out[5], out[9]]).toEqual([0.5, 0.5, 1.5, 2.5]);
  cardBalls([[0, -2, 0], [0.01, -2, 0], [0, -1.99, 0], [0.01, -1.99, 0]], out);
  expect(out).toHaveLength(12);
});
