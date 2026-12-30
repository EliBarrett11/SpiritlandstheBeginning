/**
 * Step 247 (Elliott: https://claude.ai/artifact/73pLXjjmFA166fgwZp7c7B): homes grow by the food and wood of a Storehouse
 * near by; Kin fill the jobs by themselves; people at a Campfire make its homes raise children faster; Kin pray by
 * themselves; the land at the start is smooth and has what one needs.
 */
import { describe, expect, it } from 'vitest';
import { CAMPFIRE, HUT, SIZE_MEDIUM, STOREHOUSE, type Building } from '../src/sim/buildings';
import { BUILD, FOOD, START } from '../src/sim/economy';
import { CARRY_FOOD, CARRY_WOOD } from '../src/sim/food';
import { MANA, Spells } from '../src/sim/spells';
import { ALIVE, isWarrior, KIN, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';
import { allowed } from '../src/net/orders';
import { buildingMark } from '../src/ui/markInfo';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
/** A match with food: village 0 with its first Storehouse, a Campfire and `huts` homes; nobody works by themselves unless `busy`. */
function match(kin: number, huts = 4, busy = false, seed = 1): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : huts, kin: v ? 4 : kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  w.issue({ kind: 'setBusy', village: 0, on: busy });
  run(w, 20);
  return w;
}
const of = (w: World, type: number): Building[] => w.buildings.list.filter((b) => b.type === type && b.state !== 3 && w.units.villageOfSite(b) === 0);
const mine = (w: World): Unit[] => w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE);
const living = (w: World, b: Building): number => mine(w).filter((u) => u.homeId === b.id).length;
/** Nobody at the fires, now and later. */
const dark = (w: World): void => { for (const f of of(w, CAMPFIRE)) w.issue({ kind: 'hurt', id: f.id, amount: 1e9 }); };
const stock = (w: World, food: number, wood = 0): Building => {
  const s = of(w, STOREHOUSE)[0];
  w.units.food.stock.set(s.id, food);
  if (wood) w.woods.addStart(s.id, 0, wood);
  return s;
};

describe('step 247: places and children', () => {
  it('a home has 4 places, food opens 2 more, and a child eats 4 baskets', () => {
    const w = match(8, 2), U = w.units, homes = of(w, HUT);
    dark(w);
    const s = stock(w, 0);
    run(w, BUILD.childTicks + 50);
    expect(homes.map((b) => U.capOf(b))).toEqual([4, 4]);
    expect(mine(w).length).toBe(8);
    stock(w, 60);
    run(w, 20);
    expect(homes.map((b) => U.capOf(b))).toEqual([6, 6]);
    run(w, BUILD.childTicks + 30);
    expect(mine(w).length).toBe(10);
    run(w, BUILD.childTicks + 30);
    expect(homes.map((b) => living(w, b))).toEqual([6, 6]);
    expect(U.food.stored(s.id)).toBe(60 - 4 * BUILD.childFood);
    // The food gone, everyone stays, and nobody more is born.
    stock(w, 0);
    run(w, BUILD.childTicks * 2);
    expect(mine(w).length).toBe(12);
    expect(homes.map((b) => U.capOf(b))).toEqual([6, 6]);
  }, 30_000);

  it('homes of one Storehouse get about the same from it', () => {
    const w = match(16, 4), homes = of(w, HUT);
    dark(w);
    stock(w, 8);
    run(w, BUILD.childTicks * 2);
    // Two baskets each: half a child each.
    expect(homes.map((b) => b.meals)).toEqual([2, 2, 2, 2]);
    expect(mine(w).length).toBe(16);
  }, 30_000);

  it('a home uses the nearest Storehouse that is supplied', () => {
    const w = match(16, 4), U = w.units, b = of(w, HUT)[0], s = stock(w, 5);
    expect(U.homeStoreNear(b, 0)?.id).toBe(s.id);
    U.food.groves.length = 0;
    U.food.herds.list.length = 0;
    stock(w, 0);
    expect(U.homeStoreNear(b, 0)).toBeNull();
  });
});

describe('step 247: bigger homes', () => {
  it('each step costs more than the one before at the same Storehouse', () => {
    const w = match(24, 4), U = w.units, homes = of(w, HUT);
    const s = stock(w, 60);
    run(w, 20);
    const G = BUILD.growWood;
    expect(U.growCost(s.id, 0)).toBe(G[0]);
    homes[0].size = 1;
    expect(U.growCost(s.id, 0)).toBe(G[1]);
    homes[1].size = 2;
    expect(U.growCost(s.id, 0)).toBe(G[3]);
    for (let k = 1; k < G.length; k++) expect(G[k]).toBeGreaterThan(G[k - 1]);
    expect(G[G.length - 1]).toBe(60);
  });

  it('a full home takes its wood a log at a time, is built by those who live there, and every log is accounted for', () => {
    const w = match(24, 4), U = w.units, W = w.woods;
    dark(w);
    const s = stock(w, 60, 40);
    const all = (): number => {
      const carried = U.list.filter((u) => u.log).length, sites = w.buildings.list.reduce((n, b) => n + b.siteWood + b.woodUsed, 0);
      return carried + sites + W.ground.length + [...W.pile.values()].reduce((a, b) => a + b, 0) + W.builtIn + W.lostWood - W.cutTotal;
    };
    const was = all();
    run(w, 170);
    const homes = of(w, HUT);
    expect(homes.every((b) => living(w, b) === 6)).toBe(true);
    const first = homes.filter((b) => b.growNeed);
    expect(first.length).toBeGreaterThan(0);
    expect(first.map((b) => b.growNeed).sort((a, b) => a - b)).toEqual(BUILD.growWood.slice(0, first.length));
    expect(Math.max(...homes.map((b) => b.growT))).toBe(1);
    run(w, BUILD.logEvery);
    expect(Math.max(...homes.map((b) => b.growT))).toBe(2);
    for (let t = 0; t < 4000 && !homes.some((b) => b.size === SIZE_MEDIUM && b.fromSize < 0); t++) w.step();
    const grown = homes.find((b) => b.size === SIZE_MEDIUM && b.fromSize < 0)!;
    expect(grown).toBeDefined();
    expect(U.capOf(grown)).toBe(9);
    expect(all()).toBe(was);
    expect(s.id).toBeGreaterThan(0);
  }, 30_000);
});

describe('step 247: the light of a Campfire', () => {
  it('idle Kin go and sit there by themselves; 20 people make children come twice as fast', () => {
    const w = match(24, 5), U = w.units, b = of(w, HUT)[0], fire = of(w, CAMPFIRE)[0], h = U.hearths.get(fire.id)!;
    expect(h.spots.length).toBe(BUILD.fireFolk);
    run(w, 900);
    expect(h.folk).toBeGreaterThanOrEqual(18);
    // They count as idle still.
    expect(U.idleKin(0)).toBeGreaterThanOrEqual(18);
    U.homeLight.set(b.id, 0);
    const slow = U.birthGain(b);
    U.homeLight.set(b.id, 100);
    expect(U.birthGain(b) / slow).toBeCloseTo(2, 2);
    U.homeLight.set(b.id, 50);
    expect(U.birthGain(b) / slow).toBeCloseTo(1.5, 2);
    expect(buildingMark(w, fire, '').ring?.v).toBe(`${h.folk} of 20`);
  }, 30_000);

  it('anyone sent there stays until called, and takes the place of an idle Kin', () => {
    const w = match(24, 5), U = w.units, fire = of(w, CAMPFIRE)[0], h = U.hearths.get(fire.id)!;
    run(w, 900);
    const us = mine(w).slice(0, 6), ids = us.map((u) => u.id);
    w.issue({ kind: 'train', ids, role: ROLE_SHIELD });
    run(w, 5);
    w.issue({ kind: 'fireside', ids, fire: fire.id });
    run(w, 600);
    expect(us.every((u) => isWarrior(u) && U.sentToFire(u) && u.acting)).toBe(true);
    expect(h.folk).toBeGreaterThanOrEqual(18);
    expect(new Set(h.by.filter(Boolean)).size).toBe(h.by.filter(Boolean).length);
    w.issue({ kind: 'moveUnits', ids: [ids[0]], target: U.villagePos(0) });
    run(w, 30);
    expect(U.sentToFire(us[0])).toBe(false);
    expect(h.by.includes(ids[0])).toBe(false);
    // Online: only one's own people.
    expect(allowed(w, 0, { kind: 'fireside', ids, fire: fire.id })).not.toBeNull();
    expect(allowed(w, 1, { kind: 'fireside', ids, fire: fire.id })).toBeNull();
  }, 30_000);

  it('the homes it lights give mana', () => {
    const w = match(24, 5), U = w.units;
    run(w, 900);
    const c = U.manaCounts(0);
    expect(c.light).toBeGreaterThan(0);
    expect(Spells.income(c)).toBeGreaterThan(Spells.income({ ...c, light: 0 }));
  }, 30_000);
});

describe('step 247: Kin find their own work', () => {
  it('about 15 % pray at the Spirit Circle; more can be sent, and stay', () => {
    const w = match(24, 5, true), U = w.units;
    run(w, 600);
    const want = U.prayersWanted(0);
    expect(want).toBe(Math.trunc((U.population[0] * MANA.prayPct) / 100));
    expect(U.prayersOf(0).length).toBe(want);
    const more = mine(w).filter((u) => !U.prayingAt(u)).slice(0, 4);
    w.issue({ kind: 'pray', ids: more.map((u) => u.id) });
    run(w, 400);
    expect(more.every((u) => U.prayingAt(u) > 0)).toBe(true);
    expect(U.prayersOf(0).length).toBeGreaterThanOrEqual(want + 4);
  }, 30_000);

  it('at most four a food source and four at wood; none for a full store', () => {
    const w = match(24, 5, true), U = w.units, own = U.food.groves.find((g) => g.owner === 0)!, s = of(w, STOREHOUSE)[0];
    const reaches = U.grovesNear(s).includes(own);
    let food = 0, wood = 0;
    const count = (what: number): number => mine(w).filter((u) => U.worksFor(u.id, s.id, what)).length;
    for (let t = 0; t < 900; t++) { w.step(); food = Math.max(food, count(CARRY_FOOD)); wood = Math.max(wood, count(CARRY_WOOD)); }
    expect(wood).toBe(BUILD.woodHands);
    expect(food).toBe(reaches ? BUILD.foodHands * (U.grovesNear(s).length + U.herdsNear(s).length) : 0);
    U.popCap = U.population[0];
    for (let k = 0; k < 60; k++) { U.food.stock.set(s.id, FOOD.storeMax); w.woods.pile.set(s.id, FOOD.woodFull); run(w, 10); }
    expect(count(CARRY_FOOD)).toBe(0);
  }, 30_000);
});

describe('step 247: the land at the start', () => {
  it('has berries about 30 m off, trees enough and room for a large settlement, on every map', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const w = match(4, 0, false, seed), U = w.units, g = U.graph, N1 = Math.round(Math.sqrt(g.idOf[0].length));
      for (const v of [0, 1]) {
        const c = U.villagePos(v), own = U.food.groves.find((o) => o.owner === v)!, m = (cm: number): number => unitsFromCm(cm) ** 2;
        expect(g.d2(own.point, c), `seed ${seed}`).toBeLessThanOrEqual(m(5600));
        expect(U['treesNear'](c, unitsFromCm(START.reachCm)), `seed ${seed} side ${v}`).toBeGreaterThanOrEqual(START.trees - 4);
        let plots = 0, land = 0;
        for (let p = 0; p < g.count; p++) {
          if (g.d2(p, c) > m(4500)) continue;
          const i = g.idx[p] % N1, j = Math.trunc(g.idx[p] / N1);
          if (i >= N1 - 1 || j >= N1 - 1) continue;
          land++;
          if (U.canPlaceHut(v, g.face[p], i, j, 0) === 'ok') plots++;
        }
        expect(plots / land, `seed ${seed} side ${v}: ${plots} of ${land}`).toBeGreaterThan(0.4);
      }
    }
  }, 120_000);

  it('is the same for everyone', () => {
    const sum = (): number => { const w = match(16, 4, true, 3); run(w, 600); return w.checksum(); };
    expect(sum()).toBe(sum());
  }, 60_000);
});
