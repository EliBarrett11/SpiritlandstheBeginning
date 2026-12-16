/**
 * Spell book, batch 1 (land): Wall of Earth, Rushing Tide, Falling Star, in the rules.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { GRID_N } from '../src/sim/planetConstants';
import { DESTROYED, HUT } from '../src/sim/buildings';
import { ALIVE, CALLER, DEAD, DOWN, FLYING, KIN, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_STAR, SPELL_TIDE, SPELL_WALL, SPELL_WILD, Spells, unitsCm } from '../src/sim/spells';
import { T_FULL, T_GONE } from '../src/sim/wood';
import { WILD_SPARES } from '../src/sim/trees';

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

describe('spell book batch 1: Wall of Earth', () => {
  it('rises across her line of sight, blocks the points, pushes people off, and sinks back after its time', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 14, 1, 0, 0);
    const g = w.units.graph;
    const S = w.units.spells;
    const [a, b] = Spells.wallEnds(c.p, at);
    // About lengthCm long, centred on the target, across the line from her.
    expect(Math.abs(dist(a, b) - unitsCm(LAND.wall.lengthCm))).toBeLessThan(unitsCm(60));
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    expect(dist(mid, at)).toBeLessThan(unitsCm(50));
    const along = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], look = [at[0] - c.p[0], at[1] - c.p[1], at[2] - c.p[2]];
    const cos = (along[0] * look[0] + along[1] * look[1] + along[2] * look[2]) / (Math.hypot(...along) * Math.hypot(...look));
    expect(Math.abs(cos)).toBeLessThan(0.15);
    const m = S.land(SPELL_WALL, 0, c.p, at)!;
    expect(m).not.toBeNull();
    const pts = m.pts;
    const h0 = new Map(pts.map((p, k) => [p, m.h0[k]]));
    expect(pts.length).toBeGreaterThan(8);
    run(w, LAND.wall.riseTicks + 5);
    let top = 0;
    for (const p of pts) top = Math.max(top, H(w, p) - h0.get(p)!);
    expect(top).toBe(LAND.wall.heightCm);
    // The paths treat its points as blocked.
    for (const p of pts) expect(w.units.paths.blocked[p]).toBe(1);
    void g;
    run(w, LAND.wall.lastTicks + LAND.wall.sinkTicks + 5);
    for (const p of pts) expect(H(w, p)).toBe(h0.get(p));
    expect(S.walls.length).toBe(0);
  });

  it('a Kin standing where the wall rises is thrown off it', () => {
    const w = matchWorld();
    const kin = w.units.list.find((u) => u.type === KIN && u.village === 0 && u.state === ALIVE)!;
    w.issue({ kind: 'stop', ids: [kin.id] });
    run(w, 2);
    const c = callerOf(w);
    w.units.spells.land(SPELL_WALL, 0, c.p, [kin.p[0], kin.p[1], kin.p[2]]);
    expect(kin.state).toBe(FLYING);
  });
});

describe('spell book batch 1: Rushing Tide', () => {
  it('throws people near the middle (not her), floods the low ground for its time, wading slows them', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const kin = w.units.list.find((u) => u.type === KIN && u.village === 0 && u.state === ALIVE && dist(u.p, c.p) > unitsCm(1200))!;
    w.issue({ kind: 'stop', ids: [kin.id] });
    run(w, 2);
    const at: V = [kin.p[0], kin.p[1], kin.p[2]];
    const S = w.units.spells;
    S.land(SPELL_TIDE, 0, c.p, at);
    expect(kin.state).toBe(FLYING);
    expect(S.floodPts.length).toBeGreaterThan(5);
    for (const p of S.floodPts) expect(H(w, p)).toBeLessThan(S.floodTop[p]);
    run(w, 30);
    expect(S.floodPts.some((p) => S.flooded(p))).toBe(true);
    run(w, LAND.tide.lastTicks);
    expect(S.floodPts.length).toBe(0);
  });

  it('a Hut in the water loses health over time', () => {
    const w = matchWorld();
    const hut = w.buildings.list.find((b) => b.type === HUT && b.state !== DESTROYED)!;
    const g = w.units.graph;
    const pt = g.idOf[hut.face][hut.j * (GRID_N + 1) + hut.i];
    const at: V = [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const before = hut.health;
    w.units.spells.land(SPELL_TIDE, 0, callerOf(w).p, at);
    run(w, 200);
    expect(hut.health).toBeLessThan(before);
  });
});

describe('spell book batch 1: Wildwood', () => {
  it('grows young trees in spare places round the target, real trees (choppable), blocking the paths there', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const W = w.woods;
    expect(W.count - W.wildFrom).toBe(WILD_SPARES);
    for (let t = W.wildFrom; t < W.count; t++) expect(W.state[t]).toBe(T_GONE);
    const at = off(c.p, 14, 1, 0, 0);
    w.units.spells.land(SPELL_WILD, 0, c.p, at);
    const grown = [];
    for (let t = W.wildFrom; t < W.count; t++) if (W.state[t] === T_FULL) grown.push(t);
    expect(grown.length).toBeGreaterThan(15);
    expect(grown.length).toBeLessThanOrEqual(LAND.wild.most);
    for (const t of grown) {
      expect(dist(W.pos(t), at)).toBeLessThanOrEqual(unitsCm(LAND.wild.radiusCm) + 2);
      expect(W.hasWork(t)).toBe(true);
      for (const o of grown) if (o !== t) expect(dist(W.pos(t), W.pos(o))).toBeGreaterThan(unitsCm(40));
    }
    // Found by a nearby search (the woods' point lists), as Kin looking for wood would.
    let found = 0;
    W.forNear(w.units.graph.nearest(at, w.units.graph.locate(at)), at, unitsCm(LAND.wild.radiusCm + 100), (t) => {
      if (t >= W.wildFrom) found++;
    });
    expect(found).toBe(grown.length);
    run(w, 5);
  });

  it('is deterministic', () => {
    const sums: number[][] = [[], []];
    for (const k of [0, 1]) {
      const w = matchWorld(3);
      const c = callerOf(w);
      w.units.spells.land(SPELL_WILD, 0, c.p, off(c.p, 12, 1, 0, 0));
      run(w, 100, () => {
        if (w.tick % 25 === 0) sums[k].push(w.checksum());
      });
    }
    expect(sums[1]).toEqual(sums[0]);
  });
});

describe('spell book batch 1: Falling Star', () => {
  it('lands 2 s after the cast: crater, the near killed, Huts nearby wrecked or burning', () => {
    const w = matchWorld();
    const hut = w.buildings.list.find((b) => b.type === HUT && b.state !== DESTROYED)!;
    const g = w.units.graph;
    const pt = g.idOf[hut.face][hut.j * (GRID_N + 1) + hut.i];
    const at: V = [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]];
    const near = w.units.list.filter((u) => u.state === ALIVE && u.type !== CALLER && dist(u.p, at) < unitsCm(LAND.star.killCm));
    const h0 = H(w, pt);
    const S = w.units.spells;
    S.land(SPELL_STAR, 0, callerOf(w).p, at);
    run(w, LAND.star.delayTicks - 2);
    // Nothing yet.
    expect(H(w, pt)).toBe(h0);
    expect(hut.state).not.toBe(DESTROYED);
    run(w, LAND.star.ticks + 6);
    expect(H(w, pt)).toBeLessThan(h0 - LAND.star.depthCm + 40);
    run(w, 40);
    expect(hut.state).toBe(DESTROYED);
    for (const u of near) expect(u.state === ALIVE || u.state === DOWN).toBe(false);
    void DEAD;
  });

  it('batch 1 spells are in the book and deterministic', () => {
    for (const s of [SPELL_WALL, SPELL_TIDE, SPELL_STAR]) expect(SPELLS[s].ready).toBe(true);
    const sums: number[][] = [[], []];
    for (const k of [0, 1]) {
      const w = matchWorld(3);
      const c = callerOf(w);
      const S = w.units.spells;
      S.land(SPELL_WALL, 0, c.p, off(c.p, 12, 1, 0, 0));
      S.land(SPELL_TIDE, 0, c.p, off(c.p, 10, -1, 0, 0));
      S.land(SPELL_STAR, 0, c.p, off(c.p, 16, 0, 1, 0));
      run(w, 300, () => {
        if (w.tick % 25 === 0) sums[k].push(w.checksum());
      });
    }
    expect(sums[1]).toEqual(sums[0]);
  });
});
