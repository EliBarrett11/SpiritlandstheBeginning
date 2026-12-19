/**
 * Step 50 (Elliott): a Spiritcaller takes no damage from her own spells, her own lava or her own burning; her own
 * spells still move and throw her; the landing or fall from her own throw hurts but never kills her. The same for
 * every Spiritcaller; her people are still hurt.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, CALLER, DEAD, FLYING, KIN, type Unit } from '../src/sim/units';

function matchWorld(): World {
  const w = new World(1);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 12, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.issue({ kind: 'spawnCaller', village: 1 });
  w.step();
  w.step();
  return w;
}
const callerOf = (w: World, v: number): Unit => w.units.list.find((u) => u.type === CALLER && u.village === v)!;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rules = (w: World): any => w.units;
const land = (w: World, u: Unit): void => {
  for (let k = 0; k < 80 && u.state === FLYING; k++) w.step();
};

describe('step 50: a Spiritcaller is immune to her own spells', () => {
  it("her own Fire Mountain heave and Ember Rain stone throw her but never hurt her; a rival's do", () => {
    const w = matchWorld();
    const me = callerOf(w, 0), them = callerOf(w, 1);
    const hp = me.hp;
    rules(w).heave([...me.p], 0);
    expect(me.state).toBe(FLYING);
    expect(me.hp).toBe(hp);
    rules(w).heave([...them.p], 0);
    expect(them.hp).toBeLessThan(w.units.hpMax(them));
    land(w, me);
    for (let k = 0; k < 40 && me.state !== ALIVE; k++) w.step();
    const hp2 = me.hp;
    rules(w).emberStone([...me.p], 0);
    expect(me.hp).toBe(hp2);
  });

  it('a fall from her own throw hurts her but leaves her alive, even at 1 health', () => {
    const w = matchWorld();
    const me = callerOf(w, 0);
    me.hp = 3;
    rules(w).heave([...me.p], 0);
    expect(me.state).toBe(FLYING);
    me.fallCm = 5000;
    land(w, me);
    expect(me.state).not.toBe(DEAD);
    expect(me.hp).toBe(1);
  });

  it('the same fall from a rival spell kills her', () => {
    const w = matchWorld();
    const me = callerOf(w, 0);
    me.hp = 30; // the stone's own 25 leaves her 5
    rules(w).emberStone([...me.p], 1);
    expect(me.state).toBe(FLYING);
    me.fallCm = 5000;
    land(w, me);
    expect(me.state).toBe(DEAD);
  });

  it('she stands in her own lava unharmed; a rival lava kills her and her own lava kills her Kin', () => {
    const w = matchWorld();
    const me = callerOf(w, 0);
    const kin = w.units.list.find((u) => u.type === KIN && u.village === 0 && u.state === ALIVE)!;
    const LA = w.units.spells.lava;
    const pour = (u: Unit, own: number): void => {
      LA.vol[u.point] = 200;
      LA.heat[u.point] = 600;
      LA.own[u.point] = own;
      if (!LA.active.includes(u.point)) LA.active.push(u.point);
    };
    pour(me, 1);
    pour(kin, 1);
    w.step();
    expect(me.state).not.toBe(DEAD);
    expect(kin.state).toBe(DEAD);
    pour(me, 2);
    w.step();
    expect(me.state).toBe(DEAD);
  });
});
