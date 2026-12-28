/**
 * Spell book, batch 6 (great): Last Gathering, Swallowed Sun.
 */
import { BUILD } from '../src/sim/economy';
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt } from '../src/sim/cube';
import { ALIVE, CALLER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { LAND, SPELL_GATHER, SPELL_SUN, Spells, unitsCm } from '../src/sim/spells';

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 10, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 6, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.issue({ kind: 'spawnCaller', village: 1 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World, v = 0): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v)!;
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};

describe('spell book batch 6: Last Gathering', () => {
  it('puts every tribe\'s people in the ring between the villages; they fight until one tribe is left', () => {
    const w = matchWorld();
    const c = callerOf(w);
    w.issue({ kind: 'spawnAt', village: 0, target: [c.p[0], c.p[1], c.p[2]], count: 6, role: ROLE_SHIELD });
    w.step();
    w.units.spells.land(SPELL_GATHER, 0, c.p, c.p);
    const G = w.units.gathering!;
    expect(G).not.toBeNull();
    const a = w.units.villagePos(0), b = w.units.villagePos(1);
    expect(Math.abs(dist(G.at, a) - dist(G.at, b))).toBeLessThan(unitsCm(5000)); // (step 167: on the open ground nearest to halfway)
    const inRing = w.units.list.filter((u) => u.gathered);
    expect(inRing.some((u) => u.village === 0)).toBe(true);
    expect(inRing.some((u) => u.village === 1)).toBe(true);
    for (const u of inRing) expect(dist(u.p, G.at)).toBeLessThan(unitsCm(LAND.gather.ringCm + 600));
    let k = 0;
    while (G.winner === -1 && k++ < 3000) w.step();
    expect(G.winner).toBe(0);
    expect(w.units.list.some((u) => u.gathered)).toBe(false);
  });
});

describe('spell book batch 6: Swallowed Sun', () => {
  it('halves the other tribes\' income and sight for its time; not the caster\'s', () => {
    const w = matchWorld();
    const c = callerOf(w);
    run(w, 20);
    const S = w.units.spells;
    const inc0 = S.tribes[0].income, inc1 = S.tribes[1].income;
    expect(inc1).toBeGreaterThan(0);
    S.land(SPELL_SUN, 0, c.p, c.p);
    run(w, 11);
    expect(S.tribes[0].income).toBe(inc0);
    expect(S.tribes[1].income).toBe(Math.trunc((Math.trunc((Spells.income(S.tribes[1].from) * (100 - BUILD.lightPct)) / 100) * LAND.sun.incomePct) / 100));
    const eyes = w.eyes();
    const theirs = eyes.find((e) => e.tribe === 1)!;
    const mine = eyes.find((e) => e.tribe === 0)!;
    w.units.spells.sun = null;
    const after = w.eyes();
    expect(theirs.sightM * 2).toBeLessThanOrEqual(after.find((e) => e.point === theirs.point && e.tribe === 1)!.sightM + 1);
    expect(mine.sightM).toBe(after.find((e) => e.point === mine.point && e.tribe === 0)!.sightM);
    void inc1; void ALIVE;
  });

  it('the same casts give the same game', () => {
    const play = (): number => {
      const w = matchWorld(7);
      const c = callerOf(w);
      w.issue({ kind: 'spellTest', village: 0, on: true });
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_SUN, target: c.p });
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_GATHER, target: c.p });
      run(w, 400);
      return w.checksum();
    };
    expect(play()).toBe(play());
  });
});
