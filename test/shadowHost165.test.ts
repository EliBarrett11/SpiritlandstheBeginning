/** Step 165: Shadow Host as a live spell: decoys that do no harm and count for nobody; two more in Frostmoor, faster in snow. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, FROSTMOOR, GREENWOOD, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { SKY_SNOW } from '../src/sim/skyKinds';
import { aimText, chargePct, lastsLonger, strengthOn } from '../src/sim/spellNature';
import { LAND, COMING_SPELLS, LIVE_SPELLS, SPELL_HOST, SPELLS } from '../src/sim/spells';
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

describe('step 165: Shadow Host', () => {
  it('is on the player\'s bar, or next in line for it', () => {
    expect([...LIVE_SPELLS, ...COMING_SPELLS]).toContain(SPELL_HOST);
    expect(SPELLS[SPELL_HOST].ready).toBe(true);
  });

  it('eight rise, ten in Frostmoor; they count for nobody and go when their time is up', () => {
    expect([strengthOn(SPELL_HOST, FROSTMOOR), strengthOn(SPELL_HOST, GREENWOOD)]).toEqual([125, 100]);
    expect(lastsLonger(SPELL_HOST)).toBe(true);
    expect(aimText(SPELL_HOST, FROSTMOOR, 0)).toBe('Frostmoor: two more warriors');
    for (const [terrain, shields, embers] of [[GREENWOOD, 5, 3], [FROSTMOOR, 6, 4]]) {
      const w = matchWorld(terrain), c = callerOf(w);
      run(w, 30);
      const pop = w.units.population[0];
      w.units.spells.land(SPELL_HOST, 0, c.p, off(c.p, 25, 1, 0, 0));
      const host = w.units.list.filter((u) => u.phantomT);
      expect([ROLE_SHIELD, ROLE_EMBER].map((r) => host.filter((u) => u.role === r).length)).toEqual([shields, embers]);
      run(w, 30);
      expect(w.units.population[0]).toBe(pop);
      run(w, LAND.host.ticks);
      expect(w.units.list.some((u) => u.phantomT && u.state === ALIVE)).toBe(false);
    }
  });

  it('enemies fight them, are not hurt by them, and each goes at one blow', () => {
    const w = matchWorld(), c = callerOf(w), at = off(c.p, 40, 1, 0, 0);
    for (const u of w.units.list) if (u.village === 0 && u.type === KIN) u.state = DEAD; // (nobody real to fight)
    const foes = spawn(w, 1, off(at, 9, 0, 1, 0), 3, ROLE_SHIELD), hp = foes.map((u) => u.hp);
    w.units.spells.land(SPELL_HOST, 0, c.p, at);
    const host = w.units.list.filter((u) => u.phantomT);
    w.issue({ kind: 'attackMove', ids: host.map((u) => u.id), target: [foes[0].p[0], foes[0].p[1], foes[0].p[2]] });
    let fought = false;
    for (let k = 0; k < 150; k++) {
      w.step();
      fought ||= foes.some((f) => host.some((h) => h.id === f.foeU));
    }
    expect(fought).toBe(true);
    expect(foes.map((u) => u.hp)).toEqual(hp);
    expect(host.filter((u) => u.state === ALIVE).length).toBeLessThan(host.length);
  });

  it('charges half as fast again in snow', () => {
    expect([chargePct(SPELL_HOST, SKY_SNOW), chargePct(SPELL_HOST, 0)]).toEqual([150, 100]);
  });
});
