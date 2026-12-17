/**
 * Step 30: Spirit Ward. Up to 10 of her people nearest the target (never her) carry a ward for 30 s: half damage from
 * weapons and fireballs, no spell knockback or throw, deaf to an enemy chant; every hit on it is noted for the view.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, FLYING, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';
import { LAND, SPELL_WARD } from '../src/sim/spells';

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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const U = (w: World): any => w.units;
const now = (w: World): number => U(w).tickNo;

describe('step 30: Spirit Ward', () => {
  it('wards up to 10 of her people nearest the target for 30 s, never her and never the enemy', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const mine = spawn(w, 0, at, 14, ROLE_SHIELD);
    const foes = spawn(w, 1, off(at, 2, 0, 1, 0), 3, ROLE_SHIELD);
    w.units.spells.land(SPELL_WARD, 0, c.p, at);
    const warded = mine.filter((u) => u.wardT > now(w));
    expect(warded.length).toBe(LAND.ward.max);
    expect(foes.every((u) => u.wardT === 0)).toBe(true);
    // Casting it on herself does nothing to her.
    w.units.spells.land(SPELL_WARD, 0, c.p, c.p);
    expect(c.wardT).toBe(0);
    expect(LAND.ward.ticks).toBe(300);
    run(w, LAND.ward.ticks + 1);
    expect(mine.every((u) => u.wardT <= now(w))).toBe(true);
  });

  it('weapons and fireballs do half; spell damage is full; every hit is noted', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a, b] = spawn(w, 0, at, 2, ROLE_SHIELD);
    w.units.spells.land(SPELL_WARD, 0, c.p, at);
    expect(a.wardT && b.wardT).toBeGreaterThan(0);
    const ha = a.hp, hb = b.hp;
    U(w).hurtUnit(a, 40, null, off(a.p, 3, 0, 1, 0), true);
    U(w).hurtUnit(b, 40, null, b.p);
    expect(ha - a.hp).toBe(20);
    expect(hb - b.hp).toBe(40);
    expect(w.units.wardHits.length).toBe(2);
    expect(w.units.wardHits[0].spell).toBe(false);
  });

  it('a spell cannot knock or throw a warded one; a weapon still can', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const [a, b] = spawn(w, 0, at, 2, ROLE_SHIELD);
    const [x] = spawn(w, 0, off(at, 30, 0, 1, 0), 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_WARD, 0, c.p, at);
    U(w).knock(a, off(a.p, 2, 0, 1, 0), 600);
    expect(a.state).toBe(ALIVE);
    U(w).knock(b, off(b.p, 2, 0, 1, 0), 200, true);
    expect(b.state).toBe(FLYING);
    U(w).knock(x, off(x.p, 2, 0, 1, 0), 600);
    expect(x.state).toBe(FLYING);
  });

  it('a Spirit Bolt from the rival hurts but does not fling a warded Shieldbearer', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const r = callerOf(w, 1);
    const at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 0, at, 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_WARD, 0, c.p, at);
    const hp = a.hp;
    w.units.bolts.push({ id: 999, village: 1, caster: r.id, from: [r.p[0], r.p[1], r.p[2]], to: [a.p[0], a.p[1], a.p[2]], t0: now(w), arrive: now(w) });
    w.step();
    expect(a.hp).toBeLessThan(hp);
    expect(a.state).not.toBe(FLYING);
    expect(w.units.wardHits.some((h) => h.id === a.id && h.spell)).toBe(true);
  });

  it('an enemy chant cannot sway a warded one, and one already listening gets up', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 40, 1, 0, 0);
    const mine = spawn(w, 0, at, 3, ROLE_SHIELD);
    const singers = spawn(w, 1, off(at, 3, 0, 1, 0), 1, ROLE_SINGER);
    w.issue({ kind: 'chant', ids: singers.map((s) => s.id) });
    run(w, 6);
    expect(mine.some((u) => u.listen)).toBe(true);
    w.units.spells.land(SPELL_WARD, 0, c.p, at);
    run(w, 3);
    expect(mine.every((u) => !u.listen)).toBe(true);
    run(w, 200);
    expect(mine.every((u) => u.village === 0)).toBe(true);
  });
});
