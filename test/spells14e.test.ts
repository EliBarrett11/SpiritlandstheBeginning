/**
 * Step 14e: Earthshake (cracks the ground, wrecks buildings, knocks people down) and Sinking Mire (sucking mud that
 * swallows the first one onto each patch, then dries up), in the rules.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { GRID_N } from '../src/sim/planetConstants';
import { DESTROYED, HUT } from '../src/sim/buildings';
import { ALIVE, CALLER, DOWN, DROWNED, KIN, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_COUNT, SPELL_MIRE, SPELL_NAMES, SPELL_QUAKE, Spells, unitsCm } from '../src/sim/spells';

type V = [number, number, number];
const R = SPHERE_UNITS;

function matchWorld(seed = 1, kin = 12): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World, v = 0): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v)!;
const H = (w: World, p: number): number => w.terrain.heights[w.units.graph.face[p]][w.units.graph.idx[p]];
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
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
const run = (w: World, n: number, each?: () => void): void => {
  for (let k = 0; k < n; k++) {
    w.step();
    each?.();
  }
};

describe('step 14e: Earthshake and Sinking Mire', () => {
  it('the two spells are in the table, chargeable like the rest', () => {
    expect(SPELL_COUNT).toBeGreaterThanOrEqual(6); // 15c adds three more after them
    expect(SPELL_NAMES[SPELL_QUAKE]).toBe('Earthshake');
    expect(SPELL_NAMES[SPELL_MIRE]).toBe('Sinking Mire');
    const w = matchWorld();
    const T = w.units.spells.tribes[0];
    expect(T.charges.length).toBe(SPELL_COUNT);
    w.issue({ kind: 'spellCharge', village: 0, spell: SPELL_MIRE, on: true });
    run(w, 3);
    expect(T.on[SPELL_MIRE]).toBe(true);
    w.issue({ kind: 'fillSpells', village: 0 });
    run(w, 1);
    expect(T.charges[SPELL_QUAKE]).toBe(SPELLS[SPELL_QUAKE].max);
  });

  it('Earthshake: lumpy ground, a Hut on it wrecked, people nearby knocked down', () => {
    const w = matchWorld();
    const hut = w.buildings.list.find((b) => b.type === HUT && b.state !== DESTROYED)!;
    const g = w.units.graph;
    const pt = g.idOf[hut.face][hut.cells[1] * (GRID_N + 1) + hut.cells[0]];
    const at: V = [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const near = w.units.list.filter((u) => u.state === ALIVE && dist(u.p, at) < unitsCm(LAND.quake.knockCm) - unitsCm(200));
    expect(near.length).toBeGreaterThan(0);
    const before = new Map<number, number>();
    for (const [p] of Spells.disc(g, pt, at, unitsCm(LAND.quake.radiusCm))) before.set(p, H(w, p));
    w.units.spells.land(SPELL_QUAKE, 0, callerOf(w).p, at);
    for (const u of near) expect(u.state).toBe(DOWN);
    run(w, LAND.quake.ticks + 40);
    let moved = 0, worst = 0;
    for (const [p, h0] of before) {
      const dh = Math.abs(H(w, p) - h0);
      if (dh > 0) moved++;
      worst = Math.max(worst, dh);
    }
    expect(moved).toBeGreaterThan(before.size / 2);
    expect(worst).toBeGreaterThan(LAND.wreckCm);
    // (Step 32: the rifts at the middle go deeper than the lumps.)
    expect(worst).toBeLessThanOrEqual(LAND.quake.riftDepthCm);
    expect(w.buildings.byId(hut.id)!.state).toBe(DESTROYED);
    // They get up again.
    run(w, 200);
    for (const u of near) expect(u.state === DOWN).toBe(false);
  });

  // Step 16b (Elliott): a small square patch about a building's size, which dissolves after swallowing 10 people or
  // after its time.
  it('Sinking Mire: a small square patch swallows people, dissolves after 10, and dries up in time', () => {
    const w = matchWorld(1, 16);
    const kin = w.units.list.filter((u) => u.type === KIN && u.village === 0 && u.state === ALIVE);
    w.issue({ kind: 'stop', ids: kin.map((u) => u.id) });
    run(w, 2);
    const at: V = [kin[0].p[0], kin[0].p[1], kin[0].p[2]];
    const S = w.units.spells;
    S.land(SPELL_MIRE, 0, callerOf(w).p, at);
    const live = S.mirePts.length;
    expect(live).toBeGreaterThanOrEqual(4);
    expect(live).toBeLessThanOrEqual((2 * LAND.mire.half + 1) ** 2);
    // Every point within a step of the middle (a square about 6 m across).
    for (const p of S.mirePts) expect(dist([w.units.graph.pos[p * 3], w.units.graph.pos[p * 3 + 1], w.units.graph.pos[p * 3 + 2]], at)).toBeLessThan(unitsCm(LAND.mire.radiusCm + 200));
    run(w, 2);
    expect(kin[0].state).toBe(DROWNED);
    // One swallowed: the patch is still all there.
    expect(S.mirePts.filter((p) => S.mireAt(p)).length).toBe(live);
    for (const p of S.mirePts) expect(H(w, p)).toBeGreaterThanOrEqual(0);
    // Nine more walk onto it, one a tick: at ten the whole patch is gone.
    const pts = S.mirePts.slice();
    for (let k = 1; k <= 9; k++) {
      const u = kin[k];
      const p = pts[k % pts.length];
      const g = w.units.graph;
      u.p[0] = g.pos[p * 3]; u.p[1] = g.pos[p * 3 + 1]; u.p[2] = g.pos[p * 3 + 2];
      u.point = p;
      run(w, 1);
      expect(u.state).toBe(DROWNED);
      expect(S.mirePts.some((q) => S.mireAt(q))).toBe(k < 9);
    }
    // A fresh patch with no one on it dries up after its time.
    S.land(SPELL_MIRE, 0, callerOf(w).p, off(at, 30, 1, 0, 0));
    expect(S.mirePts.length).toBeGreaterThan(0);
    run(w, LAND.mire.lastTicks + 20);
    expect(S.mirePts.length).toBe(0);
    expect(S.mirePatches.length).toBe(0);
  });

  it('a cast by order: she walks into range, spends a charge and the spell lands', () => {
    const w = matchWorld();
    const c = callerOf(w);
    w.issue({ kind: 'fillSpells', village: 0 });
    run(w, 1);
    w.issue({ kind: 'cast', id: c.id, spell: SPELL_MIRE, target: off(c.p, 12, 1, 0, 0) });
    run(w, 200);
    expect(w.units.spells.tribes[0].charges[SPELL_MIRE]).toBe(SPELLS[SPELL_MIRE].max - 1);
    expect(w.units.spells.mirePts.length).toBeGreaterThan(0);
  });

  it('both are deterministic (two runs, same checksums every 25 ticks)', () => {
    const sums: number[][] = [[], []];
    for (const k of [0, 1]) {
      const w = matchWorld(3);
      const c = callerOf(w);
      const S = w.units.spells;
      S.land(SPELL_QUAKE, 0, c.p, off(c.p, 12, 1, 0, 0));
      S.land(SPELL_MIRE, 0, c.p, off(c.p, 6, -1, 0, 0));
      run(w, 400, () => {
        if (w.tick % 25 === 0) sums[k].push(w.checksum());
      });
    }
    expect(sums[0].length).toBe(16);
    expect(sums[1]).toEqual(sums[0]);
  });
});
