/** Step 294: computer tribes with mixed armies, great spells that are cast, and a way over the sea. */
import { describe, expect, it } from 'vitest';
import { GENTLE, RUTHLESS, NORMAL, Rival, RIVAL } from '../src/ai/rival';
import { HUT, LODGE_EMBER, LODGE_SHIELD, LODGE_TRUTH, STOREHOUSE, type Building } from '../src/sim/buildings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { LAND, SPELL_EMBERS, SPELL_MOUNTAIN, SPELL_QUAKE } from '../src/sim/spells';
import { ALIVE, CALLER, isWarrior, ORDER_CAST, ROLE_EMBER, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';
import { parsePlanetCode } from '../src/sim/planetSettings';
import { START_SIZES } from '../src/ui/matchSetup';
import { runDuel } from '../src/ai/duel';
import { World } from '../src/sim/world';

const m = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;

const spot = (w: World, b: Building): number[] => {
  const g = w.units.graph, p = g.at(b.face, b.i, b.j);
  return [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
};

/** A Hard Spiritcaller who has walked up to the homes of the other tribe. */
function atTheirGate(): { w: World; r: Rival; her: Unit; homes: readonly number[][] } {
  const w = new World(3);
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 2, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  const homes = w.buildings.list.filter((b) => (b.type === HUT || b.type === STOREHOUSE) && b.village === 1).map((b) => spot(w, b));
  w.issue({ kind: 'moveUnits', ids: [her.id], target: w.units.villagePos(1) });
  const near = (): number => Math.min(...homes.map((h) => m(h, her.p)));
  for (let t = 0; t < 3000 && near() > 34; t++) w.step();
  expect(near()).toBeLessThan(35);
  return { w, r: new Rival(w, 0, RUTHLESS, 1), her, homes };
}

describe('step 294: over the sea', () => {
  it('on the Four Islands an Easy tribe lands warriors at its foe\'s village too (it never crossed water before)', () => {
    const s = START_SIZES[0], landed = new Set<number>();
    runDuel(1, 18000, [GENTLE, GENTLE], [0, 1], (w, rivals) => {
      for (const x of rivals) {
        const at = w.units.villagePos(x.foe);
        for (const u of w.units.list) if (u.village === x.village && u.state === ALIVE && isWarrior(u) && m(u.p, at) < 60) landed.add(u.id);
      }
    }, 2, 1, 1, 0, [], { huts: s.huts, kin: s.kin, wood: s.wood, store: s.store }, parsePlanetCode('22203-a000000000')!.settings);
    expect(landed.size).toBeGreaterThanOrEqual(4);
  }, 240000);
});

describe('step 294: mixed armies', () => {
  it('every difficulty trains at least two kinds, Normal and Hard all three', () => {
    expect(RIVAL[GENTLE].lodges).toEqual([LODGE_SHIELD, LODGE_EMBER]);
    for (const l of [NORMAL, RUTHLESS]) expect([...RIVAL[l].lodges].sort()).toEqual([LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH].sort());
    for (const l of [GENTLE, NORMAL, RUTHLESS]) {
      expect(RIVAL[l].mix[ROLE_SHIELD]).toBeLessThanOrEqual(75);
      expect(RIVAL[l].mix[ROLE_EMBER]).toBeGreaterThanOrEqual(25);
    }
    for (const l of [NORMAL, RUTHLESS]) expect(RIVAL[l].mix[ROLE_SINGER]).toBeGreaterThanOrEqual(15);
  });
});

describe('step 294: great spells', () => {
  it('Normal and Hard know Fire Mountain and Ember Rain, and every difficulty can cross the sea', () => {
    for (const l of [NORMAL, RUTHLESS]) for (const s of [SPELL_MOUNTAIN, SPELL_EMBERS, SPELL_QUAKE]) expect(RIVAL[l].spells).toContain(s);
    for (const l of [GENTLE, NORMAL, RUTHLESS]) expect(RIVAL[l].ferry).toBeGreaterThan(0);
  });

  it('she raises a Fire Mountain under enemy homes, and is not called off while she casts', () => {
    const { w, r, her, homes } = atTheirGate();
    const T = w.units.spells.tribes[0];
    T.charges[SPELL_MOUNTAIN] = 1;
    let began = -1, at: number[] = [];
    for (let t = 0; t < 1200 && T.charges[SPELL_MOUNTAIN] > 0; t++) {
      r.step();
      w.step();
      if (her.order === ORDER_CAST && began < 0) { began = t; at = [...her.target]; }
      if (began >= 0 && T.charges[SPELL_MOUNTAIN] > 0) expect(her.order).toBe(ORDER_CAST);
    }
    expect(began).toBeGreaterThanOrEqual(0);
    expect(T.charges[SPELL_MOUNTAIN]).toBe(0);
    expect(Math.min(...homes.map((h) => m(h, at)))).toBeLessThan(LAND.mountain.radiusCm / 100 + 15);
    expect(her.state).toBe(ALIVE);
  }, 60000);
});
