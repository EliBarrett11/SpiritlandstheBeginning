import { describe, expect, it } from 'vitest';
import { LIVE_SPELLS, SPELLS } from '../src/sim/spells';
import { CONTROLS } from '../src/ui/controlsPage';
import { GLYPHS } from '../src/ui/spellBar';

describe('Step 259: every spell of a match has its own icon', () => {
  it('none falls back to the plain circle, and no two are alike', () => {
    const names = LIVE_SPELLS.map((s) => SPELLS[s].name);
    expect(names.filter((n) => !GLYPHS[n])).toEqual([]);
    expect(new Set(names.map((n) => GLYPHS[n].d)).size).toBe(names.length);
  });
  it('the controls page no longer speaks of the old prayer setting', () => {
    expect(CONTROLS.flatMap(([, rows]) => rows).some(([k, w]) => /by the mana/.test(k) || /kept at prayer/.test(w))).toBe(false);
  });
});
