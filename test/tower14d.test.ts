// Step 14d: the Watch Tower: placed and built by Kin like a lodge, it sees 45 m round; a warrior sent to it stands on
// its platform (and sees from there) until given another order.
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { TOWER, HUT, LODGE_SHIELD, PROGRESS_FULL, woodNeedOf, typeCells, isKinBuilt } from '../src/sim/buildings';
import { BUILD } from '../src/sim/economy';
import { pointIndex, SPHERE_UNITS } from '../src/sim/cube';
import { ROLE_SHIELD, ROLE_KIN, ORDER_GUARD } from '../src/sim/units';
import { lodgeSpot, matchWorld, mine } from './train10b.helpers';
import { buildTower } from '../src/render/lodgeKit';
import { buildHutModels, lodOpts, MODEL } from '../src/render/hutKit';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };

function finishedTower(w: World, v = 0) {
  const s = lodgeSpot(w, TOWER, v);
  const before = w.buildings.list.length;
  w.issue({ kind: 'place', ...s, progress: 1000, type: TOWER });
  w.step();
  const b = w.buildings.list[before];
  if (!b || b.type !== TOWER) throw new Error('tower not placed');
  b.village = v;
  return b;
}

describe('Step 14d: the Watch Tower', () => {
  it('is a 2 x 2 plot that Kin build, 6 wood in four stages', () => {
    expect(isKinBuilt(TOWER)).toBe(true);
    expect(typeCells(TOWER, 10, 10, 0).length / 2).toBe(4);
    expect(woodNeedOf(TOWER, 0)).toBe(6);
    expect(BUILD.towerStageWood.reduce((a, b) => a + b, 0)).toBe(6);
  });

  it('Kin place and build it to the end with wood from the pile', () => {
    const w = matchWorld(1, 12, 30, 0);
    const s = lodgeSpot(w, TOWER, 0);
    w.issue({ kind: 'placeHut', village: 0, ...s, type: TOWER, ids: mine(w).slice(0, 5).map((u) => u.id) });
    run(w, 2);
    const b = w.buildings.list.find((x) => x.type === TOWER)!;
    expect(b).toBeTruthy();
    for (let k = 0; k < 2400 && b.progress < PROGRESS_FULL; k++) w.step();
    expect(b.progress).toBe(PROGRESS_FULL);
    expect(b.woodUsed).toBe(6);
  });

  it('a finished tower sees 45 m round', () => {
    const w = matchWorld(1, 6, 0, 0);
    const b = finishedTower(w);
    run(w, 8);
    const g = w.units.graph;
    const at = g.idOf[b.face][pointIndex(b.i, b.j)];
    const R = Math.hypot(g.pos[at * 3], g.pos[at * 3 + 1], g.pos[at * 3 + 2]);
    // Points 38-42 m from the tower, all round: seen by tribe 0 (nothing else of tribe 0 is that far out on all sides).
    let n = 0, seen = 0;
    for (let p = 0; p < g.count; p++) {
      const d = Math.hypot(g.pos[p * 3] - g.pos[at * 3], g.pos[p * 3 + 1] - g.pos[at * 3 + 1], g.pos[p * 3 + 2] - g.pos[at * 3 + 2]) * (200 / R);
      if (d < 38 || d > 42) continue;
      n++;
      if (w.vision.sees(0, p)) seen++;
    }
    expect(n).toBeGreaterThan(30);
    expect(seen).toBe(n);
  });

  it('step 190: a building sees nothing until it is finished; a Hut growing bigger keeps its sight', () => {
    const w = matchWorld(1, 6, 0, 0);
    const eyeOf = (b: { face: number; i: number; j: number }) => {
      const at = w.units.graph.idOf[b.face][pointIndex(b.i, b.j)];
      return w.eyes().find((e) => e.tribe === 0 && e.point === at && !w.units.list.some((u) => u.p === e.p));
    };
    for (const type of [TOWER, LODGE_SHIELD, HUT]) {
      const before = w.buildings.list.length;
      w.issue({ kind: 'place', ...lodgeSpot(w, type, 0), progress: 0, type });
      w.step();
      const b = w.buildings.list[before];
      expect(b.type).toBe(type);
      b.village = 0;
      expect(eyeOf(b)).toBeUndefined();
      b.progress = PROGRESS_FULL - 1;
      expect(eyeOf(b)).toBeUndefined();
      b.progress = PROGRESS_FULL;
      expect(eyeOf(b)).toBeDefined();
      if (type !== HUT) continue;
      expect(w.buildings.startGrowth(b)).toBe(true);
      expect(eyeOf(b)).toBeDefined();
    }
  });

  it('a warrior sent to it climbs to the platform and sees from there; another order brings it down', () => {
    const w = matchWorld(1, 12, 0, 0);
    const b = finishedTower(w);
    const kin = mine(w).filter((u) => u.role === ROLE_KIN).slice(0, 3);
    w.issue({ kind: 'train', ids: kin.map((u) => u.id), role: ROLE_SHIELD });
    run(w, 2);
    const ids = kin.map((u) => u.id);
    w.issue({ kind: 'postTower', ids, tower: b.id });
    let up = false;
    for (let k = 0; k < 600 && !up; k++) {
      w.step();
      up = w.units.list.some((u) => u.onTower && u.tower === b.id);
    }
    expect(up).toBe(true);
    const on = w.units.list.filter((u) => u.onTower);
    expect(on.length).toBe(1);
    expect(on[0].order).toBe(ORDER_GUARD);
    // Its eye is the tower's (45 m).
    const eye = w.eyes().find((e) => e.tribe === 0 && e.sightM === 45 && e.point === w.units.graph.idOf[b.face][pointIndex(b.i, b.j)]);
    expect(eye).toBeTruthy();
    // A move order: off the tower.
    const c = w.units.villagePos(0);
    w.issue({ kind: 'moveUnits', ids: [on[0].id], target: [c[0], c[1], c[2]] });
    run(w, 3);
    expect(w.units.byId(on[0].id)!.onTower).toBe(false);
    expect(w.units.byId(on[0].id)!.tower).toBe(0);
  });

  it('a second order to a manned tower does not put a second warrior on it', () => {
    const w = matchWorld(1, 12, 0, 0);
    const b = finishedTower(w);
    const kin = mine(w).filter((u) => u.role === ROLE_KIN).slice(0, 2);
    w.issue({ kind: 'train', ids: kin.map((u) => u.id), role: ROLE_SHIELD });
    run(w, 2);
    w.issue({ kind: 'postTower', ids: [kin[0].id], tower: b.id });
    run(w, 400);
    w.issue({ kind: 'postTower', ids: [kin[1].id], tower: b.id });
    run(w, 400);
    expect(w.units.list.filter((u) => u.tower === b.id).length).toBe(1);
  });

  it('the model has every stage and sits in its 2 x 2 plot', () => {
    const m = buildTower(lodOpts(0), 6);
    expect(m.parts.length).toBeGreaterThan(40);
    const pos = m.opaque.position;
    let maxXZ = 0, maxY = 0;
    for (let k = 0; k < pos.length; k += 3) {
      maxXZ = Math.max(maxXZ, Math.abs(pos[k]), Math.abs(pos[k + 2]));
      maxY = Math.max(maxY, pos[k + 1]);
    }
    expect(maxXZ).toBeLessThan(3.0);
    expect(maxY).toBeGreaterThan(5.5);
    expect(buildHutModels().length).toBeGreaterThan(MODEL.tower);
    void SPHERE_UNITS;
  });
});
