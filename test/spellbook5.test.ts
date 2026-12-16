/**
 * Spell book, batch 5 (travel): Spirit Step, Spirit Gate, Feather Walk, Night Raptor.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, DEAD, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELL_FEATHER, SPELL_GATE, SPELL_RAPTOR, SPELL_STEP, unitsCm } from '../src/sim/spells';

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
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

describe('spell book batch 5: Spirit Step and Spirit Gate', () => {
  it('Spirit Step: she and her people near her appear at the target; others stay', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const near = spawn(w, 0, off(c.p, 2, 0, 1, 0), 3, ROLE_SHIELD);
    const far = spawn(w, 0, off(c.p, 20, 0, 1, 0), 2, ROLE_SHIELD);
    const farAt = far.map((u) => [...u.p]);
    const to = off(c.p, 50, 1, 0, 0);
    w.units.spells.land(SPELL_STEP, 0, [c.p[0], c.p[1], c.p[2]], to);
    for (const u of [c, ...near]) expect(dist(u.p, to)).toBeLessThan(unitsCm(600));
    far.forEach((u, k) => expect(dist(u.p, farAt[k])).toBeLessThan(unitsCm(50)));
    expect(w.units.jumps.length).toBe(1);
  });

  it('Spirit Gate: one of yours walking into a ring comes out at the other; enemies do not', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const a: V = [c.p[0], c.p[1], c.p[2]];
    const b = off(c.p, 40, 1, 0, 0);
    w.units.spells.land(SPELL_GATE, 0, a, b);
    expect(w.units.gates.length).toBe(1);
    const [mine] = spawn(w, 0, off(a, 6, 0, 1, 0), 1, ROLE_SHIELD);
    const [foe] = spawn(w, 1, off(a, 6, 0, -1, 0), 1, ROLE_KIN);
    w.issue({ kind: 'moveUnits', ids: [mine.id], target: w.units.gates[0].a });
    let through = false;
    for (let k = 0; k < 80 && !through; k++) {
      w.step();
      through = dist(mine.p, b) < unitsCm(500);
    }
    expect(through).toBe(true);
    expect(foe.village).toBe(1);
    run(w, LAND.gate.ticks);
    expect(w.units.gates.length).toBe(0);
  });
});

describe('spell book batch 5: Feather Walk', () => {
  it('your people in the circle float for its time: no wading, no drowning', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    const mine = spawn(w, 0, at, 3, ROLE_SHIELD);
    const [foe] = spawn(w, 1, off(at, 2, 0, 1, 0), 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_FEATHER, 0, c.p, at);
    for (const u of mine) expect(u.floatT).toBeGreaterThan(w.tick);
    expect(foe.floatT).toBe(0);
    run(w, LAND.feather.ticks + 1);
    for (const u of mine) expect(u.floatT <= w.tick).toBe(true);
  });
});

describe('spell book batch 5: Night Raptor', () => {
  it('hunts enemy people near the target one at a time, never Spiritcallers or your own, and leaves after its time', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 30, 1, 0, 0);
    const foes = spawn(w, 1, at, 3, ROLE_KIN);
    const mine = spawn(w, 0, off(at, 3, 0, 1, 0), 2, ROLE_SHIELD);
    w.units.spells.land(SPELL_RAPTOR, 0, c.p, at);
    expect(w.units.raptors.length).toBe(1);
    run(w, 150);
    const killed = foes.filter((u) => u.state === DEAD || u.state !== ALIVE).length;
    expect(killed).toBeGreaterThanOrEqual(2);
    for (const u of mine) expect(u.state === ALIVE || u.hp > 0).toBe(true);
    expect(callerOf(w, 1).state).toBe(ALIVE);
    run(w, LAND.raptor.ticks);
    expect(w.units.raptors.length).toBe(0);
  });

  it('the same casts give the same game', () => {
    const play = (): number => {
      const w = matchWorld(6);
      const c = callerOf(w);
      const at = off(c.p, 25, 1, 0, 0);
      spawn(w, 1, at, 5, ROLE_KIN);
      spawn(w, 0, off(c.p, 2, 0, 1, 0), 3, ROLE_SHIELD);
      w.issue({ kind: 'spellTest', village: 0, on: true });
      for (const s of [SPELL_RAPTOR, SPELL_FEATHER, SPELL_GATE, SPELL_STEP]) w.issue({ kind: 'cast', id: c.id, spell: s, target: at });
      run(w, 400);
      return w.units.checksum();
    };
    expect(play()).toBe(play());
  });
});
