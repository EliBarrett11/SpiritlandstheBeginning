// Step 240 (Elliott): a Watch Tower calls the nearest of a kind itself, and whoever is up on one is chosen only from it.
import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { World } from '../src/sim/world';
import { LODGE_SHIELD, TOWER, type Building } from '../src/sim/buildings';
import { CALLER, ORDER_GUARD, ORDER_NONE, ROLE_EMBER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { OrderInput } from '../src/input/orders';
import { allowed } from '../src/net/orders';
import { buildingMark } from '../src/ui/markInfo';
import { finishedLodge, matchWorld, mine } from './train10b.helpers';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const far = (u: Unit, b: Building, w: World): number => { const d = w.units.info(b).door; return Math.hypot(u.p[0] - d[0], u.p[1] - d[1], u.p[2] - d[2]); };

function setUp(): { w: World; b: Building; shields: Unit[]; embers: Unit[]; her: Unit } {
  const w = matchWorld(1, 12, 0, 0), b = finishedLodge(w, TOWER), kin = mine(w);
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.issue({ kind: 'train', ids: kin.slice(0, 3).map((u) => u.id), role: ROLE_SHIELD });
  w.issue({ kind: 'train', ids: kin.slice(3, 5).map((u) => u.id), role: ROLE_EMBER });
  run(w, 5);
  const of = (role: number): Unit[] => mine(w).filter((u) => u.role === role).sort((a, z) => far(a, b, w) - far(z, b, w) || a.id - z.id);
  for (const u of [...of(ROLE_SHIELD), ...of(ROLE_EMBER)]) w.issue({ kind: 'stop', ids: [u.id] });
  run(w, 5);
  return { w, b, shields: of(ROLE_SHIELD), embers: of(ROLE_EMBER), her: w.units.list.find((u) => u.type === CALLER && u.village === 0)! };
}
const until = (w: World, ok: () => boolean): boolean => { for (let k = 0; k < 900 && !ok(); k++) w.step(); return ok(); };

describe('Step 240: a Watch Tower calls someone itself', () => {
  it('the nearest idle one of the kind comes, before a nearer busy one; busy ones when nobody is idle', () => {
    const { w, b, shields } = setUp();
    expect(shields.every((u) => u.order === ORDER_NONE)).toBe(true);
    const near = w.units.towerPick(b, ROLE_SHIELD)!;
    expect(near.id).toBe([...shields].sort((a, z) => far(a, b, w) - far(z, b, w) || a.id - z.id)[0].id);
    near.order = ORDER_GUARD;
    const next = w.units.towerPick(b, ROLE_SHIELD)!;
    expect(next.id).not.toBe(near.id);
    for (const u of shields) u.order = ORDER_GUARD;
    expect(w.units.towerPick(b, ROLE_SHIELD)!.id).toBe(near.id);
    expect(w.units.towerPick(b, 4)).toBeNull();
  });

  it('it climbs up; another kind takes over only once it is there; Come down empties the tower', () => {
    const { w, b, embers } = setUp();
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_SHIELD });
    expect(until(w, () => w.units.towerFolk(b.id).some((u) => u.onTower))).toBe(true);
    const first = w.units.towerFolk(b.id)[0];
    expect(first.role).toBe(ROLE_SHIELD);
    // The same kind again: nothing happens.
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_SHIELD });
    run(w, 5);
    expect(w.units.towerFolk(b.id).map((u) => u.id)).toEqual([first.id]);
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_EMBER });
    run(w, 2);
    let empty = 0;
    expect(until(w, () => { if (!w.units.towerFolk(b.id).some((u) => u.onTower)) empty++; return embers.some((u) => u.onTower); })).toBe(true);
    expect(empty).toBe(0);
    expect(w.units.towerFolk(b.id).length).toBe(1);
    expect(first.tower).toBe(0);
    expect(until(w, () => first.order === ORDER_NONE)).toBe(true);
    const up = w.units.towerFolk(b.id)[0];
    w.issue({ kind: 'towerOut', tower: b.id });
    run(w, 100);
    expect(w.units.towerFolk(b.id)).toEqual([]);
    expect(up.onTower).toBe(false);
    expect(up.order).toBe(ORDER_NONE);
  });

  it('the Spiritcaller comes too, and calls back works on the way', () => {
    const { w, b, her } = setUp();
    w.issue({ kind: 'towerCall', tower: b.id, role: 0 });
    run(w, 2);
    expect(her.tower).toBe(b.id);
    w.issue({ kind: 'towerOut', tower: b.id });
    run(w, 3);
    expect(her.tower).toBe(0);
    w.issue({ kind: 'towerCall', tower: b.id, role: 0 });
    expect(until(w, () => her.onTower)).toBe(true);
    // A warrior takes over from her.
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_SHIELD });
    expect(until(w, () => !her.onTower)).toBe(true);
    expect(w.units.towerFolk(b.id).map((u) => u.role)).toEqual([ROLE_SHIELD]);
  });

  it('the tower shows a ring for each kind, and the one up as chosen from it; only its owner may order it online', () => {
    const { w, b } = setUp(), ring = (id: string) => buildingMark(w, b, '#a00').actions!.find((a) => a.id === id);
    expect(buildingMark(w, b, '#a00').actions!.map((a) => a.id)).toEqual(['tower1', 'tower2', 'tower3', 'tower4', 'tower0']);
    expect(ring('tower1')!.off).toBe(false);
    expect(ring('tower4')!.off).toBe(true);
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_SHIELD });
    run(w, 3);
    expect(buildingMark(w, b, '#a00').foot).toBe('A Shieldbearer is on the way');
    expect(ring('towerout')!.label).toBe('Call back');
    until(w, () => w.units.towerFolk(b.id).some((u) => u.onTower));
    expect(ring('tower1')).toMatchObject({ label: 'Choose', on: true });
    expect(ring('towerout')!.label).toBe('Come down');
    for (const cmd of [{ kind: 'towerCall', tower: b.id, role: 1 }, { kind: 'towerOut', tower: b.id }] as const) {
      expect(allowed(w, 0, cmd)).toBe(cmd);
      expect(allowed(w, 1, cmd)).toBeNull();
    }
    expect(allowed(w, 0, { kind: 'towerOut', tower: finishedLodge(w, LODGE_SHIELD, 1).id })).toBeNull();
  });
});

describe('Step 240: whoever is up is chosen only from the tower', () => {
  const page = () => {
    const s = setUp(), { w, b, shields } = s;
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_SHIELD });
    until(w, () => shields.some((u) => u.onTower));
    const up = shields.find((u) => u.onTower)!, selected = new Set<number>(), said: string[] = [];
    const o = Object.assign(Object.create(OrderInput.prototype) as object, {
      world: w, debug: false, groups: [], lastGroup: { n: -1, t: 0 }, lastClick: { t: 0, x: 0, y: 0 }, perched: new Set<number>(), inView: new Set<number>(), picked: new Set<number>(),
      kin: { selected, screenPositions: () => [] }, cam: { rig: { focus: new THREE.Vector3(0, 200, 0), screenGroundSpan: () => 1000, flyTo: () => {} } },
      banners: { scope: 'planet', update: () => {}, caller: () => {} }, _v: new THREE.Vector3(), _w: new THREE.Vector3(), say: (t: string) => said.push(t),
    }) as unknown as OrderInput;
    return { ...s, up, selected, o, said, pts: shields.map((u, k) => ({ id: u.id, x: 100 + 60 * k, y: 100, ph: 40 })) };
  };

  it('a box, a click, a double-click, the banner, the army key and a group all pass over it', () => {
    const { o, up, selected, shields, pts, said } = page(), others = shields.filter((u) => u !== up).map((u) => u.id).sort(), got = (): number[] => [...selected].sort();
    o.select(pts, 0, 0, 400, 400, false);
    expect(got()).toEqual(others);
    const at = pts.find((p) => p.id === up.id)!;
    o.select([at], at.x, at.y, at.x, at.y, false);
    expect(got()).toEqual([]);
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 1000);
    const near = pts.find((p) => p.id !== up.id)!;
    o.select(pts, near.x, near.y, near.x, near.y, false, false, true);
    expect(got()).toEqual(others);
    selected.clear();
    o.bannerTap(ROLE_SHIELD, true, true);
    expect(got()).toEqual(others);
    o.army(false);
    expect(got()).not.toContain(up.id);
    const key = { code: 'Digit1', key: '1', ctrlKey: true, preventDefault: () => {} };
    o.groups[1] = [up.id, others[0]];
    (o as unknown as { onKey(e: unknown): void }).onKey(key);
    expect(got()).toEqual([others[0]]);
    o.groups[1] = [up.id];
    (o as unknown as { onKey(e: unknown): void }).onKey(key);
    expect(said.at(-1)).toContain('Group 1');
  });

  it('it drops out of the selection as it goes up, but stays chosen when the tower chose it', () => {
    const { w, o, up, selected, shields } = page(), look = (): void => (o as unknown as { leaveWatch(): void }).leaveWatch();
    for (const u of shields) selected.add(u.id);
    look();
    expect(selected.has(up.id)).toBe(false);
    expect(selected.size).toBe(shields.length - 1);
    // Chosen from the tower: it stays chosen, and an order brings it down.
    selected.clear();
    selected.add(up.id);
    look();
    expect(o.movers()).toEqual([up.id]);
    w.issue({ kind: 'moveUnits', ids: o.movers(), target: w.units.villagePos(0) as [number, number, number] });
    run(w, 3);
    expect(up.onTower).toBe(false);
    look();
    expect(selected.has(up.id)).toBe(true);
  });
});
