import { describe, expect, it } from 'vitest';
import { COMING_SPELLS, LIVE_SPELLS, SPELLS, SPELL_BOLT, SPELL_BRIDGE, SPELL_CALL, SPELL_EMBERS, SPELL_FEVER, SPELL_GATHER, SPELL_HOST, SPELL_STEP, SPELL_LEVEL, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_SPEAR, SPELL_WARD, SPELL_WIND, SPELL_SICK, SPELL_HUNGER, SPELL_SWARM, SPELL_DRAKE, SPELL_TRANCE, SPELL_VEIL } from '../src/sim/spells';
import { SPELL_KEYS, SPELL_ORDER, spellKey } from '../src/ui/spellBar';

describe('step 31: the live spells', () => {
  it('are the workshop spells (Earthshake joined in step 46, Level Ground in 47, Rising Path in 48), in the console order, all in the book', () => {
    expect([...LIVE_SPELLS, ...COMING_SPELLS]).toEqual([SPELL_BOLT, SPELL_SPEAR, SPELL_EMBERS, SPELL_CALL, SPELL_WIND, SPELL_WARD, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_LEVEL, SPELL_BRIDGE, SPELL_SICK, SPELL_HUNGER, SPELL_SWARM, SPELL_VEIL, SPELL_TRANCE, SPELL_FEVER, SPELL_DRAKE, SPELL_HOST, SPELL_STEP, SPELL_GATHER]);
    expect(new Set(LIVE_SPELLS).size).toBe(LIVE_SPELLS.length);
    for (const s of LIVE_SPELLS) expect(SPELLS[s].ready).toBe(true);
  });
  it('the panel lists every one of them, the cheapest first (step 194)', () => {
    expect([...SPELL_ORDER].sort((a, b) => a - b)).toEqual([...LIVE_SPELLS].sort((a, b) => a - b));
    for (let k = 1; k < SPELL_ORDER.length; k++) expect(SPELLS[SPELL_ORDER[k]].cost).toBeGreaterThanOrEqual(SPELLS[SPELL_ORDER[k - 1]].cost);
  });
  it('each has its own key', () => {
    expect(SPELL_KEYS.length).toBeGreaterThanOrEqual(LIVE_SPELLS.length);
  });
  it('Shift and a number is its own key (step 159)', () => {
    expect(new Set(SPELL_KEYS).size).toBe(SPELL_KEYS.length);
    expect(SPELL_KEYS.indexOf(spellKey('Digit1', true) as never)).toBe(10);
    expect(spellKey('Digit1', false)).toBe('Digit1');
    expect(spellKey('KeyI', true)).toBe('KeyI');
  });
});
