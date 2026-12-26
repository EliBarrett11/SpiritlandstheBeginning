/** Step 160: Trance Song as a live spell: they sway, turn on their own, take no orders, go back; wider in Greenwood. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, GOLDGRASS, GREENWOOD, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { aimText, lastsLonger, strengthOn } from '../src/sim/spellNature';
import { LAND, LIVE_SPELLS, SPELL_TRANCE, SPELLS } from '../src/sim/spells';
import { ALIVE, CALLER, KIN, ROLE_KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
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

describe('step 160: Trance Song', () => {
  it('is on the player\'s bar', () => {
    expect(LIVE_SPELLS).toContain(SPELL_TRANCE);
    expect(SPELLS[SPELL_TRANCE].ready).toBe(true);
  });

  it('they stand and sway a moment, then turn on their own', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const held = spawn(w, 1, at, 3, ROLE_SHIELD);
    const rest = spawn(w, 1, off(at, 13, 0, 1, 0), 3, ROLE_SHIELD);
    w.units.spells.land(SPELL_TRANCE, 0, c.p, at);
    expect(held.every((u) => u.tribe === 0 && u.village === 1 && w.units.swaying(u))).toBe(true);
    expect(rest.every((u) => u.tribe === 1 && !u.tranceT)).toBe(true);
    run(w, LAND.trance.swayTicks - 2);
    expect(held.every((u) => !u.foeU && !u.walking)).toBe(true);
    run(w, 25);
    expect(held.some((u) => rest.some((r) => r.id === u.foeU))).toBe(true);
  });

  it('neither side can order them while it lasts; their own can again after', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const held = spawn(w, 1, at, 2, ROLE_SHIELD), free = spawn(w, 1, off(at, 30, 0, 1, 0), 1, ROLE_SHIELD);
    w.units.spells.land(SPELL_TRANCE, 0, c.p, at);
    const from = held.map((u) => [...u.p]), stood = [...free[0].p];
    const order = (): void => {
      w.issue({ kind: 'moveUnits', ids: [...held, ...free].map((u) => u.id), target: off(at, 60, 0, 1, 0) });
      run(w, 20);
    };
    order();
    expect(held.map((u) => [...u.p])).toEqual(from);
    expect([...free[0].p]).not.toEqual(stood);
    run(w, LAND.trance.ticks);
    expect(held.every((u) => u.tranceT === 0 && u.tribe === 1)).toBe(true);
    const back = held.map((u) => [...u.p]);
    order();
    expect(held.map((u) => [...u.p])).not.toEqual(back);
  });

  it('Kin drop their work for it, and take it up again after', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const [k] = spawn(w, 1, at, 1, ROLE_KIN);
    w.units.spells.land(SPELL_TRANCE, 0, c.p, k.p);
    expect(k.tranceT).toBeGreaterThan(0);
    run(w, LAND.trance.ticks + 5);
    expect([k.tranceT, k.tribe, k.village]).toEqual([0, 1, 1]);
  });

  it('reaches a quarter wider in Greenwood', () => {
    expect([strengthOn(SPELL_TRANCE, GREENWOOD), strengthOn(SPELL_TRANCE, GOLDGRASS)]).toEqual([125, 100]);
    expect(lastsLonger(SPELL_TRANCE)).toBe(false);
    expect(aimText(SPELL_TRANCE, GREENWOOD, 0)).toBe('Greenwood: 25% wider');
    const taken = [GREENWOOD, GOLDGRASS].map((terrain) => {
      const w = matchWorld(terrain), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
      const [u] = spawn(w, 1, off(at, 6.8, 0, 1, 0), 1, ROLE_SHIELD);
      w.units.spells.land(SPELL_TRANCE, 0, c.p, off(u.p, 6.8, 0, 1, 0));
      return u.tranceT > 0;
    });
    expect(taken).toEqual([true, false]);
  });
});
