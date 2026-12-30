/**
 * Step 254 (Elliott: https://claude.ai/artifact/73pLXjjmFA166fgwZp7c7B): every Food source takes one building and feeds six
 * homes while enough Kin gather and trade; homes eat from their nearest Storehouse; Wood is the only stockpile, and a home is
 * made bigger with it when the player says so.
 */
import { describe, expect, it } from 'vitest';
import { allowed } from '../src/net/orders';
import { CAMPFIRE, HUT, OUTPOST, SIZE_MEDIUM, STOREHOUSE, type Building } from '../src/sim/buildings';
import { BUILD, FOOD, TRADE } from '../src/sim/economy';
import { CARRY_FOOD, CARRY_TRADE, ROUTE_ID } from '../src/sim/food';
import { ALIVE, KIN, ORDER_GATHER, unitsFromCm, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';
import { buildingMark, homesWanting, sourceMark } from '../src/ui/markInfo';
import { feedOf, hasHeart, homeAt, litFrom, nearestFree } from '../src/ui/settling';
import { TradeWatch } from '../src/ui/tradeWatch';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
function match(kin: number, huts = 8, seed = 1, wood = 30): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : huts, kin: v ? 4 : kin, wood });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  run(w, 5);
  return w;
}
const mine = (w: World, type: number): Building[] => w.buildings.list.filter((b) => b.type === type && b.state !== 3 && w.units.villageOfSite(b) === 0);
const people = (w: World): Unit[] => w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE);
const finish = (w: World, b: Building): void => { w.issue({ kind: 'advance', id: b.id, amount: 1000 }); run(w, 2); };
const raze = (w: World, b: Building): void => { w.issue({ kind: 'hurt', id: b.id, amount: 1e9 }); run(w, 2); };
/** The free Food sources, the nearest to a place first. */
const free = (w: World, p: readonly number[]): number[] => {
  const left = new Set(w.units.sources()), out: number[] = [];
  for (let s = nearestFree(w, left, p); s; s = nearestFree(w, left, p)) { out.push(s); left.delete(s); }
  return out;
};
/** A finished Storehouse or Outpost of village 0 beside the n-th free source from its first Storehouse. */
function beside(w: World, type: number, n = 0): Building {
  const U = w.units, a = mine(w, STOREHOUSE)[0];
  for (const s of free(w, U.info(a).c).slice(n)) {
    const q = U.sourcePlots(0, s, type)[0];
    if (!q) continue;
    const at = { face: q.face, i: q.i, j: q.j, facing: q.facing }, had = mine(w, type).length;
    w.issue(type === OUTPOST ? { kind: 'placeOutpost', village: 0, ...at, ids: [], store: a.id, source: s } : { kind: 'placeHut', village: 0, ...at, ids: [], type, source: s });
    w.step();
    const b = mine(w, type)[had];
    if (!b) continue;
    finish(w, b);
    expect(U.food.sourceOf(b.id)).toBe(s);
    return b;
  }
  throw new Error('no place');
}
const traders = (w: World, o: Building): Unit[] => people(w).filter((u) => u.order === ORDER_GATHER && u.grove === ROUTE_ID + o.id);

describe('step 254: Food sources', () => {
  it('a Storehouse and an Outpost stand only beside one, and it takes one building until that falls', () => {
    const w = match(12), U = w.units, a = mine(w, STOREHOUSE)[0], s = U.food.sourceOf(a.id);
    expect(s).toBeGreaterThan(0);
    expect(U.holder(s)).toBe(a);
    // Beside the one it holds: taken. In the open: no source.
    const g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length)), said = { source: 0, taken: 0, ok: 0 } as Record<string, number>, near = unitsFromCm(FOOD.holdCm) ** 2;
    for (let k = 0; k < g.count; k += 3) {
      const r = U.canPlaceHut(0, g.face[k], g.idx[k] % side, Math.trunc(g.idx[k] / side), 0, STOREHOUSE), p = [g.pos[k * 3], g.pos[k * 3 + 1], g.pos[k * 3 + 2]];
      said[r] = (said[r] ?? 0) + 1;
      const by = U.sources().filter((q) => U.sourceAt(q).some((c) => c.reduce((n, x, i) => n + (x - p[i]) ** 2, 0) <= near));
      if (r === 'source') expect(by.length).toBe(0);
      if (r === 'ok') expect(by.some((q) => !U.holder(q))).toBe(true);
      if (r === 'taken') expect(by.length > 0 && by.every((q) => !!U.holder(q))).toBe(true);
    }
    expect(said.source).toBeGreaterThan(100);
    expect(said.ok).toBeGreaterThan(20);
    expect(U.sourcePlots(0, s, STOREHOUSE)).toEqual([]);
    raze(w, a);
    expect(U.holder(s)).toBeUndefined();
    expect(U.sourcePlots(0, s, STOREHOUSE).length).toBeGreaterThan(0);
  }, 60_000);

  it('feeds six homes with three gatherers; the seventh and eighth keep their four places', () => {
    const w = match(20), U = w.units, a = mine(w, STOREHOUSE)[0], homes = mine(w, HUT);
    run(w, 700);
    expect(U.gatherersWanted(a)).toBe(FOOD.gatherers);
    expect(U.handsAt(a.id, CARRY_FOOD)).toBe(3);
    expect(U.feeds(a.id)).toBe(FOOD.homes);
    expect(homes.map((b) => U.homeFed(b))).toEqual([true, true, true, true, true, true, false, false]);
    expect(homes.map((b) => U.capOf(b))).toEqual([6, 6, 6, 6, 6, 6, 4, 4]);
    expect(feedOf(w, a.id)).toEqual({ homes: 8, of: 6, fed: 6 });
    // Food is no stock: nothing of it is kept anywhere.
    expect('stock' in U.food).toBe(false);
  }, 60_000);

  it('with nobody gathering no child is born, and nobody starves or leaves', () => {
    const w = match(24), U = w.units, a = mine(w, STOREHOUSE)[0];
    run(w, 700);
    w.issue({ kind: 'setBusy', village: 0, on: false });
    w.issue({ kind: 'stop', ids: people(w).map((u) => u.id) });
    run(w, FOOD.lapseTicks + 400);
    expect(U.feeds(a.id)).toBe(0);
    const n = people(w).length;
    run(w, BUILD.childTicks * 2);
    expect(people(w).length).toBe(n);
  }, 60_000);
});

describe('step 254: an Outpost feeds a Storehouse', () => {
  it('six homes more, with three gatherers and a trader for each 60 m; fewer traders, fewer homes', () => {
    const w = match(48, 12), U = w.units, a = mine(w, STOREHOUSE)[0];
    U.popCap = 0;
    run(w, 600);
    expect(feedOf(w, a.id)).toMatchObject({ homes: 12, of: 6, fed: 6 });
    const o = beside(w, OUTPOST), r = U.food.routes.get(o.id)!;
    run(w, 1200);
    expect(U.settlement(a.id)!.rows.map((b) => b.id)).toEqual([a.id, o.id]);
    expect(U.wayTraders(r.metres)).toBe(Math.min(TRADE.carriers, Math.ceil(r.metres / TRADE.metres)));
    expect(U.tradersWanted(o)).toBe(U.wayTraders(r.metres));
    expect(U.handsAt(o.id, CARRY_TRADE)).toBe(U.tradersWanted(o));
    expect(feedOf(w, a.id)).toEqual({ homes: 12, of: 12, fed: 12 });
    expect(U.food.trails.length).toBe(1);
    const T = new TradeWatch(), mark = buildingMark(w, o, '', T);
    expect(mark.feed).toMatchObject({ v: '6 of 6', on: 6 });
    expect(mark.foot).toBe('');
    // Its traders struck down and nobody sent after them: its homes stop growing.
    w.issue({ kind: 'setBusy', village: 0, on: false });
    const us = traders(w, o);
    us[0].hurt = w.tick;
    T.update(w, 0);
    expect(T.raided(w, r)).toBe(true);
    expect(buildingMark(w, a, '', T).tone).toBe('bad');
    for (const u of us) U['hurtUnit'](u, 100000, null, u.p);
    run(w, FOOD.lapseTicks + 20);
    expect(U.feeds(o.id)).toBe(0);
    expect(U.feeds(a.id)).toBe(6);
    expect(mine(w, HUT).filter((b) => U.homeFed(b)).length).toBe(6);
  }, 90_000);

  it('is linked to one Storehouse; that one gone it waits, and is linked to another', () => {
    const w = match(40, 10), U = w.units, F = U.food, a = mine(w, STOREHOUSE)[0], b = beside(w, STOREHOUSE), o = beside(w, OUTPOST);
    expect(F.routes.get(o.id)).toMatchObject({ to: a.id, cut: false });
    raze(w, a);
    run(w, 60);
    expect(F.routes.get(o.id)!.to).toBe(0);
    expect([U.gatherersWanted(o), U.tradersWanted(o)]).toEqual([0, 0]);
    expect(buildingMark(w, o, '').actions?.some((x) => x.id === 'link')).toBe(true);
    w.issue({ kind: 'link', village: 1, from: o.id, to: b.id });
    w.step();
    expect(F.routes.get(o.id)!.to).toBe(0);
    w.issue({ kind: 'link', village: 0, from: o.id, to: b.id });
    w.step();
    expect(F.routes.get(o.id)!.to).toBe(b.id);
    // Every home eats from the Storehouse nearest to it: all of them from the one that is left.
    expect(U.settlement(b.id)!.homes.length).toBe(mine(w, HUT).length);
    run(w, 1500);
    expect(U.fedHomes(b.id)).toBeGreaterThan(6);
  }, 120_000);
});

describe('step 254: a home made bigger', () => {
  it('takes Wood from the whole tribe, only when fed, only when told, and every log is accounted for', () => {
    const w = match(48, 8, 1, 60), U = w.units, W = w.woods, homes = mine(w, HUT);
    run(w, 700);
    const all = (): number => {
      const carried = U.list.filter((u) => u.log).length, sites = w.buildings.list.reduce((n, b) => n + b.siteWood + b.woodUsed, 0);
      return carried + sites + W.ground.length + [...W.pile.values()].reduce((a, b) => a + b, 0) + W.builtIn + W.lostWood - W.cutTotal;
    };
    expect(homes.every((b) => b.size === 0)).toBe(true);
    const was = all(), wood = W.wood[0], cost = U.growCost(homes[0]);
    expect(cost).toBe(BUILD.growWood[0]);
    expect(U.growBar(homes[7])).toBe('food');
    expect(U.growBar(homes[0])).toBe('');
    expect(allowed(w, 0, { kind: 'growHome', home: homes[0].id })).not.toBeNull();
    expect(allowed(w, 1, { kind: 'growHome', home: homes[0].id })).toBeNull();
    w.issue({ kind: 'growHome', home: homes[7].id });
    w.issue({ kind: 'growHome', home: homes[0].id });
    w.step();
    expect(homes[7].fromSize).toBe(-1);
    expect(homes[0].fromSize).toBe(0);
    expect(wood - W.wood[0]).toBeGreaterThanOrEqual(cost - 1);
    expect(all()).toBe(was);
    for (let t = 0; t < 3000 && homes[0].fromSize >= 0; t++) w.step();
    expect(homes[0].size).toBe(SIZE_MEDIUM);
    expect(U.capOf(homes[0])).toBe(9);
    expect(all()).toBe(was);
    // Too little Wood: nothing happens.
    for (const st of U.stores[0]) while (W.take(st.id, 0)) W.builtIn++;
    expect(U.growBar(homes[1])).toBe('wood');
    w.issue({ kind: 'growHome', home: homes[1].id });
    w.step();
    expect(homes[1].fromSize).toBe(-1);
  }, 60_000);

  it('each one makes the next dearer within its row of six homes; the next row starts anew', () => {
    const w = match(8, 8), U = w.units, homes = U.settlement(mine(w, STOREHOUSE)[0].id)!.homes, G = BUILD.growWood;
    expect(U.growCost(homes[0])).toBe(G[0]);
    homes[0].size = 1;
    homes[1].size = 2;
    expect(U.growCost(homes[5])).toBe(G[3]);
    expect(U.growCost(homes[6])).toBe(G[0]);
    for (let k = 1; k < G.length; k++) expect(G[k]).toBeGreaterThan(G[k - 1]);
  });
});

describe('step 254: what the player is told', () => {
  it('first a Storehouse only, then the choice of a Storehouse or an Outpost', () => {
    const w = match(12, 0), U = w.units, c = U.villagePos(0);
    for (const s of mine(w, STOREHOUSE)) raze(w, s);
    expect(hasHeart(w, 0)).toBe(false);
    const s = nearestFree(w, U.sources(), c);
    expect(s).toBeGreaterThan(0);
    expect(sourceMark(w, 0, 'Berries', s, true).actions?.map((a) => a.id)).toEqual(['settle']);
    expect(sourceMark(w, 0, 'Berries', s, false).actions).toEqual([]);
    const q = U.sourcePlots(0, s, STOREHOUSE)[0];
    w.issue({ kind: 'placeHut', village: 0, face: q.face, i: q.i, j: q.j, facing: q.facing, ids: [], type: STOREHOUSE, source: s });
    w.step();
    expect(hasHeart(w, 0)).toBe(true);
    expect(sourceMark(w, 0, 'Berries', s, true).feed).toMatchObject({ of: FOOD.homes });
    expect(sourceMark(w, 1, 'Berries', s, true)).toMatchObject({ tone: 'bad' });
    const next = nearestFree(w, U.sources(), c);
    expect(sourceMark(w, 0, 'Berries', next, true).actions?.map((a) => a.id)).toEqual(['settle', 'outpost']);
  });

  it('whether a home at a place would grow, and which homes a Campfire would light', () => {
    const w = match(20, 5), U = w.units, a = mine(w, STOREHOUSE)[0], c = U.info(mine(w, HUT)[0]).c;
    expect(homeAt(w, 0, c)).toMatchObject({ store: a, homes: 5, of: 6, fed: true });
    expect(litFrom(w, 0, c).length).toBe(5);
    const full = match(20, 8), f = full.units.info(mine(full, HUT)[0]).c;
    expect(homeAt(full, 0, f)).toMatchObject({ homes: 8, of: 6, fed: false });
    expect(homesWanting(full, 0).food.length).toBeGreaterThanOrEqual(2);
    for (const s of mine(w, STOREHOUSE)) raze(w, s);
    expect(homeAt(w, 0, c)).toMatchObject({ store: null, fed: false });
  });

  it('a Campfire lights every home of the Storehouse nearest to it, however far', () => {
    const w = match(24, 8), U = w.units, fire = mine(w, CAMPFIRE)[0];
    run(w, 5);
    const h = U.hearths.get(fire.id)!;
    expect(h.homes.length).toBe(8);
    expect(mine(w, HUT).every((b) => U.homeFire(b, 0) === h)).toBe(true);
  });
});

it('step 254: plays out the same twice', () => {
  const go = (): number => { const w = match(30, 10, 3); beside(w, OUTPOST); run(w, 900); return w.checksum(); };
  expect(go()).toBe(go());
}, 90_000);
