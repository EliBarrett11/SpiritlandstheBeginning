/** Step 170: Night Drake: a dragon that roams, eats people, breathes fire and can be shot down; longer over Stonecrown, charges faster at night. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, GREENWOOD, STONECROWN, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { SKY_NIGHT, SKY_RAIN } from '../src/sim/skyKinds';
import { aimText, chargePct, lastsLonger, natureText, strengthOn } from '../src/sim/spellNature';
import { LAND, SPELL_SPEAR, COMING_SPELLS, LIVE_SPELLS, SPELL_DRAKE, SPELLS } from '../src/sim/spells';
import { ALIVE, CALLER, KIN, ROLE_EMBER, ROLE_SHIELD, type Unit } from '../src/sim/units';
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

describe('step 170: Night Drake', () => {
  it('is on the player\'s bar, or next in line for it', () => {
    expect([...LIVE_SPELLS, ...COMING_SPELLS]).toContain(SPELL_DRAKE);
    expect(SPELLS[SPELL_DRAKE].ready).toBe(true);
  });

  it('eats enemies one after another, never its own side or a Spiritcaller', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const foes = spawn(w, 1, at, 2, ROLE_SHIELD), own = spawn(w, 0, off(at, 25, 0, 1, 0), 2, ROLE_SHIELD);
    for (const u of w.units.list) if (u.village === 1 && !foes.includes(u)) u.veilT = 1e6; // (Only these two to be seen.)
    w.units.spells.land(SPELL_DRAKE, 0, c.p, at);
    run(w, 60);
    expect(foes.filter((u) => u.state !== ALIVE).length).toBe(1);
    const b = w.units.drakes[0];
    expect([b.prey, b.how]).toEqual([foes.find((u) => u.state !== ALIVE)!.id, 0]);
    // It is seen in its jaws a moment, then gone.
    run(w, LAND.drake.eatTicks + 1);
    expect(w.units.byId(b.prey)).toBeUndefined();
    run(w, 200);
    expect(foes.every((u) => u.state !== ALIVE)).toBe(true);
    expect([...own, c].every((u) => u.state === ALIVE)).toBe(true);
  });

  it('whoever it hunts runs from it, but not fast enough', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 25, 1, 0, 0), [u] = spawn(w, 1, off(at, 45, 1, 0, 0), 1, ROLE_SHIELD);
    for (const x of w.units.list) if (x.village === 1 && x !== u) x.veilT = 1e6;
    w.units.spells.land(SPELL_DRAKE, 0, c.p, at);
    const p0 = [...u.p];
    let ran = 0;
    for (let k = 0; k < 120 && u.state === ALIVE; k++) {
      w.step();
      ran = Math.max(ran, (Math.hypot(...u.p.map((x, i) => x - p0[i])) * 200) / SPHERE_UNITS);
    }
    expect(ran).toBeGreaterThan(3);
    expect(u.state).not.toBe(ALIVE);
  });

  it('roams far with nobody to hunt', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 25, 1, 0, 0);
    for (const x of w.units.list) if (x.village === 1) x.veilT = 1e6;
    w.units.spells.land(SPELL_DRAKE, 0, c.p, at);
    const b = w.units.drakes[0], p0 = [...b.p];
    let far = 0;
    for (let k = 0; k < 600; k++) {
      w.step();
      far = Math.max(far, (Math.hypot(...b.p.map((x, i) => x - p0[i])) * 200) / SPHERE_UNITS);
    }
    expect(far).toBeGreaterThan(120);
  });

  it('breathes fire over a knot of people', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0), foes = spawn(w, 1, at, 8, ROLE_SHIELD);
    for (const x of w.units.list) if (x.village === 1 && !foes.includes(x)) x.veilT = 1e6;
    w.units.spells.land(SPELL_DRAKE, 0, c.p, off(at, -20, 1, 0, 0));
    const b = w.units.drakes[0];
    b.hunts = 1;
    let burning = 0;
    for (let k = 0; k < 90; k++) {
      w.step();
      burning = Math.max(burning, foes.filter((u) => u.burnT > w.tick).length);
    }
    expect(b.fireT).toBeGreaterThan(0);
    expect(burning).toBeGreaterThanOrEqual(3);
  });

  it('is brought down by Emberthrowers together, or by four Sky Spears', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    spawn(w, 1, at, 16, ROLE_EMBER);
    w.units.spells.land(SPELL_DRAKE, 0, c.p, at);
    let down = -1;
    for (let k = 0; k < 900 && down < 0; k++) {
      w.step();
      if (w.units.drakesDown.length) down = k;
    }
    console.log('down after', down, 'ticks');
    expect(down).toBeGreaterThan(50);
    const w2 = matchWorld(), c2 = callerOf(w2);
    w2.units.spells.land(SPELL_DRAKE, 0, c2.p, off(c2.p, 40, 1, 0, 0));
    const b = w2.units.drakes[0];
    w2.units.spells.land(SPELL_SPEAR, 0, c2.p, b.p); // (Not hers to hurt.)
    expect(b.hp).toBe(LAND.drake.hp);
    for (let k = 0; k < 4; k++) {
      expect(w2.units.drakes.length).toBe(1);
      w2.units.spells.land(SPELL_SPEAR, 1, c2.p, b.p);
    }
    w2.step();
    expect([w2.units.drakes.length, w2.units.drakesDown.length]).toEqual([0, 1]);
  });

  it('does not see those under a Mist Veil', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const [u] = spawn(w, 1, at, 1, ROLE_SHIELD);
    for (const x of w.units.list) if (x.village === 1) x.veilT = 1e6;
    w.units.spells.land(SPELL_DRAKE, 0, c.p, at);
    run(w, 60);
    expect(u.state).toBe(ALIVE);
    u.veilT = 0;
    run(w, 200);
    expect(u.state).not.toBe(ALIVE);
  });

  it('hunts a quarter longer over Stonecrown', () => {
    expect([strengthOn(SPELL_DRAKE, STONECROWN), strengthOn(SPELL_DRAKE, GREENWOOD)]).toEqual([125, 100]);
    expect(lastsLonger(SPELL_DRAKE)).toBe(true);
    expect(aimText(SPELL_DRAKE, STONECROWN, 0)).toBe('Stonecrown: hunts 25% longer');
    for (const [terrain, pct] of [[GREENWOOD, 100], [STONECROWN, 125]]) {
      const w = matchWorld(terrain), c = callerOf(w);
      w.units.spells.land(SPELL_DRAKE, 0, c.p, off(c.p, 25, 1, 0, 0));
      expect(w.units.drakes[0].until - w.units.drakes[0].t0).toBe(Math.trunc((LAND.drake.ticks * pct) / 100));
    }
  });

  it('charges half as fast again while it is night where she stands, and only then', () => {
    expect([chargePct(SPELL_DRAKE, SKY_NIGHT), chargePct(SPELL_DRAKE, SKY_RAIN), chargePct(SPELL_DRAKE, SKY_NIGHT | SKY_RAIN)]).toEqual([150, 100, 150]);
    expect(natureText(SPELL_DRAKE)).toContain('at night'.slice(3));
    const w = matchWorld(), c = callerOf(w), seen = new Set<string>();
    w.night.on = true;
    for (let k = 0; k < 32; k++) {
      run(w, 100);
      const T = w.units.spells.tribes[0], dark = w.night.darkAt(c.p, w.tick);
      if (c.state !== ALIVE || (dark > 30 && dark < 70)) continue;
      expect(T.rate[SPELL_DRAKE]).toBe(dark >= 50 ? 150 : 100);
      seen.add(dark >= 50 ? 'night' : 'day');
    }
    expect([...seen].sort()).toEqual(['day', 'night']);
  });
});
