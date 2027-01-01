/**
 * Rival personalities: each tribe's nature and plans (src/ai/nature.ts), how a rival follows and changes them, its bands and
 * feints (src/ai/band.ts), its answers to what it scouts and its grudges (src/ai/rival.ts), and the match setup's choice.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { characterOf, NATURES, planned, type Tune } from '../src/ai/nature';
import { GENTLE, RUTHLESS, NORMAL, RIVAL, Rival } from '../src/ai/rival';
import { runDuel } from '../src/ai/duel';
import { TRIBE_WAYS } from '../src/sim/matchOptions';
import { LODGE_SHADE, LODGE_SHIELD } from '../src/sim/buildings';
import { ALIVE, CALLER, ROLE_EMBER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { readSetup, setupUrl } from '../src/ui/matchSetup';

type P3 = [number, number, number];
const at = (p: readonly number[]): P3 => [p[0], p[1], p[2]];
const tune = (level: number, nature: number, plan: number): Tune => planned(RIVAL[level], NATURES[nature].plans[plan], level);

function world(villages: number[], kin = 12, warriors = 0): World {
  const w = new World(1);
  for (const v of villages) {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
    if (warriors) w.issue({ kind: 'spawnAt', village: v, target: at(w.units.villagePos(v)), count: warriors, role: ROLE_SHIELD });
  }
  w.issue({ kind: 'startMatch', villages });
  w.step();
  w.step();
  return w;
}

describe('natures and plans', () => {
  it('every tribe has two or three plans of its own, and a line in the match setup', () => {
    expect(NATURES).toHaveLength(4);
    expect(TRIBE_WAYS).toHaveLength(4);
    for (const n of NATURES) {
      expect(n.plans.length).toBeGreaterThanOrEqual(2);
      expect(n.plans.length).toBeLessThanOrEqual(3);
      for (const p of n.plans) expect(p.mix.reduce((a, b) => a + b, 0)).toBe(100);
    }
    expect(new Set(NATURES.flatMap((n) => n.plans.map((p) => p.name))).size).toBe(NATURES.reduce((n, x) => n + x.plans.length, 0));
  });

  it('a plan changes what a rival wants, its difficulty stays how well it plays', () => {
    for (const level of [GENTLE, NORMAL, RUTHLESS]) {
      const base = RIVAL[level];
      for (const [k, n] of NATURES.entries()) for (const p of n.plans.keys()) {
        const t = tune(level, k, p);
        expect(t.thinkTicks).toBe(base.thinkTicks);
        expect(t.lodges.length).toBeLessThanOrEqual(base.lodges.length);
        for (const x of [t.firstWave, t.waveEvery, t.waveStart, t.armyPct, t.shadeAt]) expect(Number.isInteger(x)).toBe(true);
      }
      // Lions come first, Bison with more; Serpents keep Shades, Owls build towers.
      expect(tune(level, 1, 0).firstWave).toBeLessThan(tune(level, 0, 0).firstWave);
      expect(tune(level, 0, 0).waveStart).toBeGreaterThan(tune(level, 1, 0).waveStart);
      expect(tune(level, 2, 0).shades).toBeGreaterThan(base.shades);
      expect(tune(level, 3, 0).towers).toBeGreaterThan(base.towers);
    }
  });

  it('the plan is the same for the same match, and another number brings others', () => {
    expect(characterOf(5, 77, 2)).toEqual(characterOf(5, 77, 2));
    for (let v = 0; v < 4; v++) {
      const own = Array.from({ length: 60 }, (_, luck) => characterOf(1, luck, v));
      expect(own.every((c) => c.nature === v)).toBe(true);
      expect(new Set(own.map((c) => c.plan)).size).toBe(NATURES[v].plans.length);
      expect(new Set(Array.from({ length: 60 }, (_, luck) => characterOf(1, luck, v, true).nature)).size).toBe(4);
    }
  });
});

describe('a rival with a character', () => {
  it('changes its plan after two failed waves, but not on Easy', () => {
    const w = world([0, 1], 12, 8);
    for (const [level, plans] of [[RUTHLESS, 1], [GENTLE, 0]] as const) {
      const r = new Rival(w, 0, level, 1, { nature: 1, plan: 0 });
      const was = r.plan;
      for (let k = 0; k < 2; k++) {
        // (People that are gone: five lost, nobody killed.)
        r['waveIds'] = [900001, 900002, 900003, 900004, 900005];
        r['waveKills'] = w.units.kills[0] ?? 0;
        r['reckon']();
      }
      expect(r.log.plans).toBe(plans);
      expect(r.plan === was).toBe(!plans);
    }
  });

  it('trains more Shieldbearers against Emberthrowers it has seen', () => {
    const w = world([0, 1]);
    const r = new Rival(w, 0, RUTHLESS, 1, { nature: 3, plan: 0 });
    const before = r['answerMix']()[ROLE_SHIELD];
    for (let k = 0; k < 8; k++) r['known'].set(1000 + k, { p: at(w.units.villagePos(1)), at: w.tick, armed: true, role: ROLE_EMBER });
    expect(r['answerMix']()[ROLE_SHIELD]).toBeGreaterThan(before);
  });

  it('a Lion sends a band after Kin working away from home, and it comes back from more than it can take', () => {
    const w = world([0, 1], 12, 12);
    const r = new Rival(w, 0, RUTHLESS, 1, { nature: 1, plan: 0 });
    w.tick = 6000;
    const people = r['people']();
    r['known'].set(1, { p: at(w.units.sky!.p), at: w.tick, armed: false, role: 0 });
    r['sendBand'](people);
    expect(r.band.ids).toHaveLength(5);
    expect(r['out'](r.band.ids[0])).toBe(true);
    const lead = w.units.byId(r.band.ids[0])!;
    w.issue({ kind: 'spawnAt', village: 1, target: at(lead.p), count: 9, role: ROLE_SHIELD });
    w.step();
    w.step();
    w.vision.sees = () => true;
    r.band.step();
    expect(r.band.ids).toHaveLength(0);
  });

  it('with three tribes it turns on the one that hurt it, and plain rivals never do', () => {
    const w = world([0, 1, 2]);
    const others = [1, 2];
    const r = new Rival(w, 0, RUTHLESS, 1, { nature: 0, plan: 0 }), plain = new Rival(w, 0, RUTHLESS, 1);
    for (const v of others) {
      w.tick += 600;
      for (const x of [r, plain]) {
        for (let k = 0; k < 40; k++) {
          for (const u of w.units.list.filter((q: Unit) => q.village === 0 && q.state === ALIVE && q.type !== CALLER).slice(0, 8)) {
            u.hitV = v;
            u.hitVT = w.tick;
          }
          if (v === 2 && k === 0) x['grudge'].set(1, 10); // (An old one, nearly forgotten.)
          x['chooseAt'] = k === 39 ? w.tick - 600 : w.tick;
          x['remindGrudges']();
        }
      }
      expect(r.foe).toBe(v);
      expect(plain.foe).toBe(1);
    }
  });

  it('the same match with the same characters plays the same twice', () => {
    const play = (): number => runDuel(3, 9000, [RUTHLESS, NORMAL], [2, 1], undefined, 2, 1, 1, 1, [characterOf(3, 9, 2), characterOf(3, 9, 1)]).checksum;
    expect(play()).toBe(play());
  }, 120000);

  it('a Serpent builds its Shade lodge early, an Owl or a Bison its Shieldbearer lodge first', () => {
    const w = world([2, 3], 30);
    const s = new Rival(w, 2, RUTHLESS, 3, { nature: 2, plan: 0 }), o = new Rival(w, 3, RUTHLESS, 2, { nature: 3, plan: 0 });
    for (let t = 0; t < 3000; t++) {
      s.step();
      o.step();
      w.step();
    }
    expect(s.log.placed).toContain(LODGE_SHADE);
    expect(o.log.placed.filter((t) => t >= LODGE_SHIELD && t <= LODGE_SHADE)[0]).toBe(LODGE_SHIELD);
  }, 60000);
});

describe('the match setup', () => {
  it('keeps the rivals ways and the number drawn for the match in the address', () => {
    const c = readSetup(new URLSearchParams(''));
    expect([c.ways, c.luck]).toEqual([0, 0]);
    const u = setupUrl('https://x.test/', { ...c, ways: 1, luck: 4711 }, true);
    const back = readSetup(new URL(u).searchParams);
    expect([back.ways, back.luck]).toEqual([1, 4711]);
    expect(setupUrl('https://x.test/', c, true)).not.toMatch(/ways|luck/);
  });
});
