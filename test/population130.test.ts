/**
 * Step 130: the population system. Every Hut has its own birth bar and growth bar; births go faster in a larger Hut and
 * with more occupants (Kin at home, or anyone sent inside), and slower as the tribe nears its limit.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { HUT, type Building } from '../src/sim/buildings';
import { ALIVE, KIN, ORDER_STAY, ORDER_WANDER, ROLE_SHIELD } from '../src/sim/units';
import { BUILD } from '../src/sim/economy';

function village(kin = 12, wood = 0, hutCount = 3): World {
  const w = new World(1);
  w.issue({ kind: 'setupVillage', village: 0, huts: hutCount, kin, wood });
  w.issue({ kind: 'setBusy', village: 0, on: false });
  for (let t = 0; t < 20; t++) w.step(); // (the first housing look has run)
  return w;
}
const huts = (w: World): Building[] => w.buildings.list.filter((b) => b.type === HUT);
const mine = (w: World) => w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE);
const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
/** What a Hut's birth bar gains over n seconds, with everyone else kept out of their homes. */
const gained = (w: World, b: Building, n = 10): number => {
  const from = b.birthT;
  run(w, n * 10);
  return b.birthT - from;
};

describe('step 130: births', () => {
  it('the speeds are the original table: x0.5 empty, x0.5 more an occupant; a large Hut twice a small one', () => {
    const w = village();
    const b = huts(w)[0];
    const g = (n: number): number => w.units.birthGain(b, 0, n);
    for (let n = 0; n <= 5; n++) expect(g(n) / g(1)).toBeCloseTo((n + 1) / 2, 2);
    const small = g(2);
    b.size = 2;
    expect(w.units.birthGain(b, 0, 2) / small).toBeCloseTo(2, 2);
    expect([...BUILD.beds]).toEqual([3, 4, 5]);
  });

  it('births slow down as the tribe grows, by its share of the limit', () => {
    const w = village();
    const b = huts(w)[0];
    const at = (pop: number, cap: number): number => {
      w.units.population[0] = pop;
      w.units.popCap = cap;
      return w.units.birthGain(b, 0, 1);
    };
    let last = Infinity;
    for (let pop = 0; pop < 100; pop += 5) {
      const now = at(pop, 100);
      expect(now).toBeLessThan(last);
      last = now;
    }
    expect(at(10, 100)).toBe(at(20, 200));
    expect(at(42, 100) / at(97, 100)).toBeCloseTo(2, 2);
  });

  it('an empty Hut still brings people, slowly; one with people at home is faster', () => {
    const w = village(12, 0, 4);
    // Four Huts, twelve Kin: the last one is empty.
    const empty = huts(w).find((b) => !(w.units.residents.get(b.id) ?? 0))!;
    const home = huts(w)[0];
    // Nobody moves house: all have one.
    w.step();
    const e = gained(w, empty), h = gained(w, home);
    expect(e).toBeGreaterThan(0);
    expect(h).toBeGreaterThan(e * 3);
  });

  it('Kin out on an order do not count; those sent inside do, warriors too, up to the beds', () => {
    const w = village();
    const b = huts(w)[0];
    const c = w.units.villagePos(0);
    w.issue({ kind: 'moveUnits', ids: mine(w).map((u) => u.id), target: [c[0], c[1], c[2]] });
    run(w, 20);
    expect(w.units.occupants.get(b.id) ?? 0).toBe(0);
    const ids = mine(w).slice(0, 5).map((u) => u.id);
    w.issue({ kind: 'train', ids: ids.slice(0, 2), role: ROLE_SHIELD });
    w.issue({ kind: 'enterHut', ids, hut: b.id });
    run(w, 600);
    const inside = mine(w).filter((u) => u.inside);
    expect(inside.length).toBe(BUILD.beds[0]);
    expect(inside.every((u) => u.order === ORDER_STAY && u.stay === b.id)).toBe(true);
    expect(w.units.occupants.get(b.id)).toBe(BUILD.beds[0]);
    w.issue({ kind: 'leaveHut', hut: b.id });
    run(w, 5);
    expect(mine(w).some((u) => u.inside || u.stay)).toBe(false);
  });

  it('a warrior can go in and come out; a Hut on fire lets everyone out', () => {
    const w = village();
    const b = huts(w)[0];
    const ids = mine(w).slice(0, 2).map((u) => u.id);
    w.issue({ kind: 'train', ids: [ids[0]], role: ROLE_SHIELD });
    w.issue({ kind: 'enterHut', ids, hut: b.id });
    run(w, 600);
    expect(ids.every((id) => w.units.byId(id)!.inside)).toBe(true);
    b.fire = 200;
    run(w, 3);
    expect(ids.some((id) => w.units.byId(id)!.inside)).toBe(false);
    expect(w.units.byId(ids[1])!.order).toBe(ORDER_WANDER);
  });

  it('at the limit the birth bar stands still and is kept; it goes on when there is room', () => {
    const w = village();
    run(w, 200);
    w.units.popCap = 12;
    const b = huts(w)[0], kept = b.birthT;
    expect(kept).toBeGreaterThan(0);
    run(w, 300);
    expect(b.birthT).toBe(kept);
    expect(mine(w).length).toBe(12);
    w.units.popCap = 100;
    run(w, 20);
    expect(b.birthT).toBeGreaterThan(kept);
  });

  it('a tribe with nobody left gets nobody from its empty Huts', () => {
    const w = village(0);
    run(w, 6000);
    expect(mine(w).length).toBe(0);
  });
});

describe('step 130: growth', () => {
  it('the growth bar runs beside the birth bar and only with someone in', () => {
    const w = village(12, 0, 4);
    const empty = huts(w).find((b) => !(w.units.residents.get(b.id) ?? 0))!;
    run(w, 300);
    expect(huts(w)[0].growT).toBeGreaterThan(0);
    expect(huts(w)[0].birthT).toBeGreaterThan(0);
    expect(empty.growT).toBe(0);
  });

  it('growing early takes more wood the emptier the bar, and nothing happens without it', () => {
    const w = village(12, 7);
    const b = huts(w)[0];
    expect(w.units.growCost(b)).toBe(BUILD.hutWood[1] + BUILD.growEarlyWood);
    w.issue({ kind: 'growHut', hut: b.id });
    w.step();
    w.step();
    expect(b.fromSize).toBe(-1);
    b.growT = BUILD.growTicks[0] * 100 - 1;
    expect(w.units.growCost(b)).toBe(BUILD.hutWood[1] + 1);
    w.issue({ kind: 'growHut', hut: b.id });
    w.step();
    w.step();
    expect(b.fromSize).toBe(0);
    // The extra log is gone from the woodpile; the Hut's own wood is still to be carried.
    expect(w.woods.wood[0] + mine(w).filter((u) => u.log).length).toBe(6);
  });
});
