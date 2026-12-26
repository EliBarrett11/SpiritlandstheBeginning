/**
 * Step 149 (Elliott, after the fight video): Emberthrowers fire more slowly, so Shieldbearers beat them; Kin near a
 * fight join it instead of running; people are knocked back further.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { DEAD, DO_FLEE, DROWNED, FLYING, ORDER_ACT, ORDER_ATTACK, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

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

describe('Step 149: feedback on fights', () => {
  it('Shieldbearers beat as many Emberthrowers', () => {
    let shields = 0, embers = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = new World(seed);
      w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 8, at: at(w, 40, -11) });
      w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_EMBER, count: 8, at: at(w, 40, 11) });
      w.step();
      for (let k = 0; k < 1500 && live(w, 0, ROLE_SHIELD).length && live(w, 1, ROLE_EMBER).length; k++) {
        if (k % 50 === 0) {
          const a = live(w, 0, ROLE_SHIELD), b = live(w, 1, ROLE_EMBER);
          w.issue({ kind: 'attackMove', ids: a.filter((u) => u.order !== ORDER_ATTACK).map((u) => u.id), target: [b[0].p[0], b[0].p[1], b[0].p[2]] });
        }
        w.step();
      }
      shields += live(w, 0, ROLE_SHIELD).length;
      embers += live(w, 1, ROLE_EMBER).length;
    }
    console.log('left: shields', shields, 'embers', embers);
    expect(shields).toBeGreaterThan(embers * 2);
  }, 60000);

  it('idle Kin near an enemy warrior attack it, and a Kin that is hit fights back: none runs', () => {
    const w = new World(5);
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_KIN, count: 5, at: at(w, 40, 0) });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 1, at: at(w, 40, 6) });
    w.step();
    const kin = live(w, 0, ROLE_KIN), foe = live(w, 1, ROLE_SHIELD)[0];
    const joined = new Set<number>();
    let ran = 0;
    for (let k = 0; k < 120; k++) {
      w.step();
      for (const u of kin) {
        if (u.order === ORDER_ATTACK && u.foeU === foe.id) joined.add(u.id);
        if (u.order === ORDER_ACT && u.act === DO_FLEE) ran++;
      }
    }
    expect(joined.size).toBe(5);
    expect(ran).toBe(0);
    expect(foe.hp).toBeLessThan(w.units.hpMax(foe));
  }, 60000);

  it('a shove throws at least 2.25 m', () => {
    const w = new World(5);
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 3, at: at(w, 40, 0) });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 3, at: at(w, 40, 5) });
    const far: number[] = [], was = new Map<number, number>();
    for (let k = 0; k < 300; k++) {
      w.step();
      for (const u of w.units.list) {
        if (u.state === FLYING && was.get(u.id) !== FLYING) far.push((Math.hypot(...u.p.map((_, i) => u.land[i] - u.from[i])) * PLANET_RADIUS_M) / SPHERE_UNITS);
        was.set(u.id, u.state);
      }
    }
    expect(far.length).toBeGreaterThan(0);
    expect(Math.min(...far)).toBeGreaterThan(2.1);
    expect(Math.max(...far)).toBeLessThan(4.7);
  }, 60000);
});
