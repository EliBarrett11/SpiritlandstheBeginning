import { describe, expect, it } from 'vitest';
import { glossIn, htmlToOurs, named, toOurs } from '../src/ui/names';
import { BUILDING_TYPE_NAMES } from '../src/sim/buildings';
import { TRIBE_NAMES } from '../src/sim/matchOptions';
import { TERRAINS } from '../src/sim/planetSettings';
import { LIVE_SPELLS, SPELLS } from '../src/sim/spells';
import { CONTROLS } from '../src/ui/controlsPage';

describe('step 272: the game\'s own names', () => {
  it('names every building, tribe, terrain and live spell, each differently', () => {
    const all = [...BUILDING_TYPE_NAMES.filter((n) => n !== 'Woodpile'), ...TRIBE_NAMES, ...TERRAINS.map((t) => t.name), ...LIVE_SPELLS.map((s) => SPELLS[s].name), 'Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade', 'Spiritcaller', 'Wanderer', 'Food Source', 'Watcher Head', 'Sky Stone', 'Starwyrm'];
    const ours = all.map(toOurs);
    all.forEach((n, k) => { expect(ours[k], n).not.toBe(n); expect(glossIn(n), n).not.toBe(''); });
    expect(new Set(ours).size).toBe(all.length);
  });
  it('takes the longest name, plurals and the right article', () => {
    expect(toOurs('Your Balloon Hut and 3 Huts are under attack')).toBe('Your Vaitala and 3 Mirutala are under attack');
    expect(toOurs('Call of Kin wins an Emberthrower, a Spiritcaller and a Hut')).toBe('Mirulay wins a Keshven, an Eyaven and a Mirutala');
    expect(toOurs("A Truthsinger's chant; the Shieldbearer lodge's line")).toBe("An Onaven's chant; the Gortala's line");
    expect(toOurs('Shades')).toBe('Nukven');
  });
  it('leaves other words alone, and is the same done twice', () => {
    expect(toOurs('Kindle the shade of the hall, King')).toBe('Kindle the shade of the hall, King');
    for (const [t, rows] of CONTROLS) for (const s of [t, ...rows.flat()]) expect(toOurs(toOurs(s))).toBe(toOurs(s));
  });
  it('changes only what is read in markup', () => {
    expect(htmlToOurs('<b class="mana-words" title="Your mana">Hut</b>')).toBe('<b class="mana-words" title="Your Eyune">Mirutala</b>');
  });
  it('is plain English outside a browser (rules, tools, tests)', () => expect(named('Hut')).toBe('Hut'));
});
