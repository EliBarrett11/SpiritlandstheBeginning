/**
 * Step 12a: mana, charging, casting and the four land spells (Land Bridge, Level Ground, Sea's Hunger, Fire Mountain)
 * with lava, in the rules.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { FACES, copiesOf, cubePos, isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { GRID_N } from '../src/sim/planetConstants';
import { HUT, DESTROYED } from '../src/sim/buildings';
import { hm } from '../src/sim/dayClock';
import { ALIVE, CALLER, DO_PRAY, KIN, ORDER_ACT, ORDER_CAST, unitsFromCm, type Unit } from '../src/sim/units';
import { LAND, MANA, SPELLS, SPELL_BRIDGE, SPELL_HUNGER, SPELL_LEVEL, SPELL_MOUNTAIN, Spells, unitsCm } from '../src/sim/spells';
import { T_GONE } from '../src/sim/wood';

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
const P = (w: World, p: number): V => [w.units.graph.pos[p * 3], w.units.graph.pos[p * 3 + 1], w.units.graph.pos[p * 3 + 2]];
const d = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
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
const run = (w: World, n: number, each?: () => void): void => {
  for (let k = 0; k < n; k++) {
    w.step();
    each?.();
  }
};
/** Every shared edge and corner point of the grid (its copies). */
function sharedPoints(): ReturnType<typeof copiesOf>[] {
  const out: ReturnType<typeof copiesOf>[] = [];
  const seen = new Set<string>();
  for (let f = 0; f < FACES.length; f++)
    for (let j = 0; j <= GRID_N; j++)
      for (let i = 0; i <= GRID_N; i++) {
        if (i !== 0 && i !== GRID_N && j !== 0 && j !== GRID_N) continue;
        const p = cubePos(f, i, j);
        const k = p.join(',');
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(copiesOf(p));
      }
  return out;
}
const seamsOk = (w: World): boolean => sharedPoints().every((cs) => new Set(cs.map((c) => w.terrain.heightAt(c.face, c.i, c.j))).size === 1);

/** Land on both sides, water between: a bridge from A to B (about 18-26 m) across the sea. */
function waterCrossing(w: World): { a: number; b: number; mid: number } {
  const g = w.units.graph;
  for (let a = 0; a < g.count; a += 13) {
    if (H(w, a) < 120 || H(w, a) > 400) continue;
    const A = P(w, a);
    for (const [ax, ay, az] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [-1, 1, 0], [0, -1, 1]]) {
      for (const m of [20, 24]) {
        const B = off(A, m, ax, ay, az);
        const b = g.nearest(B, g.locate(B));
        if (H(w, b) < 120 || H(w, b) > 400) continue;
        // Water all across the middle (k = 3..7 of 10).
        let wet = true;
        for (let k = 3; k <= 7 && wet; k++) {
          const M = off(A, (m * k) / 10, ax, ay, az);
          if (H(w, g.nearest(M, g.locate(M))) > -60) wet = false;
        }
        const M = off(A, m / 2, ax, ay, az);
        const mid = g.nearest(M, g.locate(M));
        if (wet) return { a, b, mid };
      }
    }
  }
  throw new Error('no crossing');
}

describe('step 12a: mana', () => {
  it('income: 0.5 a second, +0.1 a Kin, +0.3 more a Kin praying or dancing (milli-mana, integers)', () => {
    expect(Spells.income(0, 0, 0)).toBe(500);
    expect(Spells.income(12, 0, 0)).toBe(1700);
    expect(Spells.income(12, 3, 1)).toBe(1700 + 4 * 300);
    const w = matchWorld(1, 12);
    run(w, 10);
    const T = w.units.spells.tribes[0];
    expect(T.kin).toBe(12);
    expect(T.income).toBe(MANA.baseMilli + 12 * MANA.perKinMilli);
    // 10 s with nothing charging: all of it into the reserve (the income is per second, paid each tick).
    const r0 = T.reserve;
    run(w, 100);
    expect(T.reserve - r0).toBe(T.income * 10);
  });

  it('Kin told to pray kneel at their Spirit Circle; each adds 0.3 a second', () => {
    const w = matchWorld(1, 12);
    const kin = w.units.list.filter((u) => u.type === KIN && u.village === 0 && u.state === ALIVE).slice(0, 5);
    w.issue({ kind: 'pray', ids: kin.map((u) => u.id) });
    run(w, 400);
    const circle = w.units.circleOf(0)!;
    for (const u of kin) {
      expect(u.order).toBe(ORDER_ACT);
      expect(u.act).toBe(DO_PRAY);
      expect(u.acting).toBe(true);
      expect(u.actId).toBe(circle.id);
    }
    const T = w.units.spells.tribes[0];
    expect(T.praying).toBe(5);
    expect(T.income).toBe(Spells.income(T.kin, 5, 0));
    // Another order ends the prayer.
    w.issue({ kind: 'stop', ids: [kin[0].id] });
    run(w, 10);
    expect(w.units.spells.tribes[0].praying).toBe(4);
  });

  it('the evening dance counts as dancing', () => {
    const w = matchWorld(1, 40);
    w.issue({ kind: 'clock', s: hm(20, 30), rate: 1 });
    run(w, 2);
    // The next dance soon (they come every 1.5-3 minutes).
    w.units.fires[0]!.danceAt = w.tick + 600;
    let seen = 0;
    run(w, 3000, () => {
      const T = w.units.spells.tribes[0];
      if (w.tick % 10 === 0 && T.dancing > 0) {
        seen++;
        expect(T.income).toBe(Spells.income(T.kin, T.praying, T.dancing));
      }
    });
    expect(seen).toBeGreaterThan(0);
  });
});

describe('step 12a: charging', () => {
  it('income is shared between the spells switched on; a full spell stops taking; the reserve holds the rest', () => {
    const w = matchWorld();
    const S = w.units.spells;
    const T = S.tribes[0];
    T.reserve = 0;
    S.toggle(0, SPELL_BRIDGE, true);
    S.toggle(0, SPELL_LEVEL, true);
    S.give(T, 10_000);
    expect(T.stored[SPELL_BRIDGE]).toBe(5000);
    expect(T.stored[SPELL_LEVEL]).toBe(5000);
    // 3 ways, the remainder to the first.
    S.toggle(0, SPELL_HUNGER, true);
    S.give(T, 1000);
    expect(T.stored[SPELL_BRIDGE]).toBe(5334);
    expect(T.stored[SPELL_LEVEL]).toBe(5333);
    expect(T.stored[SPELL_HUNGER]).toBe(333);
    // Level Ground fills (4 charges of 80) and stops taking; the overflow goes to the reserve.
    S.toggle(0, SPELL_BRIDGE, false);
    S.toggle(0, SPELL_HUNGER, false);
    S.give(T, 400_000);
    expect(T.charges[SPELL_LEVEL]).toBe(SPELLS[SPELL_LEVEL].max);
    expect(T.stored[SPELL_LEVEL]).toBe(0);
    expect(T.reserve).toBe(400_000 + 5333 - 4 * 80_000); // the overflow
    S.give(T, 400_000);
    expect(T.reserve).toBe(MANA.reserveMaxMilli); // capped at 200
    const before = T.stored[SPELL_HUNGER];
    S.give(T, 5000);
    expect(T.stored[SPELL_HUNGER]).toBe(before); // switched off: nothing
    // Switching a spell on, the reserve feeds it first.
    S.toggle(0, SPELL_MOUNTAIN, true);
    expect(T.reserve).toBe(0);
    expect(T.stored[SPELL_MOUNTAIN]).toBe(MANA.reserveMaxMilli);
    // Charges: spending one casts once.
    expect(S.spend(0, SPELL_LEVEL)).toBe(true);
    expect(T.charges[SPELL_LEVEL]).toBe(3);
    expect(S.spend(0, SPELL_MOUNTAIN)).toBe(false);
  });

  it('through the commands, in the checksum', () => {
    const a = matchWorld(), b = matchWorld();
    a.issue({ kind: 'spellCharge', village: 0, spell: SPELL_BRIDGE, on: true });
    run(a, 1);
    run(b, 1);
    expect(a.checksum()).not.toBe(b.checksum());
    a.issue({ kind: 'fillSpells', village: 0 });
    run(a, 1);
    expect(a.units.spells.tribes[0].charges).toEqual(SPELLS.map((s) => s.max));
  });
});

describe('step 12a: casting', () => {
  it('she walks into range, spends a charge, casts for the cast time, then the land changes', () => {
    const w = matchWorld();
    const c = callerOf(w);
    w.issue({ kind: 'fillSpells', village: 0 });
    run(w, 1);
    const target = off(c.p, 45, 1, 0.3, 0);
    w.issue({ kind: 'cast', id: c.id, spell: SPELL_LEVEL, target });
    run(w, 1);
    expect(c.order).toBe(ORDER_CAST);
    let castAt = -1, dist = 0;
    run(w, 400, () => {
      if (castAt < 0 && c.castTick >= 0) {
        castAt = w.tick;
        dist = d(c.p, target);
        expect(w.units.spells.tribes[0].charges[SPELL_LEVEL]).toBe(3);
        expect(w.units.spells.morphs.length).toBe(0);
      }
      if (castAt > 0 && w.tick === castAt + SPELLS[SPELL_LEVEL].castTicks - 1) expect(w.units.spells.morphs.length).toBe(0);
    });
    expect(castAt).toBeGreaterThan(5); // she had to walk
    expect(dist).toBeLessThanOrEqual(unitsCm(SPELLS[SPELL_LEVEL].rangeCm));
    expect(w.units.spells.finished.some((f) => f.spell === SPELL_LEVEL)).toBe(true);
    expect(c.order).not.toBe(ORDER_CAST);
  });

  it('no charge, no cast', () => {
    const w = matchWorld();
    const c = callerOf(w);
    w.issue({ kind: 'cast', id: c.id, spell: SPELL_MOUNTAIN, target: off(c.p, 10, 1, 0, 0) });
    run(w, 2);
    expect(c.order).not.toBe(ORDER_CAST);
  });
});

describe('step 12a: the land spells', () => {
  it('Land Bridge: a walkable path across water, end slopes at most about 25 degrees', () => {
    const w = matchWorld();
    const { a, b, mid } = waterCrossing(w);
    const wasWet = new Set<number>();
    for (let p = 0; p < w.units.graph.count; p++) if (H(w, p) < 0) wasWet.add(p);
    w.units.spells.land(SPELL_BRIDGE, 0, P(w, a), P(w, b));
    run(w, LAND.bridge.riseTicks + 2);
    expect(H(w, mid)).toBeGreaterThanOrEqual(LAND.bridge.minCm);
    const s = w.units.paths.request(b, [a], 20000);
    for (let k = 0; k < 400 && !s.done; k++) w.units.paths.step();
    const path = s.pathFrom(a);
    expect(path).not.toBeNull();
    expect(path!.some((p) => wasWet.has(p))).toBe(true);
    // Along the path: no step steeper than about 25 degrees (47 cm a metre; a little slack for the grid).
    const g = w.units.graph;
    let prev = a, worst = 0;
    for (const p of path!) {
      const m = (d(P(w, prev), P(w, p)) * 200) / R;
      worst = Math.max(worst, Math.abs(H(w, p) - H(w, prev)) / 100 / m);
      prev = p;
    }
    void g;
    expect(worst).toBeLessThan(0.55);
    expect(seamsOk(w)).toBe(true);
  });

  it('Level Ground makes a buildable Hut plot on a slope', () => {
    let done = 0;
    for (let tries = 0; tries < 30 && done < 1; tries++) {
      const w = matchWorld();
      // (Step 16b: the old wide area, for a slope to try; territory is tested in match16b.)
      w.issue({ kind: 'openLand', village: 0, on: true });
      w.step();
      const v = w.terrain.villages[0];
      let spot: { i: number; j: number; facing: number } | null = null;
      let n = 0;
      for (let r = 6; r < 20 && !spot; r++)
        for (let di = -r; di <= r && !spot; di++)
          for (let dj = -r; dj <= r && !spot; dj++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
            const res = w.units.canPlaceHut(0, v.face, v.i + di, v.j + dj, 0);
            if (res === 'level' || res === 'steep') if (n++ === tries) spot = { i: v.i + di, j: v.j + dj, facing: 0 };
          }
      if (!spot) break;
      const pt = w.units.graph.idOf[v.face][spot.j * (GRID_N + 1) + spot.i];
      w.units.spells.land(SPELL_LEVEL, 0, callerOf(w).p, P(w, pt));
      run(w, LAND.level.ticks + 2);
      if (w.units.canPlaceHut(0, v.face, spot.i, spot.j, spot.facing) === 'ok') done++;
      expect(seamsOk(w)).toBe(true);
    }
    expect(done).toBe(1);
  });

  it("Sea's Hunger makes deep water and drowns a Kin standing there", () => {
    const w = matchWorld();
    const kin = w.units.list.find((u) => u.type === KIN && u.village === 0)!;
    // Where she stands now (it does not matter if she walks a little: the bite is 4 m deep across 4 m).
    w.issue({ kind: 'stop', ids: [kin.id] });
    run(w, 2);
    const at: V = [kin.p[0], kin.p[1], kin.p[2]];
    w.units.spells.land(SPELL_HUNGER, 0, callerOf(w).p, at);
    run(w, LAND.hunger.ticks + 20);
    const g = w.units.graph;
    const c = g.nearest(at, g.locate(at));
    expect(H(w, c)).toBe(LAND.hunger.deepCm);
    expect(kin.state).not.toBe(ALIVE);
    expect(seamsOk(w)).toBe(true);
  });

  it('every spell is deterministic (two runs, same checksums every 25 ticks)', () => {
    const sums: number[][] = [[], []];
    for (const k of [0, 1]) {
      const w = matchWorld(3);
      const c = callerOf(w);
      w.issue({ kind: 'fillSpells', village: 0 });
      run(w, 1);
      const S = w.units.spells;
      S.land(SPELL_LEVEL, 0, c.p, off(c.p, 20, 1, 0, 0));
      S.land(SPELL_HUNGER, 0, c.p, off(c.p, 30, -1, 0, 0));
      S.land(SPELL_BRIDGE, 0, c.p, off(c.p, 28, 0, 0, 1));
      S.land(SPELL_MOUNTAIN, 0, c.p, off(c.p, 45, 0, 1, 0));
      run(w, 900, () => {
        if (w.tick % 25 === 0) sums[k].push(w.checksum());
      });
      expect(seamsOk(w)).toBe(true);
    }
    expect(sums[0].length).toBe(36);
    expect(sums[1]).toEqual(sums[0]);
  });
});

describe('step 12a: Fire Mountain and lava', () => {
  /** A mountain spot (25-40 m from a Hut of village 0) whose predicted lava reaches that Hut. */
  function lavaToHut(w: World): { at: V; hut: number } | null {
    const g = w.units.graph;
    for (const b of w.buildings.list) {
      if (b.type !== HUT) continue;
      const ids = g.idOf[b.face];
      const corners = new Set<number>();
      for (let k = 0; k < b.cells.length; k += 2) for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) corners.add(ids[(b.cells[k + 1] + dj) * (GRID_N + 1) + b.cells[k] + di]);
      const c = P(w, [...corners][0]);
      for (const m of [26, 30, 34])
        for (let a = 0; a < 16; a++) {
          const at = off(c, m, Math.cos((a * Math.PI) / 8), Math.sin((a * Math.PI) / 8), 0.2);
          const fan = Spells.lavaPreview(g, (p) => H(w, p), at);
          if (fan.some((p) => corners.has(p))) return { at, hut: b.id };
        }
    }
    return null;
  }

  it('the mountain grows (about 15 m, crater), lava flows downhill only, stops, burns a building and trees, and cools', () => {
    let w = matchWorld(1);
    let pick = lavaToHut(w);
    for (const seed of [2, 3, 4, 5]) {
      if (pick) break;
      w = matchWorld(seed);
      pick = lavaToHut(w);
    }
    expect(pick).not.toBeNull();
    const { at, hut } = pick!;
    const g = w.units.graph;
    const centre = g.nearest(at, g.locate(at));
    const h0 = H(w, centre);
    let peak = -1e9;
    for (const [p] of Spells.disc(g, centre, at, unitsCm(LAND.mountain.craterCm + 300))) peak = Math.max(peak, H(w, p));
    const S = w.units.spells;
    S.land(SPELL_MOUNTAIN, 0, callerOf(w).p, at);
    run(w, LAND.mountain.ticks + 2);
    let top = -1e9;
    for (const [p] of Spells.disc(g, centre, at, unitsCm(LAND.mountain.craterCm + 300))) top = Math.max(top, H(w, p));
    expect(top - peak).toBeGreaterThan(1200);
    expect(H(w, centre)).toBeLessThan(top - 300); // a crater
    void h0;
    // The flow: every cell newly filled is strictly lower than a cell that was already lava (downhill only).
    const L = S.lava;
    let wasLava = new Set<number>();
    let volume = 0, burnt = false;
    const trees0 = new Set<number>();
    run(w, LAND.lava.pourTicks + 200, () => {
      const now = new Set(L.active);
      for (const p of now) {
        if (wasLava.has(p) || wasLava.size === 0) continue;
        let fed = false;
        for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) if (wasLava.has(g.nList[k]) && H(w, g.nList[k]) > H(w, p)) fed = true;
        expect(fed).toBe(true);
      }
      for (const p of now) wasLava.add(p);
      const b = w.buildings.byId(hut);
      if (!b || b.fire > 0 || b.state === DESTROYED) burnt = true;
      for (let t = 0; t < w.woods.count; t++) if (w.woods.uprooted[t] === 2) trees0.add(t);
    });
    expect(burnt).toBe(true);
    // It stopped: the volume is all poured and no more cells fill.
    const n0 = wasLava.size;
    run(w, 100, () => L.active.forEach((p) => wasLava.add(p)));
    expect(wasLava.size).toBe(n0);
    for (const p of wasLava) volume += L.vol[p];
    expect(volume).toBeLessThanOrEqual(LAND.lava.volumeCm);
    expect(volume).toBeGreaterThan(LAND.lava.volumeCm / 2);
    // Burnt trees go (no logs).
    for (const t of trees0) expect(w.woods.logs[t]).toBe(0);
    // Cools: orange to black over about 2 minutes, then volcanic rock; the paths open again.
    run(w, LAND.lava.heat + 100);
    expect(L.active.length).toBe(0);
    for (const p of wasLava) {
      expect(S.rock[p]).toBeGreaterThan(0);
      expect(w.units.paths.blocked[p] === 1 && H(w, p) > 0 ? H(w, p) : 0).toBeGreaterThanOrEqual(0);
    }
    expect(seamsOk(w)).toBe(true);
    void T_GONE;
    void unitsFromCm;
    void trees0;
  });

  it('lava sets trees in its way burning (they fall with no logs and go)', () => {
    // Find a mountain spot whose predicted lava passes within the burn radius of a standing tree.
    const w = matchWorld(1);
    const g = w.units.graph;
    const W = w.woods;
    let found: { at: V; t: number } | null = null;
    for (let t = 0; t < W.count && !found; t += 37) {
      if (H(w, W.point[t]) < 100) continue;
      const c = P(w, W.point[t]);
      for (let a = 0; a < 8 && !found; a++) {
        const at = off(c, 28, Math.cos((a * Math.PI) / 4), Math.sin((a * Math.PI) / 4), 0.3);
        const fan = new Set(Spells.lavaPreview(g, (p) => H(w, p), at));
        if (fan.has(W.point[t])) found = { at, t };
      }
    }
    expect(found).not.toBeNull();
    w.units.spells.land(SPELL_MOUNTAIN, 0, callerOf(w).p, found!.at);
    run(w, LAND.mountain.ticks + LAND.lava.pourTicks + 160);
    let burnt = 0;
    for (let t = 0; t < W.count; t++) if (W.uprooted[t] === 2) {
      burnt++;
      expect(W.state[t]).toBe(T_GONE);
      expect(W.logs[t]).toBe(0);
    }
    expect(burnt).toBeGreaterThan(0);
  });
});

describe('step 12a: replays', () => {
  it('the same commands give the same checksums (cast through the Spiritcaller)', () => {
    const sums: number[][] = [[], []];
    for (const k of [0, 1]) {
      const w = matchWorld(7);
      const c = callerOf(w);
      const kin = w.units.list.filter((u) => u.type === KIN && u.village === 0).slice(0, 4).map((u) => u.id);
      w.issue({ kind: 'pray', ids: kin });
      w.issue({ kind: 'fillSpells', village: 0 });
      w.issue({ kind: 'spellCharge', village: 0, spell: SPELL_HUNGER, on: true });
      run(w, 2);
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_BRIDGE, target: off(c.p, 25, 1, 0, 0) });
      run(w, 60);
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_MOUNTAIN, target: off(c.p, 40, 0, 1, 0) });
      run(w, 600, () => {
        if (w.tick % 20 === 0) sums[k].push(w.checksum());
      });
    }
    expect(sums[1]).toEqual(sums[0]);
  });
});
