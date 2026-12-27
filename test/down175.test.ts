/** Step 175 (Elliott): whoever is knocked down lies there a beat before getting up, and does what it was told meanwhile. */
import { describe, expect, it } from 'vitest';
import { knockDownTime, type ClipData } from '../src/render/peopleClips';
import { COMBAT } from '../src/sim/economy';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { ALIVE, DOWN, FLYING, ORDER_MOVE, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';

type V = [number, number, number];
function at(w: World, eastM: number, northM: number): V {
  const n = w.units.villagePos(0).map((x) => x / SPHERE_UNITS);
  const l = Math.hypot(n[0], n[1]);
  const e = [-n[1] / l, n[0] / l, 0], f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = n.map((x, k) => x + (e[k] * eastM + f[k] * northM) / PLANET_RADIUS_M);
  const L = Math.hypot(...p);
  return p.map((x) => Math.round((x * SPHERE_UNITS) / L)) as V;
}
const metres = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * PLANET_RADIUS_M) / SPHERE_UNITS;
type Rules = { knock(u: Unit, src: readonly number[], dist: number, weapon?: boolean): void };

function shields(count: number): { w: World; us: Unit[] } {
  const w = new World(5);
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHIELD, count, at: at(w, 40, 0) });
  w.step();
  return { w, us: w.units.list.filter((u) => !before.has(u.id)) };
}
const throwAll = (w: World, us: readonly Unit[]): void => { for (const u of us) (w.units as unknown as Rules).knock(u, at(w, 40, 20), unitsFromCm(250)); };

describe('step 175: down for a beat', () => {
  it('they lie about 2 to 2.5 s, and a group does not get up as one', () => {
    const { w, us } = shields(8);
    throwAll(w, us);
    const down = new Map<number, number>(us.map((u) => [u.id, 0]));
    for (let k = 0; k < 60; k++) {
      w.step();
      for (const u of us) if (u.state === DOWN) down.set(u.id, down.get(u.id)! + 1);
    }
    const n = [...down.values()];
    expect(Math.min(...n)).toBeGreaterThanOrEqual(COMBAT.knockDown);
    expect(Math.max(...n)).toBeLessThanOrEqual(COMBAT.knockDown + COMBAT.knockDownMore);
    expect(new Set(n).size).toBeGreaterThan(1);
    expect(us.every((u) => u.state === ALIVE)).toBe(true);
  });

  it('an order given while they are thrown or down is carried out once they are up; the last one counts', () => {
    const { w, us } = shields(4);
    throwAll(w, us);
    w.step();
    expect(us.every((u) => u.state === FLYING)).toBe(true);
    const ids = us.map((u) => u.id);
    w.issue({ kind: 'moveUnits', ids, target: at(w, 40, 25) });
    for (let k = 0; k < 12; k++) w.step();
    expect(us.every((u) => u.state === DOWN)).toBe(true);
    const to = at(w, 40, -25);
    w.issue({ kind: 'moveUnits', ids, target: to });
    for (let k = 0; k < 25; k++) w.step();
    expect(us.every((u) => u.state === ALIVE && u.order === ORDER_MOVE && u.later.length === 0)).toBe(true);
    for (let k = 0; k < 250; k++) w.step();
    for (const u of us) expect(metres(u.p, to)).toBeLessThan(6);
  });

  it('just up, they are steady on their feet for a while', () => {
    const { w, us } = shields(1);
    throwAll(w, us);
    while (us[0].state !== ALIVE) w.step();
    expect(us[0].steadyT - w.tick).toBeGreaterThan(COMBAT.steadyTicks - 3);
  });

  it('the clip: falls, lies flat, then gets up so as to stand when the rules say so', () => {
    const c = { fps: 30, frames: 38 } as ClipData, end = 38 / 30, lie = 13 / 30;
    expect(knockDownTime('knocked-down', c, 0.2, Infinity)).toBeCloseTo(0.2);
    expect(knockDownTime('knocked-down', c, 0.7, Infinity)).toBeCloseTo(lie);
    expect(knockDownTime('knocked-down', c, 1.2, 1.5)).toBeCloseTo(lie);
    expect(knockDownTime('knocked-down', c, 2.5, 0.3)).toBeCloseTo(end - 0.3);
    expect(knockDownTime('knocked-down', c, 2.8, 0)).toBeCloseTo(end);
  });
});
