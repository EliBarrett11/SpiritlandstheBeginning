import { describe, expect, it } from 'vitest';
import { matchWorld } from './train10b.helpers';
import { BOAT, type Vessel } from '../src/sim/vessels';
import { DEAD, DROWNED, ROLE_SHIELD, type Unit } from '../src/sim/units';
import type { World } from '../src/sim/world';

/** Shore points beside floating water: a cliff's edge (over 2.5 m up), or low ground. */
function shores(w: World, high: boolean): number[] {
  const VS = w.units.vessels, g = w.units.graph, out: number[] = [];
  for (let p = 0; p < g.count; p++) {
    const h = w.terrain.heights[g.face[p]][g.idx[p]];
    if (h < 20 || h > 250 !== high) continue;
    for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (VS.floats(g.nList[k])) { out.push(p); break; }
  }
  return out;
}
/** A canoe with five Shieldbearers, `steps` points out over the water from p; or null. */
function fleet(w: World, p: number, steps: number): { v: Vessel; us: Unit[] } | null {
  const U = w.units, VS = U.vessels;
  let left = steps;
  const way = VS.search(VS.floatNear(p), (q) => VS.floats(q) && --left <= 0, (q) => VS.floats(q), 20000);
  if (!way) return null;
  w.issue({ kind: 'spawnVessel', village: 0, vkind: BOAT, at: VS.posOf(way.length ? way[way.length - 1] : VS.floatNear(p)) });
  w.step();
  const v = VS.list[VS.list.length - 1], had = new Set(U.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 5, at: U.villagePos(0) });
  w.step();
  const us = U.list.filter((u) => !had.has(u.id));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  us.forEach((u, k) => (U as any).seat(u, v, k));
  return { v, us };
}

describe('Step 238: landing from a canoe', () => {
  it.each([[5, true], [5, false], [3, true]] as const)('seed %i, cliffs %s: nobody drowns, and they climb out only where they can stand', (seed, high) => {
    const w = matchWorld(seed, 4, 0, 0), U = w.units, VS = U.vessels, set = shores(w, high), tries = 6;
    expect(set.length).toBeGreaterThan(20);
    let landed = 0;
    for (let n = 0; n < tries; n++) {
      const p = set[Math.floor(((n + 0.5) * set.length) / tries)], f = fleet(w, p, 300);
      if (!f) continue;
      w.issue({ kind: 'sail', village: 0, vessel: f.v.id, target: VS.posOf(p) });
      for (let k = 0; k < 2500 && (k < 2 || f.v.target); k++) w.step();
      expect(f.v.target).toBeNull();
      if (!VS.aboard(f.v)) {
        landed++;
        expect(VS.shorePoint(f.v)).toBeGreaterThanOrEqual(0);
      }
      for (let k = 0; k < 200; k++) w.step();
      for (const u of f.us) expect(u.state === DROWNED || u.state === DEAD).toBe(false);
      // (Out of the next one's way.)
      for (const u of f.us) U.list.splice(U.list.indexOf(u), 1);
      VS.wreck(f.v, w.tick);
      w.step();
    }
    expect(landed).toBeGreaterThan(tries / 2);
  }, 120000);

  it('told to land where no one could climb out, they stay aboard', () => {
    const w = matchWorld(5, 4, 0, 0), VS = w.units.vessels;
    let f: ReturnType<typeof fleet> = null;
    for (const p of shores(w, true)) {
      const at = VS.floatNear(p);
      if (at >= 0 && VS.shorePoint({ point: at, p: VS.posOf(at) } as Vessel) < 0) { f = fleet(w, p, 1); if (f && VS.shorePoint(f.v) < 0) break; }
    }
    expect(f).not.toBeNull();
    expect(VS.shorePoint(f!.v)).toBe(-1);
    w.issue({ kind: 'land', village: 0, vessel: f!.v.id });
    for (let k = 0; k < 50; k++) w.step();
    expect(VS.aboard(f!.v)).toBe(5);
    expect(f!.us.every((u) => u.state !== DROWNED && u.vessel === f!.v.id)).toBe(true);
  }, 60000);
});
