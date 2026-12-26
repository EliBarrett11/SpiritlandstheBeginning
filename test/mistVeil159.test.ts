/** Step 159: Mist Veil as a live spell: unseen by enemies, sneaking and ambushing, longer on Mirefen, faster in rain, rivals. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, GREENWOOD, MIREFEN, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { SKY_RAIN } from '../src/sim/skyKinds';
import { aimText, chargePct, lastsLonger, strengthOn } from '../src/sim/spellNature';
import { LAND, LIVE_SPELLS, SPELL_VEIL, SPELLS } from '../src/sim/spells';
import { ALIVE, CALLER, DEAD, KIN, ROLE_EMBER, ROLE_SHIELD, type Unit } from '../src/sim/units';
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
const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / SPHERE_UNITS) * 200;

describe('step 159: Mist Veil', () => {
  it('is on the player\'s bar', () => {
    expect(LIVE_SPELLS).toContain(SPELL_VEIL);
    expect(SPELLS[SPELL_VEIL].ready).toBe(true);
  });

  it('hides them from every other tribe, never from their own, and not once dead', () => {
    const w = matchWorld(), c = callerOf(w);
    const at = off(c.p, 25, 1, 0, 0);
    const [a, b] = spawn(w, 0, at, 2, ROLE_SHIELD);
    expect(w.units.hiddenFrom(a, 1)).toBe(false);
    w.units.spells.land(SPELL_VEIL, 0, c.p, at);
    for (const u of [a, b]) {
      expect(w.units.veiled(u)).toBe(true);
      expect([0, 1, 2, 3].map((t) => w.units.hiddenFrom(u, t))).toEqual([false, true, true, true]);
    }
    a.state = DEAD;
    expect(w.units.hiddenFrom(a, 1)).toBe(false);
  });

  it('lasts 30 s, and a quarter longer on Mirefen, reaching no wider there', () => {
    expect([strengthOn(SPELL_VEIL, MIREFEN), strengthOn(SPELL_VEIL, GREENWOOD)]).toEqual([125, 100]);
    expect(lastsLonger(SPELL_VEIL)).toBe(true);
    expect(aimText(SPELL_VEIL, MIREFEN, 0)).toBe('Mirefen: lasts 25% longer');
    for (const [terrain, ticks] of [[GREENWOOD, 300], [MIREFEN, 375]]) {
      const w = matchWorld(terrain), c = callerOf(w), at = off(c.p, 12, 1, 0, 0);
      const [u] = spawn(w, 0, at, 1, ROLE_SHIELD);
      w.units.spells.land(SPELL_VEIL, 0, c.p, at);
      const z = w.units.spells.zones.find((q) => q.spell === SPELL_VEIL)!;
      expect(u.veilT - z.t0).toBe(ticks);
      expect(z.until - z.t0).toBe(LAND.veil.bankTicks);
    }
  });

  it('charges half as fast again in rain', () => {
    expect(chargePct(SPELL_VEIL, SKY_RAIN)).toBe(150);
    expect(chargePct(SPELL_VEIL, 0)).toBe(100);
  });

  it('walking past enemy Emberthrowers they are left alone; unveiled they are not', () => {
    const hurt = (veil: boolean): number => {
      const w = matchWorld(), c = callerOf(w), at = off(c.p, 30, 1, 0, 0);
      const band = spawn(w, 0, at, 4, ROLE_SHIELD);
      spawn(w, 1, off(at, 26, 0, 1, 0), 3, ROLE_EMBER);
      for (const u of band) u.hp = 1000;
      if (veil) w.units.spells.land(SPELL_VEIL, 0, c.p, at);
      else for (const u of band) u.veilT = 0;
      w.issue({ kind: 'moveUnits', ids: band.map((u) => u.id), target: off(at, 40, 0, 1, 0) });
      run(w, 100);
      if (veil) expect(band.every((u) => u.veilT > w.tick)).toBe(true);
      return band.reduce((n, u) => n + 1000 - u.hp, 0);
    };
    expect(hurt(true)).toBe(0);
    expect(hurt(false)).toBeGreaterThan(0);
  });

  it('attack-moving they strike from hiding, and are seen from then on', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 30, 1, 0, 0);
    const band = spawn(w, 0, at, 4, ROLE_SHIELD);
    const foes = spawn(w, 1, off(at, 25, 0, 1, 0), 3, ROLE_SHIELD);
    w.units.spells.land(SPELL_VEIL, 0, c.p, at);
    const hp0 = foes.map((u) => u.hp);
    w.issue({ kind: 'attackMove', ids: band.map((u) => u.id), target: off(at, 25, 0, 1, 0) });
    let near = false;
    for (let k = 0; k < 200 && !foes.some((u, i) => u.hp < hp0[i]); k++) {
      w.step();
      // Up close and still unseen: nobody turns on them.
      if (band.every((u) => u.veilT > w.tick) && band.some((u) => foes.some((f) => metres(u.p, f.p) < 5))) {
        near = true;
        expect(foes.every((f) => !band.some((u) => u.id === f.foeU))).toBe(true);
      }
    }
    expect(near).toBe(true);
    expect(foes.some((u, i) => u.hp < hp0[i])).toBe(true);
    expect(band.some((u) => u.veilT === 0 && u.state === ALIVE && !w.units.hiddenFrom(u, 1))).toBe(true);
  });
});
