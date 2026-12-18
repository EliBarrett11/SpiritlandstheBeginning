/**
 * Step 48: Rising Path, the coordinator's design with Elliott's changes: it reaches far enough to join nearby islands
 * (60 m), is about 4 people wide, and makes a smooth ramp up or down from where she stands to the target, standing just
 * above the water only where it crosses the sea.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CALLER, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_BRIDGE } from '../src/sim/spells';

type V = [number, number, number];
const R = SPHERE_UNITS;

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
const H = (w: World, p: number): number => w.terrain.heights[w.units.graph.face[p]][w.units.graph.idx[p]];
const P = (w: World, p: number): V => [w.units.graph.pos[p * 3], w.units.graph.pos[p * 3 + 1], w.units.graph.pos[p * 3 + 2]];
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
const DIRS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [-1, 1, 0], [0, -1, 1], [1, -1, 0], [-1, 0, 1]];
const at = (w: World, v: V): number => w.units.graph.nearest(v, w.units.graph.locate(v));

/** Two dry points `m0`..`m1` m apart, the line between them passing `test` (k = 1..9 of 10, heights). */
function find(w: World, m0: number, m1: number, ok: (ha: number, hb: number, mids: number[]) => boolean): { a: number; b: number; m: number; ax: number[] } {
  const g = w.units.graph;
  for (let a = 0; a < g.count; a += 7) {
    if (H(w, a) < 100) continue;
    const A = P(w, a);
    for (const d of DIRS)
      for (let m = m0; m <= m1; m += 4) {
        const b = at(w, off(A, m, d[0], d[1], d[2]));
        const mids: number[] = [];
        for (let k = 1; k <= 9; k++) mids.push(H(w, at(w, off(A, (m * k) / 10, d[0], d[1], d[2]))));
        if (H(w, b) >= 100 && ok(H(w, a), H(w, b), mids)) return { a, b, m, ax: d };
      }
  }
  throw new Error('no spot');
}

/** Heights along the path's middle after the spell (k = 0..10 of 10). */
function along(w: World, a: number, m: number, d: number[]): number[] {
  const A = P(w, a);
  const out: number[] = [];
  for (let k = 0; k <= 10; k++) out.push(H(w, at(w, off(A, (m * k) / 10, d[0], d[1], d[2]))));
  return out;
}

describe('step 48: Rising Path', () => {
  it('the table: 60 m reach, about 5 m wide (4 people side by side)', () => {
    expect(SPELLS[SPELL_BRIDGE].name).toBe('Rising Path');
    expect(SPELLS[SPELL_BRIDGE].rangeCm).toBe(6000);
    expect(LAND.bridge.halfWidthCm * 2).toBeGreaterThanOrEqual(400);
  });

  it('joins two islands 40-58 m apart with a walkable path just above the sea', () => {
    const w = matchWorld();
    const { a, b, m, ax } = find(w, 40, 58, (_ha, _hb, mids) => mids.slice(2, 7).every((h) => h < -60));
    w.units.spells.land(SPELL_BRIDGE, 0, P(w, a), P(w, b));
    run(w, LAND.bridge.riseTicks + 2);
    const hs = along(w, a, m, ax);
    for (const h of hs.slice(1, 10)) expect(h).toBeGreaterThanOrEqual(LAND.bridge.minCm - 5);
    const s = w.units.paths.request(b, [a], 40000);
    for (let k = 0; k < 800 && !s.done; k++) w.units.paths.step();
    expect(s.pathFrom(a)).not.toBeNull();
  });

  for (const dir of ['up', 'down'] as const)
    it(`a smooth ramp ${dir} the land from her to the target, cut and filled`, () => {
      const w = matchWorld();
      // A 4 m+ climb over 25-40 m of dry, bumpy land.
      const f = find(w, 25, 40, (ha, hb, mids) => Math.abs(hb - ha) >= 400 && mids.every((h) => h > 60) && (dir === 'up' ? hb > ha : hb < ha));
      const { a, b, m, ax } = f;
      const ha = H(w, a), hb = H(w, b);
      w.units.spells.land(SPELL_BRIDGE, 0, P(w, a), P(w, b));
      run(w, LAND.bridge.riseTicks + 2);
      const hs = along(w, a, m, ax);
      // Close to the straight ramp between the two ends (a grid cell's slack), and never going back the other way.
      for (let k = 1; k < 10; k++) expect(Math.abs(hs[k] - (ha + ((hb - ha) * k) / 10))).toBeLessThan(Math.abs(hb - ha) / 10 + 60);
      for (let k = 1; k < 10; k++) expect(dir === 'up' ? hs[k + 1] - hs[k] : hs[k] - hs[k + 1]).toBeGreaterThan(-40);
    });

  it('the same cast gives the same world', () => {
    const go = (): number => {
      const w = matchWorld();
      const c = callerOf(w);
      w.units.spells.land(SPELL_BRIDGE, 0, c.p, off(c.p, 45, 1, 0.3, 0));
      run(w, LAND.bridge.riseTicks + 4);
      return w.checksum();
    };
    expect(go()).toBe(go());
  });
});
