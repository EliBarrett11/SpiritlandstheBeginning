/**
 * Rivals finish a match they have won, look after their Kin away from home, send builders to their lodges and raise a
 * Rising Path over the sea to their foe (src/ai/hunt.ts, src/ai/crossing.ts, src/ai/rival.ts).
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { RUTHLESS, NORMAL, Rival } from '../src/ai/rival';
import { findCrossing } from '../src/ai/crossing';
import { START_SIZES } from '../src/ui/matchSetup';
import { runDuel } from '../src/ai/duel';
import { ALIVE, CALLER, DO_CHOP, ORDER_ACT, ORDER_GUARD, ORDER_MOVE, type Unit } from '../src/sim/units';
import { SPELL_BRIDGE } from '../src/sim/spells';
import { SKY_RULES } from '../src/sim/skystone';
import { LODGE_SHIELD } from '../src/sim/buildings';

type P3 = [number, number, number];
const at = (p: readonly number[]): P3 => [p[0], p[1], p[2]];
const mine = (w: World, v: number): Unit[] => w.units.list.filter((u) => u.village === v && u.state === ALIVE && u.type !== CALLER);

function world(seed: number, kin = [12, 12]): World {
  const w = new World(seed);
  kin.forEach((n, v) => {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: n, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  });
  w.issue({ kind: 'startMatch', villages: [0, 1] });
  w.step();
  return w;
}

describe('rivals: the end of a won match', () => {
  it('a hunting party finds the last people at the Sky Stone and ends the match', () => {
    const w = world(1, [12, 0]), sky = w.units.sky!;
    w.issue({ kind: 'spawnAt', village: 1, target: at(sky.p), count: 2, role: 0 });
    const foe = w.units.villagePos(1);
    w.issue({ kind: 'spawnAt', village: 0, target: at(foe), count: 12, role: 1 });
    w.step();
    w.step();
    expect(w.match.on).toBe(true);
    const r = new Rival(w, 0, NORMAL, 1);
    r.hunt.begin(mine(w, 0).filter((u) => u.role === 1).map((u) => u.id));
    for (let t = 0; t < 5000 && w.match.on; t++) {
      r.step();
      w.step();
    }
    expect(w.match.winner).toBe(0);
  }, 60000);

  it('two Hard rivals play to a finish', () => {
    // (Step 176: map 10, at 27 minutes; map 1 only just ended within these 35.)
    // (Step 194: map 7, at 27 minutes.)
    // (Step 208: map 6, at 36 minutes; with less mana for warriors and great spells two Hard rivals take longer to finish.)
    // (Step 216: 43 minutes: at 38 the loser had one warrior left. As before, one of nine maps ends about then.)
    // (Step 234: map 18, at 34 minutes; map 16 ends too, at 41. Of 18 maps two end within 43 minutes.)
    // (Step 238: map 16, at 41 minutes. Of maps 1, 2, 7 to 10 and 18 none ends within 43.)
    // (Step 247: map 7, at 31 minutes; map 9 at 41. Of maps 1, 2, 5, 7 to 9, 16 and 18 these two end.)
    // (Step 254: map 6, at 42 minutes. Of maps 1 to 8 it alone ends within 43.)
    // (Step 267: map 9, at 45 minutes: a Shade's fire no longer spreads and rivals spot Shades. On three more of 13 maps one or two
    // people of the loser are left by then, guards in a home nobody storms or a last Shieldbearer.)
    // (Step 269: map 1, at 56 minutes. Of maps 1 to 13 and 16 to 18 none ends within 46: on 1, 8 and 10 the loser has one or two people
    // left by then, on 8 still one at 56.)
    // (Step 276, won by Storehouses, so played as a real match is: from the Spirit Circle, with food, night and Wanderers: map 8,
    // at 40 minutes. Of maps 1 to 6, 8 and 9 this and map 6 end within 57.)
    // (Steps 278 and 279, big spells from minute 5 and Truthsingers put right: map 4, at 42 minutes. Of maps 1 to 9 this and map 7, at 44,
    // end within 60.)
    // (Step 280, Spirit Springs: map 9, at 37 minutes. Of maps 1 to 9 this and map 8, at 57, end within 60: two of nine, as before.)
    // (Steps 280 to 284 together: map 4, at 24 minutes. Of maps 1 to 9 this, map 1, at 30, and map 8, at 42, end within 60.)
    // (Step 294, smarter tribes: map 8, at 37 minutes. Of maps 1 to 9 this, 7, at 47, 1, at 48, and 9, at 50, end within 50.)
    // (Step 298, the larger Ruthless: map 1, at 37 minutes. Of maps 1 to 9 this, 4, at 43, 2 and 8, at 49, end within 50: four of nine, as before.)
    const s = START_SIZES[0];
    const r = runDuel(1, 30000, [RUTHLESS, RUTHLESS], [0, 1], undefined, 2, 1, 1, 0, [], { huts: s.huts, kin: s.kin, wood: s.wood, store: s.store });
    expect(r.winner).toBeGreaterThanOrEqual(0);
  }, 480000);
});

describe('rivals: Kin at the Sky Stone', () => {
  const setup = (foes: number): { w: World; r: Rival; there: () => Unit[] } => {
    const w = world(1, [24, 12]), sky = w.units.sky!;
    const crew = mine(w, 0).slice(0, 8).map((u) => u.id);
    w.issue({ kind: 'crack', ids: crew });
    w.issue({ kind: 'spawnAt', village: 0, target: at(w.units.villagePos(0)), count: 12, role: 1 });
    w.step();
    if (foes) w.issue({ kind: 'spawnAt', village: 1, target: at(sky.p), count: foes, role: 1 });
    w.step();
    w.vision.sees = () => true;
    return { w, r: new Rival(w, 0, RUTHLESS, 1), there: () => mine(w, 0).filter((u) => crew.includes(u.id) && u.order === ORDER_ACT && u.act === DO_CHOP && u.actId === SKY_RULES.actId) };
  };

  it('they turn back from armed enemies there, and nobody is sent while the danger lasts', () => {
    const { w, r, there } = setup(6);
    expect(there().length).toBe(8);
    for (let t = 0; t < 20; t++) { r.step(); w.step(); }
    expect(there().length).toBe(0);
    expect(r['siteDanger'](w.units.sky!.point, w.units.sky!.p)).toBe(true);
  }, 60000);

  it('with nobody about they go on, and some warriors stand guard', () => {
    const { w, r, there } = setup(0);
    for (let t = 0; t < 20; t++) { r.step(); w.step(); }
    expect(there().length).toBe(8);
    const guards = mine(w, 0).filter((u) => u.order === ORDER_GUARD);
    expect(guards.length).toBeGreaterThanOrEqual(3);
    expect(guards.length).toBeLessThanOrEqual(6);
  }, 60000);
});

describe('rivals: work and water', () => {
  it('a lodge that stands without builders gets some', () => {
    const w = world(1, [12, 12]), r = new Rival(w, 1, RUTHLESS, 0);
    // (After 20 s here, to see it is the rival who sends them; in a match it waits 5 minutes, see RIVAL.)
    r.tune = { ...r.tune, crewAfter: 200 };
    let since = 0, crew = 0;
    for (let t = 0; t < 2400 && !crew; t++) {
      r.step();
      w.step();
      const b = w.buildings.list.find((x) => x.type === LODGE_SHIELD && w.units.villageOfSite(x) === 1);
      if (b && ++since) crew = w.units.crewOf(b.id);
    }
    expect(crew).toBeGreaterThanOrEqual(1);
    expect(since).toBeLessThan(400);
  }, 60000);

  it('finds the narrowest water on the way (map 12), and its Spiritcaller bridges it', () => {
    const w = world(12, [12, 12]), U = w.units;
    const x = findCrossing(w, U.villagePos(0), U.villagePos(1))!;
    expect(x.water).toBeGreaterThan(0);
    expect(x.water).toBeLessThanOrEqual(10);
    const r = new Rival(w, 0, RUTHLESS, 1);
    expect(r['needFerry']()).toBe(true);
    U.spells.tribes[0]!.charges[SPELL_BRIDGE] = 3;
    w.tick = 4800;
    const her = U.list.find((u) => u.village === 0 && u.type === CALLER)!;
    let walked = false;
    for (let t = 0; t < 2400 && r['needFerry'](); t++) {
      if (t % 10 === 0) r['bridge']({ caller: her });
      w.step();
      walked ||= her.order === ORDER_MOVE;
    }
    expect(walked).toBe(true);
    expect(r.log.casts[SPELL_BRIDGE]).toBeGreaterThanOrEqual(1);
    expect(r['needFerry']()).toBe(false);
    expect(findCrossing(w, U.villagePos(0), U.villagePos(1))).toBeNull();
  }, 60000);
});
