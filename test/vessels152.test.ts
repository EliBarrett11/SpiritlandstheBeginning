/**
 * Step 152: canoes and balloons (Elliott 2026-12-26: "Yes fix all of those"): a Stinging Swarm empties them, balloons
 * fly at 5 m/s, Emberthrowers aboard attack a building their player points at, fleets spread out, they take wood, and
 * rivals cross the water by canoe.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { BALLOON_HUT, DOCK, HUT, LODGE_SHIELD, type Building } from '../src/sim/buildings';
import { ALIVE, DEAD, DROWNED, ORDER_MOVE, ROLE_EMBER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { BALLOON, BOAT, VESSEL, type Vessel } from '../src/sim/vessels';
import { MAGIC } from '../src/sim/spells';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { HARD, Rival } from '../src/ai/rival';
import { finishedLodge, lodgeSpot, matchWorld, mine } from './train10b.helpers';

type V = [number, number, number];
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const m = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;

/** Floating points at least `out` m from any ground people can stand on, `n` of them, `apart` m from each other. */
function openWater(w: World, n: number, apart: number): V[] {
  const VS = w.units.vessels, g = w.units.graph;
  const c = w.units.villagePos(0);
  const out: V[] = [];
  VS.search(g.locate(c), (pt) => {
    if (!VS.floats(pt) || VS.shorePoint({ point: pt, p: VS.posOf(pt) } as Vessel) >= 0) return false;
    // (Step 238: no shore to land on may still be the foot of a cliff, with shallows to stand in.)
    const beside = (q: number): number[] => [...g.nList.slice(g.nStart[q], g.nStart[q + 1])];
    if (beside(pt).flatMap(beside).flatMap(beside).some((q) => VS.walkable(q))) return false;
    const p = VS.posOf(pt);
    if (out.every((q) => m(p, q) >= apart)) out.push(p);
    return out.length >= n;
  }, () => true, 200000);
  return out;
}
function vessel(w: World, kind: number, p: readonly number[], v = 0): Vessel {
  w.issue({ kind: 'spawnVessel', village: v, vkind: kind, at: [p[0], p[1], p[2]] });
  w.step();
  return w.units.vessels.list[w.units.vessels.list.length - 1];
}
/** People of a role put straight into a vessel's seats. */
function crew(w: World, v: Vessel, role: number, n: number): Unit[] {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village: v.village, role, count: n, at: w.units.villagePos(v.village) });
  w.step();
  const us = w.units.list.filter((u) => !had.has(u.id));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  us.forEach((u, k) => (w.units as any).seat(u, v, k));
  return us;
}
function yard(w: World, type: number): Building {
  const s = type === DOCK ? new Rival(w, 0, HARD, 1)['dockPlot']()! : lodgeSpot(w, type, 0);
  const n = w.buildings.list.length;
  w.issue({ kind: 'place', ...s, progress: 1000, type });
  w.step();
  const b = w.buildings.list[n];
  b.village = 0;
  return b;
}

describe('Step 152: canoes and balloons', () => {
  it('a Stinging Swarm drives everyone out: out at sea they drown, from a balloon they fall', () => {
    const w = matchWorld(1, 4, 0, 0);
    const [sea] = openWater(w, 1, 0);
    const c = vessel(w, BOAT, sea, 1);
    const sailors = crew(w, c, ROLE_SHIELD, 5);
    const b = vessel(w, BALLOON, w.units.villagePos(1), 1);
    const flyers = crew(w, b, ROLE_SHIELD, 2);
    b.grounded = false;
    run(w, 80);
    expect(w.units.altOf(flyers[0])).toBeGreaterThan(1500);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const land = (at: readonly number[]): void => (w.units as any).swarms.push({ id: 900, village: 0, at: [...at], o: [...at], to: [...at], t0: w.tick, until: w.tick + MAGIC.swarm.ticks, rCm: MAGIC.swarm.radiusCm });
    land(c.p);
    land(b.p);
    run(w, 60);
    expect(sailors.every((u) => u.state === DROWNED)).toBe(true);
    expect(flyers.every((u) => !u.vessel && (u.state === DEAD || u.state === DROWNED))).toBe(true);
  });

  it('a balloon flies at 5 m/s', () => {
    const w = matchWorld(1, 4, 0, 0);
    const b = vessel(w, BALLOON, w.units.villagePos(0));
    crew(w, b, ROLE_SHIELD, 1);
    w.issue({ kind: 'sail', village: 0, vessel: b.id, target: w.units.villagePos(1) });
    run(w, 100);
    const p = [...b.p];
    run(w, 100);
    expect(m(b.p, p)).toBeGreaterThan(48);
    expect(m(b.p, p)).toBeLessThan(52);
  });

  it('a balloon with Emberthrowers sent at an enemy building comes within range and burns at it', () => {
    const w = matchWorld(1, 4, 0, 0);
    const hut = w.buildings.list.find((x) => x.type === HUT && w.units.villageOfSite(x) === 1) ?? null;
    let b = hut;
    if (!b) {
      const n = w.buildings.list.length;
      w.issue({ kind: 'place', ...lodgeSpot(w, HUT, 1), progress: 1000, type: HUT });
      w.step();
      b = w.buildings.list[n];
      b.village = 1;
    }
    const c = w.units.info(b).c;
    const v = vessel(w, BALLOON, w.units.villagePos(0));
    const e = crew(w, v, ROLE_EMBER, 2);
    const full = b.health;
    w.issue({ kind: 'sail', village: 0, vessel: v.id, target: c, building: b.id });
    for (let k = 0; k < 2400 && b.health === full; k++) w.step();
    expect(b.health).toBeLessThan(full);
    expect(e.every((u) => u.vessel === v.id)).toBe(true);
    expect(m(v.p, c)).toBeGreaterThan(8);
    expect(m(v.p, c)).toBeLessThan(26);
  });

  it('a fleet sent to one place spreads out, over water and at the shore', () => {
    for (const ashore of [false, true]) {
      const w = matchWorld(1, 4, 0, 0);
      const at = openWater(w, 5, 9);
      const fleet = at.slice(0, 4).map((p) => vessel(w, BOAT, p));
      fleet.forEach((v) => crew(w, v, ROLE_SHIELD, 1));
      const to = ashore ? w.units.villagePos(0) : at[4];
      for (const v of fleet) w.issue({ kind: 'sail', village: 0, vessel: v.id, target: [to[0], to[1], to[2]] });
      for (let k = 0; k < 1500 && fleet.some((v) => v.target || k < 5); k++) w.step();
      let near = Infinity;
      for (const a of fleet) for (const b of fleet) if (a !== b) near = Math.min(near, m(a.p, b.p));
      expect(near).toBeGreaterThan(VESSEL.mooringGapCm / 100 - 1);
      expect(fleet.every((v) => w.units.vessels.aboard(v) === (ashore ? 0 : 1))).toBe(true);
    }
  });

  it('a canoe takes 4 wood and a balloon 3; with too little, the Kin waits at the yard for more', () => {
    for (const [type, cost] of [[DOCK, VESSEL.wood[BOAT]], [BALLOON_HUT, VESSEL.wood[BALLOON]]] as const) {
      const w = matchWorld(1, 1, cost - 1, 0);
      w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 100 });
      const b = yard(w, type);
      const k = mine(w)[0];
      w.issue({ kind: 'craft', ids: [k.id], building: b.id });
      run(w, 2500);
      expect(w.units.vessels.list.length).toBe(0);
      expect(k.craft).toBe(b.id);
      expect(w.units.yardWood.get(b.id)).toBe(cost - 1);
      // One log more, and it is finished.
      const pile = [...w.woods.pile.keys()][0];
      w.woods.deliver(pile, 0);
      run(w, 60);
      expect(w.units.vessels.list.length).toBe(1);
      expect(w.units.yardWood.get(b.id)).toBe(0);
      expect(k.state).toBe(ALIVE);
    }
  });

  it('a full canoe sent to a coast finds its way round corners, and all five step out alive', () => {
    for (const seed of [1, 3, 5]) {
      const w = matchWorld(seed, 4, 0, 0);
      const fleet = openWater(w, 2, 12).map((p) => vessel(w, BOAT, p));
      const us = fleet.flatMap((v) => crew(w, v, ROLE_SHIELD, 5));
      const to = w.units.villagePos(1);
      for (const v of fleet) w.issue({ kind: 'sail', village: 0, vessel: v.id, target: [to[0], to[1], to[2]] });
      run(w, 5);
      if (fleet.some((v) => !v.target)) continue; // (no way over the water on this map)
      for (let k = 0; k < 2500 && us.some((u) => u.vessel); k++) w.step();
      expect(us.every((u) => !u.vessel)).toBe(true);
      run(w, 40);
      expect(us.filter((u) => u.state === DROWNED).length).toBe(0);
    }
  }, 60000);

  it('an empty canoe does not fall apart while someone is on the way to it', () => {
    const w = matchWorld(1, 4, 0, 0);
    const [sea] = openWater(w, 1, 0);
    const v = vessel(w, BOAT, sea);
    const k = mine(w)[0];
    run(w, VESSEL.decayTicks - 20);
    for (let t = 0; t < 40; t++) {
      k.board = v.id;
      k.order = ORDER_MOVE;
      k.walking = true;
      v.emptySince = w.tick - VESSEL.decayTicks - 5;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((w.units as any).vessels.boardPoint(v) < 0) break;
      w.step();
      expect(v.gone).toBe(-1);
    }
  });

  it('a Kin called out of a lodge line and back within one tick has one place in it, and is trained', () => {
    const w = matchWorld(1, 6, 30);
    const b = finishedLodge(w, LODGE_SHIELD);
    const ids = mine(w).slice(0, 3).map((u) => u.id);
    w.issue({ kind: 'trainAt', ids, lodge: b.id });
    run(w, 3);
    w.issue({ kind: 'stop', ids: [ids[0]] });
    w.issue({ kind: 'trainAt', ids: [ids[0]], lodge: b.id });
    run(w, 2);
    const line = w.units.queueOf(b.id)!.ids;
    expect(new Set(line).size).toBe(line.length);
    expect(line.length).toBe(3);
  });
});
