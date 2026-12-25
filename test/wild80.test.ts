/**
 * Step 80 (Elliott): wild men in matches. Nomad bands of grey Wanderers placed fairly at the start, resting and
 * hopping about, keeping clear of buildings, leaning towards the side that is behind, new bands walking in, and
 * Call of Kin never taking a tribe past its population limit.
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
    expect([2, 3, 4].map((n) => Wild.bandsFor(WILD_NORMAL, n))).toEqual([6, 8, 10]);
    expect([2, 3, 4].map((n) => Wild.bandsFor(WILD_FEW, n))).toEqual([3, 4, 5]);
    expect([2, 3, 4].map((n) => Wild.bandsFor(WILD_MANY, n))).toEqual([9, 12, 15]);
  });

  it('none without the setting (tools, duels and the test range keep their worlds)', () => {
    const w = match(3, 0);
    expect(w.wild.bands.length).toBe(0);
    expect(wildMen(w).length).toBe(0);
  });

  for (const seed of [1, 2, 5]) {
    it(`seed ${seed}: bands placed fairly, away from buildings, counted by nobody`, () => {
      const w = match(seed, WILD_NORMAL);
      expect(w.wild.bands.length).toBe(6);
      for (const b of w.wild.bands) {
        expect(b.ids.length).toBeGreaterThanOrEqual(WILD.sizeMin);
        expect(b.ids.length).toBeLessThanOrEqual(WILD.sizeMax);
      }
      const centres = [0, 1].map((v) => w.units.villagePos(v));
      // Each side's nearest band is the same distance out (70-90 m), and nearer to it than to the other side.
      for (let k = 0; k < 2; k++) {
        const near = Math.min(...w.wild.bands.map((b) => metres(b.camp, centres[k])));
        expect(near).toBeGreaterThan(68);
        expect(near).toBeLessThan(92);
      }
      // Nobody within 50 m of a building.
      const g = w.units.graph;
      for (const b of w.wild.bands)
        for (const bd of w.buildings.list) {
          if (bd.state === DESTROYED) continue;
          const pt = g.idOf[bd.face][pointIndex(bd.i, bd.j)];
          if (pt < 0) continue;
          expect(metres(b.camp, [g.pos[pt * 3], g.pos[pt * 3 + 1], g.pos[pt * 3 + 2]])).toBeGreaterThan(45);
        }
      for (let k = 0; k < 15; k++) w.step();
      for (const v of [0, 1]) expect(w.units.population[v]).toBe(w.units.list.filter((u) => u.village === v && u.type === 0 && u.state === ALIVE && u.role !== ROLE_WANDERER).length);
      expect(wildMen(w).length).toBeGreaterThanOrEqual(18);
    });
  }

  it('bands rest, then move on together; they never join village life or work', () => {
    const w = match(2, WILD_NORMAL);
    const camps0 = w.wild.bands.map((b) => [...b.camp]);
    let sat = 0;
    for (let k = 0; k < 3000; k++) {
      w.step();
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
    }
  });

  it('leans towards the side that is behind, and stops outside its land', () => {
    const w = match(1, WILD_NORMAL, [0, 1], undefined, 12);
    // Side 1 booms: 20 more people.
    w.issue({ kind: 'spawnAt', village: 1, target: w.units.villagePos(1), count: 20, role: ROLE_KIN });
    const home0 = w.units.villagePos(0);
    const before = w.wild.bands.map((b) => metres(b.camp, home0)).reduce((a, b) => a + b, 0);
    for (let k = 0; k < WILD.driftEvery * 6; k++) w.step();
    expect(w.wild.drift).toBe(0);
    const after = w.wild.bands.map((b) => metres(b.camp, home0)).reduce((a, b) => a + b, 0);
    expect(after).toBeLessThan(before - 60);
  });

  it('new bands walk in while there are fewer than at the start', () => {
    const w = match(2, WILD_NORMAL);
    const start = w.wild.bands.length;
    // Two bands are lost (converted by someone).
    for (const b of w.wild.bands.slice(0, 2)) for (const id of b.ids) { const u = w.units.byId(id)!; u.role = ROLE_KIN; }
    for (let k = 0; k < WILD.arriveEvery * 2 + 20; k++) w.step();
    expect(w.wild.bands.length).toBe(start);
    expect(w.wild.arrivals).toBe(2);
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
  it('a Normal rival calls wild men it finds near home', () => {
    let ids: number[] = [];
    let called = 0;
    // Step 135: map 1 (on map 2 the rival switches to another spell before its first Call of Kin is ready).
    runDuel(1, 6000, [1, 1], [0, 1], (w) => {
      if (!ids.length) ids = w.units.list.filter((u) => u.role === ROLE_WANDERER).map((u) => u.id);
      called = ids.map((id) => w.units.byId(id)).filter((u) => u && u.role === ROLE_KIN && u.village >= 0).length;
    }, WILD_NORMAL);
    expect(called).toBeGreaterThan(0);
  }, 120000);
});
