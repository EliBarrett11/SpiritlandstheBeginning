/**
 * Spell book, batch 4 (mind): Call of Kin, Trance Song, Mirror Spirit, Soul Bind, Shadow Host.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, DROWNED, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, ROLE_WANDERER, type Unit } from '../src/sim/units';
import { LAND, SPELL_BIND, SPELL_CALL, SPELL_HOST, SPELL_LEVEL, SPELL_MIRROR, SPELL_TRANCE } from '../src/sim/spells';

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
function spawn(w: World, v: number, at: V, n: number, role: number): Unit[] {
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: v, target: at, count: n, role });
  w.step();
  return w.units.list.filter((u) => !before.has(u.id));
}
const newOnes = (w: World, f: () => void): Unit[] => {
  const before = new Set(w.units.list.map((u) => u.id));
  f();
  return w.units.list.filter((u) => !before.has(u.id));
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const U = (w: World): any => w.units;

describe('spell book batch 4: Call of Kin and Soul Bind', () => {
  it('Call of Kin: Wanderers in the circle become your Kin (after the orb flies and they kneel); others are untouched', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const wand = spawn(w, 1, at, 4, ROLE_WANDERER);
    const foes = spawn(w, 1, at, 2, ROLE_KIN);
    w.units.spells.land(SPELL_CALL, 0, c.p, at);
    // Step 28: an orb now: it flies (about 3 s for 40 m), the called kneel 2.5 s, then join.
    run(w, 60);
    for (const u of wand) {
      expect(u.village).toBe(0);
      expect(u.role).toBe(ROLE_KIN);
      expect(w.units.hostile(c, u)).toBe(false);
    }
    for (const u of foes) expect(u.village).toBe(1);
  });

  it('Soul Bind: the enemy nearest the target joins you for good, never a Spiritcaller', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 1, at, 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_BIND, 0, c.p, [a.p[0], a.p[1], a.p[2]]);
    expect(a.village).toBe(0);
    expect(a.tribe).toBe(0);
    const r = callerOf(w, 1);
    w.units.spells.land(SPELL_BIND, 0, c.p, [r.p[0], r.p[1], r.p[2]]);
    expect(r.village).toBe(1);
    run(w, 600);
    expect(a.village).toBe(0);
  });
});

describe('spell book batch 4: Trance Song', () => {
  it('enemies in the circle fight for you for its time, then go back', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const tr = spawn(w, 1, at, 3, ROLE_SHIELD);
    const [old] = spawn(w, 1, off(at, 10, 0, 1, 0), 1, ROLE_KIN);
    w.units.spells.land(SPELL_TRANCE, 0, c.p, at);
    for (const u of tr) {
      expect(u.tranceT).toBeGreaterThan(w.tick);
      expect(u.tribe).toBe(0);
      expect(u.village).toBe(1);
      expect(w.units.hostile(u, old)).toBe(true);
      expect(w.units.hostile(u, c)).toBe(false);
    }
    run(w, LAND.trance.swayTicks + 10);
    expect(tr.some((u) => u.foeU === old.id)).toBe(true);
    run(w, LAND.trance.ticks);
    for (const u of tr) if (u.state === ALIVE) {
      expect(u.tranceT).toBe(0);
      expect(u.tribe).toBe(1);
    }
  });
});

describe('spell book batch 4: phantoms', () => {
  it('Mirror Spirit: a phantom Spiritcaller that cannot cast, gone at one hit, and does not bring her back', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 15, 1, 0, 0);
    const [m] = newOnes(w, () => w.units.spells.land(SPELL_MIRROR, 0, c.p, at));
    expect(m.type).toBe(CALLER);
    expect(m.phantomT).toBeGreaterThan(w.tick);
    w.units.spells.tribes[0].charges[SPELL_LEVEL] = 2;
    w.issue({ kind: 'cast', id: m.id, spell: SPELL_LEVEL, target: m.p });
    run(w, 2);
    expect(m.spell).toBe(-1);
    U(w).hurtUnit(m, 5, null, m.p);
    expect(m.state).toBe(DROWNED);
    expect(U(w).callerBack.length).toBe(0);
    expect(w.units.pops.length).toBe(1);
    run(w, 3);
    expect(w.units.list.includes(m)).toBe(false);
    expect(callerOf(w).state).toBe(ALIVE);
  });

  it('Shadow Host: eight phantom warriors that do no harm and vanish when their time is up', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 30, 1, 0, 0);
    const host = newOnes(w, () => w.units.spells.land(SPELL_HOST, 0, c.p, at));
    expect(host.length).toBe(LAND.host.shield + LAND.host.ember);
    expect(host.filter((u) => u.role === ROLE_SHIELD).length).toBe(LAND.host.shield);
    expect(host.filter((u) => u.role === ROLE_EMBER).length).toBe(LAND.host.ember);
    const [foe] = spawn(w, 1, off(at, 3, 0, 1, 0), 1, ROLE_SHIELD);
    const hp = foe.hp;
    U(w).attackNow(host[0], foe, undefined, foe.p);
    U(w).throwFire(host[LAND.host.shield], foe, foe.p);
    run(w, 20);
    expect(foe.hp).toBeGreaterThanOrEqual(hp - 30); // only the enemy's own fight with the others, not the phantoms' blows
    const blows = U(w).blows.filter((b: { from: number }) => host.some((u) => u.id === b.from));
    for (const b of blows) expect(b.dmg).toBe(0);
    run(w, LAND.host.ticks + 5);
    for (const u of host) expect(w.units.list.includes(u)).toBe(false);
  });

  it('the same casts give the same game', () => {
    const play = (): number => {
      const w = matchWorld(5);
      const c = callerOf(w);
      const at = off(c.p, 25, 1, 0, 0);
      spawn(w, 1, at, 4, ROLE_SHIELD);
      spawn(w, 1, at, 4, ROLE_WANDERER);
      w.issue({ kind: 'spellTest', village: 0, on: true });
      for (const s of [SPELL_HOST, SPELL_TRANCE, SPELL_CALL, SPELL_MIRROR, SPELL_BIND]) w.issue({ kind: 'cast', id: c.id, spell: s, target: at });
      run(w, 400);
      return w.units.checksum();
    };
    expect(play()).toBe(play());
  });
});
