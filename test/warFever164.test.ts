/** Step 164: War Fever as a live spell: harder, faster, deaf to Truthsingers; longer on Goldgrass, faster in storms. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, GOLDGRASS, GREENWOOD, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { SKY_STORM } from '../src/sim/skyKinds';
import { aimText, chargePct, lastsLonger, strengthOn } from '../src/sim/spellNature';
import { LAND, COMING_SPELLS, LIVE_SPELLS, SPELL_FEVER, SPELLS } from '../src/sim/spells';
import { CALLER, KIN, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';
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

describe('step 164: War Fever', () => {
  it('is on the player\'s bar, or next in line for it', () => {
    expect([...LIVE_SPELLS, ...COMING_SPELLS]).toContain(SPELL_FEVER);
    expect(SPELLS[SPELL_FEVER].ready).toBe(true);
  });

  it('no enemy Truthsinger can sway them while it burns, and one listening already breaks away', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    const [a] = spawn(w, 0, at, 1, ROLE_SHIELD), [s] = spawn(w, 1, off(at, 4, 0, 1, 0), 1, ROLE_SINGER);
    w.issue({ kind: 'holdGround', ids: [a.id], on: true });
    w.issue({ kind: 'chant', ids: [s.id] });
    let k = 0;
    for (; k < 100 && !a.listen; k++) w.step();
    expect(a.listen).toBe(s.id);
    w.units.spells.land(SPELL_FEVER, 0, c.p, a.p);
    for (let i = 0; i < 40; i++) {
      w.step();
      expect(a.listen).toBe(0);
    }
    expect(a.village).toBe(0);
  });

  it('burns 30 s, and a quarter longer on Goldgrass', () => {
    expect([strengthOn(SPELL_FEVER, GOLDGRASS), strengthOn(SPELL_FEVER, GREENWOOD)]).toEqual([125, 100]);
    expect(lastsLonger(SPELL_FEVER)).toBe(true);
    expect(aimText(SPELL_FEVER, GOLDGRASS, 0)).toBe('Goldgrass: lasts 25% longer');
    for (const [terrain, ticks] of [[GREENWOOD, LAND.fever.ticks], [GOLDGRASS, 375]]) {
      const w = matchWorld(terrain), c = callerOf(w), at = off(c.p, 20, 1, 0, 0);
      const [u] = spawn(w, 0, at, 1, ROLE_SHIELD);
      w.units.spells.land(SPELL_FEVER, 0, c.p, at);
      expect(u.feverT - w.units.spells.zones.find((z) => z.spell === SPELL_FEVER)!.t0).toBe(ticks);
    }
  });

  it('charges half as fast again in a thunderstorm', () => {
    expect([chargePct(SPELL_FEVER, SKY_STORM), chargePct(SPELL_FEVER, 0)]).toEqual([150, 100]);
  });
});
