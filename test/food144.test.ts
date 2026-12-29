import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { FOOD } from '../src/sim/economy';
import { DESTROYED, PROGRESS_FULL, STOREHOUSE, type Building } from '../src/sim/buildings';
import { GATHER_ENOUGH, GATHER_NONE, HEAP_ID, GATHER_PLENTY, type Grove } from '../src/sim/food';
import { ALIVE, KIN, ORDER_GATHER, unitsFromCm, type Unit } from '../src/sim/units';
import { pointIndex } from '../src/sim/cube';

/** Step 144: Storehouses, groves and gathering. */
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

describe('step 144: groves', () => {
  it('on 12 maps every side has a grove of its own at a like distance, and the shared ones are fair', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const w = match(seed);
      const F = w.units.food;
      const c = [0, 1].map((v) => w.units.villagePos(v));
      expect(F.groves.filter((g) => g.owner >= 0).map((g) => g.owner), `seed ${seed}`).toEqual([0, 1]);
      const shared = F.groves.filter((g) => g.owner < 0);
      expect(shared.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      for (const g of F.groves) {
        if (g.owner >= 0) expect(dist(g.p, c[g.owner])).toBeLessThan(dist(g.p, c[1 - g.owner]));
        else {
          const d = c.map((q) => dist(g.p, q));
          expect(Math.abs(d[0] - d[1]) / Math.max(...d)).toBeLessThanOrEqual(0.36);
        }
        expect(g.plants.length).toBe(g.owner >= 0 ? FOOD.plants : FOOD.sharedPlants);
        // Nothing can be built on it.
        const N1 = Math.round(Math.sqrt(w.terrain.heights[0].length)), ix = w.units.graph.idx[g.point];
        expect(w.units.canPlaceHut(0, w.units.graph.face[g.point], ix % N1, Math.trunc(ix / N1), 0, STOREHOUSE)).not.toBe('ok');
      }
    }
  }, 120000);

  it('a match without food has none, and four tribes get four of their own', () => {
    expect(match(1, [0, 1], 4, 0).units.food.groves).toHaveLength(0);
    const w = match(3, [0, 1, 2, 3], 4);
    // (Step 146: where they can't all walk to one grove, each has two more of its own instead of the shared ones.)
    const F = w.units.food, more = F.groves.some((g) => g.owner < 0) ? 1 : 1 + FOOD.alone;
    for (const v of [0, 1, 2, 3]) expect(F.groves.filter((g) => g.owner === v)).toHaveLength(more);
  }, 60000);

  it('grows back, and at half speed once picked bare until a quarter full', () => {
    const w = match(1, [0, 1], 4);
    const F = w.units.food, g = own(w);
    g.food = 20;
    run(w, FOOD.growTicks * 3);
    expect(g.food).toBe(23);
    while (g.food) F.pick(g, 0);
    expect(g.bare).toBe(true);
    run(w, FOOD.growTicks * 4);
    expect(g.food).toBe(2);
    run(w, FOOD.growTicks * 16);
    expect(g.food).toBe(10);
    expect(g.bare).toBe(false);
    run(w, FOOD.growTicks * 2);
    expect(g.food).toBe(12);
  }, 60000);
});

describe('step 144: the Storehouse', () => {
  it('may stand away from home, not on another tribe’s land, and (step 216) opens the land round it for homes', () => {
    const w = match(1);
    const g = own(w);
    const U = w.units;
    const G = U.graph, N1 = Math.round(Math.sqrt(w.terrain.heights[0].length));
    const plots = (): string[] => {
      const out: string[] = [];
      for (let p = 0; p < G.count; p++) if (dist([G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]], g.p) < unitsFromCm(3600)) out.push(U.canPlaceHut(0, G.face[p], G.idx[p] % N1, Math.trunc(G.idx[p] / N1), 0));
      return out;
    };
    const before = plots();
    const b = storeBy(w, g);
    run(w, 30);
    const after = plots();
    const n = (l: string[]): number => l.filter((r) => r === 'ok').length;
    expect(n(after)).toBeGreaterThan(n(before));
    const c = w.terrain.villages[1];
    let refused = 0;
    for (let d = 5; d < 12; d++) for (const [i, j] of [[d, 0], [-d, 0], [0, d], [0, -d]]) if (U.canPlaceHut(0, c.face, c.i + i, c.j + j, 0, STOREHOUSE) === 'area') refused++;
    expect(refused).toBeGreaterThan(0);
    expect(U.stores[0].map((q) => q.id)).toEqual([U.piles[0]!.id, b.id]);
  }, 60000);

  it('takes wood at the nearest store, gives it to a site near it, and spills half of it when it is destroyed', () => {
    const w = match(1);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_NONE });
    const U = w.units, W = U.woods, g = own(w);
    const b = storeBy(w, g);
    // (Step 203: neither sends the other wood by itself here.)
    for (const q of U.stores[0]) w.issue({ kind: 'link', village: 0, from: q.id, to: q.id, what: 0 });
    const pileId = U.piles[0]!.id;
    const before = W.pile.get(pileId)!;
    const us = kin(w).slice(0, 4);
    let tree = -1, bd = Infinity;
    for (let t = 0; t < W.count; t++) {
      if (!W.room(t)) continue;
      // (Not one right against its wall.)
      const d = dist(W.pos(t), U.stores[0][1].drop);
      if (d > unitsFromCm(700) && d < bd) { bd = d; tree = t; }
    }
    w.issue({ kind: 'chop', ids: us.map((u) => u.id), tree });
    run(w, 1500);
    expect(W.pile.get(b.id)!).toBeGreaterThan(3);
    expect(W.wood[0]).toBe(W.pile.get(b.id)! + W.pile.get(pileId)!);
    expect(W.pile.get(pileId)!).toBeLessThanOrEqual(before);
    // A second Storehouse beside it is built from the first one's logs.
    w.issue({ kind: 'stop', ids: us.map((u) => u.id) });
    w.step();
    while (W.pile.get(b.id)! < 12) W.deliver(b.id, 0);
    const home = W.pile.get(pileId)!, there = W.pile.get(b.id)!;
    const s = spotBy(w, { p: U.stores[0][1].centre }, 0, 1200, 8000);
    w.issue({ kind: 'placeHut', village: 0, ...s, facing: 0, ids: us.map((u) => u.id), type: STOREHOUSE });
    // (Logs still lying where the tree fell are carried in meanwhile: the lowest count shows what the builders took.)
    let low = there;
    run(w, 1500, () => { low = Math.min(low, W.pile.get(b.id)!); });
    const b2 = w.buildings.list.find((x) => x.type === STOREHOUSE && x !== b)!;
    expect(b2.progress).toBe(PROGRESS_FULL);
    // (Step 203: the new one may send it some.)
    expect(W.pile.get(pileId)!).toBeGreaterThanOrEqual(home);
    expect(low).toBeLessThan(there);
    // Destroyed: gone from the tribe's count, part of it on the ground, every log accounted for.
    U.food.stock.set(b.id, 30);
    const n = W.pile.get(b.id)!, all = W.wood[0], ground = W.ground.length;
    w.issue({ kind: 'hurt', id: b.id, amount: 1000 });
    run(w, 2);
    expect(b.state).toBe(DESTROYED);
    expect(W.pile.has(b.id)).toBe(false);
    expect(W.wood[0]).toBe(all - n);
    // (And maybe the log of one who was just bringing it there.)
    expect(W.ground.length - ground).toBeGreaterThanOrEqual(Math.trunc(n / 2));
    expect(W.ground.length - ground).toBeLessThanOrEqual(Math.trunc(n / 2) + 2);
    expect(W.lostWood).toBe(n - Math.trunc(n / 2));
    expect(U.foodOf(0)).toBe(0);
  }, 120000);
});

describe('step 144: gathering', () => {
  it('Kin sent to a grove pick and carry about three baskets a minute each', () => {
    const w = match(2);
    const U = w.units, g = own(w);
    const b = storeBy(w, g);
    const us = kin(w).slice(0, 6);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_NONE });
    w.issue({ kind: 'gather', ids: us.map((u) => u.id), grove: g.id });
    run(w, 600);
    for (const u of us) expect(u.order).toBe(ORDER_GATHER);
    const at = U.food.picked[0];
    let carried = 0;
    run(w, 1200, () => { carried = Math.max(carried, us.filter((u) => u.basket).length); });
    const perMin = (U.food.picked[0] - at) / 2 / us.length;
    expect(perMin).toBeGreaterThan(2);
    expect(perMin).toBeLessThan(6);
    expect(carried).toBeGreaterThan(0);
    // (Step 201: some of it has gone on to the homes.)
    expect(b.id && U.foodOf(0)).toBeGreaterThan(20);
    // Another order: out of the grove, the basket gone, its place free.
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: [...U.villagePos(0)] as [number, number, number] });
    run(w, 3);
    expect(us.every((u) => !u.basket && !u.grove && u.order !== ORDER_GATHER)).toBe(true);
    expect(g.pickers.every((id) => id === 0)).toBe(true);
  }, 60000);

  it('needs a Storehouse', () => {
    const w = match(2);
    const us = kin(w).slice(0, 3);
    // (Step 194: the one the tribe starts with is lost.)
    w.issue({ kind: 'hurt', id: w.units.stores[0][0].id, amount: 1000 });
    run(w, 2);
    w.issue({ kind: 'gather', ids: us.map((u) => u.id), grove: own(w).id });
    run(w, 5);
    expect(us.some((u) => u.order === ORDER_GATHER)).toBe(false);
  }, 60000);

  it('idle Kin gather on their own near a Storehouse, keep a small store, more on Plenty and none on None', () => {
    const w = match(2);
    const U = w.units, g = own(w);
    storeBy(w, g);
    // (Step 203: building first; one goes on at the Storehouse by the grove for as long as it has room.)
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_ENOUGH });
    let peak = 0, full = false;
    for (let k = 0; k < 4500 && !full; k++) {
      w.step();
      full = U.foodOf(0) >= FOOD.keepMin && kin(w).filter((u) => u.order === ORDER_GATHER && u.grove < HEAP_ID).length <= 1;
    }
    expect(full).toBe(true);
    U.population[0] = 0;
    w.issue({ kind: 'spawnKin', village: 0, count: 28, wander: true });
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_PLENTY });
    peak = 0;
    for (let k = 0; k < 4500 && peak < 22; k++) {
      w.step();
      peak = Math.max(peak, U.foodOf(0));
    }
    expect(peak).toBeGreaterThanOrEqual(22);
    // None: no more is picked.
    for (const st of U.stores[0]) if (st.food) U.food.stock.set(st.id, 0);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: GATHER_NONE });
    run(w, 300);
    const n = U.food.picked[0];
    run(w, 600);
    expect(U.food.picked[0]).toBe(n);
  }, 60000);

  it('is the same twice', () => {
    const go = (): number => {
      const w = match(5);
      const g = own(w);
      storeBy(w, g);
      w.issue({ kind: 'gather', ids: kin(w).slice(0, 4).map((u) => u.id), grove: g.id });
      run(w, 900);
      expect(w.units.graph.idOf[0][pointIndex(1, 1)]).toBeGreaterThanOrEqual(0);
      return w.checksum();
    };
    expect(go()).toBe(go());
  }, 60000);
});
