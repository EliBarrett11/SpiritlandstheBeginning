/**
 * Step 54 (Elliott): the Spiritcaller in a Watch Tower. She climbs in; her spells reach half as far again; no blow
 * reaches her there, but a melee enemy at the door pulls her out; the tower soaks the first few fireballs before the
 * one on it is hurt, and a fireball's push after that knocks them off (a fall).
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { TOWER } from '../src/sim/buildings';
import { COMBAT } from '../src/sim/economy';
import { LAND, SPELL_BOLT, SPELLS } from '../src/sim/spells';
import { CALLER, FLYING, onSphere, ORDER_GUARD, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { SPHERE_UNITS } from '../src/sim/cube';
import { lodgeSpot, matchWorld } from './train10b.helpers';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rules = (w: World): any => w.units;

function herUp(): { w: World; her: Unit; tower: number } {
  const w = matchWorld(1, 8, 0, 0);
  const s = lodgeSpot(w, TOWER, 0);
  const before = w.buildings.list.length;
  w.issue({ kind: 'place', ...s, progress: 1000, type: TOWER });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  const b = w.buildings.list[before];
  b.village = 0;
  run(w, 3);
  const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  w.issue({ kind: 'postTower', ids: [her.id], tower: b.id });
  for (let k = 0; k < 600 && !her.onTower; k++) w.step();
  return { w, her, tower: b.id };
}

/** A point d cm from p, along some tangent. */
function away(p: readonly number[], cm: number): [number, number, number] {
  const t = Math.abs(p[0]) < Math.abs(p[2]) ? [0, -p[2], p[1]] : [-p[1], p[0], 0];
  const L = Math.hypot(t[0], t[1], t[2]);
  const du = (cm / (200 * 100)) * SPHERE_UNITS;
  return onSphere([Math.round(p[0] + (t[0] * du) / L), Math.round(p[1] + (t[1] * du) / L), Math.round(p[2] + (t[2] * du) / L)]) as [number, number, number];
}

describe('step 54: the Spiritcaller in a Watch Tower', () => {
  it('she climbs in and stays there; her spells reach half as far again', () => {
    const { w, her } = herUp();
    expect(her.onTower).toBe(true);
    expect(her.order).toBe(ORDER_GUARD);
    run(w, 50);
    expect(her.onTower).toBe(true);
    expect(rules(w).spellRangeCm(her, SPELL_BOLT)).toBe(Math.trunc((SPELLS[SPELL_BOLT].rangeCm * LAND.perchRangePct) / 100));
  });

  it('she casts from the tower beyond her normal range and stays up', () => {
    const { w, her } = herUp();
    w.issue({ kind: 'fillSpells', village: 0 });
    w.step();
    const at = away(her.p, Math.trunc(SPELLS[SPELL_BOLT].rangeCm * 1.3));
    w.issue({ kind: 'cast', id: her.id, spell: SPELL_BOLT, target: at });
    w.step();
    expect(her.castTick).toBeGreaterThanOrEqual(0);
    run(w, SPELLS[SPELL_BOLT].castTicks + 3);
    expect(her.onTower).toBe(true);
    expect(her.order).toBe(ORDER_GUARD);
  });

  it('the tower soaks the first fireballs; the next hurts her and knocks her off', () => {
    const { w, her } = herUp();
    const hp = her.hp;
    const ball = () => ({ id: 1, owner: 0, tribe: 1, from: away(her.p, 800), to: [...her.p], t0: 0, at: 0, side: 0, pct: 100, fromCm: 0, toCm: 0 });
    for (let k = 0; k < COMBAT.towerSoak; k++) rules(w).landBall(ball());
    expect(her.hp).toBe(hp);
    expect(her.onTower).toBe(true);
    rules(w).landBall(ball());
    expect(her.hp).toBeLessThan(hp);
    expect(her.onTower).toBe(false);
    expect(her.tower).toBe(0);
    expect(her.state).toBe(FLYING);
  });

  it('a melee enemy at the door pulls her out instead of hitting her', () => {
    const { w, her } = herUp();
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 1, at: away(her.p, 300) });
    w.step();
    const foe = w.units.list.find((u) => u.village === 1 && u.role === ROLE_SHIELD)!;
    const hp = her.hp;
    w.issue({ kind: 'attack', ids: [foe.id], unit: her.id });
    let out = false;
    for (let k = 0; k < 200 && !out; k++) {
      w.step();
      out = !her.onTower;
      if (!out) expect(her.hp).toBe(hp);
    }
    expect(out).toBe(true);
    expect(her.tower).toBe(0);
  });
});
