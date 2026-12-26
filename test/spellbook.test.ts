/**
 * Spell book, batch 0: the table, unlimited spells (the Spell Test Range), warping people and spawning them at a point.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt } from '../src/sim/cube';
import { ALIVE, CALLER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { SPELLS, SPELL_BOLT, SPELL_COUNT, SPELL_LEVEL, SPELL_PAGES, unitsCm } from '../src/sim/spells';

function matchWorld(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 8, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
/** A point m metres from `c` towards `t` along the surface (direction mix, back on the sphere). */
function toward(c: readonly number[], t: readonly number[], f: number): [number, number, number] {
  const p = [c[0] + (t[0] - c[0]) * f, c[1] + (t[1] - c[1]) * f, c[2] + (t[2] - c[2]) * f];
  const l = Math.hypot(p[0], p[1], p[2]);
  const R = Math.hypot(c[0], c[1], c[2]);
  return [Math.round((p[0] / l) * R), Math.round((p[1] / l) * R), Math.round((p[2] / l) * R)];
}

describe('spell book: the table', () => {
  it('every spell has a name, a page and sane numbers; names are unique', () => {
    expect(SPELLS.length).toBe(SPELL_COUNT);
    const names = new Set(SPELLS.map((s) => s.name));
    expect(names.size).toBe(SPELL_COUNT);
    for (const s of SPELLS) {
      expect(s.page).toBeGreaterThanOrEqual(0);
      expect(s.page).toBeLessThan(SPELL_PAGES.length);
      expect(s.cost).toBeGreaterThan(0);
      expect(s.max).toBeGreaterThan(0);
      expect(s.castTicks).toBeGreaterThan(0);
      expect(s.icon >= 0 || s.mark.length > 0).toBe(true);
    }
    // At most 6 ready spells a page (the keys Q W E R T Y).
    for (let p = 0; p < SPELL_PAGES.length; p++) expect(SPELLS.filter((s) => s.ready && s.page === p).length).toBeLessThanOrEqual(6);
  });
});

describe('spell book: the Spell Test Range', () => {
  it('unlimited: every spell full and a cast spends nothing', () => {
    const w = matchWorld();
    w.issue({ kind: 'spellTest', village: 0, on: true });
    run(w, 2);
    const T = w.units.spells.tribes[0];
    for (let s = 0; s < SPELL_COUNT; s++) expect(T.charges[s]).toBe(SPELLS[s].max);
    const me = callerOf(w);
    let casts = 0;
    for (let k = 0; k < 3; k++) {
      w.issue({ kind: 'cast', id: me.id, spell: SPELL_LEVEL, target: [me.p[0], me.p[1], me.p[2]] });
      for (let t = 0; t < SPELLS[SPELL_LEVEL].castTicks + 10; t++) {
        const before = me.castTick;
        w.step();
        if (me.castTick >= 0 && me.castTick !== before) casts++;
      }
    }
    expect(casts).toBe(3);
    expect(T.charges[SPELL_LEVEL]).toBe(SPELLS[SPELL_LEVEL].max);
  });

  it('every spell is in the book now (15c merged); a spell past the table is refused', () => {
    for (const s of SPELLS) expect(s.ready).toBe(true);
    const w = matchWorld();
    w.issue({ kind: 'spellTest', village: 0, on: true });
    run(w, 2);
    const me = callerOf(w);
    w.issue({ kind: 'cast', id: me.id, spell: SPELLS.length, target: [me.p[0], me.p[1], me.p[2]] });
    run(w, 2);
    expect(me.spell).toBe(-1);
    void SPELL_BOLT;
  });

  it('warp puts her down near the point at once, and spawnAt adds standing warriors there', () => {
    const w = matchWorld();
    const me = callerOf(w);
    const rival = w.units.list.find((u) => u.village === 1)!;
    const at = toward(rival.p, me.p, 0.15);
    w.issue({ kind: 'warp', ids: [me.id], target: at });
    w.issue({ kind: 'spawnAt', village: 1, target: at, count: 5, role: ROLE_SHIELD });
    run(w, 1);
    expect(dist(me.p, at)).toBeLessThan(unitsCm(400));
    const squad = w.units.list.filter((u) => u.village === 1 && u.role === ROLE_SHIELD);
    expect(squad.length).toBe(5);
    for (const u of squad) {
      expect(u.state).toBe(ALIVE);
      expect(dist(u.p, at)).toBeLessThan(unitsCm(800));
      for (const o of squad) if (o !== u) expect(dist(u.p, o.p)).toBeGreaterThan(unitsCm(50));
    }
    // They stay near (no village life far from home), but for following her as they knock her back (step 149: further).
    const p0 = squad.map((u) => [...u.p]);
    run(w, 50);
    squad.forEach((u, k) => expect(dist(u.p, p0[k])).toBeLessThan(unitsCm(600)));
  });

  it('the same commands give the same world (replay)', () => {
    const play = (): number => {
      const w = matchWorld(3);
      const me = callerOf(w);
      w.issue({ kind: 'spellTest', village: 0, on: true });
      w.issue({ kind: 'spawnAt', village: 1, target: [me.p[0], me.p[1], me.p[2]], count: 4, role: ROLE_SHIELD });
      run(w, 30);
      return w.checksum();
    };
    expect(play()).toBe(play());
  });
});
