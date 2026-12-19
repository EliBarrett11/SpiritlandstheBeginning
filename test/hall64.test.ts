/**
 * Step 64: the Hall of the First Ones (Elliott's design): one per map, hard for every tribe to reach (a sheer rock);
 * a Spiritcaller who prays 30 s at its altar is blessed until she dies (faster, tougher, longer reach); once a tribe.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, pointIndex, SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, CALLER, type Unit } from '../src/sim/units';
import { HALL_RULES, isBlessed } from '../src/sim/hall';
import { PATHING } from '../src/sim/economy';
import { SPELL_BOLT, SPELLS } from '../src/sim/spells';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const U = (w: World): any => w.units;
const callerOf = (w: World, v: number): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v && u.state === ALIVE)!;

function world(seed = 1): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 2, kin: 4, wood: 2 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.step();
  w.step();
  return w;
}

/** Points walkable from the village sites (no deep water, no step steeper than the paths climb). */
function walkable(w: World): Uint8Array {
  const g = w.units.graph, h = (p: number): number => U(w).heightAt(p);
  const seen = new Uint8Array(g.count);
  const q: number[] = [];
  for (const c of w.terrain.villages) {
    const id = g.idOf[c.face][pointIndex(c.i, c.j)];
    seen[id] = 1;
    q.push(id);
  }
  while (q.length) {
    const p = q.pop()!;
    for (let k = g.nStart[p]; k < g.nStart[p + 1]; k++) {
      const n = g.nList[k];
      if (seen[n] || h(n) < -PATHING.deepCm) continue;
      const dx = g.pos[p * 3] - g.pos[n * 3], dy = g.pos[p * 3 + 1] - g.pos[n * 3 + 1], dz = g.pos[p * 3 + 2] - g.pos[n * 3 + 2];
      const cm = Math.trunc((isqrt(dx * dx + dy * dy + dz * dz) * PLANET_RADIUS_M * 100) / SPHERE_UNITS);
      if (Math.abs(h(n) - h(p)) * 1000 > PATHING.maxGradePerMille * cm) continue;
      seen[n] = 1;
      q.push(n);
    }
  }
  return seen;
}

describe('step 64: the Hall of the First Ones', () => {
  it('stands on a sheer rock no one can walk up to, far from the villages', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = new World(seed);
      const H = w.units.hall!;
      expect(H).toBeTruthy();
      expect(U(w).heightAt(H.point)).toBe(H.topH);
      expect(walkable(w)[H.point]).toBe(0);
      const g = w.units.graph;
      for (const c of w.terrain.villages) {
        const id = g.idOf[c.face][pointIndex(c.i, c.j)];
        const d = isqrt((g.pos[id * 3] - H.p[0]) ** 2 + (g.pos[id * 3 + 1] - H.p[1]) ** 2 + (g.pos[id * 3 + 2] - H.p[2]) ** 2);
        expect((d * PLANET_RADIUS_M) / SPHERE_UNITS).toBeGreaterThan(150);
      }
    }
  });

  it('blesses a Spiritcaller after 30 s of prayer at its altar, once a tribe, until she dies', () => {
    const w = world();
    const H = w.units.hall!;
    const c = callerOf(w, 0);
    const range0 = w.units.spellRangeCm(c, SPELL_BOLT);
    const spot = w.units.hallKneel()!;
    w.issue({ kind: 'warp', ids: [c.id], target: spot });
    w.step();
    w.issue({ kind: 'hallPray', id: c.id });
    // Not yet at 25 s.
    for (let k = 0; k < 250; k++) w.step();
    expect(isBlessed(H, 0, c.id)).toBe(false);
    expect(H.prayer[0]).toBeGreaterThan(150);
    for (let k = 0; k < 100; k++) w.step();
    expect(isBlessed(H, 0, c.id)).toBe(true);
    expect(H.used[0]).toBe(true);
    // Longer reach, tougher.
    expect(w.units.spellRangeCm(c, SPELL_BOLT)).toBe(Math.trunc((SPELLS[SPELL_BOLT].rangeCm * HALL_RULES.rangePct) / 100));
    expect(range0).toBe(SPELLS[SPELL_BOLT].rangeCm);
    const hp = c.hp;
    U(w).hurtUnit(c, 100, null, c.p);
    expect(hp - c.hp).toBe(Math.trunc((100 * HALL_RULES.hurtPct) / 100));
    // Once a tribe: asked again, she doesn't go.
    w.issue({ kind: 'hallPray', id: c.id });
    w.step();
    expect(c.actId).not.toBe(HALL_RULES.actId);
    // Until she dies.
    U(w).kill(c, false);
    expect(isBlessed(H, 0, c.id)).toBe(false);
    expect(H.blessed[0]).toBe(-1);
  });

  it('starts the prayer over if she leaves', () => {
    const w = world();
    const H = w.units.hall!;
    const c = callerOf(w, 0);
    w.issue({ kind: 'warp', ids: [c.id], target: w.units.hallKneel()! });
    w.step();
    w.issue({ kind: 'hallPray', id: c.id });
    for (let k = 0; k < 150; k++) w.step();
    expect(H.prayer[0]).toBeGreaterThan(50);
    w.issue({ kind: 'stop', ids: [c.id] });
    for (let k = 0; k < 10; k++) w.step();
    expect(H.prayer[0]).toBe(0);
    expect(H.used[0]).toBe(false);
  });
});
