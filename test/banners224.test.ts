import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { bannerAdds, bannerPick, type PickOf } from '../src/input/bannerPick';
import { OrderInput } from '../src/input/orders';
import { ALIVE, CALLER, ORDER_CHOP, ORDER_NONE, ROLE_KIN, type Unit } from '../src/sim/units';
import { matchWorld, mine } from './train10b.helpers';
import { CONTROLS } from '../src/ui/controlsPage';

/** Step 224: a unit banner chooses the nearest idle one, or the nearest whoever is busy. */
const kin: PickOf[] = [{ id: 1, idle: true, d: 30 }, { id: 2, idle: false, d: 5 }, { id: 3, idle: true, d: 12 }, { id: 4, idle: false, d: 20 }];
const ids = (chosen: number[], anyone: boolean, all = false): number[] => bannerPick(kin, new Set(chosen), anyone, all).map((u) => u.id);

describe('Step 224: the nearest, idle or busy', () => {
  it('idle only passes over the busy ones, however near', () => {
    expect(ids([], false)).toEqual([3]);
    expect(ids([3], false)).toEqual([1]);
    expect(ids([1, 3], false)).toEqual([]);
    expect(ids([], false, true)).toEqual([3, 1]);
  });
  it('idle or busy goes by distance alone, one more each click', () => {
    expect(ids([], true)).toEqual([2]);
    expect(ids([2], true)).toEqual([3]);
    expect(ids([2, 3], true)).toEqual([4]);
    expect(ids([], true, true)).toEqual([2, 3, 4, 1]);
  });
  it('adds to busy ones the banners picked, and starts afresh once they have an order', () => {
    const idle = (id: number): boolean => id === 1 || id === 3;
    expect(bannerAdds([1, 3], new Set(), idle)).toBe(true);
    expect(bannerAdds([2, 1], new Set([2]), idle)).toBe(true);
    expect(bannerAdds([2, 1], new Set(), idle)).toBe(false);
    expect(bannerAdds([2, 4], new Set([2]), idle)).toBe(false);
  });
  it('is on the controls page', () => {
    expect(CONTROLS.flatMap(([, rows]) => rows).some(([k]) => k === 'Click the number on a unit banner')).toBe(true);
  });
});

describe('Step 224: the banners in a real match', () => {
  const setUp = () => {
    const world = matchWorld();
    world.issue({ kind: 'spawnCaller', village: 0 });
    for (let t = 0; t < 20; t++) world.step();
    const people = mine(world).filter((u) => u.role === ROLE_KIN && !u.inside && !u.vessel), selected = new Set<number>();
    const p = people[0].p, focus = new THREE.Vector3(p[0], p[1], p[2]).normalize().multiplyScalar(200);
    // (The banners' own part of the orders, without a page: only what it reads.)
    const o = Object.assign(Object.create(OrderInput.prototype) as object, {
      world, kin: { selected, screenPositions: () => [] }, cam: { rig: { focus, screenGroundSpan: () => 1000, flyTo: () => {} } },
      banners: { scope: 'planet', update: () => {}, caller: () => {} }, inView: new Set<number>(), picked: new Set<number>(), _v: new THREE.Vector3(), _w: new THREE.Vector3(), say: () => {},
    }) as unknown as OrderInput;
    const far = (u: Unit): number => new THREE.Vector3(u.p[0], u.p[1], u.p[2]).normalize().distanceTo(focus.clone().normalize());
    const near = [...people].sort((a, b) => far(a) - far(b) || a.id - b.id);
    // The two nearest are at work.
    for (const u of near.slice(0, 2)) u.order = ORDER_CHOP;
    for (const u of near.slice(2)) { u.order = ORDER_NONE; u.log = 0; }
    return { o, near: near.map((u) => u.id), selected };
  };
  it('passes over the busy ones for an idle click, and takes them for the other', () => {
    const { o, near, selected } = setUp();
    o.bannerTap(ROLE_KIN, false);
    expect([...selected]).toEqual([near[2]]);
    selected.clear();
    o.bannerTap(ROLE_KIN, false, true);
    o.bannerTap(ROLE_KIN, false, true);
    o.bannerTap(ROLE_KIN, false, true);
    expect([...selected]).toEqual(near.slice(0, 3));
    o.bannerTap(ROLE_KIN, true, true);
    expect(selected.size).toBe(near.length);
  });
  it('starts a new group after an order', () => {
    const { o, near, selected } = setUp();
    o.bannerTap(ROLE_KIN, false, true);
    o.bannerTap(ROLE_KIN, false, true);
    o.ordered();
    o.bannerTap(ROLE_KIN, false, true);
    expect([...selected]).toEqual([near[0]]);
  });
  it('step 269: Shift + click takes your Spiritcaller and other kinds together, in either order', () => {
    const { o, near, selected } = setUp();
    const her = o['world'].units.list.find((u) => u.type === CALLER && u.village === 0 && u.state === ALIVE)!.id;
    const both = [her, ...near.slice(2)].sort((a, b) => a - b), got = (): number[] => [...selected].sort((a, b) => a - b);
    o.callerTap();
    expect(got()).toEqual([her]);
    o.bannerTap(ROLE_KIN, true);
    expect(got()).toEqual(both);
    o.callerTap();
    expect(selected.has(her)).toBe(false);
    selected.clear();
    o.bannerTap(ROLE_KIN, true);
    o.callerTap();
    expect(got()).toEqual(both);
    // A plain click on her banner first (she is chosen alone), then Shift + click on another.
    o.ordered();
    selected.clear();
    selected.add(her);
    o.bannerTap(ROLE_KIN, true);
    expect(got()).toEqual(both);
    // One more by a plain click joins them; after an order a plain click starts a new group, Shift still adds.
    o.bannerTap(ROLE_KIN, false, true);
    expect(selected.size).toBe(both.length + 1);
    o.ordered();
    o.bannerTap(ROLE_KIN, true);
    expect(selected.has(her)).toBe(true);
    o.ordered();
    o.bannerTap(ROLE_KIN, false);
    expect(got()).toEqual([near[2]]);
  });
});
