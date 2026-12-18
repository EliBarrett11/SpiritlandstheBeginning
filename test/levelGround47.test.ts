/**
 * Step 47: Level Ground, the coordinator's design (Elliott: "It's perfect"): the ground 16 m across flows to its average
 * height over about 4 s, rolling out from the middle, its edge blending into the land; people, trees and buildings ride
 * with it (a building tilted on the way takes a little damage, never wrecked); it smooths Earthshake's scars but never
 * its deep rifts.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { DESTROYED, HEALTH_FULL, HUT } from '../src/sim/buildings';
import { CALLER, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_LEVEL, SPELL_QUAKE, Spells, unitsCm } from '../src/sim/spells';

type V = [number, number, number];
const R = SPHERE_UNITS;

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 12, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World, v = 0): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v)!;
const H = (w: World, p: number): number => w.terrain.heights[w.units.graph.face[p]][w.units.graph.idx[p]];
const P = (w: World, p: number): V => [w.units.graph.pos[p * 3], w.units.graph.pos[p * 3 + 1], w.units.graph.pos[p * 3 + 2]];
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
/** A point on the sphere `m` metres from c along tangent direction (ax, ay, az). */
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
const hutPt = (w: World, id: number): number => { const b = w.buildings.byId(id)!; return w.units.graph.idOf[b.face][b.j * 105 + b.i]; };

/** The inner disc's points (not rift-marked) of a level cast at `at`. */
function inner(w: World, at: V): number[] {
  const g = w.units.graph;
  const out: number[] = [];
  for (let p = 0; p < g.count; p++) {
    const q = P(w, p);
    const d = Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]);
    if (d <= unitsCm(LAND.level.radiusCm) - 40 && !w.units.spells.riftMark[p]) out.push(p);
  }
  return out;
}

describe('step 47: Level Ground', () => {
  it('the table: cast 1.2 s, 16 m across, about 4 s', () => {
    expect(SPELLS[SPELL_LEVEL].castTicks).toBe(12);
    expect(LAND.level.radiusCm + LAND.level.edgeCm).toBe(800);
    expect(LAND.level.ticks).toBe(40);
  });

  it('rolls out from the middle and leaves the middle flat at its average height', () => {
    const w = matchWorld();
    const at = off(callerOf(w).p, 20, 1, 0.4, 0.2);
    const g = w.units.graph;
    const sh = Spells.shape(g, (p) => H(w, p), SPELL_LEVEL, callerOf(w).p, at, 1);
    // The middle starts first, the rim last.
    const c = g.nearest(at, g.locate(at));
    const k0 = sh.pts.indexOf(c);
    if (k0 >= 0) expect(sh.delay[k0]).toBeLessThan(5);
    expect(Math.max(...sh.delay)).toBeGreaterThan(15);
    w.units.spells.land(SPELL_LEVEL, 0, callerOf(w).p, at);
    run(w, LAND.level.ticks + 2);
    const hs = inner(w, at).map((p) => H(w, p));
    expect(hs.length).toBeGreaterThan(10);
    expect(Math.max(...hs) - Math.min(...hs)).toBeLessThanOrEqual(2);
  });

  it("never fills Earthshake's deep rifts", () => {
    const w = matchWorld();
    const at = off(callerOf(w).p, 22, -0.3, 1, 0.1);
    w.units.spells.land(SPELL_QUAKE, 0, callerOf(w).p, at);
    run(w, LAND.quake.ticks + 5);
    const rift = w.units.spells.quakes[0].rift;
    const before = rift.map((p) => H(w, p));
    w.units.spells.land(SPELL_LEVEL, 0, callerOf(w).p, at);
    run(w, LAND.level.ticks + 2);
    expect(rift.map((p) => H(w, p))).toEqual(before);
    // The rest of the middle is smoothed flat.
    const hs = inner(w, at).map((p) => H(w, p));
    expect(Math.max(...hs) - Math.min(...hs)).toBeLessThanOrEqual(2);
  });

  it('buildings ride with the ground and are never wrecked by it', () => {
    let rode = 0;
    for (let k = 0; k < 4; k++) {
      const w = matchWorld();
      const hut = w.buildings.list.filter((b) => b.type === HUT && b.village === 1)[k];
      const pt = hutPt(w, hut.id);
      const at = off(P(w, pt), 3 + k, 1, 0.2, -0.3);
      const lv0 = hut.levelCm;
      w.units.spells.land(SPELL_LEVEL, 0, callerOf(w).p, at);
      run(w, LAND.level.ticks + 30);
      const b = w.buildings.byId(hut.id)!;
      expect(b.state).not.toBe(DESTROYED);
      expect(b.health).toBeGreaterThanOrEqual(HEALTH_FULL - Math.ceil((LAND.level.tiltDmg * HEALTH_FULL) / 600) - 1);
      // Its plot is flat at its new level.
      const corner = w.units.graph.idOf[b.face][b.cells[1] * 105 + b.cells[0]];
      expect(H(w, corner)).toBe(b.levelCm);
      if (b.levelCm !== lv0) rode++;
    }
    expect(rode).toBeGreaterThan(0);
  });

  it('the same cast gives the same world', () => {
    const go = (): number => {
      const w = matchWorld();
      w.units.spells.land(SPELL_LEVEL, 0, callerOf(w).p, off(callerOf(w).p, 20, 1, 0.4, 0.2));
      run(w, LAND.level.ticks + 5);
      return w.checksum();
    };
    expect(go()).toBe(go());
  });
});
