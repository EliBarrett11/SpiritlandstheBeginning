/**
 * Step 168 (Elliott): Rising Path is about twice as wide with sharp edges, and people take the fastest way while
 * keeping clear of deep water: a crowd sent over a path neither wades nor drowns.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PATHING } from '../src/sim/economy';
import { LAND, SPELL_BRIDGE } from '../src/sim/spells';
import { ALIVE, ORDER_NONE, ROLE_SHIELD } from '../src/sim/units';
import { GRID_N } from '../src/sim/planetConstants';
import { HeightField } from '../src/render/terrainMath';
import { RampGrid } from '../src/render/ramps';

type V = [number, number, number];
const R = SPHERE_UNITS;
const norm = (v: number[]): V => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: number[], b: number[]): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const units = (v: number[]): V => [Math.round(v[0] * R), Math.round(v[1] * R), Math.round(v[2] * R)];

/** A Rising Path over 38 m of open water (deep to both sides), and places on it: `m` along, `s` to the side (metres). */
function crossing(seed: number, turn: number): { w: World; at: (m: number, s?: number) => V } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 0, wood: 5 });
  w.step();
  w.step();
  const g = w.units.graph;
  const H = (v: V): number => {
    const q = units(v), p = g.nearest(q, g.locate(q));
    return w.terrain.heights[g.face[p]][g.idx[p]];
  };
  for (let a = 0; a < g.count; a++) {
    const A: V = [g.pos[a * 3] / R, g.pos[a * 3 + 1] / R, g.pos[a * 3 + 2] / R];
    if (H(A) < 100 || H(A) > 700) continue;
    const e1 = norm(cross(A, [0.3, 0.8, 0.5])), e2 = cross(A, e1);
    for (let k = 0; k < 6; k++) {
      const th = turn + (k * Math.PI) / 3;
      const d = e1.map((x, i) => x * Math.cos(th) + e2[i] * Math.sin(th)), side = cross(A, d);
      const at = (m: number, s = 0): V => norm(A.map((x, i) => x + (d[i] * m + side[i] * s) / 200));
      const land = (m: number): boolean => H(at(m)) >= 100 && H(at(m)) <= 700;
      if (!land(38) || !land(-10) || !land(48)) continue;
      if (![10, 14, 19, 24, 28].every((m) => H(at(m)) < -90) || ![12, 19, 26].every((m) => H(at(m, 14)) < -90 && H(at(m, -14)) < -90)) continue;
      w.units.spells.land(SPELL_BRIDGE, 0, units(A), units(at(38)));
      for (let t = 0; t < LAND.bridge.riseTicks + 4; t++) w.step();
      return { w, at };
    }
  }
  throw new Error('no crossing');
}
const rampsOf = (w: World): RampGrid => {
  const r = new RampGrid();
  r.read({ spells: w.units.spells, graph: w.units.graph, heights: w.terrain.heights, tick: () => w.tick });
  return r;
};

describe('step 168: Rising Path', () => {
  const { w, at } = crossing(1, 0.45);
  const hf = new HeightField(w.terrain);
  hf.rebuild(w.terrain, w.buildings.plotPoints, rampsOf(w));
  const drawn = (m: number, s: number): number => hf.groundDir(...at(m, s));

  it('is 10 m across, level to its edges, and drops steeply there', () => {
    expect(LAND.bridge.halfWidthCm).toBe(500);
    for (let m = 8; m <= 30; m += 2) {
      const mid = drawn(m, 0);
      expect(mid).toBeGreaterThan(1);
      for (const s of [-4, 4]) expect(Math.abs(drawn(m, s) - mid)).toBeLessThan(0.35);
      // 2.5 m past the edge it has fallen well away (or to the sea bed, if that is higher).
      for (const s of [-7.5, 7.5]) expect(drawn(m, s)).toBeLessThan(mid - 1.8);
    }
  });

  it('all of its drawn top is dry, safe ground by the rules', () => {
    const g = w.units.graph;
    for (let m = 2; m <= 36; m += 1)
      for (let s = -4.75; s <= 4.75; s += 0.5) {
        const q = units(at(m, s));
        expect(w.units.groundCm(q, g.nearest(q, g.locate(q)), true)).toBeGreaterThanOrEqual(0);
      }
  });

  it('reading only the changed region draws the same ground as reading the whole planet', () => {
    const other = new HeightField(new World(1).terrain);
    other.rebuild(w.terrain, w.buildings.plotPoints, null);
    const grid = rampsOf(w), g = w.units.graph;
    const box = new Map<number, number[]>();
    for (let p = 0; p < g.count; p++) {
      if (!w.units.spells.rampOf[p]) continue;
      const i = g.idx[p] % (GRID_N + 1), j = Math.trunc(g.idx[p] / (GRID_N + 1)), b = box.get(g.face[p]) ?? [i, j, i, j];
      box.set(g.face[p], [Math.min(b[0], i), Math.min(b[1], j), Math.max(b[2], i), Math.max(b[3], j)]);
    }
    for (const [f, [i0, j0, i1, j1]] of box) other.rebuildRegion(w.terrain, w.buildings.plotPoints, f, i0, j0, i1, j1, grid);
    for (let m = -4; m <= 42; m += 1.7) for (let s = -14; s <= 14; s += 1.3) expect(other.groundDir(...at(m, s))).toBeCloseTo(drawn(m, s), 3);
  });

  it('ground another spell moves afterwards is drawn as that spell left it', () => {
    const g = w.units.graph, q = units(at(19)), p = g.nearest(q, g.locate(q));
    const hs = w.terrain.heights[g.face[p]], was = hs[g.idx[p]];
    expect(rampsOf(w).own[g.face[p]][g.idx[p]]).toBe(1);
    hs[g.idx[p]] = was - 300;
    expect(rampsOf(w).own[g.face[p]][g.idx[p]]).toBe(0);
    hs[g.idx[p]] = was;
  });
});

describe('step 168: the way people take', () => {
  for (const [seed, turn] of [[1, 0.45], [3, 0.3]] as const)
    it(`40 warriors cross a path and stop in the middle of it: nobody wades or drowns (map ${seed})`, () => {
      const { w, at } = crossing(seed, turn);
      const n0 = w.units.list.length;
      w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count: 40, at: units(at(-10)) });
      w.step();
      const us = w.units.list.slice(n0);
      expect(us.length).toBe(40);
      let waded = 0, walked = 0;
      for (const m of [48, 19]) {
        w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: units(at(m)) });
        for (let t = 0; t < 400; t++) {
          w.step();
          for (const u of us) {
            if (u.speed > 0) walked++;
            if (u.wading) waded++;
          }
          if (t > 30 && us.every((u) => u.speed === 0 && u.order === ORDER_NONE)) break;
        }
        const c = units(at(m));
        for (const u of us) expect((Math.hypot(u.p[0] - c[0], u.p[1] - c[1], u.p[2] - c[2]) / R) * 200).toBeLessThan(14);
      }
      expect(us.every((u) => u.state === ALIVE)).toBe(true);
      expect(waded / walked).toBeLessThan(0.005);
    });

  it('ways over the land keep off the points beside deep water, for hardly any more walking', () => {
    const w = new World(1);
    w.step();
    w.step();
    const U = w.units, g = U.graph, P = U.paths;
    const wet = (p: number): number => w.terrain.wet(g.face[p], g.idx[p]);
    const beside = (p: number): boolean => {
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (wet(g.nList[k]) < -PATHING.deepCm) return true;
      return false;
    };
    const home = units([U.villagePos(0)[0] / R, U.villagePos(0)[1] / R, U.villagePos(0)[2] / R]);
    const reach = P.reachFrom(g.nearest(home, g.locate(home)));
    const pts: number[] = [];
    for (let p = 0; p < g.count; p += 97) if (reach[p] && !P.blocked[p] && wet(p) > 20) pts.push(p);
    const run = (): { len: number; edge: number; steps: number } => {
      const out = { len: 0, edge: 0, steps: 0 };
      for (let k = 0; k + 7 < pts.length; k++) {
        const a = pts[k], b = pts[k + 7], B = [g.pos[b * 3], g.pos[b * 3 + 1], g.pos[b * 3 + 2]];
        if (g.d2(a, B) > (R * 0.8) ** 2) continue;
        const s = P.request(b, [a]);
        while (!s.done) P.step();
        let prev = a;
        for (const p of s.pathFrom(a) ?? []) {
          out.len += Math.sqrt(g.d2(prev, [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]]));
          out.steps++;
          if (beside(p)) out.edge++;
          prev = p;
        }
        P.release(s);
      }
      return out;
    };
    const now = run();
    P.costPct.fill(100); // the shortest way, whatever it runs beside
    const short = run();
    expect(short.edge).toBeGreaterThan(10);
    expect(now.edge).toBeLessThan(short.edge / 2);
    expect(now.len).toBeLessThan(short.len * 1.04);
  });

  it('slower ground costs what it takes to walk it', () => {
    const w = new World(1);
    w.step();
    const { snow, dry, mire, undergrowth, graph: g, paths } = w.units;
    for (let p = 0; p < g.count; p++) {
      const c = paths.costPct[p];
      expect(c).toBeGreaterThanOrEqual(100);
      if (snow[p] || (dry[p] && dry[p] !== 4) || mire[p] === 1 || undergrowth[p]) expect(c).toBeGreaterThanOrEqual(117);
    }
  });
});
