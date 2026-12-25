/**
 * Step 49 (Elliott): fireballs do not knock a Shieldbearer about unless it is nearly dead (COMBAT.reelPct of full
 * health or less); other people are still knocked back.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { DEAD, DROWNED, FLYING, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, CALLER, type Unit } from '../src/sim/units';
import { SPHERE_UNITS } from '../src/sim/cube';
import { COMBAT } from '../src/sim/economy';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';

function at(w: World, v: number, eastM: number, northM: number): [number, number, number] {
  const c = w.units.villagePos(v);
  const n = c.map((x) => x / SPHERE_UNITS);
  let e = [-n[1], n[0], 0];
  const l = Math.hypot(...e);
  e = e.map((x) => x / l);
  const nn = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = c.map((x, k) => x + ((e[k] * eastM + nn[k] * northM) * SPHERE_UNITS) / PLANET_RADIUS_M);
  const L = Math.hypot(...p);
  return p.map((x) => Math.round((x * SPHERE_UNITS) / L)) as [number, number, number];
}
const live = (w: World, tribe: number, role?: number): Unit[] =>
  w.units.list.filter((u) => u.tribe === tribe && u.state !== DEAD && u.state !== DROWNED && (role === undefined || u.role === role));

/** One enemy of `role` under an Emberthrower's fire: was it ever knocked flying while above the reel line, and below? */
function underFire(role: number, startPct: number): { highKnocks: number; lowKnocks: number; hits: number } {
  const w = new World(5);
  // Role -1: a Spiritcaller, put down on the same spot.
  if (role < 0) w.issue({ kind: 'spawnCaller', village: 1 });
  else w.issue({ kind: 'spawnArmy', village: 1, role, count: 1, at: at(w, 0, 40, 0) });
  w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_EMBER, count: 1, at: at(w, 0, 40, -14) });
  w.step();
  const t = role < 0 ? w.units.list.find((u) => u.type === CALLER && u.tribe === 1)! : live(w, 1, role)[0];
  if (role < 0) {
    w.issue({ kind: 'warp', ids: [t.id], target: at(w, 0, 40, 0) });
    w.step();
  }
  const max = w.units.hpMax(t);
  t.hp = Math.trunc((max * startPct) / 100);
  w.issue({ kind: 'wander', ids: [t.id], on: false });
  w.issue({ kind: 'stop', ids: [t.id] });
  w.issue({ kind: 'attack', ids: [live(w, 0, ROLE_EMBER)[0].id], unit: t.id });
  let highKnocks = 0, lowKnocks = 0, hits = 0, was = t.state, hp = t.hp;
  for (let k = 0; k < 200 && t.state !== DEAD; k++) {
    w.step();
    if (t.hp < hp) hits++;
    if (t.state === FLYING && was !== FLYING && t.knock > 0) {
      if (t.hp * 100 > max * COMBAT.reelPct) highKnocks++;
      else lowKnocks++;
    }
    was = t.state;
    hp = t.hp;
  }
  return { highKnocks, lowKnocks, hits };
}

describe('step 49: Shieldbearers stand firm under fireballs', () => {
  it('a healthy Shieldbearer is hit but never knocked back; a nearly dead one is', () => {
    const r = underFire(ROLE_SHIELD, 100);
    expect(r.hits).toBeGreaterThan(0);
    expect(r.highKnocks).toBe(0);
    const low = underFire(ROLE_SHIELD, 19);
    expect(low.lowKnocks).toBeGreaterThan(0);
  }, 60000);

  it('everyone else is knocked back at any health, the Spiritcaller too (Elliott 2026-12-25)', () => {
    for (const role of [ROLE_EMBER, ROLE_SINGER, ROLE_SHADE, -1]) {
      const r = underFire(role, 100);
      expect(r.highKnocks, `role ${role}`).toBeGreaterThan(0);
    }
  }, 60000);

  it('Kin are still knocked back by fireballs', () => {
    const r = underFire(ROLE_KIN, 100);
    expect(r.highKnocks + r.lowKnocks).toBeGreaterThan(0);
  }, 60000);
});
