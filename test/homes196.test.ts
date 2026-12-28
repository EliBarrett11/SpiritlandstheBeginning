/**
 * Step 196 (Elliott): homes for everyone. Every Kin and warrior has a place in a home; homeless people take free places
 * first; a home with a family and a free place raises a child; a full, cared for home grows bigger by itself.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { FINISHED, HUT, SIZE_MEDIUM, type Building } from '../src/sim/buildings';
import { FED_HUNGRY, FED_WELL } from '../src/sim/food';
import { ALIVE, CALLER, isWarrior, KIN, ORDER_STAY, ORDER_WANDER, ROLE_SHIELD } from '../src/sim/units';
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
const living = (w: World, b: Building): number => mine(w).filter((u) => u.homeId === b.id).length;
/** Puts people out of their homes and into others, as a test wants them (0: homeless). */
const live = (w: World, share: readonly number[]): void => {
  const us = mine(w);
  let k = 0;
  share.forEach((n, h) => { for (let i = 0; i < n; i++) us[k++].homeId = huts(w)[h].id; });
};

describe('step 196: who lives where', () => {
  it('the people of a new village are shared out evenly, and the Spiritcaller needs no place', () => {
    const w = village(16, 0, 4);
    w.issue({ kind: 'spawnCaller', village: 0 });
    run(w, 20);
    expect(huts(w).map((b) => living(w, b))).toEqual([4, 4, 4, 4]);
    expect(w.units.population[0]).toBe(16);
    expect(w.units.housed[0]).toBe(16);
    expect(w.units.list.find((u) => u.type === CALLER)!.homeId).toBe(0);
  });

  it('warriors take places too, and keep their home when trained', () => {
    const w = village(15);
    const us = mine(w).slice(0, 5), homes = us.map((u) => u.homeId);
    w.issue({ kind: 'train', ids: us.map((u) => u.id), role: ROLE_SHIELD });
    run(w, 20);
    expect(us.every(isWarrior)).toBe(true);
    expect(us.map((u) => u.homeId)).toEqual(homes);
    expect(w.units.housed[0]).toBe(15);
    run(w, BUILD.childTicks[0] * 3);
    expect(mine(w).length).toBe(15); // every place taken: no children
  });

  it('the homeless take the free places before any child, warriors without leaving their spot', () => {
    const w = village(10, 0, 3);
    w.issue({ kind: 'train', ids: [mine(w)[0].id], role: ROLE_SHIELD });
    run(w, 20);
    const shield = mine(w).find(isWarrior)!, at = [...shield.p];
    shield.homeId = 0;
    run(w, 10);
    expect(shield.homeId).toBeGreaterThan(0);
    run(w, 100);
    expect(Math.hypot(shield.p[0] - at[0], shield.p[1] - at[1], shield.p[2] - at[2])).toBeLessThan(1722 * 2);
    const more = village(18); // 15 places
    expect(more.units.housed[0]).toBe(15);
    expect(more.units.birthRoom(0)).toBe(false);
    run(more, BUILD.childTicks[0] * 2);
    expect(mine(more).length).toBe(18);
  });

  it('a new home gets a family of two from the fullest home', () => {
    const w = village(12, 0, 3);
    live(w, [5, 5, 2]);
    w.step();
    const all = huts(w);
    live(w, [5, 7, 0]);
    w.units.housing[0] = 0;
    run(w, 20);
    expect(living(w, all[2])).toBe(2);
    expect(living(w, all[0]) + living(w, all[1])).toBe(10);
  });

  it('a home lost leaves its people homeless until there is room', () => {
    const w = village(15);
    const b = huts(w)[0], us = mine(w).filter((u) => u.homeId === b.id);
    w.buildings.apply({ kind: 'remove', id: b.id });
    run(w, 20);
    expect(us.every((u) => u.homeId === 0)).toBe(true);
    expect(w.units.housed[0]).toBe(10);
    expect(w.units.manaCounts(0).resting).toBeLessThanOrEqual(10);
  });
});

describe('step 196: children', () => {
  it('a home with a family and a free place raises one in its size\'s time, whether its people are in or out', () => {
    const w = village(12);
    const c = w.units.villagePos(0);
    w.issue({ kind: 'moveUnits', ids: mine(w).map((u) => u.id), target: [c[0], c[1], c[2]] });
    run(w, BUILD.childTicks[0] - 60);
    expect(mine(w).length).toBe(12);
    run(w, 80);
    expect(mine(w).length).toBe(15);
    expect(huts(w).every((b) => living(w, b) === 5)).toBe(true);
    // Full: nobody more, and the bar stands still.
    const kept = huts(w).map((b) => b.birthT);
    run(w, BUILD.childTicks[0]);
    expect(mine(w).length).toBe(15);
    expect(huts(w).map((b) => b.birthT)).toEqual(kept);
  });

  it('one person alone raises nobody, nor does an empty village', () => {
    const w = village(1);
    run(w, BUILD.childTicks[0] * 3);
    expect(mine(w).length).toBe(1);
    const e = village(0);
    run(e, BUILD.childTicks[0] * 3);
    expect(mine(e).length).toBe(0);
  });

  it('a larger home is faster; hunger slows and plenty speeds it', () => {
    const w = village(), b = huts(w)[0], g = () => w.units.birthGain(b, 0);
    const small = g();
    expect(small).toBe(Math.trunc((BUILD.birthFull * 10) / BUILD.childTicks[0]));
    w.units.food.fed[0] = FED_HUNGRY;
    expect(g() / small).toBeCloseTo(0.75, 2);
    w.units.food.fed[0] = FED_WELL;
    expect(g() / small).toBeCloseTo(1.3, 2);
    b.size = 2;
    expect(g() / small).toBeCloseTo((1.3 * BUILD.childTicks[0]) / BUILD.childTicks[2], 2);
  });

  it('at the tribe\'s limit the bar is kept, and goes on when there is room', () => {
    const w = village();
    run(w, 100);
    w.units.popCap = 12;
    const b = huts(w)[0], kept = b.birthT;
    expect(kept).toBeGreaterThan(0);
    run(w, 600);
    expect(b.birthT).toBe(kept);
    w.units.popCap = 100;
    run(w, 20);
    expect(b.birthT).toBeGreaterThan(kept);
  });
});

describe('step 196: homes grow by themselves', () => {
  it('care builds up only in a full, whole home whose tribe is not hungry; then it takes wood and grows', () => {
    const w = village(14, 0);
    const full = huts(w).find((b) => living(w, b) === 5)!, part = huts(w).find((b) => living(w, b) < 5)!;
    run(w, 100);
    expect(full.growT).toBeGreaterThan(0);
    expect(part.growT).toBe(0);
    w.units.food.fed[0] = FED_HUNGRY;
    const at = full.growT;
    run(w, 50);
    expect(full.growT).toBe(at);
    w.units.food.fed[0] = 1;
    run(w, BUILD.growTicks[0]);
    expect(full.growT).toBe(BUILD.growTicks[0] * 100);
    expect(full.fromSize).toBe(-1); // no wood
    w.woods.addStart(w.units.piles[0]!.id, 0, BUILD.hutWood[1]);
    for (let t = 0; t < 3000 && !(full.size === SIZE_MEDIUM && full.fromSize < 0); t++) w.step();
    // (The first one full of care takes the wood.)
    const grown = huts(w).filter((b) => b.size === SIZE_MEDIUM);
    expect(grown.length).toBe(1);
    expect(grown[0].state).toBe(FINISHED);
    expect(w.units.capOf(grown[0])).toBe(8);
  });
});

describe('sheltering in a home', () => {
  it('people sent inside stay there until told, up to its places; a fire lets everyone out', () => {
    const w = village();
    const b = huts(w)[0];
    const ids = mine(w).slice(0, 7).map((u) => u.id);
    w.issue({ kind: 'train', ids: ids.slice(0, 2), role: ROLE_SHIELD });
    w.issue({ kind: 'enterHut', ids, hut: b.id });
    run(w, 500);
    const inside = mine(w).filter((u) => u.inside);
    expect(inside.length).toBe(BUILD.houses[0]);
    expect(inside.every((u) => u.order === ORDER_STAY && u.stay === b.id)).toBe(true);
    expect(w.units.occupants.get(b.id)).toBeGreaterThanOrEqual(BUILD.houses[0]);
    w.issue({ kind: 'leaveHut', hut: b.id });
    run(w, 5);
    expect(mine(w).some((u) => u.inside || u.stay)).toBe(false);
    w.issue({ kind: 'enterHut', ids: ids.slice(0, 2), hut: b.id });
    run(w, 500);
    b.fire = 200;
    run(w, 3);
    expect(ids.some((id) => w.units.byId(id)!.inside)).toBe(false);
  });
});

describe('step 196: homes away from the village', () => {
  it('a family settles in a far home, lives there day and night, and comes back to it from work', () => {
    const w = village(15, 0, 3);
    w.issue({ kind: 'openLand', village: 0 } as never);
    const U = w.units, c = U.villagePos(0), g = U.graph;
    const reach = U.paths.reachFrom(g.nearest(c, g.locate(c)));
    let far: Building | undefined;
    for (let p = 0; p < g.count && !far; p++) {
      const d = Math.sqrt(g.d2(p, c));
      if (!reach[p] || U.safe[p] !== -1 || d < 1722 * 80 || d > 1722 * 110) continue;
      const N1 = Math.round(Math.sqrt(g.count / 6 + 1)) + 0, k = g.idx[p];
      void N1;
      const side = Math.round(Math.sqrt(g.idOf[0].length)), i = k % side, j = Math.trunc(k / side);
      if (w.buildings.check(g.face[p], i, j, 0).result !== 'ok') continue;
      const b = w.buildings.place({ kind: 'place', face: g.face[p], i, j, facing: 0, progress: 1000 });
      if (typeof b !== 'string') { b.village = 0; far = b; }
    }
    expect(far).toBeDefined();
    const at = (u: { p: readonly number[] }): number => Math.hypot(...U.info(far!).door.map((x, k) => x - u.p[k])) / 1722;
    run(w, 1500);
    const family = mine(w).filter((u) => u.homeId === far!.id);
    expect(family.length).toBeGreaterThanOrEqual(2);
    for (const u of family) {
      expect(at(u)).toBeLessThan(25);
      expect(u.order).toBe(ORDER_WANDER);
    }
    // A child comes there, and the family stays through a whole day.
    run(w, 6500);
    const now = mine(w).filter((u) => u.homeId === far!.id);
    expect(now.length).toBeGreaterThan(family.length);
    expect(now.filter((u) => at(u) < 25).length).toBe(now.length);
  }, 60000);
});
