/**
 * Step 61: Stinging Swarm, to Elliott's rules: no damage; it flies about for quite some time; every enemy it passes
 * through runs off a random way in a panic for a while, so large groups spread out in all directions; it never
 * touches her own tribe.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS, isqrt } from '../src/sim/cube';
import { CALLER, DO_FLEE, ORDER_ACT, ROLE_KIN, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { MAGIC } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';

type V = [number, number, number];
const R = SPHERE_UNITS;

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 6, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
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
function spawn(w: World, v: number, at: V, n: number, role: number): Unit[] {
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: v, target: at, count: n, role });
  w.step();
  return w.units.list.filter((u) => !before.has(u.id));
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const land = (w: World, c: Unit, at: V): void => { c.castAt[0] = at[0]; c.castAt[1] = at[1]; c.castAt[2] = at[2]; c.spell = 7; (w.units as any).magic(c); };
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

describe('step 61: Stinging Swarm', () => {
  it('scatters a crowd every which way, no damage', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    const foes = spawn(w, 1, at, 10, ROLE_KIN);
    land(w, c, at);
    const fled = new Set<number>();
    for (let k = 0; k < 40; k++) {
      w.step();
      for (const u of foes) if (u.order === ORDER_ACT && u.act === DO_FLEE) fled.add(u.id);
    }
    expect(fled.size).toBeGreaterThanOrEqual(8);
    for (const u of foes) expect(u.hp).toBe(COMBAT.hp[ROLE_KIN]);
    // (Her own in it: test/spells15c.test.ts.)
    // All directions: the crowd's middle stays near the spot while they spread out far from it.
    const mid = [0, 0, 0];
    for (const u of foes) for (let i = 0; i < 3; i++) mid[i] += u.p[i] / foes.length;
    const spread = foes.reduce((n, u) => n + dist(u.p, at), 0) / foes.length;
    expect(spread).toBeGreaterThan(unitsFromCm(600));
    expect(dist(mid, at)).toBeLessThan(spread * 0.6);
  });

  it('flies after the crowds for 25 s, never more than 25 m from where it landed', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    // Enemies 12 m off: it goes to them. Then a crowd 40 m off: it follows only to its reach.
    const spot = off(at, 12, 0, 1, 0);
    spawn(w, 1, spot, 4, ROLE_SHIELD);
    land(w, c, at);
    const s = w.units.swarms[0];
    let best = dist(s.at, spot);
    for (let k = 0; k < 80; k++) { w.step(); best = Math.min(best, dist(s.at, spot)); }
    expect(best).toBeLessThan(dist(at, spot) / 3);
    spawn(w, 1, off(at, 40, 0, 1, 0), 6, ROLE_KIN);
    for (let k = 0; k < 120; k++) {
      w.step();
      expect(dist(s.at, s.o)).toBeLessThanOrEqual(unitsFromCm(MAGIC.swarm.roamCm) + 2);
    }
    expect(w.units.swarms.includes(s)).toBe(true);
    for (let k = 0; k < 60; k++) w.step();
    expect(w.units.swarms.includes(s)).toBe(false);
  });
});
