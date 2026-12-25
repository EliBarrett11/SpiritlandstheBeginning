/**
 * Step 135: mana made by each person (by what they are and what they are doing), spent half on the spells charging and
 * half on the lodges training, and lost when neither wants it.
 */
import { describe, expect, it } from 'vitest';
import { LODGE_EMBER, LODGE_SHIELD } from '../src/sim/buildings';
import { LIVE_SPELLS, MANA, shareOut, SPELLS, SPELL_BOLT, SPELL_MOUNTAIN, SPELL_QUAKE, Spells, type ManaCounts, type ManaTaker } from '../src/sim/spells';
import { CALLER, DEAD, isWarrior, ORDER_CHOP } from '../src/sim/units';
import type { World } from '../src/sim/world';
import { finishedLodge, matchWorld, mine } from './train10b.helpers';

const none: ManaCounts = { caller: 0, working: 0, resting: 0, idle: 0, warMoving: 0, warIdle: 0 };
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
/** A lodge that wants `need` milli-mana. */
const taker = (need: number, most = need): ManaTaker & { got: number } => ({ need, most, got: 0, give(m) { this.got += m; } });
const magic = (w: World) => {
  const S = w.units.spells, T = S.tribes[0];
  T.start = 0;
  return { S, T };
};

describe('step 135: who makes mana', () => {
  it('the documented example: a Spiritcaller, 7 Kin working, 4 warriors moving make 354 a minute', () => {
    expect(Spells.income({ ...none, caller: 1, working: 7, warMoving: 4 })).toBe(354_000);
    expect(Spells.income({ ...none, resting: 1 })).toBe(34_600);
    expect(Spells.income({ ...none, idle: 1 })).toBe(9_100);
    expect(Spells.income({ ...none, warIdle: 1 })).toBe(9_100);
  });

  it('30 Kin at work make about three times what 30 warriors do', () => {
    const kin = Spells.income({ ...none, working: 30 }), war = Spells.income({ ...none, warMoving: 30 });
    expect(kin / war).toBeGreaterThan(3);
  });

  it('counts each person once: working, resting within the Huts\' beds, idle; the Spiritcaller while she lives', () => {
    const w = matchWorld(1, 14);
    w.issue({ kind: 'spawnCaller', village: 0 });
    run(w, 30);
    const c = w.units.manaCounts(0);
    expect(c.caller).toBe(1);
    expect(c.working + c.resting + c.idle).toBe(14);
    expect(c.resting).toBeLessThanOrEqual(9); // three small Huts, 3 beds each
    // Sent to stand somewhere: idle. Sent to chop: working.
    const ids = mine(w).map((u) => u.id);
    w.issue({ kind: 'moveUnits', ids, target: w.units.villagePos(0) });
    run(w, 1);
    expect(w.units.manaCounts(0)).toEqual({ ...none, caller: 1, idle: 14 });
    let tree = 0;
    while (!w.woods.hasWork(tree)) tree++;
    w.issue({ kind: 'chop', ids, tree });
    run(w, 1);
    const chopping = mine(w).filter((u) => u.order === ORDER_CHOP).length;
    expect(chopping).toBeGreaterThan(0);
    expect(w.units.manaCounts(0).working).toBe(chopping);
    const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    her.state = DEAD;
    expect(w.units.manaCounts(0).caller).toBe(0);
  });

  it('a minute pays exactly what it says', () => {
    const w = matchWorld(1, 12);
    const { S, T } = magic(w);
    S.toggle(0, SPELL_MOUNTAIN, true);
    let want = 0;
    for (let k = 0; k < 600; k++) {
      w.step();
      want += T.income;
    }
    expect(Math.abs(T.stored[SPELL_MOUNTAIN] - want / 600)).toBeLessThanOrEqual(2);
  });
});

describe('step 135: where mana goes', () => {
  it('shareOut: equal shares; what one cannot take goes to the others; never more than there is', () => {
    expect(shareOut(300, [1000, 1000, 1000])).toEqual([100, 100, 100]);
    expect(shareOut(300, [20, 1000, 1000])).toEqual([20, 140, 140]);
    expect(shareOut(300, [20, 30])).toEqual([20, 30]);
    expect(shareOut(10, [100, 100, 100])).toEqual([4, 3, 3]);
    expect(shareOut(10, [])).toEqual([]);
  });

  it('3 spells and 2 lodges, 300 mana: 50 a spell, 75 a lodge', () => {
    const { S, T } = magic(matchWorld());
    const spells = [SPELL_BOLT, SPELL_QUAKE, SPELL_MOUNTAIN];
    for (const s of spells) S.toggle(0, s, true);
    const a = taker(500_000), b = taker(500_000);
    S.give(T, 300_000, [a, b]);
    expect(spells.map((s) => T.stored[s])).toEqual([50_000, 50_000, 50_000]);
    expect([a.got, b.got]).toEqual([75_000, 75_000]);
    expect([T.charging, T.training]).toEqual([3, 2]);
  });

  it('spells only: all to the spells; training only: all to the lodges; neither: lost', () => {
    const { S, T } = magic(matchWorld());
    const a = taker(500_000);
    S.give(T, 100_000, [a]);
    expect(a.got).toBe(100_000);
    S.give(T, 100_000);
    S.toggle(0, SPELL_MOUNTAIN, true);
    expect(T.stored[SPELL_MOUNTAIN]).toBe(0); // nothing was kept
    S.give(T, 100_000);
    expect(T.stored[SPELL_MOUNTAIN]).toBe(100_000);
    // Full: it takes no more.
    S.fill(0);
    S.give(T, 100_000);
    expect(T.stored[SPELL_MOUNTAIN]).toBe(0);
    expect(T.charging).toBe(0);
  });

  it('the 300 it starts with waits for the first spell or lodge that asks', () => {
    const w = matchWorld();
    run(w, 100);
    const T = w.units.spells.tribes[0];
    expect(T.start).toBe(MANA.startMilli);
    w.issue({ kind: 'spellCharge', village: 0, spell: SPELL_BOLT, on: true });
    run(w, 2);
    expect(T.start).toBe(0);
    expect(T.charges[SPELL_BOLT]).toBe(1);
  });

  it('every spell a player has costs something to charge', () => {
    for (const s of LIVE_SPELLS) expect(SPELLS[s].cost).toBeGreaterThan(0);
  });
});

describe('step 135: training runs on mana', () => {
  /** Ticks inside for one Shieldbearer, with some spells charging. */
  const timeInside = (spells: number[]): number => {
    const w = matchWorld(2, 12);
    const { S } = magic(w);
    const b = finishedLodge(w, LODGE_SHIELD);
    for (const s of spells) S.toggle(0, s, true);
    const u = mine(w)[0];
    w.issue({ kind: 'trainAt', ids: [u.id], lodge: b.id });
    let t = 0;
    for (let k = 0; k < 3000 && !isWarrior(u); k++) {
      w.step();
      if (u.inside) t++;
    }
    expect(isWarrior(u)).toBe(true);
    return t;
  };

  it('about twice as fast with no spell charging', () => {
    const alone = timeInside([]), shared = timeInside([SPELL_MOUNTAIN]);
    expect(shared / alone).toBeGreaterThan(1.7);
    expect(shared / alone).toBeLessThan(2.3);
  });

  it('a paused lodge takes nothing and keeps what it has; the other lodge gets it all', () => {
    const w = matchWorld(2, 12);
    magic(w);
    const a = finishedLodge(w, LODGE_SHIELD), b = finishedLodge(w, LODGE_EMBER);
    const [x, y] = mine(w);
    w.issue({ kind: 'trainAt', ids: [x.id], lodge: a.id });
    w.issue({ kind: 'trainAt', ids: [y.id], lodge: b.id });
    // Both kept waiting inside until both are in.
    w.issue({ kind: 'lodgeMana', lodge: a.id, on: false });
    w.issue({ kind: 'lodgeMana', lodge: b.id, on: false });
    for (let k = 0; k < 1500 && !(x.inside && y.inside); k++) w.step();
    expect(x.inside && y.inside).toBe(true);
    const T = w.units.spells.tribes[0];
    run(w, 1);
    expect(T.training).toBe(0);
    w.issue({ kind: 'lodgeMana', lodge: a.id, on: true });
    w.issue({ kind: 'lodgeMana', lodge: b.id, on: true });
    run(w, 11);
    expect(T.training).toBe(2);
    const qa = w.units.queueOf(a.id)!, qb = w.units.queueOf(b.id)!;
    expect(Math.abs(qa.got - qb.got)).toBeLessThanOrEqual(12);
    w.issue({ kind: 'lodgeMana', lodge: a.id, on: false });
    run(w, 1);
    const kept = qa.got, had = qb.got;
    run(w, 20);
    expect(qa.got).toBe(kept);
    expect(qb.got).toBeGreaterThan(had);
    expect(x.inside).toBe(true);
    expect(isWarrior(x)).toBe(false);
  });
});
