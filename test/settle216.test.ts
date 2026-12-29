/** Step 216 (Elliott): what homes lack is said and shown, and what each trade route carries. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { CAMPFIRE, CIRCLE, HUT, STOREHOUSE, type Building } from '../src/sim/buildings';
import { CARRY_FOOD } from '../src/sim/food';
import { KIN, unitsFromCm, type Unit } from '../src/sim/units';
import { buildingMark, homesLacking, lackingAt } from '../src/ui/markInfo';
import { TradeWatch, tradeText } from '../src/ui/tradeWatch';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
export function match(kin: number, huts = 8, seed = 1): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: v ? 2 : huts, kin: v ? 4 : kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  run(w, 20);
  return w;
}
const mine = (w: World, type: number): Building[] => w.buildings.list.filter((b) => b.type === type && w.units.villageOfSite(b) === 0);
/** A finished building for village 0 at the first place that fits, `lo` to `hi` cm from p. */
export function build(w: World, type: number, p: readonly number[], lo: number, hi: number): Building {
  const U = w.units, g = U.graph, side = Math.round(Math.sqrt(g.idOf[0].length));
  for (let k = 0; k < g.count; k++) {
    const d = g.d2(k, p);
    if (d < unitsFromCm(lo) ** 2 || d > unitsFromCm(hi) ** 2) continue;
    const s = { face: g.face[k], i: g.idx[k] % side, j: Math.trunc(g.idx[k] / side) };
    const facing = [0, 2, 4, 6].find((f) => U.canPlaceHut(0, s.face, s.i, s.j, f, type) === 'ok');
    if (facing === undefined) continue;
    w.issue({ kind: 'placeHut', village: 0, ...s, facing, ids: [], type });
    w.step();
    const b = w.buildings.list[w.buildings.list.length - 1];
    w.issue({ kind: 'advance', id: b.id, amount: 1000 });
    w.step();
    return b;
  }
  throw new Error('no place');
}

describe('step 216: what homes lack', () => {
  it('names homes with no fire in reach, and with no Storehouse once the tribe needs food', () => {
    const w = match(20), U = w.units;
    expect(homesLacking(w, 0)).toEqual({ fire: [], store: [] });
    const home = mine(w, HUT)[0], c = U.info(home).c;
    expect(lackingAt(w, 0, c)).toBe('');
    for (const f of [...mine(w, CAMPFIRE), ...mine(w, CIRCLE), ...mine(w, STOREHOUSE)]) w.issue({ kind: 'hurt', id: f.id, amount: 1e9 });
    run(w, 5);
    expect(homesLacking(w, 0).fire.length).toBe(8);
    // (So few feed themselves.)
    expect(homesLacking(w, 0).store.length).toBe(0);
    U.population[0] = 60;
    expect(homesLacking(w, 0).store.length).toBe(8);
    expect(lackingAt(w, 0, c)).toBe('no spirit fire or Storehouse within 45 m');
  });
});

describe('step 216: what a trade route carries', () => {
  it('counts the loads that set out in the last minute, tells of an attack, and says so at both ends', () => {
    const w = match(12), U = w.units, home = mine(w, STOREHOUSE)[0], own = U.food.groves.find((g) => g.owner === 0)!, T = new TradeWatch();
    const out = build(w, STOREHOUSE, own.p, 1700, 3000);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 0, food: 0 });
    U.food.stock.set(out.id, 90);
    U.food.stock.set(home.id, 0);
    U.food.routes.set(out.id, { village: 0, from: out.id, to: home.id, what: CARRY_FOOD });
    const route = U.food.routes.get(out.id)!;
    expect(tradeText(route, T.trade(w, route))).toBe('food, none in the last minute');
    const ate = U.food.eaten[0];
    let gone = 0;
    for (let t = 0; t < 600 && !gone; t += 5) { run(w, 5); T.update(w, 0); gone = T.trade(w, route).food; }
    expect(gone).toBeGreaterThan(0);
    for (let t = 0; t < 300; t += 5) { run(w, 5); T.update(w, 0); }
    const t = T.trade(w, route);
    // What has left the store, but for what was eaten, is what was counted.
    const eaten = U.food.eaten[0] - ate, left = U.food.stored(out.id), got = U.food.stored(home.id);
    expect(left + got + eaten).toBe(90);
    expect(t.food).toBeGreaterThanOrEqual(got);
    expect(90 - left - t.food).toBeLessThanOrEqual(eaten);
    expect(t.raided).toBe(false);
    expect(buildingMark(w, out, '', T).foot).toContain('Sends');
    expect(buildingMark(w, home, '', T).foot).toContain('Receives');
    let u: Unit | undefined;
    for (let k = 0; k < 600 && !(u = U.list.find((x) => TradeWatch.ladenOn(w, x))); k++) { U.food.stock.set(home.id, 0); w.step(); }
    if (!u) throw new Error('no carrier');
    u.hurt = w.tick;
    w.step();
    T.update(w, 0);
    expect(T.trade(w, route).raided).toBe(true);
    expect(buildingMark(w, out, '', T).tone).toBe('bad');
    // Nothing goes any more: after a minute it carries nothing.
    U.food.stock.set(out.id, 0);
    for (let k = 0; k < 700; k += 10) { U.food.stock.set(out.id, 0); run(w, 10); T.update(w, 0); }
    expect(T.trade(w, route)).toMatchObject({ food: 0, raided: false });
  }, 30_000);
});

describe('step 216: fresh food', () => {
  it('a home beside a grove, fed from a Storehouse, raises children and grows half as fast again', () => {
    const w = match(12), U = w.units, own = U.food.groves.find((g) => g.owner === 0)!;
    const store = build(w, STOREHOUSE, own.p, 1700, 2700);
    run(w, 30); // (Its land becomes the tribe's.)
    const home = build(w, HUT, own.p, 1000, 4400), fire = build(w, CAMPFIRE, U.info(home).c, 0, 4000), base = mine(w, HUT)[0];
    expect(U.homeFire(home, 0)).toBe(true);
    expect(fire.id).toBeGreaterThan(0);
    U.food.stock.set(store.id, 0);
    expect(U.homeFresh(home, 0)).toBe(false);
    for (const s of mine(w, STOREHOUSE)) U.food.stock.set(s.id, 60);
    expect(U.homeFresh(home, 0)).toBe(true);
    expect(U.homeFresh(base, 0)).toBe(false);
    const full = U.birthGain(base, 0, 2);
    expect(U.birthGain(home, 0, 2) / full).toBeCloseTo(1.5, 2);
    // Care: both full of people.
    const care = (b: Building): number => {
      const was = b.growT;
      for (let t = 0; t < 10; t++) { U.food.stock.set(store.id, 60); w.step(); }
      return b.growT - was;
    };
    const folk = U.list.filter((u) => u.village === 0 && u.type === KIN);
    folk.forEach((u, k) => { u.homeId = k < 5 ? home.id : k < 10 ? base.id : 0; });
    w.step();
    while ((w.tick % 10) !== 5) w.step();
    U.residents.set(home.id, 5);
    U.residents.set(base.id, 5);
    expect(U.caredFor(home, 0)).toBe(true);
    expect(care(home)).toBe(1500);
    expect(U.caredFor(base, 0)).toBe(true);
    expect(care(base)).toBe(1000);
  }, 30_000);
});

describe('step 216: herds and the land at the start', () => {
  it('a Storehouse that reaches one of a herd’s places hunts it at all three, which lie close together', () => {
    for (const seed of [1, 4]) {
      const U = match(8, 4, seed).units, g = U.graph;
      expect(U.food.herds.list.length).toBeGreaterThan(0);
      for (const h of U.food.herds.list) {
        for (const a of h.places) for (const b of h.places) expect(g.d2(a, [g.pos[b * 3], g.pos[b * 3 + 1], g.pos[b * 3 + 2]])).toBeLessThanOrEqual(unitsFromCm(2601) ** 2);
        expect(U.herdBy(h, [g.pos[h.places[2] * 3], g.pos[h.places[2] * 3 + 1], g.pos[h.places[2] * 3 + 2]])).toBe(true);
      }
      // One of them grazes beside a shared grove.
      const near = U.food.herds.list.filter((h) => U.food.groves.some((o) => o.owner < 0 && g.d2(h.places[0], o.p) <= unitsFromCm(4600) ** 2));
      expect(near.length).toBeGreaterThan(0);
      // Knolls stand round the start, and everyone can still walk out over them.
      const c = U.villagePos(0), can = U['paths'].reachFrom(g.nearest(c, g.locate(c))) as Uint8Array;
      expect(U.knollSpots.length).toBe(2);
      expect(can[U.food.groves.find((o) => o.owner === 0)!.point]).toBe(1);
    }
  }, 60_000);
});
