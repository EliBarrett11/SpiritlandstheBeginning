/**
 * Spell book, batch 2 (blessings): War Fever, Spirit Ward, Mist Veil, Swift Wind, Mending Rain, Spirit Haven, Hush.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, KIN, ROLE_EMBER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { COMBAT } from '../src/sim/economy';
import { LAND, SPELLS, SPELL_FEVER, SPELL_HAVEN, SPELL_HUSH, SPELL_LEVEL, SPELL_MEND, SPELL_STAR, SPELL_SWIFT, SPELL_VEIL, SPELL_WARD } from '../src/sim/spells';

type V = [number, number, number];
const R = SPHERE_UNITS;

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.issue({ kind: 'spawnCaller', village: 1 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World, v = 0): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v)!;
function off(c: readonly number[], m: number, ax: number, ay: number, az: number): V {
  const l = Math.hypot(c[0], c[1], c[2]);
  const n = [c[0] / l, c[1] / l, c[2] / l];
  const dot = ax * n[0] + ay * n[1] + az * n[2];
  const t = [ax - dot * n[0], ay - dot * n[1], az - dot * n[2]];
  const tl = Math.hypot(t[0], t[1], t[2]);
  const q = [n[0] + (t[0] / tl) * (m / 200), n[1] + (t[1] / tl) * (m / 200), n[2] + (t[2] / tl) * (m / 200)];
  const ql = Math.hypot(q[0], q[1], q[2]);
  return [Math.round((q[0] / ql) * R), Math.round((q[1] / ql) * R), Math.round((q[2] / ql) * R)];
}
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
/** Spawns n people of a role for a village at a spot and returns them. */
function spawn(w: World, v: number, at: V, n: number, role: number): Unit[] {
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: v, target: at, count: n, role });
  w.step();
  return w.units.list.filter((u) => !before.has(u.id));
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const U = (w: World): any => w.units;

describe('spell book batch 2: the table', () => {
  it('all seven blessings are ready, with a page and a mark', () => {
    for (const s of [SPELL_FEVER, SPELL_WARD, SPELL_VEIL, SPELL_SWIFT, SPELL_MEND, SPELL_HAVEN, SPELL_HUSH]) {
      expect(SPELLS[s].ready).toBe(true);
      expect(SPELLS[s].mark.length).toBeGreaterThan(0);
    }
  });
});

describe('spell book batch 2: blessings on people', () => {
  it('War Fever, Swift Wind and Mist Veil land on your own people in the circle only, and wear off', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const mine = spawn(w, 0, at, 4, ROLE_SHIELD);
    const theirs = spawn(w, 1, at, 3, ROLE_SHIELD);
    const far = spawn(w, 0, off(c.p, 70, 1, 0, 0), 2, ROLE_SHIELD);
    const S = w.units.spells;
    S.land(SPELL_FEVER, 0, c.p, at);
    S.land(SPELL_SWIFT, 0, c.p, at);
    S.land(SPELL_VEIL, 0, c.p, at);
    const T = w.tick;
    for (const u of mine) {
      expect(u.feverT).toBeGreaterThan(T);
      expect(u.swiftT).toBeGreaterThan(T);
    }
    for (const u of [...theirs, ...far]) expect(u.feverT + u.swiftT + u.veilT).toBe(0);
    // Swift Wind: 60% faster.
    const u = mine[0];
    const fast = U(w).topSpeed(u);
    const keep = u.swiftT;
    u.swiftT = 0;
    expect(fast).toBe(Math.trunc((U(w).topSpeed(u) * LAND.swift.speedPct) / 100));
    u.swiftT = keep;
    const running = u.running;
    run(w, LAND.fever.ticks + 2);
    expect(w.units.spells.zones.length).toBe(0);
    // Compared at the same gait (the fight next to them may have them running or walking by now).
    u.running = running;
    expect(U(w).topSpeed(u)).toBeLessThan(fast);
  });

  it('War Fever: blows hit 50% harder and come sooner', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 0, at, 1, ROLE_SHIELD);
    const [b] = spawn(w, 1, off(at, 1.2, 0, 1, 0), 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_FEVER, 0, c.p, at);
    U(w).attackNow(a, b, undefined, b.p);
    const blow = U(w).blows.find((x: { from: number }) => x.from === a.id);
    expect([Math.trunc((COMBAT.meleeDmg[ROLE_SHIELD] * 150) / 100), Math.trunc((COMBAT.shoveDmg[1] * 150) / 100)]).toContain(blow.dmg);
    expect(a.nextSwing - w.tick).toBeLessThanOrEqual(Math.trunc(((COMBAT.meleeTicks[ROLE_SHIELD] + 3) * LAND.fever.ratePct) / 100));
  });

  it('Mist Veil: enemies do not see them (not her); attacking ends it', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 4, 1, 0, 0);
    const mine = spawn(w, 0, at, 3, ROLE_SHIELD);
    const [foe] = spawn(w, 1, off(at, 30, 0, 1, 0), 1, ROLE_EMBER);
    w.units.spells.land(SPELL_VEIL, 0, c.p, c.p);
    expect(c.veilT).toBe(0);
    for (const u of mine) {
      expect(u.veilT).toBeGreaterThan(w.tick);
      expect(w.units.hostile(foe, u)).toBe(false);
      expect(w.units.hostile(u, foe)).toBe(true);
    }
    U(w).attackNow(mine[0], foe, undefined, foe.p);
    expect(mine[0].veilT).toBe(0);
    expect(w.units.hostile(foe, mine[0])).toBe(true);
  });
});

describe('spell book batch 2: zones', () => {
  it('Mending Rain heals your people in it to full over its time; not the enemy', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 0, at, 1, ROLE_SHIELD);
    w.issue({ kind: 'stop', ids: [a.id] });
    a.hp = 10;
    a.hurt = w.tick;
    w.units.spells.land(SPELL_MEND, 0, c.p, at);
    expect(w.units.spells.inZone(SPELL_MEND, 1, a.p)).toBe(false);
    run(w, LAND.mend.ticks - 10);
    expect(a.hp).toBe(COMBAT.hp[ROLE_SHIELD]);
  });

  it('Spirit Haven halves damage to your people and buildings in it', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 0, at, 1, ROLE_SHIELD);
    const [b] = spawn(w, 1, off(at, 2, 0, 1, 0), 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_HAVEN, 0, c.p, at);
    const ha = a.hp, hb = b.hp;
    U(w).hurtUnit(a, 20, null, a.p);
    U(w).hurtUnit(b, 20, null, b.p);
    expect(ha - a.hp).toBe(10);
    expect(hb - b.hp).toBe(20);
  });

  it('Spirit Ward: an enemy spell cast at it from outside breaks; from inside, or your own, it lands', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const S = w.units.spells;
    S.land(SPELL_WARD, 0, c.p, at);
    const outside = off(at, 25, 0, 1, 0);
    expect(S.warded(1, outside, at)).toBe(true);
    expect(S.warded(0, outside, at)).toBe(false);
    expect(S.warded(1, at, at)).toBe(false);
    S.land(SPELL_STAR, 1, outside, at);
    expect(S.stars.length).toBe(0);
    expect(S.breaks.length).toBe(1);
    S.land(SPELL_STAR, 1, outside, off(at, 15, 0, 1, 0));
    expect(S.stars.length).toBe(1);
    run(w, LAND.ward.ticks + 1);
    expect(S.warded(1, outside, at)).toBe(false);
  });

  it('Spirit Ward: enemy fireballs thrown from outside break on it', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 0, at, 1, ROLE_SHIELD);
    const [e] = spawn(w, 1, off(at, 12, 0, 1, 0), 1, ROLE_EMBER);
    w.units.spells.land(SPELL_WARD, 0, c.p, at);
    const hp = a.hp;
    U(w).throwFire(e, a, a.p);
    run(w, 20);
    expect(a.hp).toBe(hp);
    expect(w.units.spells.breaks.length).toBeGreaterThan(0);
  });

  it('Hush: an enemy Spiritcaller standing in it cannot start a cast (no charge spent)', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const r = callerOf(w, 1);
    const S = w.units.spells;
    S.tribes[1].charges[SPELL_LEVEL] = 2;
    S.land(SPELL_HUSH, 0, c.p, r.p);
    w.issue({ kind: 'cast', id: r.id, spell: SPELL_LEVEL, target: off(r.p, 5, 1, 0, 0) });
    run(w, 3);
    expect(S.tribes[1].charges[SPELL_LEVEL]).toBe(2);
    expect(r.castTick).toBe(-1);
    // Her own Spiritcaller is not hushed by her own Hush.
    expect(S.hushed(0, r.p)).toBe(false);
    run(w, LAND.hush.ticks);
    w.issue({ kind: 'cast', id: r.id, spell: SPELL_LEVEL, target: off(r.p, 5, 1, 0, 0) });
    run(w, 3);
    expect(S.tribes[1].charges[SPELL_LEVEL]).toBe(1);
  });
});

describe('spell book batch 2: replay', () => {
  it('the same casts give the same game', () => {
    const play = (): number => {
      const w = matchWorld(3);
      const c = callerOf(w);
      const at = off(c.p, 20, 1, 0, 0);
      spawn(w, 0, at, 4, ROLE_SHIELD);
      spawn(w, 1, off(at, 6, 0, 1, 0), 4, ROLE_EMBER);
      w.issue({ kind: 'spellTest', village: 0, on: true });
      for (const s of [SPELL_FEVER, SPELL_WARD, SPELL_HAVEN, SPELL_MEND, SPELL_SWIFT]) w.issue({ kind: 'cast', id: c.id, spell: s, target: at });
      run(w, 200);
      return w.units.checksum();
    };
    expect(play()).toBe(play());
  });
});
void KIN; void ALIVE;
