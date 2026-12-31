/** Step 282 (Elliott): several spells charge together: two Fire Mountains in a match, with other spells all through it. */
import { describe, expect, it } from 'vitest';
import { LIVE_SPELLS, isGreat, SPELL_BOLT, SPELL_EMBERS, SPELL_GATHER, SPELL_MOUNTAIN, SPELL_SPEAR, SPELL_SWARM, SPELL_WIND, SPELLS } from '../src/sim/spells';
import { matchWorld } from './train10b.helpers';

const MINUTE = 600;
/** Casts of each spell in `minutes`, all of them charging at once on `mana` a minute: a lesser one every 3 minutes at most, a great one when ready. */
const play = (spells: readonly number[], mana: number, minutes: number): Map<number, number> => {
  const S = matchWorld().units.spells, T = S.tribes[0], last = new Map<number, number>(), n = new Map<number, number>();
  T.start = 0;
  S.greatFrom = 0;
  for (const s of spells) S.toggle(0, s, true);
  for (let t = 1; t <= minutes * MINUTE; t++) {
    S.give(T, Math.trunc((mana * 1000) / MINUTE));
    for (const s of spells) if (T.charges[s] > 0 && (isGreat(s) || t - (last.get(s) ?? -9999) >= 3 * MINUTE)) {
      S.spend(0, s);
      last.set(s, t);
      n.set(s, (n.get(s) ?? 0) + 1);
    }
  }
  return n;
};

describe('step 282: several spells at once', () => {
  it('six together, on the mana of a large tribe: two Fire Mountains in the 35 minutes from minute 5, an Ember Rain every 10, the lesser ones all through', () => {
    const n = play([SPELL_BOLT, SPELL_SPEAR, SPELL_SWARM, SPELL_WIND, SPELL_EMBERS, SPELL_MOUNTAIN], 1000, 35);
    expect(n.get(SPELL_MOUNTAIN)).toBe(2);
    expect(n.get(SPELL_EMBERS)).toBeGreaterThanOrEqual(3);
    for (const s of [SPELL_BOLT, SPELL_SPEAR, SPELL_SWARM, SPELL_WIND]) expect(n.get(s)).toBeGreaterThanOrEqual(9);
  });

  it('one alone comes no oftener than its top speed, whatever it costs', () => {
    expect(play([SPELL_MOUNTAIN], 5000, 35).get(SPELL_MOUNTAIN)).toBe(3);
    expect(play([SPELL_EMBERS], 5000, 35).get(SPELL_EMBERS)).toBe(7);
  });

  it('the Last Gathering, which ends a match, stays far dearer than all others', () => {
    for (const s of LIVE_SPELLS) if (s !== SPELL_GATHER) expect(SPELLS[SPELL_GATHER].cost).toBeGreaterThan(SPELLS[s].cost * 5);
  });
});
