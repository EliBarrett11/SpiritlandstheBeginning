/**
 * Elliott (2026-12-19): only Kin chop and build. Warriors (Shieldbearers, Emberthrowers, Truthsingers, Shades) and
 * the Spiritcaller never take a chop, build or repair order, even in a mixed selection; the Kin in it do.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { CALLER, KIN, ORDER_BUILD, ORDER_CHOP, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';

function mixed(): { w: World; all: Unit[] } {
  const w = new World(1);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 20 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  const at = w.units.villagePos(0);
  for (const role of [ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER, ROLE_SHADE]) w.issue({ kind: 'spawnArmy', village: 0, role, count: 2, at: [...at] as [number, number, number] });
  w.step();
  w.step();
  return { w, all: w.units.list.filter((u) => u.village === 0) };
}
const isKin = (u: Unit): boolean => u.type === KIN && u.role === ROLE_KIN;

describe('only Kin chop and build', () => {
  it('a chop order on a mixed selection reaches only the Kin', () => {
    const { w, all } = mixed();
    expect(all.some((u) => u.type === CALLER)).toBe(true);
    expect(all.filter((u) => !isKin(u)).length).toBeGreaterThanOrEqual(9);
    const c = w.units.villagePos(0);
    let tree = -1, bd = Infinity;
    for (let k = 0; k < w.trees.count; k++) {
      const d = (w.trees.pos[k * 3] - c[0]) ** 2 + (w.trees.pos[k * 3 + 1] - c[1]) ** 2 + (w.trees.pos[k * 3 + 2] - c[2]) ** 2;
      if (d < bd) [bd, tree] = [d, k];
    }
    w.issue({ kind: 'chop', ids: all.map((u) => u.id), tree });
    for (let k = 0; k < 5; k++) w.step();
    for (const u of all) if (!isKin(u)) expect(u.order, `role ${u.role} type ${u.type}`).not.toBe(ORDER_CHOP);
    expect(all.filter((u) => isKin(u) && u.order === ORDER_CHOP).length).toBeGreaterThan(0);
  });

  it('a repair (build) order on a mixed selection reaches only the Kin', () => {
    const { w, all } = mixed();
    const hut = w.buildings.list.find((b) => b.village === 0)!;
    hut.health = Math.trunc(hut.health / 2);
    w.issue({ kind: 'repair', ids: all.map((u) => u.id), building: hut.id });
    for (let k = 0; k < 5; k++) w.step();
    for (const u of all) if (!isKin(u)) {
      expect(u.order, `role ${u.role} type ${u.type}`).not.toBe(ORDER_BUILD);
      expect(u.site).toBe(0);
    }
    expect(all.filter((u) => isKin(u) && (u.order === ORDER_BUILD || u.site === hut.id)).length).toBeGreaterThan(0);
  });
});
