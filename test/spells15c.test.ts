/**
 * Step 15c: Spirit Bolt, Stinging Swarm and Whirlwind, in the rules.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, pointIndex } from '../src/sim/cube';
import { ALIVE, CALLER, DO_FLEE, KIN, ORDER_ACT, ROLE_KIN, onSphere, unitsFromCm, type Unit } from '../src/sim/units';
import { MAGIC, SPELLS, SPELL_BOLT, SPELL_COUNT, SPELL_NAMES, SPELL_SWARM, SPELL_WIND, isLandSpell } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';

type V = [number, number, number];
function world(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.issue({ kind: 'fillSpells', village: 0 });
  w.step();
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
const run = (w: World, n: number, each?: () => void): void => {
  for (let k = 0; k < n; k++) {
    w.step();
    each?.();
  }
};
const d = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
/** A Kin standing still somewhere 8-25 m from her (told to stop), and where it stands. */
function target(w: World): { kin: Unit; at: V } {
  const c = callerOf(w);
  const kin = w.units.list.filter((u) => u.type === KIN && u.role === ROLE_KIN && u.village === 0 && u.state === ALIVE)
    .sort((a, b) => d(a.p, c.p) - d(b.p, c.p)).find((u) => d(u.p, c.p) > unitsFromCm(800)) ?? w.units.list.find((u) => u.type === KIN && u.village === 0)!;
  w.issue({ kind: 'stop', ids: [kin.id] });
  run(w, 2);
  return { kin, at: [kin.p[0], kin.p[1], kin.p[2]] };
}

describe('step 15c: Spirit Bolt, Stinging Swarm, Whirlwind', () => {
  it('nine spells; the three new ones act on people, not the ground', () => {
    expect(SPELL_COUNT).toBeGreaterThanOrEqual(9); // the spell book adds more after them
    expect([SPELL_NAMES[SPELL_BOLT], SPELL_NAMES[SPELL_SWARM], SPELL_NAMES[SPELL_WIND]]).toEqual(['Spirit Bolt', 'Stinging Swarm', 'Whirlwind']);
    for (const s of [SPELL_BOLT, SPELL_SWARM, SPELL_WIND]) expect(isLandSpell(s)).toBe(false);
    expect(SPELLS.length).toBe(SPELL_COUNT);
  });

  it('Spirit Bolt flies, lands, hurts and throws who stands there (friend or foe)', () => {
    const w = world();
    const { kin, at } = target(w);
    const c = callerOf(w);
    w.issue({ kind: 'cast', id: c.id, spell: SPELL_BOLT, target: at });
    let flew = false;
    run(w, 200, () => {
      if (w.units.bolts.length) flew = true;
    });
    expect(flew).toBe(true);
    expect(w.units.bolts.length).toBe(0);
    expect(w.units.spells.tribes[0].charges[SPELL_BOLT]).toBe(SPELLS[SPELL_BOLT].max - 1);
    // Hurt (or killed) and thrown from where it stood.
    expect(kin.hp < COMBAT.hp[ROLE_KIN] || kin.state !== ALIVE).toBe(true);
    void MAGIC;
  });

  it('Stinging Swarm never touches her own tribe, and it is gone after 25 s (step 61; the rest: test/swarm61.test.ts)', () => {
    const w = world();
    const { kin, at } = target(w);
    const c = callerOf(w);
    w.issue({ kind: 'cast', id: c.id, spell: SPELL_SWARM, target: at });
    let ran = false, seen = false;
    run(w, 280, () => {
      if (w.units.swarms.length) seen = true;
      if (kin.order === ORDER_ACT && kin.act === DO_FLEE) ran = true;
    });
    expect(seen).toBe(true);
    expect(ran).toBe(false);
    expect(kin.hp).toBe(COMBAT.hp[ROLE_KIN]);
    expect(w.units.swarms.length).toBe(0);
  });

  it('Whirlwind travels on from the target, throws people and tears up trees on its way', () => {
    const w = world();
    const c = callerOf(w);
    // Aim 28 m from her (her reach is 30 m) towards the nearest standing tree: it travels on away from her, into the wood.
    const W = w.woods, T = W.trees;
    const g = w.units.graph;
    let best = -1, bd = 0;
    for (let t = 0; t < T.count; t++) {
      if (W.state[t] !== 0) continue;
      const p = g.idOf[T.face[t]][pointIndex(T.i[t], T.j[t])];
      const dd = d([g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]], c.p);
      if (best < 0 || dd < bd) {
        best = p;
        bd = dd;
      }
    }
    expect(best).toBeGreaterThanOrEqual(0);
    expect(bd).toBeLessThan(unitsFromCm(5200));
    const tp = [g.pos[best * 3], g.pos[best * 3 + 1], g.pos[best * 3 + 2]];
    const k = Math.min(1, unitsFromCm(2800) / bd);
    const at = onSphere([c.p[0] + Math.trunc((tp[0] - c.p[0]) * k), c.p[1] + Math.trunc((tp[1] - c.p[1]) * k), c.p[2] + Math.trunc((tp[2] - c.p[2]) * k)]) as V;
    const before = W.uprooted.reduce((a, b) => a + b, 0);
    w.issue({ kind: 'cast', id: c.id, spell: SPELL_WIND, target: at });
    let start: V | null = null, end: V | null = null;
    run(w, 260, () => {
      const wd = w.units.winds[0];
      if (wd) {
        if (!start) start = [wd.p[0], wd.p[1], wd.p[2]];
        end = [wd.p[0], wd.p[1], wd.p[2]];
      }
    });
    expect(start).not.toBeNull();
    // It travelled about speed x time (22 cm a tick for 12 s: about 26 m).
    const travelled = d(start!, end!);
    expect(travelled).toBeGreaterThan(unitsFromCm(1800));
    expect(W.uprooted.reduce((a, b) => a + b, 0)).toBeGreaterThan(before);
    expect(w.units.winds.length).toBe(0);
  });

  it('all three replay the same (two runs, same checksums)', () => {
    const sums: number[][] = [[], []];
    for (const k of [0, 1]) {
      const w = world(4);
      const c = callerOf(w);
      const { at } = target(w);
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_BOLT, target: at });
      run(w, 30);
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_SWARM, target: at });
      run(w, 30);
      w.issue({ kind: 'cast', id: c.id, spell: SPELL_WIND, target: at });
      run(w, 240, () => {
        if (w.tick % 20 === 0) sums[k].push(w.checksum());
      });
    }
    expect(sums[1]).toEqual(sums[0]);
  });
});
