/** Step 163: Night Raptor as a live spell: hunts enemies it can see, longer over Stonecrown, charges faster at night. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, GREENWOOD, STONECROWN, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { SKY_NIGHT, SKY_RAIN } from '../src/sim/skyKinds';
import { aimText, chargePct, lastsLonger, natureText, strengthOn } from '../src/sim/spellNature';
import { LAND, COMING_SPELLS, LIVE_SPELLS, SPELL_RAPTOR, SPELLS } from '../src/sim/spells';
import { ALIVE, CALLER, KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';

type V = [number, number, number];
function matchWorld(terrain = GREENWOOD, seed = 1): World {
  const w = new World(seed, cleanSettings({ ...CLASSIC, mix: Array.from({ length: TERRAIN_COUNT }, (_, k) => (k === terrain ? 10 : 0)) }));
  for (const village of [0, 1]) w.issue({ kind: 'setupVillage', village, huts: 3, kin: 6, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World): Unit => w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
/** A point m metres from c along the ground, toward (ax, ay, az). */
function off(c: readonly number[], m: number, ax: number, ay: number, az: number): V {
  const l = Math.hypot(c[0], c[1], c[2]), n = c.map((x) => x / l), a = [ax, ay, az];
  const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2], t = a.map((x, i) => x - d * n[i]), tl = Math.hypot(...t);
  const q = n.map((x, i) => x * Math.cos(m / 200) + (t[i] / tl) * Math.sin(m / 200));
  return q.map((x) => Math.round(x * SPHERE_UNITS)) as V;
}
function spawn(w: World, village: number, target: V, count: number, role: number): Unit[] {
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village, target, count, role });
  run(w, 2);
  return w.units.list.filter((u) => !had.has(u.id) && u.type === KIN && u.role === role && u.village === village);
}

describe('step 163: Night Raptor', () => {
  it('is on the player\'s bar, or next in line for it', () => {
    expect([...LIVE_SPELLS, ...COMING_SPELLS]).toContain(SPELL_RAPTOR);
    expect(SPELLS[SPELL_RAPTOR].ready).toBe(true);
  });

  it('kills enemies one after another, never its own side or a Spiritcaller', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const foes = spawn(w, 1, at, 4, ROLE_SHIELD), own = spawn(w, 0, off(at, 12, 0, 1, 0), 2, ROLE_SHIELD);
    w.units.spells.land(SPELL_RAPTOR, 0, c.p, at);
    // (Kept out of each other's fight: only the bird hurts anyone.)
    for (const u of own) u.hp = 1e6;
    run(w, 30);
    expect(foes.filter((u) => u.state !== ALIVE).length).toBe(1);
    run(w, 170);
    expect(foes.every((u) => u.state !== ALIVE)).toBe(true);
    expect([...own, c].every((u) => u.state === ALIVE)).toBe(true);
  });

  it('does not see those under a Mist Veil', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const [u] = spawn(w, 1, at, 1, ROLE_SHIELD);
    u.veilT = w.tick + 200;
    w.units.spells.land(SPELL_RAPTOR, 0, c.p, at);
    run(w, 60);
    expect(u.state).toBe(ALIVE);
    u.veilT = 0;
    run(w, 60);
    expect(u.state).not.toBe(ALIVE);
  });

  it('hunts a quarter longer over Stonecrown', () => {
    expect([strengthOn(SPELL_RAPTOR, STONECROWN), strengthOn(SPELL_RAPTOR, GREENWOOD)]).toEqual([125, 100]);
    expect(lastsLonger(SPELL_RAPTOR)).toBe(true);
    expect(aimText(SPELL_RAPTOR, STONECROWN, 0)).toBe('Stonecrown: hunts 25% longer');
    for (const [terrain, pct] of [[GREENWOOD, 100], [STONECROWN, 125]]) {
      const w = matchWorld(terrain), c = callerOf(w);
      w.units.spells.land(SPELL_RAPTOR, 0, c.p, off(c.p, 25, 1, 0, 0));
      expect(w.units.raptors[0].until - w.units.raptors[0].t0).toBe(Math.trunc((LAND.raptor.ticks * pct) / 100));
    }
  });

  it('charges half as fast again while it is night where she stands, and only then', () => {
    expect([chargePct(SPELL_RAPTOR, SKY_NIGHT), chargePct(SPELL_RAPTOR, SKY_RAIN), chargePct(SPELL_RAPTOR, SKY_NIGHT | SKY_RAIN)]).toEqual([150, 100, 150]);
    expect(natureText(SPELL_RAPTOR)).toContain('at night'.slice(3));
    const w = matchWorld(), c = callerOf(w), seen = new Set<string>();
    w.night.on = true;
    for (let k = 0; k < 32; k++) {
      run(w, 100);
      const T = w.units.spells.tribes[0], dark = w.night.darkAt(c.p, w.tick);
      if (c.state !== ALIVE || (dark > 30 && dark < 70)) continue;
      expect(T.rate[SPELL_RAPTOR]).toBe(dark >= 50 ? 150 : 100);
      seen.add(dark >= 50 ? 'night' : 'day');
    }
    expect([...seen].sort()).toEqual(['day', 'night']);
  });
});
