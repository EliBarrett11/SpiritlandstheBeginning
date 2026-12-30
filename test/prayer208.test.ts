/**
 * Step 208: a Watcher Head gives only a part of a great spell (prayer: homes247.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { giftMana, isGreat, LIVE_SPELLS, SPELL_BOLT, SPELL_DRAKE, SPELL_EMBERS, SPELL_GATHER, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_SPEAR, SPELLS } from '../src/sim/spells';
import { World } from '../src/sim/world';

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
