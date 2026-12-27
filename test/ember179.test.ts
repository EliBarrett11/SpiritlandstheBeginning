/** Steps 179 and 183 (Elliott): fireballs never hurt the thrower's own side, and Emberthrowers make Shieldbearers pay for a win. */
import { describe, expect, it } from 'vitest';
import { HEALTH_FULL, HUT } from '../src/sim/buildings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { ALIVE, DEAD, DROWNED, ORDER_ATTACK, ROLE_EMBER, ROLE_SHIELD, unitsFromCm, type Ball, type Unit } from '../src/sim/units';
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
const live = (w: World, tribe: number, role: number): Unit[] => w.units.list.filter((u) => u.tribe === tribe && u.role === role && u.state !== DEAD && u.state !== DROWNED);
const land = (w: World, tribe: number, to: V): void => {
  const ball: Ball = { id: 1, owner: 0, tribe, from: at(w, 0, 0), to, t0: 0, at: 0, side: 1, pct: 100, fromCm: 0, toCm: 0 };
  (w.units as unknown as { landBall(b: Ball): void }).landBall(ball);
};

describe('step 179: Emberthrowers', () => {
  it('a fireball leaves a Hut of its own tribe alone and damages an enemy one', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 1, huts: 1, kin: 0, wood: 0 });
    w.step();
    const hut = w.buildings.list.find((b) => b.type === HUT && b.village === 1)!;
    const c = [...(w.units as unknown as { info(b: unknown): { c: V } }).info(hut).c] as V;
    land(w, 1, c);
    expect(hut.health).toBe(HEALTH_FULL);
    land(w, 0, c);
    expect(hut.health).toBeLessThan(HEALTH_FULL);
  });

  it('12 Shieldbearers beat 12 Emberthrowers, but lose a few', () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    let left = 0, wins = 0;
    for (const seed of seeds) {
      const w = new World(seed);
      w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 12, at: at(w, 40, -11) });
      w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_EMBER, count: 12, at: at(w, 40, 11) });
      w.step();
      for (let k = 0; k < 1500 && live(w, 0, ROLE_SHIELD).length && live(w, 1, ROLE_EMBER).length; k++) {
        if (k % 50 === 0) {
          const a = live(w, 0, ROLE_SHIELD), b = live(w, 1, ROLE_EMBER);
          w.issue({ kind: 'attackMove', ids: a.filter((u) => u.order !== ORDER_ATTACK).map((u) => u.id), target: [b[0].p[0], b[0].p[1], b[0].p[2]] });
        }
        w.step();
      }
      const n = live(w, 0, ROLE_SHIELD).length;
      left += n;
      if (n && !live(w, 1, ROLE_EMBER).length) wins++;
    }
    const lost = 12 - left / seeds.length;
    console.log(`12 v 12: Shieldbearers won ${wins} of ${seeds.length}, lost ${lost.toFixed(1)} each time`);
    expect(wins).toBeGreaterThanOrEqual(seeds.length - 1);
    expect(lost).toBeGreaterThan(1.5);
    expect(lost).toBeLessThan(6);
  }, 60000);

  it('step 183: Shieldbearers and Emberthrowers together hold their own against as many Shieldbearers', () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    let mixed = 0;
    for (const seed of seeds) {
      const w = new World(seed);
      w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 6, at: at(w, 40, -11) });
      w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_EMBER, count: 6, at: at(w, 40, -15) });
      w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 12, at: at(w, 40, 11) });
      w.step();
      const side = (v: number): Unit[] => [...live(w, v, ROLE_SHIELD), ...live(w, v, ROLE_EMBER)];
      for (let k = 0; k < 1500 && side(0).length && side(1).length; k++) {
        if (k % 50 === 0)
          for (const v of [0, 1]) {
            const b = side(1 - v)[0];
            w.issue({ kind: 'attackMove', ids: side(v).filter((u) => u.order !== ORDER_ATTACK).map((u) => u.id), target: [b.p[0], b.p[1], b.p[2]] });
          }
        w.step();
      }
      if (side(0).length && !side(1).length) mixed++;
    }
    console.log(`6 + 6 v 12 Shieldbearers: the mixed army won ${mixed} of ${seeds.length}`);
    expect(mixed).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('step 183: with a Shieldbearer about, an Emberthrower gets behind it from an enemy at its side', () => {
    const w = new World(5);
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_EMBER, count: 1, at: at(w, 40, 0) });
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 1, at: at(w, 40, -3) });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 1, at: at(w, 40, 12) });
    w.step();
    const e = live(w, 0, ROLE_EMBER)[0], s = live(w, 0, ROLE_SHIELD)[0], foe = live(w, 1, ROLE_SHIELD)[0];
    w.issue({ kind: 'attackMove', ids: [foe.id], target: at(w, 40, -3) });
    const d = (a: Unit, b: Unit): number => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]);
    let behind = false;
    for (let k = 0; k < 150 && !behind; k++) {
      w.step();
      behind = d(foe, s) < d(foe, e) && d(foe, s) < unitsFromCm(400);
    }
    expect(behind).toBe(true);
    expect(e.state).toBe(ALIVE);
  });
});
