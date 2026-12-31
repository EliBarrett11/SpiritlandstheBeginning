/**
 * Step 11a: fights. Health, melee, the Emberthrower's twin fireballs, the shove, chanting and conversion, the
 * Shade's fires, healing, building damage and repair. All in the 10 Hz integer rules, so every battle replays to
 * the same checksum.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, DEAD, DROWNED, onSphere, UNIT_RULES, unitsFromCm, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { COMBAT } from '../src/sim/economy';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { PROGRESS_FULL, type Building } from '../src/sim/buildings';

/** A ground point `eastM` / `northM` metres from village `v`'s centre (test set-up only, floats allowed here). */
function at(w: World, v: number, eastM: number, northM: number): [number, number, number] {
  const c = w.units.villagePos(v);
  const n = c.map((x) => x / SPHERE_UNITS);
  let e = [-n[1], n[0], 0];
  const l = Math.hypot(...e);
  e = e.map((x) => x / l);
  const nn = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = c.map((x, k) => x + ((e[k] * eastM + nn[k] * northM) * SPHERE_UNITS) / PLANET_RADIUS_M);
  const L = Math.hypot(...p);
  return p.map((x) => Math.round((x * SPHERE_UNITS) / L)) as [number, number, number];
}


type V = [number, number, number];
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
const lerp = (a: readonly number[], b: readonly number[], t: number): V => [0, 1, 2].map((k) => Math.trunc(a[k] + (b[k] - a[k]) * t)) as V;
/** A shore near a village: dry L, deep D, and the point on the line where the water is `depthCm` deep (as unitsWater.test.ts). */
function findShore(w: World): { L: V; D: V; edge: (depthCm: number) => V } {
  const u = w.units, g = u.graph;
  const g0 = (p: readonly number[]): number => u.groundCm(p, g.locate(p));
  for (let v = 0; v < w.terrain.villages.length; v++) {
    const c = u.villagePos(v);
    const land: V[] = [], sea: V[] = [];
    for (let pt = 0; pt < g.count; pt++) {
      const p: V = [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
      if (dist(p, c) > unitsFromCm(9000)) continue;
      const h = g0(p);
      if (h > 50) land.push(p);
      else if (h < -300) sea.push(p);
    }
    for (const D of sea)
      for (const L of land) {
        const d = dist(L, D);
        if (d < unitsFromCm(1200) || d > unitsFromCm(2500)) continue;
        let wet = false, deep = false, ok = true;
        for (let k = 0; k <= 40 && ok; k++) {
          const h = g0(onSphere(lerp(L, D, k / 40)));
          if (h < 0) wet = true;
          else if (wet) ok = false;
          if (h < -UNIT_RULES.deepCm) deep = true;
          else if (deep) ok = false;
        }
        if (!ok) continue;
        const edge = (depthCm: number): V => {
          let a = 0, b = 1;
          for (let i = 0; i < 30; i++) {
            const m = (a + b) / 2;
            if (g0(lerp(L, D, m)) > -depthCm) a = m;
            else b = m;
          }
          return onSphere(lerp(L, D, a));
        };
        return { L: onSphere(L), D: onSphere(D), edge };
      }
  }
  throw new Error('no shore found');
}
const put = (w: World, u: Unit, p: readonly number[]): void => {
  u.p[0] = p[0]; u.p[1] = p[1]; u.p[2] = p[2];
  u.point = w.units.graph.locate(u.p);
};

const live = (w: World, tribe: number, role?: number): Unit[] =>
  w.units.list.filter((u) => u.tribe === tribe && u.state !== DEAD && u.state !== DROWNED && (role === undefined || u.role === role));

/** Two armies 24 m apart near village 0, both attack-moving through each other. */
function battle(seed: number, a: [number, number], b: [number, number], ticks: number): { w: World; sums: number[] } {
  const w = new World(seed);
  w.issue({ kind: 'spawnArmy', village: 0, role: a[0], count: a[1], at: at(w, 0, 40, -12) });
  w.issue({ kind: 'spawnArmy', village: 1, role: b[0], count: b[1], at: at(w, 0, 40, 12) });
  w.step();
  const A = live(w, 0, a[0]).map((u) => u.id);
  const B = live(w, 1, b[0]).map((u) => u.id);
  w.issue({ kind: 'attackMove', ids: A, target: at(w, 0, 40, 20) });
  w.issue({ kind: 'attackMove', ids: B, target: at(w, 0, 40, -20) });
  const sums: number[] = [];
  for (let t = 0; t < ticks; t++) {
    w.step();
    if (t % 100 === 99) sums.push(w.checksum());
  }
  return { w, sums };
}

describe('fights (step 11a)', () => {
  it('Shieldbearers fight to a finish and the battle replays exactly', () => {
    const r1 = battle(3, [ROLE_SHIELD, 10], [ROLE_SHIELD, 10], 900);
    const r2 = battle(3, [ROLE_SHIELD, 10], [ROLE_SHIELD, 10], 900);
    expect(r2.sums).toEqual(r1.sums);
    const a = live(r1.w, 0, ROLE_SHIELD).length;
    const b = live(r1.w, 1, ROLE_SHIELD).length;
    expect(a === 0 || b === 0).toBe(true);
    expect(a + b).toBeGreaterThan(0);
  }, 120000);

  it('six Emberthrower-vs-Shieldbearer battles: both sides take losses, results replay', () => {
    let emberLoss = 0;
    let shieldLoss = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { w, sums } = battle(seed, [ROLE_EMBER, 8], [ROLE_SHIELD, 8], 600);
      emberLoss += 8 - live(w, 0, ROLE_EMBER).length;
      shieldLoss += 8 - live(w, 1, ROLE_SHIELD).length;
      if (seed === 1) expect(battle(1, [ROLE_EMBER, 8], [ROLE_SHIELD, 8], 600).sums).toEqual(sums);
    }
    expect(emberLoss).toBeGreaterThan(0);
    expect(shieldLoss).toBeGreaterThan(0);
  }, 240000);

  it('Truthsingers convert listening Kin; singers never convert each other', () => {
    const w = new World(3);
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SINGER, count: 3, at: at(w, 0, 40, 0) });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_KIN, count: 6, at: at(w, 0, 40, 6) });
    w.step();
    w.issue({ kind: 'chant', ids: live(w, 0, ROLE_SINGER).map((u) => u.id) });
    for (let t = 0; t < 300; t++) w.step();
    expect(w.units.conversions).toBeGreaterThanOrEqual(6);
    // (Steps 279 and 284: enemy singers break a song off, so they come once it is over.)
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SINGER, count: 2, at: at(w, 0, 40, 4) });
    w.step();
    const enemySingers = live(w, 1, ROLE_SINGER).map((u) => u.id);
    for (let t = 0; t < 200; t++) w.step();
    for (const id of enemySingers) expect(w.units.list.find((u) => u.id === id)!.tribe).toBe(1);
    expect(live(w, 0, ROLE_KIN).length).toBeGreaterThanOrEqual(6);
  }, 60000);

  it('a disguised Shade sets a Hut on fire, burns it down and (step 234) keeps the disguise', () => {
    const w = new World(3);
    w.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 8, wood: 10 });
    w.step();
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHADE, count: 1, at: at(w, 1, 30, 0) });
    w.step();
    const sh = w.units.list.find((u) => u.role === ROLE_SHADE)!;
    w.issue({ kind: 'disguise', id: sh.id, tribe: 1 });
    const hut = w.buildings.list.find((b) => b.type === 0 && b.village === 1)!;
    w.issue({ kind: 'setFire', id: sh.id, building: hut.id });
    let burning = false;
    for (let t = 0; t < 900; t++) {
      w.step();
      if (hut.fire > 0) burning = true;
    }
    expect(burning).toBe(true);
    expect(sh.disguisedAs).toBe(1);
  }, 60000);

  it('hurt units heal 1 per second after 10 s unhurt, never above full', () => {
    const w = new World(2);
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 1, at: at(w, 0, 30, 0) });
    w.step();
    const u = live(w, 0, ROLE_SHIELD)[0];
    const full = COMBAT.hp[ROLE_SHIELD];
    u.hp = full - 30;
    u.hurt = w.tick;
    for (let t = 0; t < 99; t++) w.step();
    expect(u.hp).toBe(full - 30);
    for (let t = 0; t < 200; t++) w.step();
    expect(u.hp).toBeGreaterThan(full - 30);
    for (let t = 0; t < 400; t++) w.step();
    expect(u.hp).toBe(full);
    expect(u.state).toBe(ALIVE);
  }, 60000);
  it('a Shieldbearer shove at the water edge throws the target into deep water, where it drowns', () => {
    const w = new World(1);
    const shore = findShore(w);
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 1, at: shore.L });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 1, at: shore.L });
    w.step();
    const a = live(w, 0, ROLE_SHIELD)[0], b = live(w, 1, ROLE_SHIELD)[0];
    // The target stands in shallow water just short of the deep line; the shover stands on the land side of it.
    const t = shore.edge(UNIT_RULES.deepCm - 40);
    put(w, b, t);
    put(w, a, onSphere(lerp(t, shore.L, 0.08)));
    w.issue({ kind: 'holdGround', ids: [b.id], on: true });
    w.issue({ kind: 'attack', ids: [a.id], unit: b.id });
    let shoved = false;
    for (let k = 0; k < 900 && b.state !== DROWNED && b.state !== DEAD; k++) {
      w.step();
      if (b.knock > 0) shoved = true;
    }
    expect(shoved).toBe(true);
    expect(b.state).toBe(DROWNED);
  }, 60000);

  it('a fireball into a mixed crowd hurts only the enemy (step 179; it hurt both sides before)', () => {
    const w = new World(2);
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_KIN, count: 3, at: at(w, 0, 40, 0) });
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_KIN, count: 3, at: at(w, 0, 40, 0) });
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_EMBER, count: 1, at: at(w, 0, 40, -14) });
    w.step();
    const foe = live(w, 1, ROLE_KIN), own = live(w, 0, ROLE_KIN);
    for (const u of [...foe, ...own]) w.issue({ kind: 'wander', ids: [u.id], on: false });
    w.issue({ kind: 'attack', ids: [live(w, 0, ROLE_EMBER)[0].id], unit: foe[0].id });
    for (let k = 0; k < 120; k++) w.step();
    const full = COMBAT.hp[ROLE_KIN];
    expect(foe.some((u) => u.hp < full)).toBe(true);
    expect(own.length).toBe(3);
    expect(own.every((u) => u.hp === full && u.state === ALIVE)).toBe(true);
  }, 60000);

  it('a burning Hut spreads its fire to a neighbour within 3 m', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 1, huts: 1, kin: 0, wood: 0 });
    w.step();
    const hut = w.buildings.list.find((b) => b.type === 0 && b.village === 1)!;
    // The nearest legal spot beside it (edge to edge under 3 m), built straight to finished.
    let near: Building | null = null;
    for (let d = 1; d < 12 && !near; d++)
      for (const [di, dj] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
        const r = w.buildings.place({ kind: 'place', face: hut.face, i: hut.i + di, j: hut.j + dj, facing: 0, progress: PROGRESS_FULL });
        if (typeof r !== 'string') { near = r; break; }
      }
    expect(near).not.toBeNull();
    w.issue({ kind: 'burn', id: hut.id });
    for (let k = 0; k < 400 && near!.fire === 0; k++) w.step();
    expect(near!.fire).toBeGreaterThan(0);
  }, 60000);

  it('Shieldbearers sent to attack Truthsingers stop to listen (step 152); Emberthrowers sent at them, out of the chant, kill them', () => {
    const w = new World(3);
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SINGER, count: 3, at: at(w, 0, 40, 0) });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 2, at: at(w, 0, 40, -25) });
    w.step();
    const S = live(w, 0, ROLE_SINGER).map((u) => u.id);
    const G = live(w, 1, ROLE_SHIELD);
    w.issue({ kind: 'chant', ids: S });
    w.issue({ kind: 'attack', ids: G.map((u) => u.id), unit: S[0] });
    for (let t = 0; t < 600; t++) w.step();
    for (const g of G) expect(g.tribe).toBe(0);
    expect(live(w, 0, ROLE_SINGER).length).toBe(3);
    // (Step 176: six maps, not one: now and then the Truthsinger steps out from under a volley and sings them over.)
    let won = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const w2 = new World(seed);
      w2.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SINGER, count: 2, at: at(w2, 0, 40, 0) });
      w2.issue({ kind: 'spawnArmy', village: 1, role: ROLE_EMBER, count: 6, at: at(w2, 0, 40, -25) });
      w2.step();
      const S2 = live(w2, 0, ROLE_SINGER).map((u) => u.id);
      w2.issue({ kind: 'attack', ids: live(w2, 1, ROLE_EMBER).map((u) => u.id), unit: S2[0] });
      for (let t = 0; t < 900; t++) w2.step();
      if (!live(w2, 0, ROLE_SINGER).some((u) => u.id === S2[0]) && live(w2, 1, ROLE_EMBER).length === 6) won++;
    }
    expect(won).toBeGreaterThanOrEqual(5);
  }, 60000);
});
