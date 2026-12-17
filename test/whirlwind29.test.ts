/**
 * Whirlwind (step 29, the coordinator's design with Elliott's changes): it travels a fair way, weakening as it goes,
 * generally the way it was cast (fairly random, never backwards or far to either side); anyone it reaches is lifted
 * and flung 8-15 m and hurt on landing (a Kin usually dies, a Shieldbearer is badly hurt); buildings it passes are
 * wrecked.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CALLER, DEAD, FLYING, ROLE_KIN, ROLE_SHIELD, Units, type Unit } from '../src/sim/units';
import { MAGIC, SPELL_WIND } from '../src/sim/spells';
import { COMBAT } from '../src/sim/economy';

type V = [number, number, number];
const M = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / SPHERE_UNITS) * 200;
function spot(me: Unit, m: number, side = 0): V {
  const off = Math.round((m / 200) * SPHERE_UNITS), so = Math.round((side / 200) * SPHERE_UNITS);
  const t = [me.p[0] + off, me.p[1] + so, me.p[2]];
  const l = Math.hypot(t[0], t[1], t[2]);
  return t.map((x) => Math.round((x / l) * SPHERE_UNITS)) as V;
}
function stage(seed: number): { w: World; me: Unit } {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 4, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  for (let k = 0; k < 3; k++) w.step();
  const me = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  w.issue({ kind: 'spellTest', village: 0, on: true });
  return { w, me };
}

describe('Whirlwind (step 29)', () => {
  it('travels about 48 m on the way it was cast: never backwards, never far aside, weakening to under a third', () => {
    expect((MAGIC.wind.speedCm * (MAGIC.wind.ticks - MAGIC.wind.formTicks)) / 100).toBeGreaterThanOrEqual(45);
    for (const seed of [1, 2, 3, 5, 8]) {
      const { w, me } = stage(seed);
      const at = spot(me, 20);
      w.issue({ kind: 'cast', id: me.id, spell: SPELL_WIND, target: at });
      const path: V[] = [];
      let worstAside = 0;
      for (let k = 0; k < 220; k++) {
        w.step();
        const wd = w.units.winds[0];
        if (!wd) continue;
        path.push([wd.p[0], wd.p[1], wd.p[2]]);
        const lat = ((wd.p[0] - wd.o[0]) * wd.side0[0] + (wd.p[1] - wd.o[1]) * wd.side0[1] + (wd.p[2] - wd.o[2]) * wd.side0[2]) / 1024;
        worstAside = Math.max(worstAside, Math.abs((lat / SPHERE_UNITS) * 200));
      }
      expect(path.length).toBeGreaterThan(140);
      const o = path[0], end = path[path.length - 1];
      // Forward of the line through her and the target: each step moves it on (never back).
      const fwd = [at[0] - me.p[0], at[1] - me.p[1], at[2] - me.p[2]];
      const fl = Math.hypot(fwd[0], fwd[1], fwd[2]);
      const along = (p: V): number => ((p[0] - o[0]) * fwd[0] + (p[1] - o[1]) * fwd[1] + (p[2] - o[2]) * fwd[2]) / fl / SPHERE_UNITS * 200;
      for (let i = MAGIC.wind.formTicks + 5; i < path.length; i += 5) expect(along(path[i])).toBeGreaterThan(along(path[i - 5]));
      expect(along(end)).toBeGreaterThan(35);
      // Aside of the cast's line: within the stray limit plus a little.
      expect(worstAside).toBeLessThan(MAGIC.wind.strayCm / 100 + 3);
      expect(M(o, end)).toBeGreaterThan(35);
    }
    const s = Units.windStrength({ t0: 0, until: MAGIC.wind.ticks }, MAGIC.wind.ticks);
    expect(s).toBeLessThanOrEqual(350);
  });

  it('lifts and flings people: a Kin usually dies, a Shieldbearer is badly hurt', () => {
    let kinDead = 0, kinN = 0, shieldHurt = 0, shieldN = 0, flung = 0;
    for (const seed of [1, 2, 3]) {
      const { w, me } = stage(seed);
      const at = spot(me, 22);
      w.issue({ kind: 'spawnAt', village: 1, target: at, count: 4, role: ROLE_KIN });
      w.issue({ kind: 'spawnAt', village: 1, target: at, count: 3, role: ROLE_SHIELD });
      w.step(); w.step();
      const foes = w.units.list.filter((u) => u.village === 1);
      w.issue({ kind: 'holdGround', ids: foes.map((u) => u.id), on: true });
      w.issue({ kind: 'cast', id: me.id, spell: SPELL_WIND, target: at });
      const thrown = new Set<number>();
      for (let k = 0; k < 120; k++) {
        w.step();
        for (const u of foes) if (u.state === FLYING && u.knock === 3) thrown.add(u.id);
      }
      for (const u of foes) {
        if (!thrown.has(u.id)) continue;
        flung++;
        if (u.role === ROLE_KIN) { kinN++; if (u.state === DEAD || u.hp <= 0) kinDead++; }
        else { shieldN++; if (u.hp <= COMBAT.hp[1] * 0.75) shieldHurt++; }
      }
    }
    expect(flung).toBeGreaterThan(8);
    expect(kinDead / Math.max(1, kinN)).toBeGreaterThan(0.5);
    expect(shieldHurt / Math.max(1, shieldN)).toBeGreaterThan(0.5);
  });

  it('wrecks a Hut it passes through at full strength', () => {
    const { w, me } = stage(2);
    const hut = w.buildings.list.find((b) => b.village === 0 && b.progress > 0)!;
    const c = (w.units as unknown as { info(b: unknown): { c: number[] } }).info(hut).c;
    w.issue({ kind: 'cast', id: me.id, spell: SPELL_WIND, target: [c[0], c[1], c[2]] as V });
    for (let k = 0; k < 60; k++) w.step();
    expect(hut.health).toBeLessThan(500);
  });
});
