/** step 198: the sounds of what people do: which are heard from where, that each spell has one, and that a watched world tells them. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BY_THEMSELVES, blowOf, Happenings, LANDS, strokeOf } from '../src/render/happenings';
import { SPELL_BOLT, SPELL_BRIDGE, SPELL_COUNT, SPELL_DRAKE, SPELL_EMBERS, SPELL_SPEAR, SPELL_STAR, SPELL_SWARM, SPELL_WIND } from '../src/sim/spells';
import { CALLER, DO_BUILD, DO_CHOP, DO_HUNT, KIN, ORDER_ACT, ORDER_CHOP, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD } from '../src/sim/units';
import { World } from '../src/sim';
import { SKY_RULES } from '../src/sim/skystone';
import { EFFECT_NAMES, EFFECTS, orderSound, reach } from '../src/ui/effects';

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
  it('step 213: gives each kind of work, each fighter and each order its own', () => {
    const w = (more = {}): Parameters<typeof strokeOf>[0] => ({ act: DO_BUILD, order: ORDER_ACT, actId: -1, tree: -1, douse: 0, ...more });
    const down = (t: number): boolean => t === 7;
    expect([w(), w({ douse: 3 }), w({ act: DO_HUNT }), w({ act: DO_CHOP, order: ORDER_CHOP, tree: 5 }), w({ act: DO_CHOP, order: ORDER_CHOP, tree: 7 }), w({ act: DO_CHOP, actId: SKY_RULES.actId })].map((u) => strokeOf(u, down)))
      .toEqual(['hammer', 'douse', 'hunt', 'chop', 'split', 'stone']);
    const by = (type: number, role: number, shove = false): string => blowOf({ type, role }, shove);
    expect([by(CALLER, ROLE_KIN), by(KIN, ROLE_KIN), by(KIN, ROLE_SHIELD), by(KIN, ROLE_SHIELD, true), by(KIN, ROLE_SHADE), by(KIN, ROLE_EMBER)]).toEqual(['staff', 'punch', 'cut', 'bash', 'cut', 'burnhand']);
    expect(['attack', 'chop', 'moveUnits', 'yardCancel'].map(orderSound)).toEqual(['fight', 'work', 'go', undefined]);
  });
  it('step 213: hears the blows of a real fight, under the rules of a match', () => {
    const w = new World(1), told = new Set<string>(), v = w.units.villagePos(0), l = Math.hypot(...v);
    const by = (m: number): [number, number, number] => { const q = [v[0], v[1], v[2] + (m * l) / 200], k = Math.hypot(...q); return q.map((x) => Math.round((x / k) * l)) as [number, number, number]; };
    const h = new Happenings(w, (what) => told.add(what), () => true, () => true);
    // (One kind against another at a time, each walking through the other, so that no fireball ends it early.)
    for (const role of [ROLE_SHIELD, ROLE_KIN, ROLE_EMBER]) {
      const was = new Set(w.units.list.map((u) => u.id));
      w.issue({ kind: 'spawnArmy', village: 0, role, count: 6, at: by(40) });
      w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 6, at: by(46) });
      w.step();
      const now = w.units.list.filter((u) => !was.has(u.id)), of = (t: number): number[] => now.filter((u) => u.tribe === t).map((u) => u.id);
      w.issue({ kind: 'attackMove', ids: of(0), target: by(60) });
      w.issue({ kind: 'attackMove', ids: of(1), target: by(25) });
      for (let k = 0; k < 250; k++) { w.step(); h.update(); }
    }
    for (const what of ['cut', 'shield', 'punch', 'burnhand', 'whump', 'body']) expect([...told]).toContain(what);
  }, 60000);
  it('step 213: a home stormed, a fire lit, burning and put out are not axe blows', () => {
    const told: string[] = [], none: unknown[] = [], hurt = new Map<number, number>(), storms = new Map<number, { by: number }>();
    const shade: Record<string, unknown> = { id: 1, type: 0, role: 4, state: 0, converted: -1, castTick: -1, spell: -1, castAt: [0, 0, 0], p: [0, 0, 1], acting: false, act: 0, inside: false, fireB: 5, log: 0, basket: 0, vessel: 0, shelter: false, craft: 0, drill: 0 };
    const home = { id: 5, face: 0, i: 0, j: 0, progress: 1000, state: 2, fire: 0 };
    const units = { list: [shade], struck: none, byId: () => undefined, buildingHurt: hurt, storms, wyrms: none, births: none, vessels: { list: none }, food: { herds: { list: none } }, woods: { active: none, state: none }, balls: none, impacts: none, bolts: none, wardHits: none, pops: none, swarms: none, winds: none, drakes: none, drakesDown: none,
      graph: { idOf: [new Int32Array(9)], pos: [0, 0, 1] }, spells: { stars: none, spears: none, stones: none, bombs: none, rains: none, quakes: none, eruptions: none, morphs: none, orbs: none } };
    const world = { tick: 5, units, buildings: { list: [home], byId: () => home } };
    const h = new Happenings(world as never, (what) => told.push(what), () => true, () => true);
    const next = (n = 1): void => { world.tick += n; h.update(); };
    h.update(); next();
    storms.set(5, { by: 9 }); next();
    hurt.set(5, 7); next();
    storms.clear(); next();
    hurt.set(5, 9); next();
    expect(told).toEqual(['storm', 'thrown', 'hew']);
    told.length = 0;
    shade.fireB = 0; home.fire = 1; hurt.set(5, 10); next();
    home.fire = 400; next();
    for (let k = 0; k < 92; k++) next();
    home.fire = 0; next();
    expect(told).toEqual(['flint', 'alight', 'burning', 'burning', 'doused']);
  });
  it('tells a blow, an axe stroke and a death once, and nothing of what was there before or is hidden', () => {
    const told: string[] = [];
    const u = (id: number, more = {}): Record<string, unknown> => ({ id, type: 0, role: 1, state: 0, h: [1, 0, 0], converted: -1, veilT: 0, castTick: -1, spell: -1, castAt: [0, 0, 0], p: [id, 0, 0], acting: false, act: 0, work: 0, inside: false, fireB: 0, douse: 0, tree: -1, order: 0, actId: -1, swingKind: 0, log: 0, basket: 0, vessel: 0, shelter: false, craft: 0, drill: 0, ...more });
    const struck: unknown[] = [{ at: 3, from: 2, to: 1, shove: false }];
    const a = u(1), b = u(2), list = [a, b];
    const none: unknown[] = [];
    const units = { list, struck, byId: (i: number) => list.find((x) => x.id === i), buildingHurt: new Map(), storms: new Map<number, unknown>(), wyrms: none, births: none, vessels: { list: none }, food: { herds: { list: none } }, woods: { active: none, state: none }, balls: none, impacts: none, bolts: none, wardHits: none, pops: none, swarms: none, winds: none, drakes: none, drakesDown: none,
      spells: { stars: none, spears: none, stones: none, bombs: none, rains: none, quakes: none, eruptions: none, morphs: none, orbs: none } };
    const world = { tick: 5, units, buildings: { list: none, byId: () => null } };
    let sees = true;
    const h = new Happenings(world as never, (what) => told.push(what), () => sees, () => sees);
    const next = (n = 1): void => { world.tick += n; h.update(); };
    h.update();
    next();
    expect(told).toEqual([]);
    a.h = [-1, 0, 0];
    struck.push({ at: 6, from: 2, to: 1, shove: false });
    next(); next();
    expect(told).toEqual(['cut']);
    a.h = [1, 0, 0];
    struck.push({ at: 9, from: 2, to: 1, shove: false });
    next(2);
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
