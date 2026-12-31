/** step 274: people say the name of what they are told to build, become or make. */
import { describe, expect, it } from 'vitest';
import { NamedWork } from '../src/render/namedWork';
import { BUILDING_TYPE_NAMES, LODGE_EMBER, STOREHOUSE } from '../src/sim/buildings';
import { ORDER_BUILD, ROLE_NAMES } from '../src/sim/units';
import { VESSEL_NAMES } from '../src/sim/vessels';
import { Answers, BUILDING_KEYS, NAMES, nameLine, type Speaker, UNIT_KEYS, VESSEL_KEYS } from '../src/ui/voices';

const kin = (id: number, more: Partial<Speaker> = {}): Speaker => ({ id, role: 0, caller: false, man: id % 3 === 0, ...more });
/** Just enough of a world: people 1 and 2 are the player's Kin, 3 a warrior, 4 a rival's. */
function world() {
  const list = [1, 2, 3, 4].map((id) => ({ id, village: id === 4 ? 1 : 0, type: 0, role: id === 3 ? 1 : 0, state: 0, order: 0, site: 0, craft: 0 }));
  const buildings: { id: number; village: number; type: number }[] = [{ id: 10, village: 0, type: LODGE_EMBER }, { id: 11, village: 0, type: 9 }];
  const queue = { ids: [] as number[] };
  const w = { tick: 1, units: { list, byId: (id: number) => list.find((u) => u.id === id), queueOf: () => queue }, buildings: { list: buildings, byId: (id: number) => buildings.find((b) => b.id === id) } };
  return { w, list, buildings, queue, work: new NamedWork(w as never, 0) };
}

describe('step 274: names said by those given the work', () => {
  it('has a name for every building, unit and vessel, each its own', () => {
    expect(BUILDING_KEYS.length).toBe(BUILDING_TYPE_NAMES.length);
    expect(BUILDING_TYPE_NAMES[BUILDING_KEYS.indexOf(null)]).toBe('Woodpile');
    expect([BUILDING_KEYS.indexOf('store'), BUILDING_TYPE_NAMES[BUILDING_KEYS.indexOf('dock')]]).toEqual([STOREHOUSE, 'Dock']);
    expect(UNIT_KEYS.length).toBe(ROLE_NAMES.indexOf('Wanderer'));
    expect(VESSEL_KEYS.length).toBe(VESSEL_NAMES.length);
    expect(new Set(NAMES).size).toBe(17);
  });
  it('names a building once its plot is down: by those sent, else by those the rules send, never when refused', () => {
    const t = world(), place = (ids: number[]) => t.work.gave({ kind: 'placeHut', village: 0, face: 0, i: 0, j: 0, facing: 0, ids, type: STOREHOUSE } as never);
    expect(place([3, 2])).toBe(true);
    expect(t.work.taken()).toBeNull();
    t.buildings.push({ id: 20, village: 1, type: STOREHOUSE });
    expect(t.work.taken()).toBeNull();
    t.buildings.push({ id: 21, village: 0, type: STOREHOUSE });
    expect(t.work.taken()).toEqual({ name: 'store', ids: [2] });
    expect(t.work.taken()).toBeNull();
    place([]);
    Object.assign(t.list[0], { order: ORDER_BUILD, site: 22 });
    t.buildings.push({ id: 22, village: 0, type: STOREHOUSE });
    expect(t.work.taken()).toEqual({ name: 'store', ids: [1] });
    place([1]);
    t.w.tick += 30;
    expect(t.work.taken()).toBeNull();
    t.buildings.push({ id: 23, village: 0, type: STOREHOUSE });
    expect(t.work.taken()).toBeNull();
  });
  it('names what a Kin becomes or makes; other orders are answered as before', () => {
    const t = world();
    expect(t.work.gave({ kind: 'trainAt', ids: [1], lodge: 10 } as never)).toBe(true);
    expect(t.work.taken()).toEqual({ name: 'ember', ids: [1] });
    t.work.gave({ kind: 'trainCall', lodge: 10 } as never);
    expect(t.work.taken()).toBeNull();
    t.queue.ids = [2];
    expect(t.work.taken()).toEqual({ name: 'ember', ids: [2] });
    t.work.gave({ kind: 'yardCall', building: 11 } as never);
    expect(t.work.taken()).toBeNull();
    t.list[1].craft = 11;
    expect(t.work.taken()).toEqual({ name: 'canoe', ids: [2] });
    expect(t.work.gave({ kind: 'moveUnits', ids: [1], target: [0, 0, 0] } as never)).toBe(false);
  });
  it('says a new name at once and an old one less and less; only Kin say them', () => {
    const a = new Answers(() => 0), us = [kin(1), kin(2)];
    expect(a.nextName(us, 'hut', 0)).toBe('kin-w2-name-hut1');
    expect(a.nextName(us, 'dock', 2)).toContain('name-dock');
    expect(a.nextName(us, 'hut', 6)).toBe('kin-w2-name-hut2');
    expect(a.nextName(us, 'hut', 12)).toContain('order');
    let names = 0;
    for (let t = 20; t < 320; t += 3) if (a.nextName(us, 'hut', t)?.includes('name')) names++;
    expect(names).toBeGreaterThan(5);
    expect(names).toBeLessThan(15);
    expect(nameLine(kin(1, { role: 1 }), 'hut', 0)).toBeNull();
    expect(new Answers().nextName([], 'hut', 0)).toBeNull();
  });
});
