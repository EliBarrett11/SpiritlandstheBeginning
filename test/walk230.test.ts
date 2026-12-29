/** Step 230: nobody ordered on a long walk drowns: the way is found however long, and with none people stop at the shore. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { HUT } from '../src/sim/buildings';
import { ALIVE, ORDER_MOVE, unitsFromCm, type Unit } from '../src/sim/units';

type V = [number, number, number];
const M = unitsFromCm(100);
/** A group of 16 at village 0, and the length of the walk (cm, -1: none) from there to every grid point. */
function start(seed: number): { w: World; us: Unit[]; walk: Int32Array; at: (k: number) => V; left: (k: number) => number[]; go: (k: number, ticks: number) => void } {
  const w = new World(seed), U = w.units, g = U.graph;
  w.issue({ kind: 'setupVillage', village: 0, huts: 2, kin: 4, wood: 5 });
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 0, night: 0 });
  for (let t = 0; t < 5; t++) w.step();
  const home = U.villagePos(0), walk = (U as any).paths.walkFrom(g.nearest(home, g.locate(home))) as Int32Array;
  w.issue({ kind: 'spawnAt', village: 0, target: [home[0], home[1], home[2]], count: 16, role: 1 });
  w.step();
  const us = U.list.slice(-16), at = (k: number): V => [g.pos[k * 3], g.pos[k * 3 + 1], g.pos[k * 3 + 2]];
  return {
    w, us, walk, at,
    left: (k) => us.map((u) => Math.sqrt(g.d2(k, u.p)) / M),
    go: (k, ticks) => {
      w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: at(k) });
      for (let t = 0; t < ticks && (t < 5 || us.some((u) => u.state === ALIVE && u.order === ORDER_MOVE)); t++) w.step();
    },
  };
}
const pick = (s: ReturnType<typeof start>, ok: (k: number, straight: number) => boolean): number => {
  const U = s.w.units, g = U.graph, home = U.villagePos(0);
  for (let k = 0; k < g.count; k += 7) if (!(U as any).paths.blocked[k] && (U as any).wetAt(k) > 100 && ok(k, Math.sqrt(g.d2(k, home)) / M)) return k;
  throw new Error('no such place');
};

describe('step 230: long walks', () => {
  it('finds a way of more than 650 m round water and cliffs, and everyone gets there', () => {
    const s = start(3), goal = pick(s, (k, d) => s.walk[k] > 65000 && s.walk[k] < 70000 && s.walk[k] > 150 * d);
    s.go(goal, 3000);
    expect(s.us.every((u) => u.state === ALIVE)).toBe(true);
    expect(s.left(goal).filter((d) => d < 15).length).toBeGreaterThanOrEqual(15);
  }, 120_000);

  it('stops short of the water where there is no way on foot', () => {
    for (const seed of [2, 3, 5]) {
      const s = start(seed), goal = pick(s, (k, d) => s.walk[k] < 0 && d > 150);
      s.go(goal, 1500);
      expect(s.us.every((u) => u.state === ALIVE), `map ${seed}`).toBe(true);
      expect(s.us.some((u) => u.order === ORDER_MOVE), `map ${seed}`).toBe(false);
    }
  }, 120_000);

  it('goes round to a building it is sent onto, instead of straight at it', () => {
    const s = start(1), U = s.w.units, hut = s.w.buildings.list.find((b) => b.type === HUT)!, c = U.info(hut).c;
    const from = pick(s, (k, d) => s.walk[k] > 0 && s.walk[k] < 40000 && d > 40 && s.walk[k] > 130 * d);
    s.w.issue({ kind: 'warp', ids: s.us.map((u) => u.id), target: s.at(from) });
    s.w.step();
    s.w.issue({ kind: 'moveUnits', ids: s.us.map((u) => u.id), target: [c[0], c[1], c[2]] });
    for (let t = 0; t < 12; t++) s.w.step();
    expect(s.us.filter((u) => (u.path?.length ?? 0) > 8).length).toBeGreaterThanOrEqual(14);
  }, 120_000);
});
