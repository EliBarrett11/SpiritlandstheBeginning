import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { BUILD, FOOD } from '../src/sim/economy';
import { PROGRESS_FULL, STOREHOUSE, type Building } from '../src/sim/buildings';
import { HOME_THRIVING } from '../src/sim/units';
import { FED_CONTENT, FED_HUNGRY, FED_WELL, GATHER_NONE } from '../src/sim/food';
import { pointIndex } from '../src/sim/cube';
import { runDuel } from '../src/ai/duel';
import { EASY, HARD } from '../src/ai/rival';
import { foodLow, foodText, foodTip } from '../src/ui/hud';

/** Step 145: eating, hunger and rivals that feed themselves. */
function match(kin: number, popCap = 100, food = 1): World {
  const w = new World(3);
  for (const v of [0, 1]) w.issue({ kind: 'setupVillage', village: v, huts: 3, kin, wood: 40 });
  w.issue({ kind: 'startMatch', villages: [0, 1], food, popCap });
  for (const v of [0, 1]) w.issue({ kind: 'workPlan', village: v, woodPct: 0, keepFree: 0, food: GATHER_NONE });
  run(w, 1);
  return w;
}
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
/** A finished Storehouse of village 0 holding n baskets. */
function store(w: World, n: number): Building {
  const g = w.units.food.groves.find((x) => x.owner === 0)!, G = w.units.graph, N1 = Math.round(Math.sqrt(w.terrain.heights[0].length));
  const d = (p: number): number => Math.hypot(G.pos[p * 3] - g.p[0], G.pos[p * 3 + 1] - g.p[1], G.pos[p * 3 + 2] - g.p[2]);
  for (const p of Array.from({ length: G.count }, (_, k) => k).sort((a, b) => d(a) - d(b)).slice(0, 900)) {
    const s = { face: G.face[p], i: G.idx[p] % N1, j: Math.trunc(G.idx[p] / N1) };
    if (w.units.canPlaceHut(0, s.face, s.i, s.j, 0, STOREHOUSE) !== 'ok') continue;
    w.issue({ kind: 'placeHut', village: 0, ...s, facing: 0, ids: [], type: STOREHOUSE });
    run(w, 1);
    const b = w.buildings.list[w.buildings.list.length - 1];
    expect(G.idOf[b.face][pointIndex(b.i, b.j)]).toBe(p);
    w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
    run(w, 2);
    w.units.food.stock.set(b.id, n);
    return b;
  }
  throw new Error('no spot');
}

describe('step 145: eating', () => {
  it('the first 30% of the limit feed themselves: nobody eats and nobody goes hungry in a small tribe', () => {
    const w = match(20);
    expect(w.units.selfFed()).toBe(30);
    run(w, 3000);
    expect(w.units.mouths(0)).toBe(0);
    expect(w.units.food.fed[0]).toBe(FED_CONTENT);
    expect(w.units.food.eaten[0]).toBe(0);
  });

  it('those beyond them eat one basket each five minutes, and are hungry a minute after the food is gone', () => {
    const w = match(40);
    const U = w.units, F = U.food;
    run(w, 10);
    const n = U.population[0];
    expect(U.mouths(0)).toBe(n - 30);
    // A minute without food.
    run(w, FOOD.hungryTicks - 40);
    expect(F.fed[0]).toBe(FED_CONTENT);
    run(w, 60);
    expect(F.fed[0]).toBe(FED_HUNGRY);
    // Hungry: slower births and less mana, never deaths.
    const b = w.buildings.list.find((x) => U.capOf(x) > 0 && U.villageOfSite(x) === 0)!;
    const slow = U.birthGain(b, 0);
    const income = U.spells.tribes[0].income;
    F.fed[0] = FED_CONTENT;
    // (Step 197: a home without food raises them at half speed.)
    expect(slow / U.birthGain(b, 0, HOME_THRIVING)).toBeCloseTo(0.5, 2);
    F.fed[0] = FED_WELL;
    expect(U.birthGain(b, 0, HOME_THRIVING) / slow).toBeCloseTo(1.3 / 0.5, 1);
    F.fed[0] = FED_HUNGRY;
    run(w, 1800);
    expect(U.population[0]).toBeGreaterThanOrEqual(n);
    expect(income).toBeGreaterThan(0);
    // Food again: fed at once, after what they missed (a minute's worth at most).
    const s = store(w, 12);
    run(w, 60);
    expect(F.fed[0]).toBe(FED_CONTENT);
    expect(F.stored(s.id)).toBeLessThan(12);
    // From here: mouths / 5 baskets a minute.
    const had = F.eaten[0], m = U.mouths(0);
    run(w, 1200);
    expect(Math.abs(F.eaten[0] - had - (m * 1200) / FOOD.basketTicks)).toBeLessThanOrEqual(1.2);
  });

  it('one basket for every two people makes a tribe well fed: then all of them eat, until there is one for every four', () => {
    const w = match(40);
    const U = w.units, F = U.food;
    run(w, 10);
    const s = store(w, 60);
    run(w, 2);
    expect(F.fed[0]).toBe(FED_WELL);
    expect(U.mouths(0)).toBe(U.population[0]);
    F.stock.set(s.id, 15);
    run(w, 2);
    expect(F.fed[0]).toBe(FED_WELL);
    F.stock.set(s.id, 8);
    run(w, 2);
    expect(F.fed[0]).toBe(FED_CONTENT);
  });

  it('a match without food plays as before: no groves, no hunger, the same births', () => {
    const w = match(60, 100, 0);
    run(w, 1500);
    expect(w.units.food.groves.length).toBe(0);
    expect(w.units.mouths(0)).toBe(0);
    expect(w.units.food.fed[0]).toBe(FED_CONTENT);
    const b = w.buildings.list.find((x) => w.units.capOf(x) > 0)!;
    expect(w.units.birthGain(b, 0)).toBe(Math.trunc((BUILD.birthFull * 10) / BUILD.childTicks[b.fromSize >= 0 ? b.fromSize : b.size]));
  });
});

describe('step 145: rivals and the food count', () => {
  it('a Hard rival builds Storehouses, keeps out of hunger and is often well fed; Easy starts later; both the same every time', () => {
    const fed = [[0, 0, 0], [0, 0, 0]], first = [-1, -1];
    const play = (): number => runDuel(7, 13000, [HARD, EASY], [0, 1], (w) => {
      for (const v of [0, 1]) {
        fed[v][w.units.food.fed[v]]++;
        if (first[v] < 0 && w.units.storehouses(v) > 1) first[v] = w.tick;
      }
    }, 0, 1).checksum;
    const a = play();
    expect(first[0]).toBeGreaterThan(0);
    expect(first[1] < 0 || first[1] > first[0]).toBe(true);
    expect(fed[0][FED_WELL]).toBeGreaterThan(fed[0][FED_HUNGRY]);
    expect(play()).toBe(a);
  }, 180000);

  it('the count says how a tribe is fed, how long the food lasts and what to do', () => {
    const f = { stored: 14, stores: 1, fed: FED_CONTENT, mouths: 20, free: 30, lasts: 3 };
    expect(foodText(f)).toBe('14');
    expect(foodTip(f)).toContain('lasts 3 min');
    expect(foodLow({ ...f, stored: 4, lasts: 1 })).toBe(true);
    expect(foodText({ ...f, stored: 4, lasts: 1 })).toContain('1 min left');
    expect(foodText({ ...f, stored: 0, lasts: 0, fed: FED_HUNGRY })).toContain('hungry');
    expect(foodText({ ...f, fed: FED_WELL, stored: 40 })).toContain('well fed');
    expect(foodTip({ ...f, stored: 0, stores: 0, mouths: 0, lasts: Infinity })).toContain('Build a Storehouse');
  });
});
