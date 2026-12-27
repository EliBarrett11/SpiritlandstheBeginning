import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { PROGRESS_FULL, STOREHOUSE } from '../src/sim/buildings';
import { ALIVE, CALLER } from '../src/sim/units';
import { UI_SIZES, fitOf } from '../src/ui/fit';
import { fillHuts, foodInReach, homesState } from '../src/ui/markInfo';

const start = (seed: number, huts = 3, kin = 12, wood = 7): World => {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts, kin, wood });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  w.step();
  return w;
};

describe('step 194: the starting Storehouse', () => {
  it('stands finished in every village in place of the stockpile, holding the starting wood', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = start(seed);
      for (const v of [0, 1]) {
        const own = w.buildings.list.filter((b) => b.type === STOREHOUSE && w.units.villageOfSite(b) === v);
        expect(own.length, `seed ${seed}, village ${v}`).toBe(1);
        expect(own[0].progress).toBe(PROGRESS_FULL);
        expect(w.woods.pile.get(own[0].id)).toBe(7);
        expect(w.woods.wood[v]).toBe(7);
      }
    }
  });
});

describe('step 194: homes', () => {
  it('Fill Huts sends each idle Kin to one Hut with an empty bed, and no more than fit', () => {
    const w = start(3, 3, 5);
    for (let k = 0; k < 20; k++) w.step();
    const { empty, orders } = fillHuts(w, 0);
    const ids = orders.flatMap((o) => o.ids);
    expect(empty).toBeGreaterThan(0);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.length).toBeLessThanOrEqual(empty);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      const u = w.units.byId(id)!;
      expect([u.village, u.state, u.type === CALLER, u.role]).toEqual([0, ALIVE, false, 0]);
    }
    for (const o of orders) w.issue({ kind: 'enterHut', ids: o.ids, hut: o.hut });
    for (let k = 0; k < 600; k++) w.step();
    expect(fillHuts(w, 0).empty).toBeLessThan(empty);
  });

  it('says when the homes are nearly full, and full', () => {
    const w = start(3);
    const U = w.units;
    for (let k = 0; k < 20; k++) w.step();
    U.housing[0] = 40;
    expect(homesState(w, 0)).toBe('room');
    U.housing[0] = U.kinPop[0] + 1;
    expect(homesState(w, 0)).toBe('nearly');
    U.housing[0] = 0;
    expect(homesState(w, 0)).toBe('full');
  });

  it('a Storehouse with no food source near does not count as food in reach', () => {
    const w = start(3);
    expect(foodInReach(w, 0)).toBe(w.units.stores[0].some((s) => w.units.grovesNear(w.units.building(s.id)!).length > 0));
    w.units.food.groves.length = 0;
    expect(foodInReach(w, 0)).toBe(false);
  });
});

describe('step 194: the interface fits any window', () => {
  it('at every size a player can pick, the panel with all twenty spells fits the height', () => {
    for (const [W, H] of [[1024, 600], [1280, 720], [1366, 768], [1536, 730], [1920, 1080], [2560, 1440], [3440, 1440]])
      for (let size = UI_SIZES.min; size <= UI_SIZES.max; size += UI_SIZES.step) {
        const f = fitOf(W, H, size), at = `${W}x${H} at ${size}%`;
        expect(f.z, at).toBeGreaterThanOrEqual(0.5);
        expect((f.cols === 4 ? 748 : 950) * f.z, at).toBeLessThanOrEqual(H + 1);
        expect(f.colW + f.mapD, at).toBeLessThan(W * 0.75);
      }
  });
});
