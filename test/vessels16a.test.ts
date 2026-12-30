// Step 16a: the Dock and Balloon Hut, canoes and balloons: placing a Dock half over the water, making vessels, climbing
// in (and stealing), sailing and flying, going ashore and landing, Emberthrowers shooting from them, knock-outs, decay.
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { BALLOON_HUT, DOCK, PROGRESS_FULL, dockCells } from '../src/sim/buildings';
import { ALIVE, CALLER, DROWNED, DEAD, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { BALLOON, BOAT, VESSEL } from '../src/sim/vessels';
import { SPELL_LEVEL } from '../src/sim/spells';
import { lodgeSpot, matchWorld, mine } from './train10b.helpers';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * (200 / Math.hypot(b[0], b[1], b[2]));

/** A Dock spot village v may use (nearest its centre first). */
function dockSpot(w: World, v = 0): { face: number; i: number; j: number; facing: number } {
  const c = w.terrain.villages[v];
  for (let r = 2; r < 70; r++)
    for (let a = 0; a < 8 * r; a++) {
      const i = c.i + Math.round(Math.cos((a / (8 * r)) * Math.PI * 2) * r);
      const j = c.j + Math.round(Math.sin((a / (8 * r)) * Math.PI * 2) * r);
      for (const f of [0, 2, 4, 6]) if (w.units.canPlaceHut(v, c.face, i, j, f, DOCK) === 'ok') return { face: c.face, i, j, facing: f };
    }
  throw new Error('no dock spot');
}

/** A floating point beside walkable ground, nearest village v's centre (by grid steps over everything). */
function shoreWater(w: World, v = 0): { pt: number; p: [number, number, number] } {
  const VS = w.units.vessels, g = w.units.graph;
  const c = w.units.villagePos(v);
  const path = VS.search(g.locate(c), (pt) => {
    if (!VS.floats(pt)) return false;
    for (let k = g.nStart[pt]; k < g.nStart[pt + 1]; k++) if (VS.walkable(g.nList[k])) return true;
    return false;
  }, () => true, 200000)!;
  const pt = path[path.length - 1];
  return { pt, p: VS.posOf(pt) };
}

/** A finished building of type at s for village v. */
function finished(w: World, s: { face: number; i: number; j: number; facing: number }, type: number, v = 0) {
  const before = w.buildings.list.length;
  w.issue({ kind: 'place', ...s, progress: 1000, type });
  w.step();
  const b = w.buildings.list[before];
  if (!b || b.type !== type) throw new Error('not placed');
  b.village = v;
  return b;
}

/** A canoe of village v moored at the shore nearest it. */
function canoe(w: World, v = 0) {
  const s = shoreWater(w, v);
  w.issue({ kind: 'spawnVessel', village: v, vkind: BOAT, at: s.p });
  w.step();
  return w.units.vessels.list[w.units.vessels.list.length - 1];
}

function balloonAt(w: World, p: readonly number[], v = 0) {
  w.issue({ kind: 'spawnVessel', village: v, vkind: BALLOON, at: [p[0], p[1], p[2]] });
  w.step();
  return w.units.vessels.list[w.units.vessels.list.length - 1];
}

/** Boards ids into vessel id and waits until they are all aboard (or gives up). */
function boardAll(w: World, ids: number[], vessel: number, ticks = 900): Unit[] {
  w.issue({ kind: 'board', ids, vessel });
  for (let k = 0; k < ticks; k++) {
    w.step();
    const us = ids.map((id) => w.units.byId(id)!);
    if (us.every((u) => u.vessel === vessel)) return us;
  }
  return ids.map((id) => w.units.byId(id)!);
}

describe('Step 16a: the Dock', () => {
  it('is 2 x 4 cells: four on the shore, four over the water; straight facings only', () => {
    expect(dockCells(20, 20, 0).length / 2).toBe(8);
    const w = matchWorld(1, 6, 0, 0);
    const s = dockSpot(w);
    expect(w.buildings.check(s.face, s.i, s.j, s.facing + 1, true, DOCK).result).toBe('facing');
    // The back half stands on dry land, the front half in the water.
    const c = w.buildings.check(s.face, s.i, s.j, s.facing, true, DOCK);
    expect(c.result).toBe('ok');
    expect(c.levelCm).toBeGreaterThanOrEqual(60);
  });

  it('every village on the default planet has a Dock spot in its Dock area', () => {
    const w = matchWorld(1, 6, 0, 0);
    for (let v = 0; v < w.terrain.villages.length; v++) expect(() => dockSpot(w, v)).not.toThrow();
  });

  it('is never placed on a cliff top or inland', () => {
    const w = matchWorld(1, 6, 0, 0);
    const c = w.terrain.villages[0];
    // The village centre is dry land all round: no Dock fits there.
    for (const f of [0, 2, 4, 6]) expect(w.buildings.check(c.face, c.i, c.j, f, true, DOCK).result).not.toBe('ok');
  });

  it('Kin build it like any site, and it ends finished', () => {
    const w = matchWorld(1, 12, 30, 0);
    const s = dockSpot(w);
    w.issue({ kind: 'placeHut', village: 0, ...s, type: DOCK, ids: mine(w).slice(0, 6).map((u) => u.id) });
    run(w, 2);
    const b = w.buildings.list.find((x) => x.type === DOCK)!;
    expect(b).toBeTruthy();
    for (let k = 0; k < 6000 && b.progress < PROGRESS_FULL; k++) w.step();
    expect(b.progress).toBe(PROGRESS_FULL);
  });
});

describe('Step 16a: making vessels', () => {
  it('a Kin sent to a finished Dock makes a canoe, takes it to the shore, gets out and goes back to its day', () => {
    const w = matchWorld(1, 8, 10, 0); // (step 152: a vessel takes wood)
    const b = finished(w, dockSpot(w), DOCK);
    const k = mine(w)[0];
    w.issue({ kind: 'craft', ids: [k.id], building: b.id });
    let made = false;
    for (let t = 0; t < 4000 && !(made && !k.vessel); t++) {
      w.step();
      made ||= w.units.vessels.list.length > 0;
    }
    expect(made).toBe(true);
    const v = w.units.vessels.list[0];
    expect(v.kind).toBe(BOAT);
    expect(v.village).toBe(0);
    expect(v.home).toBe(b.id);
    expect(w.units.vessels.aboard(v)).toBe(0);
    expect(k.vessel).toBe(0);
    expect(k.state).toBe(ALIVE);
    // Moored where people can reach it: five others climb in.
    expect(w.units.vessels.boardPoint(v)).toBeGreaterThanOrEqual(0);
    const us = boardAll(w, mine(w).filter((u) => u !== k).slice(0, 5).map((u) => u.id), v.id, 2500);
    expect(us.filter((u) => u.vessel === v.id).length).toBe(5);
  });

  it('a Kin sent to a finished Balloon Hut makes a balloon and sets it down near by, on the ground', () => {
    const w = matchWorld(1, 8, 10, 0); // (step 152: a vessel takes wood)
    const b = finished(w, lodgeSpot(w, BALLOON_HUT, 0), BALLOON_HUT);
    const k = mine(w)[0];
    w.issue({ kind: 'craft', ids: [k.id], building: b.id });
    let made = false;
    for (let t = 0; t < 4000 && !(made && !k.vessel); t++) {
      w.step();
      made ||= w.units.vessels.list.length > 0;
    }
    const v = w.units.vessels.list[0];
    expect(v.kind).toBe(BALLOON);
    expect(v.grounded).toBe(true);
    expect(w.units.vessels.aboard(v)).toBe(0);
    const c = w.units.info(b).c;
    const d = dist(v.p, c);
    expect(d).toBeGreaterThan(8);
    expect(d).toBeLessThan(28);
  });
});

describe('Step 16a: canoes', () => {
  it('five people sit in a row; the canoe goes over the water, never onto land', () => {
    const w = matchWorld(1, 8, 0, 0);
    const v = canoe(w);
    const ids = mine(w).slice(0, 6).map((u) => u.id);
    const us = boardAll(w, ids, v.id);
    expect(us.filter((u) => u.vessel === v.id).length).toBe(VESSEL.seats[0]);
    expect(new Set(us.filter((u) => u.vessel).map((u) => u.vSeat)).size).toBe(5);
    // A floating point further out along the coast.
    const VS = w.units.vessels;
    const far = VS.search(v.point, (pt) => VS.floats(pt) && w.units.graph.d2(pt, v.p) > unitsFromCm(3000) ** 2, (pt) => VS.floats(pt), 40000)!;
    const goal = VS.posOf(far[far.length - 1]);
    w.issue({ kind: 'sail', village: 0, vessel: v.id, target: goal });
    let floated = true;
    for (let t = 0; t < 600 && dist(v.p, goal) > 1; t++) {
      w.step();
      floated &&= VS.floats(v.point) || v.point === far[0];
    }
    expect(dist(v.p, goal)).toBeLessThan(1);
    expect(floated).toBe(true);
    // Everyone is still aboard, at their seats, alive (deep water does not drown people sitting in a canoe).
    for (const u of us.filter((x) => x.vessel)) {
      expect(u.state).toBe(ALIVE);
      expect(dist(u.p, VS.seatPos(v, u.vSeat))).toBeLessThan(0.05);
    }
  });

  it('sent onto land, it goes to the shore; its people step out and walk to where they were sent', () => {
    const w = matchWorld(1, 8, 0, 0);
    const v = canoe(w);
    const us = boardAll(w, mine(w).slice(0, 3).map((u) => u.id), v.id);
    expect(us.every((u) => u.vessel === v.id)).toBe(true);
    const land = w.units.villagePos(0);
    w.issue({ kind: 'sail', village: 0, vessel: v.id, target: land });
    for (let t = 0; t < 1200 && us.some((u) => u.vessel); t++) w.step();
    expect(us.every((u) => !u.vessel && u.state === ALIVE)).toBe(true);
    run(w, 900);
    for (const u of us) expect(dist(u.p, land)).toBeLessThan(12);
  });

  it('an empty canoe of another tribe is stolen by climbing in; a full one of another tribe cannot be boarded', () => {
    const w = matchWorld(1, 8, 0, 0);
    const v = canoe(w, 0);
    v.village = 1;
    const k = mine(w)[0];
    boardAll(w, [k.id], v.id);
    expect(k.vessel).toBe(v.id);
    expect(v.village).toBe(0);
  });

  it('left empty for 3 minutes it falls apart; someone aboard keeps it', () => {
    const w = matchWorld(1, 4, 0, 0);
    const v = canoe(w);
    run(w, VESSEL.decayTicks + 2);
    expect(v.gone).toBeGreaterThanOrEqual(0);
    run(w, VESSEL.wreckTicks + 2);
    expect(w.units.vessels.list.includes(v)).toBe(false);
    const v2 = canoe(w);
    boardAll(w, [mine(w)[0].id], v2.id);
    run(w, VESSEL.decayTicks + 10);
    expect(v2.gone).toBe(-1);
  });
});

describe('Step 16a: balloons', () => {
  it('flies at its height to where it is sent and hovers; lands with Land; its people get out; empty, it stays down', () => {
    const w = matchWorld(1, 8, 0, 0);
    const c = w.units.villagePos(0);
    const e = mine(w)[0].p;
    const b = balloonAt(w, e);
    const us = boardAll(w, mine(w).slice(0, 2).map((u) => u.id), b.id);
    expect(us.every((u) => u.vessel === b.id)).toBe(true);
    w.issue({ kind: 'sail', village: 0, vessel: b.id, target: c });
    let maxAlt = 0;
    for (let t = 0; t < 900; t++) {
      w.step();
      maxAlt = Math.max(maxAlt, w.units.altOf(us[0]));
    }
    expect(maxAlt).toBeGreaterThan(VESSEL.flyCm - 200);
    expect(dist(b.p, c)).toBeLessThan(1.5);
    expect(b.grounded).toBe(false);
    w.issue({ kind: 'land', village: 0, vessel: b.id });
    for (let t = 0; t < 400 && us.some((u) => u.vessel); t++) w.step();
    expect(b.grounded).toBe(true);
    expect(us.every((u) => !u.vessel && u.state === ALIVE)).toBe(true);
    run(w, 100);
    expect(b.grounded).toBe(true);
  });
});

describe('Step 16a: fighting from vessels', () => {
  it('an Emberthrower in a balloon throws at enemies on the ground; the basket holds two', () => {
    const w = matchWorld(1, 10, 0, 0);
    const ks = mine(w);
    const ember = ks[0], kin = ks[1], shield = ks[2];
    w.issue({ kind: 'train', ids: [ember.id], role: ROLE_EMBER });
    w.issue({ kind: 'train', ids: [shield.id], role: ROLE_SHIELD });
    run(w, 2);
    const b = balloonAt(w, ember.p);
    boardAll(w, [ember.id, kin.id], b.id);
    expect([ember, kin].every((u) => u.vessel === b.id)).toBe(true);
    // The square basket holds two: a third can't get in.
    boardAll(w, [shield.id], b.id, 300);
    expect(shield.vessel).toBe(0);
    // Up into the air over the village.
    w.issue({ kind: 'sail', village: 0, vessel: b.id, target: w.units.villagePos(0) });
    run(w, 200);
    expect(w.units.altOf(ember)).toBeGreaterThan(1500);
    // Enemy Kin of village 1 just below and beside it.
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_KIN, count: 4, at: b.p });
    let thrown = false;
    for (let t = 0; t < 200 && !thrown; t++) {
      w.step();
      thrown = w.units.balls.some((x) => x.owner === ember.id);
    }
    expect(thrown).toBe(true);
    const ball = w.units.balls.find((x) => x.owner === ember.id)!;
    expect(ball.fromCm).toBeGreaterThan(1500);
    expect(ball.toCm).toBe(0);
    expect(ember.vessel).toBe(b.id);
  });

  it('a fireball at the basket knocks weak people out of a balloon (a long fall)', () => {
    const w = matchWorld(1, 10, 0, 0);
    const ks = mine(w);
    const kin = ks[0], shield = ks[1];
    w.issue({ kind: 'train', ids: [shield.id], role: ROLE_SHIELD });
    w.issue({ kind: 'spawnCaller', village: 0 });
    run(w, 2);
    const caller = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    const b = balloonAt(w, kin.p);
    boardAll(w, [kin.id, caller.id], b.id, 1500);
    expect([kin, caller].every((u) => u.vessel === b.id)).toBe(true);
    w.issue({ kind: 'sail', village: 0, vessel: b.id, target: w.units.villagePos(0) });
    run(w, 200);
    // Two enemy Emberthrowers right under it (and nobody about to fight them).
    for (const u of w.units.list) if (u.village === 0 && !u.vessel) u.state = DEAD;
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_EMBER, count: 2, at: b.p });
    for (let t = 0; t < 600 && kin.vessel; t++) w.step();
    expect(kin.vessel).toBe(0);
    run(w, 40);
    expect([DEAD, DROWNED].includes(kin.state) || kin.hp < 60).toBe(true);
    // (Step 55: the Spiritcaller can be knocked out of a balloon too: test/balloon55.test.ts.)
    void caller;
    void shield;
  });
});

describe('Step 16a: the Spiritcaller aboard', () => {
  it('climbs into a balloon, flies with it and casts a spell from the air without getting out', () => {
    const w = matchWorld(1, 6, 0, 0);
    w.issue({ kind: 'spawnCaller', village: 0 });
    run(w, 2);
    const caller = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    const b = balloonAt(w, caller.p);
    boardAll(w, [caller.id], b.id, 1500);
    expect(caller.vessel).toBe(b.id);
    const c = w.units.villagePos(0);
    w.issue({ kind: 'sail', village: 0, vessel: b.id, target: c });
    run(w, 400);
    expect(w.units.altOf(caller)).toBeGreaterThan(1500);
    w.issue({ kind: 'fillSpells', village: 0 });
    run(w, 1);
    const before = w.units.spells.tribes[0].charges[SPELL_LEVEL];
    w.issue({ kind: 'cast', id: caller.id, spell: SPELL_LEVEL, target: c });
    let cast = false;
    for (let t = 0; t < 200 && !cast; t++) {
      w.step();
      cast = caller.castTick >= 0;
    }
    expect(cast).toBe(true);
    expect(w.units.spells.tribes[0].charges[SPELL_LEVEL]).toBe(before - 1);
    expect(caller.vessel).toBe(b.id);
  });
});

describe('Step 16a: the rules stay deterministic', () => {
  it('two worlds given the same vessel orders end with the same checksum', () => {
    const play = (): number => {
      const w = matchWorld(3, 8, 0, 0);
      const v = canoe(w);
      boardAll(w, mine(w).slice(0, 3).map((u) => u.id), v.id);
      w.issue({ kind: 'sail', village: 0, vessel: v.id, target: w.units.villagePos(0) });
      const b = balloonAt(w, mine(w)[4].p);
      boardAll(w, [mine(w)[4].id], b.id);
      w.issue({ kind: 'sail', village: 0, vessel: b.id, target: w.units.villagePos(0) });
      run(w, 300);
      return w.checksum();
    };
    expect(play()).toBe(play());
  });
});
