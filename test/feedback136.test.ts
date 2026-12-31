/**
 * Step 136 (play-test feedback, 2026-12-25): Spirit Bolt flings people high; Ember Rain sends the survivors running on
 * fire and they don't walk back in; Fire Mountain is hard to get away from; fireballs do far less to buildings and
 * knock people further.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { HUT } from '../src/sim/buildings';
import { CALLER, DEAD, DO_FLEE, DROWNED, FLYING, ORDER_ACT, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELL_BOLT, SPELL_EMBERS, SPELL_MOUNTAIN } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';

type V = [number, number, number];
const onS = (q: readonly number[]): V => {
  const l = Math.hypot(q[0], q[1], q[2]);
  return q.map((x) => Math.round((x / l) * SPHERE_UNITS)) as V;
};
const metres = (a: readonly number[], b: readonly number[]): number => (isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) * 200) / SPHERE_UNITS;
const lives = (w: World, u: Unit): boolean => w.units.list.includes(u) && u.state !== DEAD && u.state !== DROWNED;

/** Village 0 with its Spiritcaller, and `count` standing enemies of a role on dry ground about `m` metres from her. */
function stage(role: number, count: number, m: number, seed = 1): { w: World; me: Unit; at: V; foes: Unit[] } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 4, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  for (let k = 0; k < 3; k++) w.step();
  const me = w.units.list.find((u) => u.type === CALLER)!;
  w.issue({ kind: 'spellTest', village: 0, on: true });
  const g = w.units.graph;
  const n = me.p.map((x) => x / SPHERE_UNITS), l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const spot = (a: number, d: number, x: number): V => onS(n.map((v, i) => v + (e[i] * (Math.cos(a) * d - Math.sin(a) * x) + f[i] * (Math.sin(a) * d + Math.cos(a) * x)) / 200));
  let at: V | null = null;
  for (let k = 0; k < 16 && !at; k++) {
    const a = (k * Math.PI) / 8;
    let dry = true;
    for (let d = m - 24; d <= m + 24; d += 6)
      for (let x = -24; x <= 24; x += 6) {
        const p = g.nearest(spot(a, d, x), g.locate(spot(a, d, x)));
        if (w.terrain.heights[g.face[p]][g.idx[p]] < 80) dry = false;
      }
    if (dry) at = spot(a, m, 0);
  }
  expect(at).not.toBeNull();
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: 1, target: at!, count, role });
  w.step();
  w.step();
  const foes = w.units.list.filter((u) => !before.has(u.id));
  w.issue({ kind: 'stop', ids: foes.map((u) => u.id) });
  w.step();
  return { w, me, at: at!, foes };
}

describe('Step 136: feedback on the spells and Emberthrowers', () => {
  it('Spirit Bolt flings a Shieldbearer about 7 m, through the air (about a second), and even the Kin it kills', () => {
    for (const [role, least] of [[ROLE_SHIELD, 5], [ROLE_KIN, 9]] as const) {
      const { w, me, foes } = stage(role, 1, 24);
      const u = foes[0];
      w.issue({ kind: 'cast', id: me.id, spell: SPELL_BOLT, target: [u.p[0], u.p[1], u.p[2]] });
      let far = 0, air = 0;
      for (let k = 0; k < 60; k++) {
        w.step();
        if (u.state === FLYING) { air++; far = metres(u.from, u.land); }
      }
      expect(far).toBeGreaterThan(least);
      expect(air).toBeGreaterThanOrEqual(9);
      expect(lives(w, u)).toBe(role === ROLE_SHIELD);
    }
  });

  it('Ember Rain: Shieldbearers run out of it on fire, badly burned, and stay out while it falls', () => {
    const { w, me, at, foes } = stage(ROLE_SHIELD, 8, 28);
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_EMBERS, target: at });
    const ran = new Set<number>(), out = new Set<number>();
    let back = 0;
    for (let k = 0; k < 10 + LAND.embers.lastTicks; k++) {
      w.step();
      for (const u of foes) {
        if (!lives(w, u)) continue;
        if (u.burnT > w.tick && u.order === ORDER_ACT && u.act === DO_FLEE) ran.add(u.id);
        const d = metres(u.p, at) * 100;
        if (d > LAND.embers.radiusCm + 100) out.add(u.id);
        else if (out.has(u.id) && d < LAND.embers.radiusCm - 100) back++;
      }
    }
    expect(ran.size).toBe(8);
    expect(out.size).toBeGreaterThan(3);
    expect(back).toBe(0);
    for (const u of foes) if (lives(w, u)) expect(u.hp).toBeLessThan(COMBAT.hp[ROLE_SHIELD] / 2);
  });

  it('Fire Mountain: ordered away the moment it is cast at them, most still die', () => {
    let alive = 0, all = 0;
    for (const seed of [1, 2]) {
      const { w, me, at, foes } = stage(ROLE_SHIELD, 12, 28, seed);
      w.issue({ kind: 'cast', id: me.id, spell: SPELL_MOUNTAIN, target: at });
      for (let k = 0; k < 280; k++) {
        w.step();
        if (k === 3) w.issue({ kind: 'moveUnits', ids: foes.map((u) => u.id), target: onS(at.map((x, i) => x + (x - me.p[i]) * 1.6)) });
      }
      all += foes.length;
      alive += foes.filter((u) => lives(w, u)).length;
    }
    expect(alive).toBeLessThan(all * 0.65);
  }, 60000);

  it('one Emberthrower needs well over 20 s for a Hut, which burns only once badly damaged', () => {
    const w = new World(5);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 0, wood: 5 });
    w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 0, wood: 5 });
    w.step();
    const hut = w.buildings.list.find((b) => b.village === 1 && b.type === HUT)!;
    const c = (w.units as unknown as { info(b: unknown): { c: number[] } }).info(hut).c;
    const before = new Set(w.units.list.map((u) => u.id));
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_EMBER, count: 1, at: [c[0], c[1], c[2]] });
    w.step();
    const em = w.units.list.find((u) => !before.has(u.id))!;
    w.issue({ kind: 'attack', ids: [em.id], building: hut.id });
    let firstHit = 0, lit = 0, gone = 0, hpLit = 0;
    for (let k = 1; k < 3000 && !gone; k++) {
      const h = hut.health;
      w.step();
      if (hut.health < h && !firstHit) firstHit = k;
      if (hut.fire > 0 && !lit) { lit = k; hpLit = hut.health; }
      if (hut.health <= 0) gone = k;
    }
    expect(firstHit).toBeGreaterThan(0);
    expect(gone - firstHit).toBeGreaterThan(200);
    // (Step 284: fireballs do 20 per cent to buildings, was 50: Shieldbearers are the ones for buildings.)
    expect(gone - firstHit).toBeLessThan(1600);
    expect(hpLit).toBeLessThanOrEqual(500);
    expect(lit).toBeGreaterThan(firstHit + 50);
    console.log('hut: hit', firstHit, 'lit', lit, 'gone', gone);
  }, 60000);

  it('fireballs knock a Kin 2.25 to 5 m (step 149)', () => {
    expect(COMBAT.knockCm[0]).toBeGreaterThanOrEqual(225);
    expect(COMBAT.knockCm[1]).toBeGreaterThan(COMBAT.twoRollsCm);
  });
});
