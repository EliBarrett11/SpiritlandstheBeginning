/**
 * Step 208: Kin at prayer make most of a tribe's mana. A village keeps as many there as its player sets; they can also
 * kneel round a Campfire; a Watcher Head gives only a part of a great spell.
 */
import { describe, expect, it } from 'vitest';
import { CAMPFIRE } from '../src/sim/buildings';
import { giftMana, isGreat, LIVE_SPELLS, MANA, SPELL_BOLT, SPELL_DRAKE, SPELL_EMBERS, SPELL_GATHER, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_SPEAR, SPELLS } from '../src/sim/spells';
import { ALIVE, KIN, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';
import { allowed } from '../src/net/orders';

const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
const village = (kin: number): World => {
  const w = new World(1);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 4, kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  run(w, 5);
  return w;
};
const kinOf = (w: World, v: number): Unit[] => w.units.list.filter((u) => u.village === v && u.type === KIN && u.state === ALIVE);

describe('step 208: Kin kept at prayer', () => {
  it('as many as were asked for go and kneel; more, fewer, none', () => {
    const w = village(16), U = w.units;
    w.issue({ kind: 'prayers', village: 0, count: 5 });
    run(w, 600);
    expect(U.prayersOf(0).length).toBe(5);
    expect(U.manaCounts(0).praying).toBe(5);
    expect(U.prayersOf(1).length).toBe(0);
    w.issue({ kind: 'prayers', village: 0, count: 2 });
    run(w, 2);
    expect(U.prayersOf(0).length).toBe(2);
    w.issue({ kind: 'prayers', village: 0, count: 0 });
    run(w, 20);
    expect(U.prayersOf(0).length).toBe(0);
  });

  it('another takes the place of one who leaves; the last few Kin are never called', () => {
    const w = village(16), U = w.units;
    w.issue({ kind: 'prayers', village: 0, count: 4 });
    run(w, 300);
    const gone = U.prayersOf(0)[0];
    w.issue({ kind: 'moveUnits', ids: [gone.id], target: U.villagePos(0) });
    run(w, 30);
    expect(U.prayersOf(0).length).toBe(4);
    w.issue({ kind: 'prayers', village: 0, count: 200 });
    run(w, 1200);
    expect(U.prayersOf(0).length).toBeGreaterThan(6);
    expect(kinOf(w, 0).length - U.prayersOf(0).length).toBeGreaterThanOrEqual(MANA.leaveKin);
  });

  it('a match begins with a few there, for every tribe', () => {
    const w = village(16);
    w.issue({ kind: 'startMatch', villages: [0, 1] });
    run(w, 300);
    for (const v of [0, 1]) expect(w.units.prayersOf(v).length).toBe(MANA.startPrayers);
  });

  it('is in the checksum, and online only for one\'s own tribe', () => {
    const a = village(16), b = village(16);
    a.issue({ kind: 'prayers', village: 0, count: 0 });
    run(a, 1);
    run(b, 1);
    expect(a.checksum()).toBe(b.checksum());
    a.units.prayers[1] = 3;
    expect(a.checksum()).not.toBe(b.checksum());
    expect(allowed(a, 0, { kind: 'prayers', village: 0, count: 3 })).not.toBeNull();
    expect(allowed(a, 0, { kind: 'prayers', village: 1, count: 3 })).toBeNull();
  });
});

describe('step 208: praying at a Campfire', () => {
  it('Kin sent to one kneel round it and make as much as at the Spirit Circle', () => {
    const w = village(16), U = w.units;
    const fire = w.buildings.list.find((b) => b.type === CAMPFIRE && U.villageOfSite(b) === 0)!;
    expect(fire).toBeTruthy();
    const ids = kinOf(w, 0).slice(0, 6).map((u) => u.id);
    w.issue({ kind: 'pray', ids, at: fire.id });
    run(w, 500);
    const there = U.prayersOf(0);
    expect(there.length).toBe(6);
    for (const u of there) {
      expect(U.prayingAt(u)).toBe(fire.id);
      expect(u.acting).toBe(true);
    }
    expect(U.manaCounts(0).praying).toBe(6);
  });

  it('not at another tribe\'s: they go to their own Spirit Circle', () => {
    const w = village(16), U = w.units;
    const theirs = w.buildings.list.find((b) => b.type === CAMPFIRE && U.villageOfSite(b) === 1)!;
    const u = kinOf(w, 0)[0];
    w.issue({ kind: 'pray', ids: [u.id], at: theirs.id });
    run(w, 2);
    expect(U.prayingAt(u)).toBe(U.circleOf(0)!.id);
  });
});

describe('step 208: great spells', () => {
  it('are the five that end battles and matches, and cost the most', () => {
    expect(LIVE_SPELLS.filter(isGreat).sort((a, b) => a - b)).toEqual([SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_EMBERS, SPELL_DRAKE, SPELL_GATHER].sort((a, b) => a - b));
    const least = Math.min(...LIVE_SPELLS.filter(isGreat).map((s) => SPELLS[s].cost));
    for (const s of LIVE_SPELLS) if (!isGreat(s)) expect(SPELLS[s].cost).toBeLessThan(least);
  });

  it('a Watcher Head gives a charge of a lesser one and a quarter of the mana of a great one', () => {
    const w = village(8), S = w.units.spells, T = S.tribes[0];
    S.gift(0, SPELL_SPEAR);
    expect(T.charges[SPELL_SPEAR]).toBe(1);
    for (let k = 1; k <= 3; k++) {
      S.gift(0, SPELL_MOUNTAIN);
      expect(T.charges[SPELL_MOUNTAIN]).toBe(0);
      expect(T.stored[SPELL_MOUNTAIN]).toBe(k * giftMana(SPELL_MOUNTAIN) * 1000);
    }
    S.gift(0, SPELL_MOUNTAIN);
    expect(T.charges[SPELL_MOUNTAIN]).toBe(1);
    expect(T.stored[SPELL_MOUNTAIN]).toBe(0);
    // One held ready: the next gathers, but is never finished by gifts alone.
    for (let k = 0; k < 6; k++) S.gift(0, SPELL_MOUNTAIN);
    expect(T.charges[SPELL_MOUNTAIN]).toBe(1);
    expect(T.stored[SPELL_MOUNTAIN]).toBeLessThan(SPELLS[SPELL_MOUNTAIN].cost * 1000);
    expect(SPELLS[SPELL_BOLT].cost).toBeGreaterThan(0);
  });
});
