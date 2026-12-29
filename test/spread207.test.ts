/**
 * Step 207 (Elliott: fighters should spread out, so that a battle is easier to read): those in a fight keep some room
 * from everyone but the enemy they fight, at most a few strike one enemy at once, and it replays to the same end.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, DEAD, DROWNED, ORDER_ATTACK, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { COMBAT } from '../src/sim/economy';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

type V = [number, number, number];
const M = PLANET_RADIUS_M / SPHERE_UNITS;
function at(w: World, eastM: number, northM: number): V {
  const n = w.units.villagePos(0).map((x) => x / SPHERE_UNITS);
  const l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = n.map((x, k) => x + (e[k] * eastM + f[k] * northM) / PLANET_RADIUS_M), L = Math.hypot(...p);
  return p.map((x) => Math.round((x * SPHERE_UNITS) / L)) as V;
}
const gap = (a: Unit, b: Unit): number => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) * M;

function battle(seed: number, a: [number, number], b: [number, number], ticks: number, each: (all: Unit[]) => void): number {
  const w = new World(seed);
  w.issue({ kind: 'spawnArmy', village: 0, role: a[0], count: a[1], at: at(w, 40, -12) });
  w.issue({ kind: 'spawnArmy', village: 1, role: b[0], count: b[1], at: at(w, 40, 12) });
  w.step();
  const ids = [0, 1].map((v) => new Set(w.units.list.filter((u) => u.tribe === v && (u.role === a[0] || u.role === b[0])).map((u) => u.id)));
  for (let t = 0; t < ticks; t++) {
    const live = w.units.list.filter((u) => (ids[0].has(u.id) || ids[1].has(u.id)) && u.state !== DEAD && u.state !== DROWNED);
    if (t % 10 === 0) for (const u of live) {
      const foe = live.filter((o) => o.tribe !== u.tribe).sort((p, q) => gap(u, p) - gap(u, q))[0];
      if (foe && u.state === ALIVE && u.order !== ORDER_ATTACK) w.issue({ kind: 'attack', ids: [u.id], unit: foe.id, building: 0 });
    }
    w.step();
    each(live.filter((u) => u.state === ALIVE));
  }
  return w.checksum();
}

describe('Step 207: fighters spread out', () => {
  for (const [name, a, b] of [['Shieldbearers', [ROLE_SHIELD, 12], [ROLE_SHIELD, 12]], ['Kin', [ROLE_KIN, 12], [ROLE_KIN, 12]]] as [string, [number, number], [number, number]][])
    it(`${name} fight more than a metre from everyone but their own enemy, and replay exactly`, () => {
      const near: number[] = [];
      const each = (all: Unit[]): void => {
        for (const u of all) {
          if (u.order !== ORDER_ATTACK || !u.acting) continue;
          near.push(Math.min(99, ...all.filter((o) => o !== u && o.id !== u.foeU && o.foeU !== u.id).map((o) => gap(u, o))));
        }
      };
      const sum = battle(3, a, b, 300, each);
      near.sort((p, q) => p - q);
      expect(near.length).toBeGreaterThan(500);
      expect(near[near.length >> 1]).toBeGreaterThan(1.1);
      expect(battle(3, a, b, 300, () => {})).toBe(sum);
    }, 60000);

  it('a crowd takes turns at one enemy, and still brings it down', () => {
    let most = 0, down = false;
    battle(5, [ROLE_SHIELD, 1], [ROLE_KIN, 14], 500, (all) => {
      const s = all.find((u) => u.role === ROLE_SHIELD);
      if (s) most = Math.max(most, all.filter((u) => u.foeU === s.id && u.acting && !u.walking).length);
      if (!s && !all.some((u) => u.role === ROLE_SHIELD)) down = true;
    });
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(COMBAT.strikersMax + 2);
    expect(down).toBe(true);
  }, 60000);
});
