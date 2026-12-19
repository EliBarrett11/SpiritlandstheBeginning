/**
 * Step 60: Sea's Hunger (the Erode spell), the coordinator's design, Elliott's OK: land 20 m across sinks under the
 * sea in about 4 s from the middle out (deep middle, a wading rim, a beach), a lake inland; buildings on it are
 * wrecked, the deep water drowns anyone in it, friend or foe. The aiming preview shows the land and the water after.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { DESTROYED, HUT } from '../src/sim/buildings';
import { ALIVE, CALLER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_HUNGER, Spells } from '../src/sim/spells';

type V = [number, number, number];
const R = SPHERE_UNITS;

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 6, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
const H = (w: World, p: number): number => w.terrain.heights[w.units.graph.face[p]][w.units.graph.idx[p]];
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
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

describe("step 60: Sea's Hunger", () => {
  it('casts quickly (the land starts to go as her palm presses down) and sinks in about 4 s', () => {
    expect(SPELLS[SPELL_HUNGER].castTicks).toBeLessThanOrEqual(15);
    expect(LAND.hunger.ticks).toBe(40);
    expect(LAND.hunger.radiusCm * 2).toBe(2000);
  });

  it('wrecks a Hut it sinks and drowns the enemy in the deep middle', () => {
    const w = matchWorld();
    const hut = w.buildings.list.find((b) => b.type === HUT && b.village === 1 && b.state !== DESTROYED)!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const at = (w.units as any).info(hut).c as V;
    const [foe] = spawn(w, 1, at, 1, ROLE_SHIELD);
    w.issue({ kind: 'holdGround', ids: [foe.id], on: true });
    w.units.spells.land(SPELL_HUNGER, 0, callerOf(w).p, at);
    run(w, LAND.hunger.ticks + 40);
    expect(hut.state).toBe(DESTROYED);
    expect(foe.state).not.toBe(ALIVE);
    const g = w.units.graph;
    expect(H(w, g.nearest(at, g.locate(at)))).toBe(LAND.hunger.deepCm);
  });

  it('the preview shape is the bite: the middle deep under the sea, the edge a beach, never raised', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    const g = w.units.graph;
    const sh = Spells.shape(g, (p) => H(w, p), SPELL_HUNGER, c.p, at, 0, () => false);
    expect(sh.pts.length).toBeGreaterThan(20);
    const under = sh.h1.filter((h) => h < 0).length;
    expect(under).toBeGreaterThan(10);
    sh.pts.forEach((p, k) => expect(sh.h1[k]).toBeLessThanOrEqual(H(w, p)));
    expect(Math.min(...sh.h1)).toBe(LAND.hunger.deepCm);
  });
});
