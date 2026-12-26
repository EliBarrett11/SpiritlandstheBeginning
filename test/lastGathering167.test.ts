/** Step 167: Last Gathering as a live spell: everyone into one ring on open ground, nobody leaves, the last tribe wins the match. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, GREENWOOD, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { LAND, COMING_SPELLS, LIVE_SPELLS, SPELL_GATHER, SPELLS, unitsCm } from '../src/sim/spells';
import { ALIVE, CALLER, KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';

type V = [number, number, number];
function matchWorld(terrain = GREENWOOD, seed = 1): World {
  const w = new World(seed, cleanSettings({ ...CLASSIC, mix: Array.from({ length: TERRAIN_COUNT }, (_, k) => (k === terrain ? 10 : 0)) }));
  for (const village of [0, 1]) w.issue({ kind: 'setupVillage', village, huts: 3, kin: 6, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
/** A point m metres from c along the ground, toward (ax, ay, az). */
function off(c: readonly number[], m: number, ax: number, ay: number, az: number): V {
  const l = Math.hypot(c[0], c[1], c[2]), n = c.map((x) => x / l), a = [ax, ay, az];
  const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2], t = a.map((x, i) => x - d * n[i]), tl = Math.hypot(...t);
  const q = n.map((x, i) => x * Math.cos(m / 200) + (t[i] / tl) * Math.sin(m / 200));
  return q.map((x) => Math.round(x * SPHERE_UNITS)) as V;
}
function spawn(w: World, village: number, target: V, count: number, role: number): Unit[] {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village, target, count, role });
  run(w, 2);
  return w.units.list.filter((u) => !had.has(u.id) && u.type === KIN && u.role === role && u.village === village);
}

describe('step 167: Last Gathering', () => {
  it('is on the player\'s bar, or next in line for it and costs more than any other spell', () => {
    expect([...LIVE_SPELLS, ...COMING_SPELLS]).toContain(SPELL_GATHER);
    expect(Math.max(...SPELLS.map((s) => s.cost))).toBe(SPELLS[SPELL_GATHER].cost);
  });

  it('pulls in everyone, keeps them in, and its last tribe wins the match', () => {
    const w = matchWorld(), c = callerOf(w), far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    w.match.start([0, 1]);
    spawn(w, 0, off(c.p, 4, 0, 1, 0), 8, ROLE_SHIELD);
    const people = w.units.list.filter((u) => u.state === ALIVE && u.village >= 0 && u.village < 2 && u.role < 5);
    w.units.spells.land(SPELL_GATHER, 0, c.p, c.p);
    const G = w.units.gathering!, ring = unitsCm(G.ringCm);
    for (const u of people) {
      expect(u.gathered).toBe(true);
      expect(far(u.p, G.at)).toBeLessThan(ring + unitsCm(200));
    }
    // One sent away stays in the ring.
    const one = people.find((u) => u.village === 0 && u.type === KIN)!;
    w.issue({ kind: 'moveUnits', ids: [one.id], target: off(G.at, 60, 1, 0, 0) });
    let out = 0, k = 0;
    while (w.match.endedAt < 0 && k++ < 2500) {
      w.step();
      for (const u of w.units.list) if (u.gathered && u.state === ALIVE && G.winner === -1) out = Math.max(out, far(u.p, G.at));
    }
    expect(out).toBeLessThan(ring + unitsCm(300));
    expect(G.winner).toBe(0);
    expect([w.match.winner, w.match.outAt[0]]).toEqual([0, -1]);
  });

  it('ends even if nobody will fight', () => {
    expect(LAND.gather.fightTicks + 1000 / LAND.gather.wearPct).toBeLessThan(2000);
  });
});
