/**
 * Step 201 (Elliott): homes need food and spirit. A Storehouse with food within reach feeds them, a Spirit Circle or a
 * Campfire lights them while the Spiritcaller lives; with both they thrive, with one they get by, with neither they
 * struggle. Food goes by itself to the Storehouses whose homes are short of it.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { CAMPFIRE, HUT, STOREHOUSE, type Building } from '../src/sim/buildings';
import { BUILD, FOOD } from '../src/sim/economy';
import { MANA, Spells } from '../src/sim/spells';
import { CALLER, HOME_GETTING_BY, HOME_STRUGGLING, HOME_THRIVING, KIN, unitsFromCm } from '../src/sim/units';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
/** A match with food whose first village has `kin` people (30 of 100 feed themselves). */
function match(kin: number, huts = 8): World {
  const w = new World(1);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : huts, kin: v ? 4 : kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: 0 });
  run(w, 20);
  return w;
}
const homes = (w: World): Building[] => w.buildings.list.filter((b) => b.type === HUT && w.units.villageOfSite(b) === 0);
const store = (w: World): Building => w.buildings.list.find((b) => b.type === STOREHOUSE && w.units.villageOfSite(b) === 0)!;

describe('step 201: what a home needs', () => {
  it('a small tribe feeds itself; a larger one needs a Storehouse with food in reach', () => {
    const small = match(20);
    expect(homes(small).every((b) => small.units.homeState(b, 0) === HOME_THRIVING)).toBe(true);
    const w = match(38), U = w.units, near = homes(w).filter((b) => U.homeStoreNear(b, 0));
    expect(near.length).toBeGreaterThan(0);
    run(w, BUILD.homeHungryTicks + 20);
    expect(near.every((b) => U.homeState(b, 0) === HOME_GETTING_BY)).toBe(true);
    U.food.stock.set(store(w).id, 60);
    run(w, 20);
    expect(near.every((b) => U.homeState(b, 0) === HOME_THRIVING)).toBe(true);
  });

  it('the light goes out while the Spiritcaller is dead; children come slower and care drains with neither', () => {
    const w = match(38), U = w.units, b = homes(w).find((h) => U.homeStoreNear(h, 0))!;
    U.food.stock.set(store(w).id, 90);
    run(w, 20);
    const best = U.birthGain(b, 0, HOME_THRIVING);
    expect(U.birthGain(b, 0, HOME_GETTING_BY) / best).toBeCloseTo(0.5, 2);
    expect(U.birthGain(b, 0, HOME_STRUGGLING) / best).toBeCloseTo(0.25, 2);
    U.food.stock.set(store(w).id, 0);
    run(w, BUILD.homeHungryTicks + 20);
    expect(U.homeState(b, 0)).toBe(HOME_GETTING_BY);
    const her = U.list.find((u) => u.type === CALLER && u.village === 0)!;
    U['hurtUnit'](her, 100000, null, her.p);
    run(w, 60);
    expect(U.callerReturn(0)).toBeGreaterThan(0);
    expect(U.homeLit(b, 0)).toBe(false);
    expect(U.homeState(b, 0)).toBe(HOME_STRUGGLING);
    b.growT = 5000;
    run(w, 40);
    expect(b.growT).toBeLessThan(5000);
    expect(b.size).toBe(0);
  });

  it('a home out of reach of the Spirit Circle is lit by a Campfire', () => {
    const w = match(20), U = w.units, b = homes(w)[0];
    for (const f of [...w.buildings.list]) if ((f.type === CAMPFIRE || f.type === 2) && U.villageOfSite(f) === 0) w.issue({ kind: 'hurt', id: f.id, amount: 1e9 });
    run(w, 5);
    expect(U.homeFire(b, 0)).toBe(false);
    const g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length)), c = U.info(b).c, near = unitsFromCm(4000) ** 2;
    let placed = false;
    for (let p = 0; p < g.count && !placed; p++) {
      if (g.d2(p, c) > near) continue;
      const s = { face: g.face[p], i: g.idx[p] % side, j: Math.trunc(g.idx[p] / side) };
      if (U.canPlaceHut(0, s.face, s.i, s.j, 0, CAMPFIRE) !== 'ok') continue;
      w.issue({ kind: 'placeHut', village: 0, ...s, facing: 0, ids: [], type: CAMPFIRE });
      w.step();
      const f = w.buildings.list[w.buildings.list.length - 1];
      w.issue({ kind: 'advance', id: f.id, amount: 1000 });
      placed = true;
    }
    expect(placed).toBe(true);
    run(w, 5);
    expect(U.homeLit(b, 0)).toBe(true);
  });
});

describe('step 201: what homes give', () => {
  it('people in bigger homes make more mana, and the light takes a twentieth of it', () => {
    const c = { caller: 1, praying: 0, prayBonus: 0, working: 10, resting: 0, idle: 0, homeless: 0, homeBonus: 0, warMoving: 0, warIdle: 0 };
    expect(Spells.spirit({ ...c, homeBonus: 100 }) - Spells.spirit(c)).toBe(MANA.busy);
    expect(Spells.income({ ...c, homeBonus: 100 })).toBeGreaterThan(Spells.income(c));
    const w = match(20), U = w.units;
    run(w, 20);
    expect(U.lightsHomes[0]).toBe(true);
    const T = U.spells.tribes[0];
    expect(T.income).toBe(Math.trunc((Spells.income(T.from) * (100 - BUILD.lightPct)) / 100));
    for (const b of homes(w)) b.size = 1;
    expect(U.manaCounts(0).homeBonus).toBe(10 * (U.manaCounts(0).working + U.manaCounts(0).resting));
  });

  it('hurt people heal at home, twice as fast in a large one', () => {
    const gain = [0, 2].map((size) => {
      const w = match(20), U = w.units, b = homes(w)[0];
      b.size = size;
      const u = U.list.find((x) => x.village === 0 && x.type === KIN)!;
      w.issue({ kind: 'enterHut', ids: [u.id], hut: b.id });
      for (let t = 0; t < 900 && !u.inside; t++) w.step();
      expect(u.inside).toBe(true);
      u.hp = 5;
      u.hurt = -1000;
      run(w, 100);
      return u.hp - 5;
    });
    expect(gain[0]).toBe(10);
    expect(gain[1]).toBe(20);
  });
});

describe('step 201: trade between Storehouses runs itself', () => {
  function pair(): { w: World; a: Building; b: Building } {
    const w = match(38), U = w.units, a = store(w), g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length)), c = U.info(a).c;
    let b: Building | undefined;
    for (let p = 0; p < g.count && !b; p++) {
      const d = g.d2(p, c);
      if (d < unitsFromCm(6000) ** 2 || d > unitsFromCm(7500) ** 2) continue;
      const s = { face: g.face[p], i: g.idx[p] % side, j: Math.trunc(g.idx[p] / side) };
      if (U.canPlaceHut(0, s.face, s.i, s.j, 0, STOREHOUSE) !== 'ok') continue;
      w.issue({ kind: 'placeHut', village: 0, ...s, facing: 0, ids: [], type: STOREHOUSE });
      w.step();
      const n = w.buildings.list[w.buildings.list.length - 1];
      if (n.type !== STOREHOUSE || n.id === a.id) continue;
      w.issue({ kind: 'advance', id: n.id, amount: 1000 });
      w.step();
      b = n;
    }
    return { w, a, b: b! };
  }

  it('the one with food and nobody round it sends it to the one with the homes; told to stop, it keeps it', () => {
    const { w, a, b } = pair(), F = w.units.food;
    F.stock.set(b.id, 60);
    run(w, FOOD.tradeEvery + 10);
    expect(F.routes.get(b.id)).toMatchObject({ to: a.id, auto: true });
    for (let t = 0; t < 4000 && F.stored(a.id) < 6; t++) w.step();
    expect(F.stored(a.id)).toBeGreaterThanOrEqual(6);
    w.issue({ kind: 'link', village: 0, from: b.id, to: b.id, what: 0 });
    run(w, FOOD.tradeEvery * 2);
    expect(F.routes.has(b.id)).toBe(false);
  }, 60000);
});
