/** step 214: the voices: every line has a file, every live spell its word, and nobody talks too much or gives themselves away. */
import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Happenings, SPELL_WORDS } from '../src/render/happenings';
import { LIVE_SPELLS, SPELL_BOLT, SPELL_TIDE } from '../src/sim/spells';
import { ROLE_KIN, ROLE_NAMES, ROLE_SHADE, ROLE_SHIELD, ROLE_WANDERER } from '../src/sim/units';
import { Answers, lineOf, LINES, orderSaid, type Speaker, VOICE_FILES, WORDS } from '../src/ui/voices';

const one = (id: number, role = ROLE_KIN, more: Partial<Speaker> = {}): Speaker => ({ id, role, caller: false, man: id % 3 === 0, ...more });

describe('step 214: voices', () => {
  it('has a file for every line, and no file too many', () => {
    for (const f of VOICE_FILES) expect(existsSync(`public/sound/voice/${f}.mp3`), f).toBe(true);
    expect(readdirSync('public/sound/voice').length).toBe(VOICE_FILES.length);
  });
  it('has a word of its own for each spell in matches', () => {
    for (const s of LIVE_SPELLS) expect(SPELL_WORDS[s], String(s)).toBeTruthy();
    expect(new Set(Object.values(SPELL_WORDS)).size).toBe(WORDS.length);
  });
  it('gives every person a voice of their sex, the same for life; a Wanderer has none', () => {
    expect(LINES.length).toBe(ROLE_NAMES.indexOf('Wanderer'));
    for (const role of LINES.keys()) for (const man of [true, false]) for (const id of [1, 2]) for (const said of ['pick', 'order', 'attack'] as const) for (let n = 0; n < 6; n++) expect(VOICE_FILES).toContain(lineOf(one(id, role, { man }), said, n));
    expect(lineOf(one(4, ROLE_SHIELD, { man: true }), 'pick', 0)!.split('-').slice(0, 2)).toEqual(lineOf(one(4, ROLE_SHIELD, { man: true }), 'attack', 1)!.split('-').slice(0, 2));
    expect(lineOf(one(1, ROLE_WANDERER), 'pick', 0)).toBeNull();
    expect(lineOf(one(1, ROLE_SHADE), 'pick', 0)).toContain('shade');
  });
  it('answers fights as fights, and leaves her casts to her word', () => {
    expect([orderSaid('moveUnits'), orderSaid('attack'), orderSaid('attackMove'), orderSaid('cast'), orderSaid('reveal')]).toEqual(['order', 'attack', 'attack', null, null]);
  });
  it('has one speak for the group, an order after its selection, and less the more you click', () => {
    const a = new Answers(), army = Array.from({ length: 200 }, (_, i) => one(i + 1));
    expect(a.next(army, 'pick', 0)).toBeTruthy();
    expect(a.next(army, 'order', 0.7)).toBeTruthy();
    expect(a.next(army, 'pick', 1)).toBeNull();
    let said = 0, was = '';
    const b = new Answers();
    for (let t = 0; t < 60; t += 0.5) { const l = b.next(army, 'order', t); if (l) { said++; expect(l).not.toBe(was); was = l; } }
    expect(said).toBeGreaterThan(5);
    expect(said).toBeLessThan(18);
    expect(b.next(army, 'order', 100)).toBeTruthy();
    expect(new Answers().next([], 'order', 0)).toBeNull();
  });
  it('calls her word as the cast begins, only when she is seen, and her plain call for a spell without one', () => {
    const her = { id: 1, type: 1, role: 0, state: 0, hitT: -1, hitKind: 0, hitBy: 0, converted: -1, castTick: -1, spell: -1, castAt: [0, 0, 0], p: [1, 0, 0], acting: false, act: 0, work: 0, inside: false };
    const none: unknown[] = [], told: string[] = [];
    const units = { list: [her], struck: none, byId: () => her, buildingHurt: new Map(), storms: new Map(), wyrms: none, births: none, vessels: { list: none }, food: { herds: { list: none } }, woods: { active: none, state: none }, balls: none, impacts: none, bolts: none, wardHits: none, pops: none, swarms: none, winds: none, drakes: none, drakesDown: none, spells: { stars: none, spears: none, stones: none, bombs: none, rains: none, quakes: none, eruptions: none, morphs: none, orbs: none } };
    const world = { tick: 5, units, buildings: { list: none, byId: () => null } };
    let sees = true;
    const h = new Happenings(world as never, (w) => told.push(w), () => sees, () => false, undefined, undefined, (w) => { told.push(`word ${w}`); return true; });
    const cast = (spell: number): void => { world.tick++; her.castTick = world.tick; her.spell = spell; h.update(); world.tick++; her.castTick = -1; h.update(); };
    h.update();
    cast(SPELL_BOLT);
    expect(told).toEqual(['word bolt']);
    cast(SPELL_TIDE);
    expect(told).toEqual(['word bolt', 'call']);
    sees = false;
    cast(SPELL_BOLT);
    expect(told.length).toBe(2);
  });
});
