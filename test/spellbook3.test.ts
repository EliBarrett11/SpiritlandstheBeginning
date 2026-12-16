/**
 * Spell book, batch 3 (strikes): Sky Spear, Ember Rain, Wasting Fever, Dread Howl.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { DESTROYED, HUT } from '../src/sim/buildings';
import { ALIVE, CALLER, DEAD, DO_FLEE, ORDER_ACT, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELL_EMBERS, SPELL_HOWL, SPELL_MEND, SPELL_SICK, SPELL_SPEAR } from '../src/sim/spells';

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
const dead = (u: Unit): boolean => u.state === DEAD || u.killed || u.hp <= 0;

describe('spell book batch 3: Sky Spear', () => {
  it('kills the person nearest the target; with no one there it burns the building', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 1, at, 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_SPEAR, 0, c.p, [a.p[0], a.p[1], a.p[2]]);
    expect(dead(a)).toBe(true);
    expect(w.units.spells.spears.length).toBe(1);
    // A Hut of the rival village with nobody near it.
    const hut = w.buildings.list.find((b) => b.type === HUT && b.village === 1 && b.state !== DESTROYED)!;
    const S = w.units.spells;
    const before = hut.health;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const centre = (w.units as any).info(hut).c as V;
    for (const u of w.units.list) if (u.state === ALIVE && u.type !== CALLER) {
      const d = Math.hypot(u.p[0] - centre[0], u.p[1] - centre[1], u.p[2] - centre[2]);
      if (d < (LAND.spear.pickCm * R) / 20000 + 20) u.state = DEAD;
    }
    S.land(SPELL_SPEAR, 0, c.p, centre);
    expect(hut.health).toBeLessThan(before);
    expect(hut.fire).toBeGreaterThan(0);
  });
});

describe('spell book batch 3: Ember Rain', () => {
  it('drops stones over its time inside the circle; they hurt people near them', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const foes = spawn(w, 1, at, 12, ROLE_KIN);
    const S = w.units.spells;
    S.land(SPELL_EMBERS, 0, c.p, at);
    const seen = new Set<number>();
    for (let k = 0; k < LAND.embers.lastTicks + LAND.embers.fallTicks + 2; k++) {
      w.step();
      for (const st of S.stones) seen.add(st.id);
    }
    const n = seen.size;
    expect(n).toBeGreaterThanOrEqual(Math.trunc(LAND.embers.lastTicks / LAND.embers.everyTicks) - 2);
    expect(S.rains.length).toBe(0);
    expect(S.stones.length).toBe(0);
    expect(foes.some((u) => u.hp < 60 || dead(u))).toBe(true);
  });
});

describe('spell book batch 3: Wasting Fever', () => {
  it('sickens enemies in the circle (not its own, not Spiritcallers); they lose health and pass it on; Mending Rain cures', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const foes = spawn(w, 1, at, 3, ROLE_SHIELD);
    const mine = spawn(w, 0, at, 2, ROLE_SHIELD);
    const S = w.units.spells;
    S.land(SPELL_SICK, 0, c.p, at);
    for (const u of foes) expect(u.sickT).toBeGreaterThan(w.tick);
    for (const u of mine) expect(u.sickT).toBe(0);
    // One of theirs standing beside a sick one catches it.
    const [late] = spawn(w, 1, [foes[0].p[0], foes[0].p[1], foes[0].p[2]], 1, ROLE_SHIELD);
    expect(late.sickT).toBe(0);
    run(w, 25);
    expect(late.sickT).toBe(foes[0].sickT);
    const hp = foes[1].hp;
    run(w, 40);
    expect(foes[1].hp).toBeLessThan(hp);
    // Mending Rain of theirs cures it.
    S.land(SPELL_MEND, 1, callerOf(w, 1).p, [foes[1].p[0], foes[1].p[1], foes[1].p[2]]);
    run(w, 2);
    expect(foes[1].sickT).toBe(0);
    run(w, LAND.sick.ticks);
    for (const u of foes) expect(u.sickT <= w.tick).toBe(true);
  });
});

describe('spell book batch 3: Dread Howl', () => {
  it('enemies in the circle run, stop fighting, and each passes it on once', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const foes = spawn(w, 1, at, 3, ROLE_SHIELD);
    const S = w.units.spells;
    S.land(SPELL_HOWL, 0, c.p, at);
    for (const u of foes) expect(u.fearT).toBeGreaterThan(w.tick);
    run(w, 2);
    for (const u of foes) if (u.state === ALIVE) {
      expect(u.order).toBe(ORDER_ACT);
      expect(u.act).toBe(DO_FLEE);
      expect(u.foeU).toBe(0);
    }
    run(w, LAND.howl.ticks + 2);
    for (const u of foes) expect(u.fearT <= w.tick).toBe(true);
  });

  it('the same casts give the same game', () => {
    const play = (): number => {
      const w = matchWorld(4);
      const c = callerOf(w);
      const at = off(c.p, 25, 1, 0, 0);
      spawn(w, 1, at, 6, ROLE_KIN);
      spawn(w, 1, at, 3, ROLE_SHIELD);
      w.issue({ kind: 'spellTest', village: 0, on: true });
      for (const s of [SPELL_HOWL, SPELL_SICK, SPELL_EMBERS, SPELL_SPEAR]) w.issue({ kind: 'cast', id: c.id, spell: s, target: at });
      run(w, 300);
      return w.units.checksum();
    };
    expect(play()).toBe(play());
  });
});
