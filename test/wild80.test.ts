/**
 * Step 80 (Elliott): wild men in matches. Nomad bands of grey Wanderers placed fairly at the start, resting and
 * hopping about, keeping clear of buildings, leaning towards the side that is behind, new bands walking in, and
 * Call of Kin never taking a tribe past its population limit.
 * Step 209: every side's own camps, one free Call of Kin, new camps early on, smoke, the camps on the map.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { pointIndex, SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, ORDER_WANDER, ROLE_KIN, ROLE_WANDERER, unitsFromCm } from '../src/sim/units';
import { LAND, SPELL_CALL } from '../src/sim/spells';
import { DESTROYED } from '../src/sim/buildings';
import { Wild, WILD, WILD_FEW, WILD_MANY, WILD_NORMAL } from '../src/sim/wild';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { runDuel } from '../src/ai/duel';
import { campsSeen, HerdMemory } from '../src/ui/herdMemory';

const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / SPHERE_UNITS) * PLANET_RADIUS_M;

function match(seed: number, wild: number, villages = [0, 1], popCap?: number, kin = 12): World {
  const w = new World(seed);
  for (const v of villages) {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.step();
  w.issue({ kind: 'startMatch', villages, popCap, wild });
  w.step();
  return w;
}
const wildMen = (w: World) => w.units.list.filter((u) => u.role === ROLE_WANDERER && u.state === ALIVE);

describe('wild men (step 80)', () => {
  it('band counts by level and tribes', () => {
    expect([2, 3, 4].map((n) => Wild.bandsFor(WILD_NORMAL, n))).toEqual([8, 12, 16]);
    expect([2, 3, 4].map((n) => Wild.bandsFor(WILD_FEW, n))).toEqual([5, 9, 12]);
    expect([2, 3, 4].map((n) => Wild.bandsFor(WILD_MANY, n))).toEqual([12, 18, 24]);
  });

  it('none without the setting (tools, duels and the test range keep their worlds)', () => {
    const w = match(3, 0);
    expect(w.wild.bands.length).toBe(0);
    expect(wildMen(w).length).toBe(0);
  });

  for (const seed of [1, 2, 5]) {
    it(`seed ${seed}: bands placed fairly, away from buildings, counted by nobody`, () => {
      const w = match(seed, WILD_NORMAL);
      expect(w.wild.bands.length).toBe(8);
      const centres = [0, 1].map((v) => w.units.villagePos(v));
      // Each side has three camps of five at about 60, 90 and 120 m, nearer to it than to the other side.
      for (let k = 0; k < 2; k++) {
        const own = w.wild.bands.filter((b) => b.home === k);
        expect(own.map((b) => b.ids.length)).toEqual([5, 5, 5]);
        own.forEach((b, n) => {
          expect(Math.abs(metres(b.camp, centres[k]) - [60, 90, 120][n])).toBeLessThan(10);
          expect(metres(b.camp, centres[1 - k])).toBeGreaterThan(metres(b.camp, centres[k]));
        });
      }
      // The large ones lie as far from the one as from the other.
      const mid = w.wild.bands.filter((b) => b.home < 0);
      expect(mid.length).toBe(2);
      for (const b of mid) {
        expect(b.ids.length).toBeGreaterThanOrEqual(WILD.midMin);
        expect(b.ids.length).toBeLessThanOrEqual(WILD.midMax);
        const [x, y] = centres.map((c) => metres(b.camp, c));
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(99);
        expect(Math.abs(x - y)).toBeLessThan(Math.max(x, y) * 0.36);
      }
      // The middle is free for the fire.
      for (const b of w.wild.bands) for (const id of b.ids) expect(metres(w.units.byId(id)!.p, b.camp)).toBeGreaterThan(1.25);
      // Nobody near a building.
      const g = w.units.graph;
      for (const b of w.wild.bands)
        for (const bd of w.buildings.list) {
          if (bd.state === DESTROYED) continue;
          const pt = g.idOf[bd.face][pointIndex(bd.i, bd.j)];
          if (pt < 0) continue;
          expect(metres(b.camp, [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]])).toBeGreaterThan(b.home < 0 ? 45 : 27);
        }
      for (let k = 0; k < 15; k++) w.step();
      for (const v of [0, 1]) expect(w.units.population[v]).toBe(w.units.list.filter((u) => u.village === v && u.type === 0 && u.state === ALIVE && u.role !== ROLE_WANDERER).length);
      expect(wildMen(w).length).toBeGreaterThanOrEqual(46);
    });
  }

  it('bands rest, then move on together; they never join village life or work', () => {
    const w = match(2, WILD_NORMAL);
    const camps0 = w.wild.bands.map((b) => [...b.camp]);
    let sat = 0;
    // Step 209: the sides' own camps stay for the first ten minutes.
    const own = w.wild.bands.filter((b) => b.home >= 0);
    for (let k = 0; k < WILD.holdTicks + 2400; k++) {
      w.step();
      if (k === WILD.holdTicks - 100) for (const b of own) expect(metres(b.camp, camps0[w.wild.bands.indexOf(b)])).toBeLessThan(1);
      if (k === 50) sat = wildMen(w).filter((u) => u.wildSit).length;
    }
    expect(sat).toBeGreaterThan(wildMen(w).length / 3);
    const moved = w.wild.bands.filter((b, i) => metres(b.camp, camps0[i]) > 10).length;
    expect(moved).toBeGreaterThanOrEqual(4);
    for (const u of wildMen(w)) {
      expect(u.order === ORDER_WANDER).toBe(false);
      expect(u.job).toBe(0);
    }
    // Still together: each band's men within 25 m of its camp once resting.
    for (const b of w.wild.bands) {
      if (b.state !== 0) continue;
      for (const id of b.ids) expect(metres(w.units.byId(id)!.p, b.camp)).toBeLessThan(30);
      expect(Math.min(...b.ids.map((id) => metres(w.units.byId(id)!.p, b.camp)))).toBeGreaterThan(0.9);
    }
  });

  it('leans towards the side that is behind, and stops outside its land', () => {
    const w = match(1, WILD_NORMAL, [0, 1], undefined, 12);
    // Side 1 booms: 20 more people.
    w.issue({ kind: 'spawnAt', village: 1, target: w.units.villagePos(1), count: 20, role: ROLE_KIN });
    const home0 = w.units.villagePos(0);
    const before = w.wild.bands.map((b) => metres(b.camp, home0)).reduce((a, b) => a + b, 0);
    for (let k = 0; k < WILD.holdTicks + WILD.driftEvery * 6; k++) w.step();
    expect(w.wild.drift).toBe(0);
    const after = w.wild.bands.map((b) => metres(b.camp, home0)).reduce((a, b) => a + b, 0);
    expect(after).toBeLessThan(before - 60);
  });

  const lose = (w: World, bands: { ids: number[] }[]): void => { for (const b of bands) for (const id of b.ids) w.units.byId(id)!.role = ROLE_KIN; };

  it('early on a new camp comes to each side that called one, within two minutes (step 209)', () => {
    const w = match(2, WILD_NORMAL);
    lose(w, w.wild.bands.filter((b) => b.home === 0).slice(0, 1));
    lose(w, w.wild.bands.filter((b) => b.home === 1).slice(0, 2));
    while (w.tick < WILD.earlyEvery + 5) w.step();
    const count = (v: number): number => w.wild.bands.filter((b) => b.home === v).length;
    expect([count(0), count(1)]).toEqual([3, 2]);
    while (w.tick < WILD.earlyEvery * 2 + 5) w.step();
    expect([count(0), count(1)]).toEqual([3, 3]);
    for (const b of w.wild.bands) if (b.home >= 0) expect(metres(b.camp, w.units.villagePos(b.home))).toBeLessThan(metres(b.camp, w.units.villagePos(1 - b.home)));
  });

  it('later new bands walk in one at a time while there are fewer than at the start', () => {
    const w = match(2, WILD_NORMAL);
    const start = w.wild.bands.length;
    while (w.tick < WILD.earlyTicks + 5) w.step();
    const before = w.wild.arrivals;
    lose(w, w.wild.bands.slice(0, 2));
    while (w.tick < WILD.earlyTicks + WILD.arriveEvery * 2 + 5) w.step();
    expect(w.wild.arrivals - before).toBe(2);
    expect(w.wild.bands.length).toBe(start);
  });

  it('camps lie on gentle ground, at the start and after a move (step 209)', () => {
    // (Seed 7 has cliffs: bands used to camp on their faces and edges.)
    const w = match(7, WILD_NORMAL), g = w.units.graph;
    const h = (p: number): number => (w.units as unknown as { heightAt: (p: number) => number }).heightAt(p);
    const steepest = (c: readonly number[]): number => {
      const p = g.nearest(c, g.locate(c)), at = (k: number): number[] => [g.pos[k * 3], g.pos[k * 3 + 1], g.pos[k * 3 + 2]];
      let most = 0;
      for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) most = Math.max(most, Math.abs(h(g.nList[k]) - h(p)) / 100 / metres(at(g.nList[k]), at(p)));
      return most;
    };
    expect(w.wild.bands.length).toBe(8);
    for (const b of w.wild.bands) expect(steepest(b.camp)).toBeLessThan(0.37);
    while (w.tick < WILD.holdTicks + 2400) w.step();
    for (const b of w.wild.bands) if (b.state === 0) expect(steepest(b.camp)).toBeLessThan(0.37);
  });

  it('a camp moves off when someone builds right up to it (step 209)', () => {
    const w = match(1, WILD_NORMAL);
    const b = w.wild.bands.find((x) => x.home === 0)!, camp = [...b.camp];
    const near = w.wild as unknown as { clearOfBuildings: (p: readonly number[], u: unknown, bs: unknown, cm: number) => boolean };
    const real = near.clearOfBuildings.bind(w.wild);
    near.clearOfBuildings = (p, u, bs, cm) => metres(p, camp) * 100 > cm && real(p, u, bs, cm);
    for (let k = 0; k < 900; k++) w.step();
    expect(metres(b.camp, camp)).toBeGreaterThan(18);
    expect(b.state).toBe(0);
  });

  it('every tribe starts with one Call of Kin, only with Wanderers in the match (step 209)', () => {
    const w = match(1, WILD_NORMAL), none = match(1, 0);
    for (const v of [0, 1]) {
      expect(w.units.spells.tribes[v].charges[SPELL_CALL]).toBe(1);
      expect(none.units.spells.tribes[v].charges[SPELL_CALL]).toBe(0);
    }
    // It is enough to bring the nearest camp home in the first minute and a half.
    const me = w.units.list.find((u) => u.type === CALLER && u.village === 0)!, b = w.wild.bands.find((x) => x.home === 0)!, ids = [...b.ids];
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_CALL, target: b.camp });
    for (let k = 0; k < 900; k++) w.step();
    expect(ids.filter((id) => w.units.byId(id)!.role === ROLE_KIN && w.units.byId(id)!.village === 0)).toHaveLength(5);
    expect(w.units.spells.tribes[0].charges[SPELL_CALL]).toBe(0);
  });

  it('a camp shows on the map once seen and not by its smoke, fades when lost sight of and goes once its place is seen empty (step 209)', () => {
    const w = match(1, WILD_NORMAL), M = new HerdMemory();
    const n = w.wild.bands.length, look = (sees: boolean): void => campsSeen(M, w.wild.bands, (id) => w.units.byId(id), () => sees);
    look(false);
    expect(M.sights.size).toBe(0);
    look(true);
    expect([...M.sights.values()].filter((s) => s.now)).toHaveLength(n);
    look(false);
    expect([...M.sights.values()].filter((s) => !s.now)).toHaveLength(n);
    w.wild.bands.splice(0, w.wild.bands.length);
    look(false);
    expect(M.sights.size).toBe(n);
    look(true);
    expect(M.sights.size).toBe(0);
  });

  it('Call of Kin never takes a tribe past its population limit', () => {
    const w = match(2, WILD_NORMAL, [0, 1], 14, 12);
    for (let k = 0; k < 12; k++) w.step();
    const me = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    w.issue({ kind: 'spellTest', village: 0, on: true });
    const band = [...w.wild.bands].sort((a, b) => metres(a.camp, me.p) - metres(b.camp, me.p))[0];
    expect(band.ids.length).toBeGreaterThanOrEqual(3);
    // Put her next to the band, then call.
    w.issue({ kind: 'warp', ids: [me.id], target: [band.camp[0], band.camp[1], band.camp[2]] });
    w.step();
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_CALL, target: band.camp });
    for (let k = 0; k < 120 + LAND.call.kneelTicks; k++) w.step();
    const pop = w.units.list.filter((u) => u.village === 0 && u.state === ALIVE && u.type === 0 && u.role !== ROLE_WANDERER).length;
    expect(pop).toBe(14);
    expect(band.ids.length).toBeGreaterThan(0); // the rest stay wild
  });

  it('is deterministic', () => {
    const a = match(5, WILD_NORMAL), b = match(5, WILD_NORMAL);
    for (let k = 0; k < 1500; k++) { a.step(); b.step(); }
    expect(a.checksum()).toBe(b.checksum());
    expect(unitsFromCm(100)).toBeGreaterThan(0);
  });
});

describe('wild men and the rival AI (step 80)', () => {
  it('knows no camp its people have not seen, and sends one Kin at a time to look for them (step 268)', () => {
    const went = new Set<number>();
    let calls = 0, most = 0;
    runDuel(3, 1500, [2, 2], [0, 1], (w, rivals) => {
      const r = rivals[0] as unknown as { wildMem: Map<number, { p: number[]; at: number }>; seeker: { who: number; walks: number } | null };
      for (const [id, x] of r.wildMem) if (x.at === w.tick) expect(w.vision.explored[0][w.units.byId(id)!.point]).toBe(1);
      if (r.seeker?.who) went.add(r.seeker.who);
      most = Math.max(most, r.seeker?.walks ?? 0);
      calls = w.units.spells.tribes[0].charges[SPELL_CALL];
    }, WILD_NORMAL);
    expect(most).toBeGreaterThan(1);
    expect(went.size).toBeGreaterThan(0);
    expect(went.size).toBeLessThan(most);
    expect(calls).toBe(0); // (It found one and called.)
  }, 60000);
  // Step 209: every strength uses the one it starts with, and those that charge it go on calling.
  for (const [level, least] of [[0, 5], [1, 5], [2, 10], [3, 10], [4, 10]] as const)
    it(`a rival of strength ${level} calls the camps near its home`, () => {
      const ids = new Set<number>();
      let called = 0;
      runDuel(5, 6000, [level, level], [0, 1], (w) => {
        for (const u of w.units.list) if (u.role === ROLE_WANDERER) ids.add(u.id);
        called = [...ids].map((id) => w.units.byId(id)).filter((u) => u && u.role !== ROLE_WANDERER && u.village === 0).length;
      }, WILD_NORMAL);
      expect(called).toBeGreaterThanOrEqual(least);
    }, 180000);
});
