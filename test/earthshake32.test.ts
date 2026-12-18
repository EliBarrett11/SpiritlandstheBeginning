/**
 * Step 32: Earthshake, the coordinator's design with Elliott's change: an 8 s quake over 20 m in waves (people thrown
 * down again and again, those at the middle hurt, buildings shaken hard, trees toppled), and at the middle deep jagged
 * rifts torn open for good, splitting any building there (one, or two standing close together).
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, SPHERE_UNITS } from '../src/sim/cube';
import { DESTROYED, HUT } from '../src/sim/buildings';
import { CALLER, DOWN, unitsFromCm, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_QUAKE, Spells } from '../src/sim/spells';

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

const hutAt = (w: World, id: number): V => { const b = w.buildings.byId(id)!; return P(w, w.units.graph.idOf[b.face][b.j * 105 + b.i]); };

describe('step 32: Earthshake', () => {
  it('the table: cast 1.5 s, 8 s of waves over 20 m, rifts 3 arms deep', () => {
    expect(SPELLS[SPELL_QUAKE].castTicks).toBe(15);
    expect(LAND.quake.ticks).toBe(80);
    expect(LAND.quake.radiusCm).toBe(1000);
    expect(LAND.quake.riftArms).toBe(3);
  });

  it('waves: people in it are thrown down again and again, those at the middle are hurt', () => {
    const w = matchWorld();
    const { at } = rivalHuts(w);
    const b0 = new Set(w.units.list.map((u) => u.id));
    w.issue({ kind: 'spawnAt', village: 1, target: at, count: 6, role: 0 });
    w.step();
    const them = w.units.list.filter((u) => !b0.has(u.id));
    w.issue({ kind: 'holdGround', ids: them.map((u) => u.id), on: true });
    w.step();
    const hp0 = new Map(them.map((u) => [u.id, u.hp]));
    w.units.spells.land(SPELL_QUAKE, 0, callerOf(w).p, at);
    const falls = new Map<number, number>(them.map((u) => [u.id, 0]));
    const was = new Map(them.map((u) => [u.id, u.state]));
    run(w, LAND.quake.ticks, () => {
      for (const u of them) {
        if (u.state === DOWN && was.get(u.id) !== DOWN) falls.set(u.id, falls.get(u.id)! + 1);
        was.set(u.id, u.state);
      }
    });
    const most = Math.max(...falls.values());
    expect(most).toBeGreaterThanOrEqual(3);
    const mid = them.filter((u) => dist(u.p, at) < unitsFromCm(LAND.quake.centreCm));
    expect(mid.some((u) => u.hp < hp0.get(u.id)!)).toBe(true);
  });

  it('rifts: deep jagged cracks at the middle, for good; a Hut there is split and destroyed', () => {
    const w = matchWorld();
    const { huts } = rivalHuts(w);
    const at = hutAt(w, huts[0]);
    const S = w.units.spells;
    S.land(SPELL_QUAKE, 0, callerOf(w).p, at);
    const before = S.quakes[0];
    // (The rift a preview would draw is the same as the cast's.)
    expect(Spells.rift(w.units.graph, at, before.id).pts).toEqual(before.rift);
    expect(before.arms.length).toBe(LAND.quake.riftArms * 2);
    expect(before.rift.length).toBeGreaterThan(10);
    const pts = before.rift;
    const h0 = pts.map((p) => H(w, p));
    // The arms reach out about riftLenCm.
    const far = Math.max(...before.rift.map((p) => dist(P(w, p), at)));
    expect(metres(far)).toBeGreaterThan(6);
    expect(metres(far)).toBeLessThan(12);
    run(w, LAND.quake.ticks + 20);
    expect(w.buildings.byId(huts[0])!.state).toBe(DESTROYED);
    const deep = pts.filter((p, i) => h0[i] - H(w, p) >= LAND.quake.riftDepthCm - 100).length;
    expect(deep).toBeGreaterThan(pts.length * 0.8);
    run(w, 900);
    const still = pts.filter((p, i) => h0[i] - H(w, p) >= LAND.quake.riftDepthCm - 100).length;
    expect(still).toBe(deep);
  });

  it('two Huts standing close together: both split', () => {
    const w = matchWorld(3);
    const ids = w.buildings.list.filter((b) => b.type === HUT && b.state !== DESTROYED).map((b) => b.id);
    let pair: [number, number] | null = null, best = Infinity;
    for (const a of ids) for (const b of ids) if (a < b) { const d = dist(hutAt(w, a), hutAt(w, b)); if (d < best) { best = d; pair = [a, b]; } }
    expect(pair).not.toBeNull();
    expect(metres(best)).toBeLessThan(16);
    const A = hutAt(w, pair![0]), B = hutAt(w, pair![1]);
    const m = [A[0] + B[0], A[1] + B[1], A[2] + B[2]];
    const l = Math.hypot(m[0], m[1], m[2]);
    const at: V = [Math.round((m[0] / l) * R), Math.round((m[1] / l) * R), Math.round((m[2] / l) * R)];
    w.units.spells.land(SPELL_QUAKE, 0, callerOf(w).p, at);
    run(w, LAND.quake.ticks + 20);
    expect(w.buildings.byId(pair![0])!.state).toBe(DESTROYED);
    expect(w.buildings.byId(pair![1])!.state).toBe(DESTROYED);
  });

  it('trees in it topple', () => {
    const w = matchWorld();
    const Wd = w.units.woods, g = w.units.graph;
    // The standing tree nearest the rival's middle, and the quake on it.
    const { at } = rivalHuts(w);
    let t0 = -1, bd = Infinity;
    for (let t = 0; t < Wd.state.length; t++) {
      if (Wd.uprooted[t] || Wd.state[t] === 0) continue;
      const d = dist(Wd.pos(t), at);
      if (d < bd) { bd = d; t0 = t; }
    }
    const c = Wd.pos(t0);
    const inside: number[] = [];
    Wd.forNear(g.nearest(c, g.locate(c)), c, unitsFromCm(LAND.quake.radiusCm), (t) => { if (!Wd.uprooted[t]) inside.push(t); });
    w.units.spells.land(SPELL_QUAKE, 0, callerOf(w).p, c);
    run(w, LAND.quake.ticks);
    expect(inside.filter((t) => Wd.uprooted[t]).length).toBeGreaterThan(inside.length / 3);
  });

  it('the same cast gives the same game', () => {
    const play = (): number => {
      const w = matchWorld(5);
      const { at } = rivalHuts(w);
      w.units.spells.land(SPELL_QUAKE, 0, callerOf(w).p, at);
      run(w, 140);
      return w.units.checksum();
    };
    expect(play()).toBe(play());
  });
});
