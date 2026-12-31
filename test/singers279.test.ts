/**
 * Step 279 (Elliott, 2026-12-31): a Truthsinger stops once an enemy is in reach of its song; enemy Truthsingers, an enemy
 * Spiritcaller and Emberthrowers' fire interrupt it; whoever listens is left alone by the singer's own side.
 */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { COMBAT } from '../src/sim/economy';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { SPELL_BOLT } from '../src/sim/spells';
import { ALIVE, CALLER, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';

type V = [number, number, number];
function at(w: World, eastM: number, northM: number): V {
  const n = w.units.villagePos(0).map((x) => x / SPHERE_UNITS);
  const l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = n.map((x, k) => x + (e[k] * eastM + f[k] * northM) / PLANET_RADIUS_M);
  const L = Math.hypot(...p);
  return p.map((x) => Math.round((x * SPHERE_UNITS) / L)) as V;
}
const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
function army(w: World, village: number, role: number, count: number, p: V): Unit[] {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village, role, count, at: p });
  w.step();
  return w.units.list.filter((u) => !had.has(u.id));
}
const run = (w: World, n: number, each?: () => void): void => {
  for (let k = 0; k < n; k++) {
    w.step();
    each?.();
  }
};
const sat = (u: Unit): boolean => u.listen > 0;

describe('Step 279: a Truthsinger stops when an enemy is in reach', () => {
  it('on a plain move, and goes on once they are won over', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SINGER, 1, at(w, 40, -8))[0], foe = army(w, 1, ROLE_SHIELD, 1, at(w, 40, 6))[0];
    w.issue({ kind: 'holdGround', ids: [foe.id], on: true });
    const to = at(w, 40, 26);
    w.issue({ kind: 'moveUnits', ids: [s.id], target: to });
    let gap = 0;
    run(w, 700, () => {
      if (sat(foe) && !gap) gap = metres(s.p, foe.p);
    });
    expect(gap).toBeGreaterThan(3);
    expect(gap).toBeLessThanOrEqual(COMBAT.chantCm / 100);
    expect(foe.tribe).toBe(0);
    expect(metres(s.p, to)).toBeLessThan(3);
  });

  it('but walks away from enemies behind it when told to', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SINGER, 1, at(w, 40, 0))[0];
    w.issue({ kind: 'moveUnits', ids: [s.id], target: at(w, 40, 22) });
    run(w, 10);
    army(w, 1, ROLE_KIN, 1, at(w, 40, -3));
    let sang = false;
    run(w, 40, () => (sang ||= s.chant));
    expect(sang).toBe(false);
  });

  it('and sings to those in reach though an enemy Truthsinger or Spiritcaller stands nearer', () => {
    const w = new World(3);
    const s = army(w, 0, ROLE_SINGER, 1, at(w, 40, 0))[0];
    const quiet = army(w, 1, ROLE_SINGER, 1, at(w, 40, 3))[0], foe = army(w, 1, ROLE_SHIELD, 1, at(w, 40, -5))[0];
    quiet.chantCool = w.tick + 400;
    quiet.hold = true;
    let heard = false;
    run(w, 60, () => (heard ||= foe.listen === s.id));
    expect(heard).toBe(true);
  });
});

describe('Step 279: what interrupts a song', () => {
  const singing = (w: World): { s: Unit; foe: Unit } => {
    const s = army(w, 0, ROLE_SINGER, 1, at(w, 40, 0))[0], foe = army(w, 1, ROLE_SHIELD, 1, at(w, 40, 5))[0];
    for (let k = 0; k < 60 && !sat(foe); k++) w.step();
    expect(foe.listen).toBe(s.id);
    return { s, foe };
  };
  it('an enemy Truthsinger goes up to the singer and breaks it off', () => {
    const w = new World(3), { foe } = singing(w);
    army(w, 1, ROLE_SINGER, 1, at(w, 40, -9));
    let freed = false;
    run(w, 80, () => (freed ||= !sat(foe) && foe.tribe === 1));
    expect(freed).toBe(true);
  });
  it('fireballs do', () => {
    const w = new World(3), { foe } = singing(w);
    army(w, 1, ROLE_EMBER, 2, at(w, 40, -14));
    let freed = false;
    run(w, 80, () => (freed ||= !sat(foe) && foe.tribe === 1));
    expect(freed).toBe(true);
  });
  it("an enemy Spiritcaller's bolt does", () => {
    const w = new World(3), { s, foe } = singing(w);
    let her = w.units.list.find((u) => u.type === CALLER && u.village === 1 && u.state === ALIVE);
    if (!her) {
      w.issue({ kind: 'spawnCaller', village: 1 });
      w.step();
      her = w.units.list.find((u) => u.type === CALLER && u.village === 1 && u.state === ALIVE)!;
    }
    w.issue({ kind: 'warp', ids: [her.id], target: at(w, 40, -12) });
    w.issue({ kind: 'fillSpells', village: 1 });
    w.step();
    w.issue({ kind: 'cast', id: her.id, spell: SPELL_BOLT, target: [s.p[0], s.p[1], s.p[2]], unit: s.id });
    let freed = false;
    run(w, 90, () => (freed ||= !sat(foe) && foe.tribe === 1));
    expect(freed).toBe(true);
  });
});

describe('Step 279: whoever listens is left alone by the singer\'s own side', () => {
  for (const [name, role] of [['Shieldbearers', ROLE_SHIELD], ['Emberthrowers', ROLE_EMBER], ['Shades', ROLE_SHADE], ['Kin', ROLE_KIN]] as const)
    it(`${name} idle, on an attack-move, or sent at them before they sat down`, () => {
      for (const how of ['idle', 'amove', 'sent']) {
        const w = new World(3);
        const foes = army(w, 1, ROLE_SHIELD, 3, at(w, 40, 5));
        w.issue({ kind: 'holdGround', ids: foes.map((u) => u.id), on: true });
        const first = how === 'sent' ? null : army(w, 0, ROLE_SINGER, 1, at(w, 40, 0));
        const mates = army(w, 0, role, 3, at(w, 40, how === 'sent' ? -16 : -4));
        if (how === 'amove') w.issue({ kind: 'attackMove', ids: mates.map((u) => u.id), target: at(w, 40, 5) });
        if (how === 'sent') w.issue({ kind: 'attack', ids: mates.map((u) => u.id), unit: foes[0].id });
        if (!first) army(w, 0, ROLE_SINGER, 1, at(w, 40, 0));
        const hp = new Map<number, number>();
        let hurt = 0, sitting = 0;
        run(w, 260, () => {
          for (const f of foes) {
            if (!sat(f)) hp.delete(f.id);
            else {
              sitting++;
              if (f.hp < (hp.get(f.id) ?? 0)) hurt++;
              hp.set(f.id, f.hp);
            }
          }
        });
        expect(hurt, how).toBe(0);
        expect(sitting, how).toBeGreaterThan(20);
        if (how !== 'sent') expect(foes.filter((f) => f.tribe === 0 && f.state === ALIVE).length, how).toBeGreaterThanOrEqual(2);
      }
    });

  it('unless the player sends them at one who already listens', () => {
    const w = new World(3);
    const foe = army(w, 1, ROLE_SHIELD, 1, at(w, 40, 5))[0];
    army(w, 0, ROLE_SINGER, 1, at(w, 40, 0));
    for (let k = 0; k < 60 && !sat(foe); k++) w.step();
    const mate = army(w, 0, ROLE_SHIELD, 1, at(w, 43, 5))[0];
    w.issue({ kind: 'attack', ids: [mate.id], unit: foe.id });
    run(w, 60);
    expect(foe.hp).toBeLessThan(COMBAT.hp[ROLE_SHIELD]);
  });
});

describe('Step 284: a broken song counts', () => {
  it('takes one listener after another, and those let go are deaf to it for a while', () => {
    const w = new World(3);
    const foes = army(w, 1, ROLE_SHIELD, 4, at(w, 40, 5));
    w.issue({ kind: 'holdGround', ids: foes.map((u) => u.id), on: true });
    const s = army(w, 0, ROLE_SINGER, 1, at(w, 40, 0))[0];
    const when: number[] = [];
    let was = 0;
    for (let k = 0; k < 80 && was < 4; k++) {
      w.step();
      const n = foes.filter(sat).length;
      if (n > was) when.push(w.tick);
      expect(n - was).toBeLessThanOrEqual(1);
      was = n;
    }
    expect(when.length).toBe(4);
    expect(when[1] - when[0]).toBeGreaterThanOrEqual(COMBAT.listenGap);
    // Broken off (it is told to stop), and singing again at once: nobody sits down for wakeTicks.
    w.issue({ kind: 'stop', ids: [s.id] });
    run(w, 3);
    const t0 = w.tick;
    expect(foes.some(sat)).toBe(false);
    let again = 0;
    run(w, COMBAT.wakeTicks + 60, () => {
      if (!again && foes.some(sat)) again = w.tick - t0;
    });
    if (again) expect(again).toBeGreaterThanOrEqual(COMBAT.wakeTicks - 5);
  });

  it('Emberthrowers beat as many Truthsingers, and throw at one that sings first', () => {
    let wins = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = new World(seed);
      const e = army(w, 0, ROLE_EMBER, 8, at(w, 40, -11)), s = army(w, 1, ROLE_SINGER, 8, at(w, 40, 11));
      const side = (v: number): Unit[] => [...e, ...s].filter((u) => u.hp > 0 && u.tribe === v);
      for (let k = 0; k < 1500 && side(0).length && side(1).length; k++) {
        if (k % 50 === 0)
          for (const v of [0, 1]) w.issue({ kind: 'attackMove', ids: side(v).filter((u) => !u.foeU && !u.listen && !u.chant).map((u) => u.id), target: [...side(1 - v)[0].p] as V });
        w.step();
      }
      if (!side(1).length) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(3);
  }, 60000);
});
