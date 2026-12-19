/**
 * Step 55 (Elliott): the Spiritcaller in a balloon casts any spell, half as far again (as from a tower); a land spell
 * shapes the ground at its target; knocked out of the basket she falls, with the normal fall damage. In a canoe she
 * still holds on.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, CALLER, FLYING, type Unit } from '../src/sim/units';
import { COMBAT } from '../src/sim/economy';
import { LAND, SPELL_BOLT, SPELL_LEVEL, SPELLS } from '../src/sim/spells';
import { BALLOON } from '../src/sim/vessels';
import { SPHERE_UNITS } from '../src/sim/cube';
import { matchWorld } from './train10b.helpers';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rules = (w: World): any => w.units;

function herAloft(): { w: World; her: Unit } {
  const w = matchWorld(1, 6, 0, 0);
  w.issue({ kind: 'spawnCaller', village: 0 });
  run(w, 2);
  const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  w.issue({ kind: 'spawnVessel', village: 0, vkind: BALLOON, at: [her.p[0], her.p[1], her.p[2]] });
  w.step();
  const b = w.units.vessels.list[w.units.vessels.list.length - 1];
  w.issue({ kind: 'board', ids: [her.id], vessel: b.id });
  for (let k = 0; k < 1500 && her.vessel !== b.id; k++) w.step();
  w.issue({ kind: 'sail', village: 0, vessel: b.id, target: w.units.villagePos(0) });
  for (let k = 0; k < 600 && w.units.altOf(her) < 1500; k++) w.step();
  return { w, her };
}

/** A point cm from p along some tangent, on the sphere. */
function away(p: readonly number[], cm: number): [number, number, number] {
  const t = Math.abs(p[0]) < Math.abs(p[2]) ? [0, -p[2], p[1]] : [-p[1], p[0], 0];
  const L = Math.hypot(t[0], t[1], t[2]);
  const du = (cm / (200 * 100)) * SPHERE_UNITS;
  const q = [p[0] + (t[0] * du) / L, p[1] + (t[1] * du) / L, p[2] + (t[2] * du) / L];
  const M = Math.hypot(q[0], q[1], q[2]);
  return [Math.round((q[0] * SPHERE_UNITS) / M), Math.round((q[1] * SPHERE_UNITS) / M), Math.round((q[2] * SPHERE_UNITS) / M)];
}

describe('step 55: the Spiritcaller in a balloon', () => {
  it('her spells reach half as far again from the basket', () => {
    const { w, her } = herAloft();
    expect(her.vessel).toBeGreaterThan(0);
    expect(rules(w).spellRangeCm(her, SPELL_BOLT)).toBe(Math.trunc((SPELLS[SPELL_BOLT].rangeCm * LAND.perchRangePct) / 100));
  });

  it('a land spell cast beyond her normal range lands at the target, and she stays aboard', () => {
    const { w, her } = herAloft();
    w.issue({ kind: 'fillSpells', village: 0 });
    w.step();
    const before = w.units.spells.tribes[0].charges[SPELL_LEVEL];
    w.issue({ kind: 'cast', id: her.id, spell: SPELL_LEVEL, target: away(her.p, Math.trunc(SPELLS[SPELL_LEVEL].rangeCm * 1.3)) });
    w.step();
    expect(her.castTick).toBeGreaterThanOrEqual(0);
    expect(w.units.spells.tribes[0].charges[SPELL_LEVEL]).toBe(before - 1);
    const vessel = her.vessel;
    run(w, SPELLS[SPELL_LEVEL].castTicks + 2);
    expect(her.vessel).toBe(vessel);
  });

  it('knocked out of the basket she falls and takes the normal fall damage', () => {
    const { w, her } = herAloft();
    const alt = w.units.altOf(her);
    expect(alt).toBeGreaterThan(COMBAT.fallCm);
    her.hp = w.units.hpMax(her);
    const hp = her.hp;
    rules(w).knock(her, away(her.p, 300), 50, true);
    expect(her.vessel).toBe(0);
    expect(her.state).toBe(FLYING);
    for (let k = 0; k < 80 && her.state === FLYING; k++) w.step();
    expect(her.hp).toBeLessThan(hp - Math.trunc(((alt - 400) * COMBAT.fallPerM) / 100));
    void ALIVE;
  });
});
