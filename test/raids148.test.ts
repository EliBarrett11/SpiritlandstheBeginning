import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { nearestFree } from '../src/ui/settling';
import { Rival } from '../src/ai/rival';
import { FOOD } from '../src/sim/economy';
import { DESTROYED, PROGRESS_FULL, STOREHOUSE, type Building } from '../src/sim/buildings';
import { HEAP_ID, type Grove } from '../src/sim/food';
import { ALIVE, KIN, unitsFromCm, type Unit } from '../src/sim/units';
import { pointIndex } from '../src/sim/cube';

/** Step 148: goods on the ground, and carriers between stores. */
function match(seed: number, villages = [0, 1], kin = 12, food = 1): World {
  const w = new World(seed);
  for (const v of villages) w.issue({ kind: 'setupVillage', village: v, huts: 3, kin, wood: 40 });
  w.issue({ kind: 'startMatch', villages, food });
  w.step();
  return w;
}
const run = (w: World, n: number, every?: () => void): void => { for (let k = 0; k < n; k++) { w.step(); every?.(); } };
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const kin = (w: World, v = 0): Unit[] => w.units.list.filter((u) => u.village === v && u.type === KIN && u.state === ALIVE);

/** The nearest level spot to g, at least minCm away. */
function spotBy(w: World, g: { p: readonly number[] }, minCm: number, maxCm: number): { face: number; i: number; j: number } {
  const G = w.units.graph, N1 = Math.round(Math.sqrt(w.terrain.heights[0].length));
  const cand: [number, number][] = [];
  for (let p = 0; p < G.count; p++) {
    const d = dist([G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]], g.p);
    if (d >= unitsFromCm(minCm) && d <= unitsFromCm(maxCm)) cand.push([d, p]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  for (const [, p] of cand) {
    const s = { face: G.face[p], i: G.idx[p] % N1, j: Math.trunc(G.idx[p] / N1) };
    if (w.units.paths.isDry(p)) return s;
  }
  throw new Error('no spot');
}
/** A finished Storehouse of village v beside the free Food source nearest to p (step 254: one building a source). */
function storeBy(w: World, g: { p: readonly number[] }, v = 0): Building {
  const U = w.units, source = nearestFree(w, U.sources(), g.p as [number, number, number]);
  const s = U.food.grove(source)!;
  w.issue({ kind: 'placeHut', village: v, face: s.face, i: s.i, j: s.j, facing: s.facing, ids: [], type: STOREHOUSE, source });
  w.step();
  const b = w.buildings.list[w.buildings.list.length - 1];
  expect(b.type).toBe(STOREHOUSE);
  w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
  run(w, 2);
  return b;
}
const own = (w: World, v = 0): Grove => w.units.food.groves.find((g) => g.owner === v)!;
const storeOf = (w: World, b: Building) => w.units.stores.flat().find((s) => s.id === b.id)!;
const mine = (w: World): Building => storeBy(w, own(w));
const raze = (w: World, b: Building): void => { w.issue({ kind: 'hurt', id: b.id, amount: 1e9 }); run(w, 2); };
const put = (w: World, u: Unit, p: readonly number[]): void => {
  u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
  u.point = w.units.graph.nearest(p as [number, number, number], w.units.graph.locate(p as [number, number, number]));
  u.path = null;
  u.walking = false;
};

describe('step 148: goods on the ground', () => {
  it('a destroyed Storehouse spills part of its wood', () => {
    const w = match(1);
    w.issue({ kind: 'setBusy', village: 0, on: false });
    const a = mine(w), F = w.units.food;
    while ((w.woods.pile.get(a.id) ?? 0) < 12) w.woods.deliver(a.id, 0);
    raze(w, a);
    expect(a.state).toBe(DESTROYED);
    expect(F.heaps).toHaveLength(1);
    expect(F.heaps[0].logs.length).toBeGreaterThanOrEqual(6);
    expect(w.units.woods.ground.filter((g) => F.heaps[0].logs.includes(g.id))).toHaveLength(F.heaps[0].logs.length);
  }, 60000);

  it('the enemy can carry it off to its own Storehouse; what nobody fetches is gone in the end', () => {
    const w = match(1), F = w.units.food, W = w.woods, a = mine(w);
    while ((W.pile.get(a.id) ?? 0) < 12) W.deliver(a.id, 0);
    raze(w, a);
    const b = storeBy(w, own(w, 1), 1), h = F.heaps[0], us = kin(w, 1).slice(0, 2), n = h.logs.length;
    w.issue({ kind: 'setBusy', village: 1, on: false });
    for (const u of us) put(w, u, h.p);
    w.issue({ kind: 'gather', ids: us.map((u) => u.id), grove: HEAP_ID + h.id });
    run(w, 60);
    expect(us.some((u) => u.log)).toBe(true);
    expect(h.logs.length).toBeLessThan(n);
    expect(w.units.stores[1].some((s) => s.id === b.id)).toBe(true);
    run(w, FOOD.heapTicks + 2);
    expect(F.heaps).toHaveLength(0);
  }, 60000);
});

describe('step 148: rivals', () => {
  it('one fetches goods that lie further off than its Kin look by themselves', () => {
    const w = match(1), F = w.units.food, W = w.woods, b = mine(w), at = storeOf(w, b);
    const s = spotBy(w, { p: at.drop }, 4500, 8000), G = w.units.graph;
    const pt = G.idOf[s.face][pointIndex(s.i, s.j)];
    const p = [G.pos[pt * 3], G.pos[pt * 3 + 1], G.pos[pt * 3 + 2]];
    const from = w.units.stores[0][0].id, had = W.pile.get(from) ?? 0;
    expect(had).toBeGreaterThan(0);
    raze(w, w.units.building(from)!);
    const logs = F.heaps[0].logs.splice(0);
    F.heaps.length = 0;
    F.spill(p, pt, logs, w.tick);
    w.vision.sees = () => true;
    const r = new Rival(w, 0, 4, 1);
    let went = false;
    run(w, 400, () => { r.step(); went ||= kin(w).some((u) => u.grove === HEAP_ID + F.heaps[0]?.id); });
    expect(went).toBe(true);
  }, 60000);

  it('a wave goes for a Storehouse that has stood for a while, by a route that ends at it; then (step 276) for the last one, shown to all', () => {
    const w = match(1), b = storeBy(w, own(w, 1), 1);
    const r = new Rival(w, 0, 4, 1), v = w.units.villagePos(0);
    w.issue({ kind: 'spawnAt', village: 0, target: [v[0], v[1], v[2]], count: 12, role: 1 });
    r.log.waves = 1;
    r['nextWave'] = 0;
    r['spotted'].set(b.id, 0);
    run(w, 60, () => r['attack'](r['people']()));
    expect(r['raid']).toBe(b.id);
    const end = r['route'][r['route'].length - 1];
    expect(dist(end, storeOf(w, b).centre)).toBeLessThan(unitsFromCm(1500));
    raze(w, b);
    run(w, 11, () => r['attack'](r['people']()));
    const left = w.buildings.list.filter((s) => s.type === STOREHOUSE && s.state !== DESTROYED && w.units.villageOfSite(s) === 1);
    expect(left).toHaveLength(1);
    expect(w.match.shown).toEqual([left[0].id]);
    run(w, 11, () => r['attack'](r['people']()));
    expect(r['raid']).toBe(left[0].id);
  }, 60000);
});
