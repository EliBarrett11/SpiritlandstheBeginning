/** step 198: the sounds of what people do: which are heard from where, that each spell has one, and that a watched world tells them. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BY_THEMSELVES, Happenings, LANDS } from '../src/render/happenings';
import { SPELL_BOLT, SPELL_BRIDGE, SPELL_COUNT, SPELL_DRAKE, SPELL_EMBERS, SPELL_SPEAR, SPELL_STAR, SPELL_SWARM, SPELL_WIND } from '../src/sim/spells';
import { DO_CHOP } from '../src/sim/units';
import { EFFECT_NAMES, EFFECTS, reach } from '../src/ui/effects';

describe('step 198: effects', () => {
  it('has a file for every one', () => {
    for (const k of EFFECT_NAMES) for (let i = 1; i <= EFFECTS[k].files; i++) expect(existsSync(`public/sound/${k}${i}.mp3`), `${k}${i}`).toBe(true);
  });
  it('is loudest where you look, softer farther off and higher up, and on its own side', () => {
    const here = reach('cut', 0, 0, 60).gain;
    expect(reach('cut', 60, 0, 60).gain).toBeLessThan(here);
    expect(reach('cut', 400, 0, 60).gain).toBe(0);
    expect(reach('cut', 0, 0, 300).gain).toBeLessThan(here / 4);
    expect(reach('cut', 20, 20, 60).pan).toBeGreaterThan(0.2);
    expect(reach('cut', 20, -20, 60).pan).toBeLessThan(-0.2);
    expect(reach('warn', 900, 0, 900).gain).toBe(EFFECTS.warn.gain);
  });
  it('gives every spell a sound: as it lands, or by what it brings', () => {
    expect([...BY_THEMSELVES].sort((a, b) => a - b)).toEqual([SPELL_BRIDGE, SPELL_BOLT, SPELL_SWARM, SPELL_WIND, SPELL_STAR, SPELL_SPEAR, SPELL_EMBERS, SPELL_DRAKE].sort((a, b) => a - b));
    expect(Object.keys(LANDS).length + BY_THEMSELVES.length).toBe(SPELL_COUNT);
  });
  it('tells a blow, an axe stroke and a death once, and nothing of what was there before or is hidden', () => {
    const told: string[] = [];
    const u = (id: number, more = {}): Record<string, unknown> => ({ id, type: 0, role: 1, state: 0, hitT: -1, hitKind: 0, hitBy: 0, converted: -1, veilT: 0, castTick: -1, spell: -1, castAt: [0, 0, 0], p: [id, 0, 0], acting: false, act: 0, work: 0, inside: false, ...more });
    const a = u(1, { hitT: 3 }), b = u(2), list = [a, b];
    const none: unknown[] = [];
    const units = { list, byId: (i: number) => list.find((x) => x.id === i), buildingHurt: new Map(), woods: { active: none }, balls: none, impacts: none, bolts: none, wardHits: none, swarms: none, winds: none, drakes: none,
      spells: { stars: none, spears: none, stones: none, bombs: none, rains: none, quakes: none, eruptions: none, morphs: none, orbs: none } };
    const world = { tick: 5, units, buildings: { list: none, byId: () => null } };
    let sees = true;
    const h = new Happenings(world as never, (what) => told.push(what), () => sees, () => sees);
    const next = (n = 1): void => { world.tick += n; h.update(); };
    h.update();
    next();
    expect(told).toEqual([]);
    a.hitT = 7; a.hitKind = 1; a.hitBy = 2;
    next(); next();
    expect(told).toEqual(['cut']);
    a.hitT = 9; a.hitKind = 2;
    next();
    b.acting = true; b.act = DO_CHOP; b.work = 15;
    next();
    b.acting = false; a.state = 3;
    next(); next();
    expect(told).toEqual(['cut', 'shield', 'chop', 'body']);
    sees = false;
    b.state = 3;
    next();
    sees = true;
    next();
    a.state = 0;
    next(500);
    expect(told.length).toBe(4);
    // A Mist Veil that runs out makes no sound; one they strike out of growls.
    a.veilT = world.tick + 3;
    next();
    next(3);
    a.veilT = 0;
    next();
    expect(told.length).toBe(4);
    a.veilT = world.tick + 300;
    next();
    a.veilT = 0;
    next();
    expect(told.slice(4)).toEqual(['growl']);
  });
});
