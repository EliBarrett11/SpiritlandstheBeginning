/**
 * Step 280 (Elliott 2026-12-31: "I would keep spirit springs"): a few springs between the tribes, each worth some mana a
 * minute to whoever prayed there last. Where they lie, how one is taken, lost and fought over, and that rivals go for them.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { MANA } from '../src/sim/spells';
import { SPRING_ID, SPRING_RULES, Springs, springLeft } from '../src/sim/springs';
import { ALIVE, DO_PRAY, ORDER_ACT, ORDER_NONE, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { SPHERE_UNITS } from '../src/sim/cube';
import { springMark, walkTo } from '../src/ui/markInfo';
import { runDuel } from '../src/ai/duel';

const metres = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M / SPHERE_UNITS;
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
function match(villages: number[], seed = 1): World {
  const w = new World(seed);
  for (const v of villages) {
    w.issue({ kind: 'setupVillage', village: v, huts: 0, kin: 6, wood: 0 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages, food: 1 });
  w.step();
  return w;
}
function spawn(w: World, v: number, p: readonly number[], role: number, n: number): Unit[] {
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: v, target: [p[0], p[1], p[2]], count: n, role });
  run(w, 2);
  return w.units.list.filter((u) => !before.has(u.id));
}

describe('step 280: where the springs lie', () => {
  it.each([[[0, 1], 3], [[0, 1, 2], 3], [[0, 1, 2, 3], 4]] as const)('tribes %j get %i, apart from each other and from every village, and in reach', (villages, count) => {
    const w = match([...villages], 3), U = w.units, list = U.springs.list;
    expect(list.length).toBe(count);
    for (const s of list) {
      expect(U.springs.holder(s)).toBe(-1);
      for (const v of villages) expect(metres(s.p, U.villagePos(v))).toBeGreaterThan(SPRING_RULES.villageCm / 100 - 1);
      for (const o of list) if (o !== s) expect(metres(s.p, o.p)).toBeGreaterThan(SPRING_RULES.apartCm / 100 - 5);
      for (const g of U.food.groves) expect(metres(s.p, g.p)).toBeGreaterThan(SPRING_RULES.foodCm / 100 - 1);
    }
    const land = walkTo(w, U.springs.beside(list[0], U.graph));
    expect(villages.some((v) => U.list.some((u) => u.village === v && land[u.point] === 1))).toBe(true);
  }, 30000);
  it('the same seed lays them out the same', () => {
    const a = match([0, 1], 5), b = match([0, 1], 5);
    expect(a.units.springs.list.map((s) => s.point)).toEqual(b.units.springs.list.map((s) => s.point));
    expect(a.checksum()).toBe(b.checksum());
  }, 30000);
});

describe('step 280: whose a spring is (the count alone)', () => {
  const make = (): Springs => { const S = new Springs(); S.place([{ point: 1, p: [1, 0, 0], turn: 0 }], 4); return S; };
  /** Counts of 5 ticks until the spring is v's: seconds. */
  const secs = (S: Springs, v: number, folk: number): number => {
    let t = 0;
    const at = [0, 0, 0, 0];
    at[v] = folk;
    while (S.holder(S.list[0]) !== v && t < 5000) { S.step(t, 5, [at]); t += 5; }
    return t / 10;
  };
  it('five take a free one in about 12 seconds and a rival one in twice that; more than ten are no faster', () => {
    const S = make();
    expect(secs(S, 0, 5)).toBeCloseTo(12, 0);
    expect(springLeft(S.list[0], 1)).toBe(2 * SPRING_RULES.need);
    expect(secs(S, 1, 5)).toBeCloseTo(24, 0);
    expect(secs(make(), 0, 10)).toBe(secs(make(), 0, 30));
  });
  it('while two tribes pray there nothing moves, and a hold prayed at but not away comes back', () => {
    const S = make(), s = S.list[0];
    secs(S, 0, 5);
    S.step(1000, 5, [[1, 9, 0, 0]]);
    expect(s.grip).toBe(SPRING_RULES.need);
    for (let k = 0; k < 10; k++) S.step(1010 + k * 5, 5, [[0, 5, 0, 0]]);
    expect(s.grip).toBeLessThan(SPRING_RULES.need);
    expect(S.holder(s)).toBe(0);
    for (let k = 0; k < 40; k++) S.step(1100 + k * 5, 5, [[0, 0, 0, 0]]);
    expect(s.grip).toBe(SPRING_RULES.need);
  });
  it('one lost and one taken are both told', () => {
    const S = make();
    secs(S, 0, 5);
    secs(S, 1, 5);
    expect(S.taken.map((t) => [t.village, t.from])).toEqual([[0, -1], [-1, 0], [1, -1]]);
  });
});

describe('step 280: in a match', () => {
  it('people sent there kneel, it becomes theirs and gives its mana, and they get up; it stays theirs when they go', () => {
    const w = match([0, 1]), U = w.units, s = U.springs.list[0];
    const us = [...spawn(w, 0, U.graph.pos.slice(U.springs.beside(s, U.graph) * 3, U.springs.beside(s, U.graph) * 3 + 3) as unknown as number[], ROLE_SHIELD, 4), ...spawn(w, 0, s.p, ROLE_KIN, 1)];
    const was = U.manaCounts(0).springs ?? 0;
    w.issue({ kind: 'worship', ids: us.map((u) => u.id), head: SPRING_ID + s.id });
    let knelt = 0, t = 0;
    while (U.springs.holder(s) !== 0 && t++ < 900) {
      w.step();
      knelt = Math.max(knelt, us.filter((u) => u.state === ALIVE && u.order === ORDER_ACT && u.act === DO_PRAY && u.acting).length);
    }
    expect(knelt).toBe(5);
    expect(U.springs.holder(s)).toBe(0);
    expect((U.manaCounts(0).springs ?? 0) - was).toBe(1);
    run(w, 3);
    for (const u of us.filter((x) => x.role === ROLE_SHIELD)) expect(u.order).toBe(ORDER_NONE);
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: [...U.villagePos(0)] as [number, number, number] });
    run(w, 200);
    expect(U.springs.holder(s)).toBe(0);
    expect(MANA.springMilli).toBe(120000);
  }, 30000);
  it('what floats over it says whose it is, never more than was seen', () => {
    const w = match([0, 1]), s = w.units.springs.list[0];
    expect(springMark(w, 0, s, true).sub).toBe("Nobody's");
    s.who = 1; s.held = true; s.grip = SPRING_RULES.need;
    expect(springMark(w, 0, s, true).sub).toContain('Held by the');
    expect(JSON.stringify(springMark(w, 0, s, false))).not.toContain('Held');
    s.who = 0;
    expect(springMark(w, 0, s, true).sub).toBe('Yours');
  }, 30000);
  it('Normal rivals take springs by themselves', () => {
    let taken = 0;
    runDuel(1, 5600, [2, 2], [0, 1], (w) => { taken = Math.max(taken, w.units.springs.taken.length); }, 0, 1);
    expect(taken).toBeGreaterThan(0);
  }, 120000);
});
