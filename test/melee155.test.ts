/**
 * Step 155 (Elliott, after the Shieldbearer film): fighters take on enemies nobody is fighting first. Before, everyone
 * took the nearest, so two armies chased one man each and ran through each other.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, ORDER_ATTACK, ROLE_SHIELD, type Unit } from '../src/sim/units';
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

describe('Step 155: fighters spread out', () => {
  it('two lines of Shieldbearers break into duels, and most of them are in the fight', () => {
    for (const seed of [1, 2, 3]) {
      const w = new World(seed);
      w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 10, at: at(w, 40, -9) });
      w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 10, at: at(w, 40, 9) });
      w.step();
      const side = [0, 1].map((t) => w.units.list.filter((u) => u.tribe === t && u.role === ROLE_SHIELD));
      expect(side.map((s) => s.length)).toEqual([10, 10]);
      w.issue({ kind: 'attackMove', ids: side[0].map((u) => u.id), target: at(w, 40, 15) });
      w.issue({ kind: 'attackMove', ids: side[1].map((u) => u.id), target: at(w, 40, -15) });
      const full = side[0][0].hp;
      let most = 0;
      for (let k = 0; k < 150; k++) {
        w.step();
        const on = new Map<number, number>();
        for (const s of side) for (const u of s) if (u.state === ALIVE && u.order === ORDER_ATTACK && u.foeU) on.set(u.foeU, (on.get(u.foeU) ?? 0) + 1);
        most = Math.max(most, ...on.values());
      }
      const hurt = (s: Unit[]): number => s.filter((u) => u.hp < full).length;
      console.log(`map ${seed}: most on one ${most}, hurt ${side.map(hurt)}`);
      // (Four choose one enemy at most; a man who is hit may turn on a fifth man's enemy for a moment. Was ten.)
      expect(most).toBeLessThanOrEqual(5);
      for (const s of side) expect(hurt(s)).toBeGreaterThanOrEqual(6);
    }
  }, 60000);
});
