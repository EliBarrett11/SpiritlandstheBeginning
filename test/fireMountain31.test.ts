/**
 * Step 31: Fire Mountain, the coordinator's design (approved by Elliott): the ground heaves up (everyone on it thrown
 * off and badly hurt, its buildings wrecked outright), it erupts for 20 s with lava pouring down every side (killing
 * anyone it touches, burning what it reaches) and lava bombs landing far around; it cools in about a minute.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { DESTROYED, HUT } from '../src/sim/buildings';
import { ALIVE, CALLER, DEAD, FLYING, KIN, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_MOUNTAIN, Spells } from '../src/sim/spells';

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
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
const metres = (u: number): number => (u * 200) / R;
const run = (w: World, n: number, each?: () => void): void => {
  for (let k = 0; k < n; k++) {
    w.step();
    each?.();
  }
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
/** The angle (0..2 pi) of p round c, in a fixed frame on the ground at c. */
function angle(c: readonly number[], p: readonly number[]): number {
  const l = Math.hypot(c[0], c[1], c[2]);
  const n = [c[0] / l, c[1] / l, c[2] / l];
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
  const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
  const o = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  return Math.atan2(o[0] * e2[0] + o[1] * e2[1] + o[2] * e2[2], o[0] * e1[0] + o[1] * e1[1] + o[2] * e1[2]) + Math.PI;
}
/** The rival's village middle (a dry spot among its Huts). */
function rivalHuts(w: World): { at: V; huts: number[] } {
  const huts = w.buildings.list.filter((b) => b.type === HUT && b.village === 1 && b.state !== DESTROYED);
  const g = w.units.graph;
  const ps = huts.map((b) => P(w, g.idOf[b.face][b.j * 105 + b.i]));
  const c: V = [0, 0, 0];
  for (const p of ps) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
  const l = Math.hypot(c[0], c[1], c[2]);
  return { at: [Math.round((c[0] / l) * R), Math.round((c[1] / l) * R), Math.round((c[2] / l) * R)], huts: huts.map((b) => b.id) };
}

describe('step 31: Fire Mountain', () => {
  it('the table: cast 2.5 s, rises in 3 s, erupts 20 s, cools in about a minute, 8 sources', () => {
    expect(SPELLS[SPELL_MOUNTAIN].castTicks).toBe(25);
    expect(LAND.mountain.ticks).toBe(30);
    expect(LAND.lava.pourTicks).toBe(200);
    expect(LAND.lava.heat).toBe(600);
    expect(LAND.lava.sources).toBe(8);
  });

  it('heaves: people on it are thrown off and badly hurt, the Huts on it are wrecked outright', () => {
    const w = matchWorld();
    const { at, huts } = rivalHuts(w);
    const g = w.units.graph;
    const mine = (() => { const b0 = new Set(w.units.list.map((u) => u.id)); w.issue({ kind: 'spawnAt', village: 1, target: at, count: 6, role: ROLE_SHIELD }); w.step(); return w.units.list.filter((u) => !b0.has(u.id)); })();
    const hp0 = mine.map((u) => u.hp);
    const near = huts.filter((id) => { const b = w.buildings.byId(id)!; return dist(P(w, g.idOf[b.face][b.j * 105 + b.i]), at) < unitsFromCm(LAND.mountain.ruinCm); });
    expect(near.length).toBeGreaterThan(0);
    w.units.spells.land(SPELL_MOUNTAIN, 0, callerOf(w).p, at);
    let flew = 0;
    run(w, LAND.mountain.heaveTick + 2, () => { for (const u of mine) if (u.state === FLYING) flew++; });
    expect(flew).toBeGreaterThan(0);
    mine.forEach((u, i) => expect(u.hp).toBeLessThan(hp0[i]));
    run(w, 30);
    for (const id of near) expect(w.buildings.byId(id)?.state ?? DESTROYED).toBe(DESTROYED);
  });

  it('lava pours down every side, kills anyone it touches, and bombs land 22-46 m out', () => {
    const w = matchWorld(3);
    const c = callerOf(w);
    let at: V | null = null;
    for (const [ax, ay] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1]]) {
      const t = off(c.p, 45, ax, ay, 0.2);
      const g = w.units.graph;
      const p = g.nearest(t, g.locate(t));
      if (H(w, p) > 300) { at = t; break; }
    }
    expect(at).not.toBeNull();
    const S = w.units.spells, g = w.units.graph;
    const sources = Spells.breaches(g, (p) => H(w, p), at!);
    expect(sources.length).toBeGreaterThanOrEqual(6);
    S.land(SPELL_MOUNTAIN, 0, c.p, at!);
    const seen = new Set<number>();
    const bombs: number[] = [];
    let bombIds = new Set<number>();
    run(w, LAND.mountain.ticks + LAND.lava.pourTicks + 20, () => {
      for (const p of S.lava.active) seen.add(p);
      for (const b of S.bombs) if (!bombIds.has(b.id)) { bombIds.add(b.id); bombs.push(metres(dist(b.at, at!))); }
    });
    // Every side: lava in at least 6 of 8 sectors round it.
    const sectors = new Set<number>();
    for (const p of seen) sectors.add(Math.floor((angle(at!, P(w, p)) / (2 * Math.PI)) * 8) % 8);
    expect(sectors.size).toBeGreaterThanOrEqual(6);
    expect(bombs.length).toBeGreaterThan(40);
    for (const m of bombs) { expect(m).toBeGreaterThan(20); expect(m).toBeLessThan(48); }
    bombIds = new Set();
    // Someone standing on hot lava dies at once.
    const w2 = matchWorld(3);
    const S2 = w2.units.spells;
    S2.land(SPELL_MOUNTAIN, 0, callerOf(w2).p, at!);
    run(w2, LAND.mountain.ticks + 60);
    const hot = S2.lava.active.find((p) => S2.lava.vol[p] > 0 && S2.lava.heat[p] > 0 && H(w2, p) > 0)!;
    expect(hot).toBeDefined();
    const kin = w2.units.list.find((u) => u.type === KIN && u.village === 0 && u.state === ALIVE)!;
    w2.issue({ kind: 'warp', ids: [kin.id], target: P(w2, hot) });
    run(w2, 4);
    expect(kin.state).toBe(DEAD);
  });

  it('the same cast gives the same game', () => {
    const play = (): number => {
      const w = matchWorld(5);
      const { at } = rivalHuts(w);
      w.units.spells.land(SPELL_MOUNTAIN, 0, callerOf(w).p, at);
      run(w, 280);
      return w.units.checksum();
    };
    expect(play()).toBe(play());
  });
});
