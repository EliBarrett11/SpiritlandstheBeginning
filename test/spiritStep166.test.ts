/** Step 166: Spirit Step as a live spell: she and hers within 6 m go; no ground or sky helps it. */
import { describe, expect, it } from 'vitest';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CLASSIC, cleanSettings, GREENWOOD, TERRAIN_COUNT } from '../src/sim/planetSettings';
import { strengthOn } from '../src/sim/spellNature';
import { COMING_SPELLS, LIVE_SPELLS, SPELL_STEP, SPELLS, unitsCm } from '../src/sim/spells';
import { CALLER, KIN, ROLE_SHIELD, type Unit } from '../src/sim/units';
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

describe('step 166: Spirit Step', () => {
  it('is on the player\'s bar, or next in line for it, and no ground or sky helps it', () => {
    expect([...LIVE_SPELLS, ...COMING_SPELLS]).toContain(SPELL_STEP);
    expect(SPELLS[SPELL_STEP].ready).toBe(true);
    for (let t = 0; t < 10; t++) expect(strengthOn(SPELL_STEP, t)).toBe(100);
  });

  it('takes her and hers near her, leaves the rest, and tells the drawing who went from where to where', () => {
    const w = matchWorld(), c = callerOf(w), near = spawn(w, 0, off(c.p, 2, 0, 1, 0), 3, ROLE_SHIELD), far = spawn(w, 0, off(c.p, 20, 0, 1, 0), 2, ROLE_SHIELD);
    const at = [...c.p], to = off(c.p, 60, 1, 0, 0);
    w.units.spells.land(SPELL_STEP, 0, c.p, to);
    const j = w.units.jumps[w.units.jumps.length - 1], ids = j.who.map((q) => q.id);
    for (const u of [c, ...near]) expect(ids).toContain(u.id);
    for (const u of far) expect(ids).not.toContain(u.id);
    const her = j.who.find((q) => q.id === c.id)!;
    expect(her.a).toEqual(at);
    expect(her.b).toEqual([...c.p]);
    expect(Math.hypot(c.p[0] - to[0], c.p[1] - to[1], c.p[2] - to[2])).toBeLessThan(unitsCm(600));
  });
});
