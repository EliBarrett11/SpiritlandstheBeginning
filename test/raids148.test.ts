import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { Rival } from '../src/ai/rival';
import { FOOD } from '../src/sim/economy';
import { DESTROYED, PROGRESS_FULL, STOREHOUSE, type Building } from '../src/sim/buildings';
import { CARRY_FOOD, CARRY_WOOD, GATHER_NONE, HEAP_ID, ROUTE_ID, type Grove } from '../src/sim/food';
import { ALIVE, KIN, ORDER_GATHER, unitsFromCm, type Unit } from '../src/sim/units';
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

/** The nearest spot to a grove (at least minCm away) where village v may put a Storehouse. */
function spotBy(w: World, g: { p: readonly number[] }, v = 0, minCm = 900, maxCm = 3600): { face: number; i: number; j: number } {
  const G = w.units.graph, N1 = Math.round(Math.sqrt(w.terrain.heights[0].length));
  const cand: [number, number][] = [];
  for (let p = 0; p < G.count; p++) {
    const d = dist([G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]], g.p);
    if (d >= unitsFromCm(minCm) && d <= unitsFromCm(maxCm)) cand.push([d, p]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  for (const [, p] of cand) {
    const s = { face: G.face[p], i: G.idx[p] % N1, j: Math.trunc(G.idx[p] / N1) };
    if (w.units.canPlaceHut(v, s.face, s.i, s.j, 0, STOREHOUSE) === 'ok') return s;
  }
  throw new Error('no spot');
}
/** A finished Storehouse of village v by grove g. */
function storeBy(w: World, g: { p: readonly number[] }, v = 0): Building {
  const s = spotBy(w, g, v);
  w.issue({ kind: 'placeHut', village: v, ...s, facing: 0, ids: [], type: STOREHOUSE });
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
  it('a destroyed Storehouse spills half its food and part of its wood, and its owner fetches them', () => {
    const w = match(1);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_NONE });
    const a = mine(w), F = w.units.food;
    F.stock.set(a.id, 60);
    raze(w, a);
    expect(a.state).toBe(DESTROYED);
    expect(F.stock.has(a.id)).toBe(false);
    expect(F.heaps).toHaveLength(1);
    expect(F.heaps[0].food).toBe(30);
    expect(w.units.woods.ground.filter((g) => F.heaps[0].logs.includes(g.id))).toHaveLength(F.heaps[0].logs.length);
  }, 60000);

  it('the enemy can carry it off to its own Storehouse, three baskets at a time', () => {
    const w = match(1), F = w.units.food;
    const b = storeBy(w, own(w, 1), 1);
    F.stock.set(b.id, 0);
    const at = storeOf(w, b);
    F.spill(at.drop, w.units["pointOf"](at.drop), 12, [], w.tick);
    const us = kin(w, 1).slice(0, 2), h = F.heaps[0];
    for (const u of us) put(w, u, at.drop);
    w.issue({ kind: 'gather', ids: us.map((u) => u.id), grove: HEAP_ID + h.id });
    let most = 0;
    run(w, 900, () => { for (const u of us) most = Math.max(most, u.load); });
    expect(most).toBe(FOOD.load);
    expect(F.heaps).toHaveLength(0);
    // (They have eaten a basket or two since, and step 197: some went on to the homes that need it.)
    expect(w.units.foodOf(1) + F.eaten[1]).toBeGreaterThanOrEqual(12);
  }, 60000);

  it('one killed or called away with baskets drops them; what nobody fetches is gone in the end', () => {
    const w = match(2, [0, 1], 6), F = w.units.food;
    const [u, k] = kin(w);
    for (const x of [u, k]) { x.basket = 1; x.load = 3; x.order = ORDER_GATHER; }
    w.issue({ kind: 'stop', ids: [u.id] });
    w.units["hurtUnit"](k, 100000, null, u.p);
    run(w, 1);
    const total = F.heaps.reduce((n, h) => n + h.food, 0);
    expect(u.basket).toBe(0);
    expect(total).toBeGreaterThanOrEqual(3);
    run(w, FOOD.heapTicks + 2);
    expect(F.heaps).toHaveLength(0);
  }, 60000);
});

describe('step 148: carriers', () => {
  /** Two Storehouses of village 0, the first full of food and with wood. */
  function pair(seed: number): { w: World; a: Building; b: Building } {
    const w = match(seed, [0, 1], 16);
    const a = mine(w);
    const at = storeOf(w, a);
    const s = spotBy(w, { p: at.drop }, 0, 1500, 6000);
    w.issue({ kind: 'placeHut', village: 0, ...s, facing: 0, ids: [], type: STOREHOUSE });
    w.step();
    const b = w.buildings.list[w.buildings.list.length - 1];
    w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_NONE });
    run(w, 2);
    return { w, a, b };
  }

  it('idle Kin carry food until the other store is full, at most four of them', () => {
    const { w, a, b } = pair(1), F = w.units.food;
    F.stock.set(a.id, 90);
    F.stock.set(b.id, 60);
    w.issue({ kind: 'link', village: 0, from: a.id, to: b.id, what: CARRY_FOOD });
    w.step();
    expect(F.routes.get(a.id)?.to).toBe(b.id);
    let most = 0;
    for (let k = 0; k < 6000 && F.stored(b.id) < 75; k++) {
      w.step();
      most = Math.max(most, w.units.carriersOn(F.routes.get(a.id)!));
    }
    // (They stop when the baskets on their way fill it; people eat meanwhile, so it is seldom brimful.)
    expect(F.stored(b.id)).toBeGreaterThanOrEqual(75);
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(FOOD.carriers);
  }, 90000);

  it('wood goes too; turned round it takes the old one\'s place; it ends with either store', () => {
    const { w, a, b } = pair(1), F = w.units.food;
    for (let k = 0; k < 20; k++) w.units.woods.deliver(a.id, 0);
    w.issue({ kind: 'link', village: 0, from: a.id, to: b.id, what: CARRY_FOOD | CARRY_WOOD });
    w.step();
    w.issue({ kind: 'link', village: 0, from: b.id, to: a.id, what: CARRY_WOOD });
    w.step();
    expect([...F.routes.keys()]).toEqual([b.id]);
    // Not another village's, nor to itself.
    w.issue({ kind: 'link', village: 1, from: b.id, to: a.id, what: 0 });
    w.step();
    expect(F.routes.size).toBe(1);
    raze(w, a);
    run(w, 2);
    expect(F.routes.size).toBe(0);
    expect(kin(w).some((u) => u.order === ORDER_GATHER && u.grove >= ROUTE_ID)).toBe(false);
  }, 90000);

  it('plays out the same twice', () => {
    const go = (): number => {
      const { w, a, b } = pair(3);
      w.units.food.stock.set(a.id, 90);
      w.issue({ kind: 'link', village: 0, from: a.id, to: b.id, what: CARRY_FOOD | CARRY_WOOD });
      run(w, 600);
      raze(w, a);
      run(w, 600);
      return w.checksum();
    };
    expect(go()).toBe(go());
  }, 120000);
});

describe('step 148: rivals', () => {
  it('one fetches goods that lie further off than its Kin look by themselves', () => {
    const w = match(1), F = w.units.food, b = mine(w), at = storeOf(w, b);
    const s = spotBy(w, { p: at.drop }, 0, 4500, 8000), G = w.units.graph;
    const pt = G.idOf[s.face][pointIndex(s.i, s.j)];
    const p = [G.pos[pt * 3], G.pos[pt * 3 + 1], G.pos[pt * 3 + 2]];
    F.spill(p, pt, 9, [], w.tick);
    w.vision.sees = () => true;
    const r = new Rival(w, 0, 2, 1);
    let went = false;
    run(w, 400, () => { r.step(); went ||= kin(w).some((u) => u.grove === HEAP_ID + F.heaps[0]?.id); });
    expect(went).toBe(true);
  }, 60000);

  it('every other wave goes for a Storehouse that has stood for a while, by a route that ends at it', () => {
    const w = match(1), b = storeBy(w, own(w, 1), 1);
    const r = new Rival(w, 0, 2, 1), v = w.units.villagePos(0);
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
    expect(r['raid']).toBe(0);
  }, 60000);
});
