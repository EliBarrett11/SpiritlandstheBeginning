/** Step 278: the great spells start charging 5 minutes into a match, for every tribe, and the panel says so. */
import { describe, expect, it } from 'vitest';
import { isGreat, LIVE_SPELLS, MANA, SPELL_BOLT, SPELL_EMBERS, SPELL_MOUNTAIN, SPELLS } from '../src/sim/spells';
import { manaLost, manaUse } from '../src/ui/spellBar';
import { matchWorld } from './train10b.helpers';

describe('step 278: great spells wait for minute 5', () => {
  it('nothing before, all of the mana after; the lesser spells never wait', () => {
    const w = matchWorld(1, 12), S = w.units.spells;
    w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 12, wood: 30 });
    for (const v of [0, 1]) for (const s of LIVE_SPELLS) S.toggle(v, s, true);
    const got = (v: number, s: number): number => S.tribes[v].charges[s] * SPELLS[s].cost * 1000 + S.tribes[v].stored[s];
    while (w.tick < MANA.greatFromTick - 1) w.step();
    for (const v of [0, 1]) for (const s of LIVE_SPELLS) expect(got(v, s) > 0).toBe(!isGreat(s));
    expect(S.greatWait()).toBeGreaterThan(0);
    for (let k = 0; k < 20; k++) w.step();
    expect(S.greatWait()).toBe(0);
    for (const v of [0, 1]) for (const s of LIVE_SPELLS) expect(got(v, s)).toBeGreaterThan(0);
  });

  it('a Watcher Head may still give its part of one early', () => {
    const w = matchWorld(1, 12), S = w.units.spells;
    S.gift(0, SPELL_EMBERS);
    expect(S.tribes[0].stored[SPELL_EMBERS]).toBeGreaterThan(0);
  });

  it('the panel says why the mana of a tribe that charges only a great one is lost, and until when', () => {
    const w = matchWorld(1, 12), S = w.units.spells, T = S.tribes[0];
    S.toggle(0, SPELL_MOUNTAIN, true);
    while (S.greatWait() > 247) w.step();
    expect(manaUse(T, S.greatWait())).toBe('Wasted: big spells charge in 4:07');
    expect(manaLost(T)).toBe(true);
    expect(T.start).toBe(MANA.startMilli); // The mana it starts with waits.
    S.toggle(0, SPELL_BOLT, true);
    w.step();
    expect(manaUse(T, S.greatWait())).not.toContain('big spells');
  });
});
