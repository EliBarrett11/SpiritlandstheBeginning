/**
 * Step 59: Wasting Fever (replaces Sinking Mire), the coordinator's design with Elliott's change: it never touches
 * the caster's own tribe. A sickly cloud 10 m across hangs over the target for 5 s; the sick cough, walk slower, lose
 * health over about 40 s (the weakest Kin can die), cannot work or train, and pass it to people standing close,
 * weaker each catch so it fades out. A Campfire or praying speeds recovery; the recovered are immune for a while.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CAMPFIRE, PROGRESS_FULL } from '../src/sim/buildings';
import { COMBAT } from '../src/sim/economy';
import { ALIVE, CALLER, DEAD, ORDER_CHOP, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELLS, SPELL_SICK } from '../src/sim/spells';

type V = [number, number, number];
const R = SPHERE_UNITS;

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.issue({ kind: 'spawnCaller', village: 1 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World, v = 0): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v)!;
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
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
function spawn(w: World, v: number, at: V, n: number, role: number): Unit[] {
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: v, target: at, count: n, role });
  w.step();
  return w.units.list.filter((u) => !before.has(u.id));
}
const warp = (w: World, ids: number[], at: V): void => (w.units as unknown as { warp(ids: number[], at: V): void }).warp(ids, at);
const sick = (w: World, u: Unit): boolean => u.sickT > w.tick;

describe('step 59: Wasting Fever', () => {
  it('sickens the enemies in the cloud, never her own tribe or a Spiritcaller', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    const foes = spawn(w, 1, at, 3, ROLE_SHIELD);
    const mine = spawn(w, 0, at, 2, ROLE_SHIELD);
    const foeCaller = callerOf(w, 1);
    warp(w, [foeCaller.id], at);
    w.step();
    w.units.spells.land(SPELL_SICK, 0, c.p, at);
    for (const u of foes) {
      expect(sick(w, u)).toBe(true);
      expect(u.sickPow).toBe(100);
      expect(u.sickBy).toBe(0);
    }
    run(w, 30);
    for (const u of mine) expect(u.sickT).toBe(0);
    expect(foeCaller.sickT).toBe(0);
    expect(SPELLS[SPELL_SICK].rangeCm).toBe(2500);
  });

  it('the cloud hangs for 5 s: an enemy walking in catches it, one coming after does not', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    w.units.spells.land(SPELL_SICK, 0, c.p, at);
    run(w, 10);
    const [early] = spawn(w, 1, at, 1, ROLE_SHIELD);
    w.step();
    expect(sick(w, early)).toBe(true);
    run(w, LAND.sick.cloudTicks);
    // Far from the sick one, so it cannot catch it from them.
    const far = off(at, 1, 0, 1, 0);
    warp(w, [early.id], off(at, 30, 0, 0, 1));
    const [late] = spawn(w, 1, far, 1, ROLE_SHIELD);
    run(w, 5);
    expect(late.sickT).toBe(0);
  });

  it('slows them, drains health (a full-health Kin is left weak, a hurt one dies), then they recover and are immune', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    const [a, b] = spawn(w, 1, at, 2, ROLE_KIN);
    b.hp = 20;
    warp(w, [b.id], off(at, 12, 0, 0, 1));
    w.step();
    w.units.spells.land(SPELL_SICK, 0, c.p, at);
    w.units.spells.land(SPELL_SICK, 0, c.p, [b.p[0], b.p[1], b.p[2]]);
    expect(sick(w, a) && sick(w, b)).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const top = (u: Unit): number => (w.units as any).topSpeed(u);
    const s0 = top(a);
    expect(s0).toBeGreaterThan(0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const well = (w.units as any).baseSpeed(a);
    expect(s0).toBe(Math.trunc((well * LAND.sick.slowPct) / 100));
    run(w, LAND.sick.ticks + 2);
    expect(a.state).toBe(ALIVE);
    expect(a.hp).toBeLessThan(COMBAT.hp[0] * 0.4);
    expect(b.state === DEAD || b.killed || b.hp <= 0).toBe(true);
    expect(a.sickT).toBe(0);
    expect(a.sickImm).toBeGreaterThan(w.tick);
    // Immune for a while: a new cloud does nothing.
    w.units.spells.land(SPELL_SICK, 0, c.p, [a.p[0], a.p[1], a.p[2]]);
    expect(a.sickT).toBe(0);
  });

  it('spreads to their people standing close, weaker each catch, at most twice each, and fades out', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const at = off(c.p, 20, 1, 0, 0);
    const [first] = spawn(w, 1, at, 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_SICK, 0, c.p, at);
    run(w, LAND.sick.cloudTicks + 1);
    // A crowd of theirs and of hers gathers round the sick one, out of the (gone) cloud.
    const spot = off(at, 30, 0, 1, 0);
    warp(w, [first.id], spot);
    const theirs = spawn(w, 1, spot, 10, ROLE_SHIELD);
    const mine = spawn(w, 0, spot, 4, ROLE_SHIELD);
    let maxN = 0;
    for (let k = 0; k < 200; k++) {
      w.step();
      for (const u of [first, ...theirs]) maxN = Math.max(maxN, u.sickN);
      for (const u of mine) expect(u.sickT).toBe(0);
    }
    expect(maxN).toBeLessThanOrEqual(LAND.sick.passMax);
    const caught = theirs.filter((u) => u.sickPow > 0 || u.sickImm > 0);
    expect(caught.length).toBeGreaterThan(0);
    // Weaker each catch; none at full strength.
    for (const u of caught) if (u.sickPow) expect(u.sickPow).toBeLessThan(100);
    // It fades: some strengths below passMin pass it on to no one.
    const pows = caught.map((u) => u.sickPow).filter((p) => p);
    expect(pows.some((p) => p === Math.trunc((100 * LAND.sick.passPct) / 100))).toBe(true);
  });

  it('the sick cannot work: a chopping Kin stops and takes no new job', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const k = w.units.list.find((u) => u.village === 1 && u.type !== CALLER && u.role === ROLE_KIN && u.state === ALIVE)!;
    k.order = ORDER_CHOP;
    w.units.spells.land(SPELL_SICK, 0, c.p, [k.p[0], k.p[1], k.p[2]]);
    expect(k.order).not.toBe(ORDER_CHOP);
    expect(w.units.findJob(k)).toBe(false);
  });

  it('recovers faster resting by a Campfire', () => {
    const w = matchWorld();
    const c = callerOf(w);
    const fire = w.buildings.list.find((b) => b.type === CAMPFIRE && b.progress >= PROGRESS_FULL)!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fc = (w.units as any).info(fire).c as V;
    const [byFire] = spawn(w, 1, off(fc, 3, 1, 0, 0), 1, ROLE_SHIELD);
    const [away] = spawn(w, 1, off(fc, 60, 0, 1, 0), 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_SICK, 0, c.p, [byFire.p[0], byFire.p[1], byFire.p[2]]);
    w.units.spells.land(SPELL_SICK, 0, c.p, [away.p[0], away.p[1], away.p[2]]);
    const t0 = w.tick;
    let wellAt = 0;
    for (let k = 0; k < LAND.sick.ticks && !wellAt; k++) {
      w.step();
      if (byFire.sickT === 0) wellAt = w.tick;
    }
    expect(wellAt).toBeGreaterThan(0);
    expect(wellAt - t0).toBeLessThan(LAND.sick.ticks * 0.6);
    expect(sick(w, away)).toBe(true);
  });

  it('stays deterministic (checksums match across two runs)', () => {
    const sums: number[] = [];
    for (let r = 0; r < 2; r++) {
      const w = matchWorld(3);
      const c = callerOf(w);
      const at = off(c.p, 20, 1, 0, 0);
      spawn(w, 1, at, 8, ROLE_KIN);
      w.units.spells.land(SPELL_SICK, 0, c.p, at);
      run(w, 150);
      sums.push(w.checksum());
    }
    expect(sums[0]).toBe(sums[1]);
  });
});
