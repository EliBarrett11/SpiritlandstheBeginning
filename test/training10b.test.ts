/**
 * Step 10b: training warriors at the lodges, warrior orders and practice dummies (the rules).
 * - The line: at most queueMaxOf a lodge (13a-fix: a ring round it; was 5), one inside at a time; cancelling sends a Kin back to village life.
 * - A trained warrior is the same person (body seed, tribe, id); it leaves its Hut, births resume; the cap counts it.
 * - Training costs no wood; new warriors walk to the rally point.
 * - Order speeds: Kin 3.3, warriors 3.6, a sneaking Shade 1.8 m/s.
 * - Attack-move stops at a dummy in reach; guard comes back to its spot; standing ground never moves.
 * - Idle warriors never join village life (day or night); a group move ends in formation.
 * - Blows land on dummies, fireballs char them, a chant seats Kin-dummies; replays give the same checksums.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH } from '../src/sim/buildings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { BUILD, WAR } from '../src/sim/economy';
import { queueMaxOf } from '../src/sim/lodgeLine';
import {
  ALIVE, DUMMY_KIN, DUMMY_STRAW, EVE_NONE, HIT_FIRE, HIT_MELEE, ORDER_ATTACK, ORDER_BUILD, ORDER_CHOP, ORDER_GUARD, ORDER_HAUL, ORDER_NONE, ORDER_TRAIN, ORDER_WANDER,
  ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, isWarrior, unitsFromCm, type Unit,
} from '../src/sim/units';
import { finishedLodge, matchWorld, mine } from './train10b.helpers';

const cm = (u: number): number => (u * PLANET_RADIUS_M * 100) / SPHERE_UNITS;
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ahead = (u: Unit, m: number): [number, number, number] => [0, 1, 2].map((k) => u.p[k] + Math.trunc((u.h[k] * unitsFromCm(m * 100)) / 1024)) as [number, number, number];
const run = (w: World, n: number, each?: (t: number) => void): void => {
  for (let t = 0; t < n; t++) {
    each?.(t);
    w.step();
  }
};
/** Trains Kin at a lodge until done (or the time runs out). */
function trainAll(w: World, lodge: number, ids: number[], ticks = 2400): void {
  w.issue({ kind: 'trainAt', ids, lodge });
  for (let t = 0; t < ticks && ids.some((id) => !isWarrior(w.units.byId(id)!)); t++) w.step();
}
/** n warriors of a role for village 0 (debug training: the same person, given the role). */
function warriors(w: World, n: number, role: number): Unit[] {
  const us = mine(w).filter((u) => !isWarrior(u)).slice(0, n);
  w.issue({ kind: 'train', ids: us.map((u) => u.id), role });
  w.issue({ kind: 'stop', ids: us.map((u) => u.id) });
  w.step();
  return us;
}

/** After a cancelled training: village life, or (12b) a job from the village's work list (build, haul, chop). */
const BACK_HOME = [ORDER_WANDER, ORDER_BUILD, ORDER_HAUL, ORDER_CHOP];

describe('Step 10b: training at the lodges', () => {
  it('the line: at most queueMaxOf a lodge (extra refused), one inside at a time, cancel sends a Kin back to village life', () => {
    const max = queueMaxOf(LODGE_EMBER - LODGE_SHIELD);
    const w = matchWorld(1, max + 4, 30, 3);
    const b = finishedLodge(w, LODGE_EMBER);
    const ids = mine(w).slice(0, max + 2).map((u) => u.id);
    w.issue({ kind: 'trainAt', ids, lodge: b.id });
    w.step();
    const q = w.units.queueOf(b.id)!;
    expect(q.ids.length).toBe(max);
    // The 2 refused stay in village life.
    expect(ids.filter((id) => w.units.byId(id)!.order === ORDER_TRAIN).length).toBe(max);
    // A Train call on a full lodge adds nobody.
    w.issue({ kind: 'trainCall', lodge: b.id });
    w.step();
    expect(q.ids.length).toBe(max);
    let most = 0, firstIn = -1;
    run(w, 600, (t) => {
      const inside = w.units.list.filter((u) => u.inside).length;
      most = Math.max(most, inside);
      if (inside && firstIn < 0) firstIn = t;
    });
    expect(most, 'one inside at a time').toBe(1);
    expect(firstIn).toBeGreaterThan(0);
    // Cancel the last one waiting: back to village life, still a Kin.
    const last = q.ids[q.ids.length - 1];
    w.issue({ kind: 'cancelTrain', lodge: b.id, id: last });
    run(w, 20);
    expect(q.ids).not.toContain(last);
    expect(w.units.byId(last)!.role).toBe(ROLE_KIN);
    expect(BACK_HOME, 'village life or a village job (12b: an ended order goes to the work list first)').toContain(w.units.byId(last)!.order);
    // Cancel the one inside: it steps out as a Kin again.
    for (let t = 0; t < 600 && !w.units.list.some((u) => u.inside); t++) w.step();
    const inside = w.units.list.find((u) => u.inside)!;
    expect(inside).toBeDefined();
    w.issue({ kind: 'cancelTrain', lodge: b.id, id: inside.id });
    run(w, 5);
    expect(inside.inside).toBe(false);
    expect(inside.role).toBe(ROLE_KIN);
    expect(BACK_HOME).toContain(inside.order);
    expect(q.left).toBeGreaterThanOrEqual(0);
  });

  it('a trained warrior keeps its body, face, hair, sex (the look seed), tribe and id; the training times', () => {
    const w = matchWorld(2, 12, 0, 3);
    const lodges = [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE].map((t) => finishedLodge(w, t));
    const us = mine(w).slice(0, 4);
    const before = us.map((u) => ({ id: u.id, look: u.appearance, tribe: u.tribe }));
    const inAt = new Map<number, number>(), outAt = new Map<number, number>();
    us.forEach((u, k) => w.issue({ kind: 'trainAt', ids: [u.id], lodge: lodges[k].id }));
    for (let t = 0; t < 1500 && us.some((u) => !isWarrior(u)); t++) {
      w.step();
      for (const u of us) {
        if (u.inside && !inAt.has(u.id)) inAt.set(u.id, w.tick);
        if (isWarrior(u) && !outAt.has(u.id)) outAt.set(u.id, w.tick);
      }
    }
    us.forEach((u, k) => {
      expect(u.role).toBe(ROLE_SHIELD + k);
      expect({ id: u.id, look: u.appearance, tribe: u.tribe }).toEqual(before[k]);
      expect(u.lodge).toBe(lodges[k].id);
      // Training time inside: 12 / 16 / 16 / 14 s (within a tick).
      expect(Math.abs(outAt.get(u.id)! - inAt.get(u.id)! - WAR.trainTicks[k])).toBeLessThanOrEqual(1);
    });
    expect([...WAR.trainTicks]).toEqual([120, 160, 160, 140]);
  });

  it('a trained warrior leaves its Hut and births resume; warriors count toward the cap of 100', () => {
    // 3 small Huts house 12; with 14 Kin the village is full (14 = 12 + birthSlack): no births.
    const w = matchWorld(3, 14, 0, 3);
    const b = finishedLodge(w, LODGE_SHIELD);
    run(w, 600);
    const kin0 = w.units.kinPop[0];
    expect(kin0).toBe(14);
    const housed = mine(w).filter((u) => u.homeId).slice(0, 2);
    expect(housed.length).toBe(2);
    trainAll(w, b.id, housed.map((u) => u.id));
    for (const u of housed) {
      expect(isWarrior(u)).toBe(true);
      expect(u.homeId).toBe(0);
    }
    run(w, 900);
    // Two Kin trained away; births brought the Kin back to 14; the population counts the warriors too.
    expect(w.units.kinPop[0]).toBe(14);
    expect(w.units.population[0]).toBe(16);
    expect(w.units.warPop[0][ROLE_SHIELD]).toBe(2);
    // The cap: 100 counts Kin and warriors. 20 Huts (80 room), 60 Kin + 40 warriors: no births though the Huts have room.
    const c = matchWorld(4, 100, 0, 20);
    const war = mine(c).slice(0, 40).map((u) => u.id);
    c.issue({ kind: 'train', ids: war, role: ROLE_SHIELD });
    run(c, 30);
    const n0 = c.units.list.length;
    expect(c.units.kinPop[0]).toBe(60);
    // Room for more Kin (births would come if the cap did not count the warriors).
    expect(c.units.housing[0] + BUILD.birthSlack).toBeGreaterThan(c.units.kinPop[0]);
    run(c, 800);
    expect(c.units.list.length).toBe(n0);
    expect(c.units.population[0]).toBe(BUILD.popCap);
  });

  it('training spends no wood; new warriors walk to the rally point (else the lodge yard)', () => {
    // 3 logs: too few for a full Hut to grow (4), so nothing else takes wood off the woodpile.
    const w = matchWorld(5, 12, 3, 3);
    const b = finishedLodge(w, LODGE_TRUTH);
    const pile = () => w.woods.wood[0];
    const wood0 = pile();
    const yard = mine(w).slice(0, 1).map((u) => u.id);
    trainAll(w, b.id, yard);
    run(w, 300);
    const y = w.units.byId(yard[0])!;
    expect(dist(y.p, w.units.lodgePlaces(b).yard)).toBeLessThan(unitsFromCm(450));
    // A rally point 25 m from the door.
    const door = w.units.lodgePlaces(b).door;
    const out = w.units.lodgePlaces(b).out;
    const rally = [0, 1, 2].map((k) => door[k] + Math.trunc((out[k] * unitsFromCm(2500)) / 1024)) as [number, number, number];
    w.issue({ kind: 'rally', lodge: b.id, target: rally });
    const ids = mine(w).filter((u) => !isWarrior(u)).slice(0, 2).map((u) => u.id);
    trainAll(w, b.id, ids);
    run(w, 300);
    for (const id of ids) expect(cm(dist(w.units.byId(id)!.p, rally)), 'at the rally point').toBeLessThan(400);
    expect(pile()).toBe(wood0);
  });
});

describe('Step 10b: order speeds', () => {
  /** The fastest step (cm a tick) a unit takes on a straight 30 m order. */
  const topSpeed = (setup: (w: World, u: Unit) => void): number => {
    const w = matchWorld(1, 12, 0, 0);
    const u = mine(w)[0];
    setup(w, u);
    w.step();
    w.issue({ kind: 'moveUnits', ids: [u.id], target: ahead(u, 30) });
    let top = 0;
    let prev = [...u.p];
    run(w, 80, () => {
      top = Math.max(top, cm(dist(u.p, prev)));
      prev = [...u.p];
    });
    return top;
  };
  it('Kin and warriors 3.3 m/s (step 38), a sneaking Shade 1.8 m/s (walking somewhere: 1.39, step 13a)', () => {
    const kin = topSpeed(() => undefined);
    const shield = topSpeed((w, u) => w.issue({ kind: 'train', ids: [u.id], role: ROLE_SHIELD }));
    const shade = topSpeed((w, u) => w.issue({ kind: 'train', ids: [u.id], role: ROLE_SHADE }));
    const sneak = topSpeed((w, u) => {
      w.issue({ kind: 'train', ids: [u.id], role: ROLE_SHADE });
      w.issue({ kind: 'sneak', ids: [u.id], on: true });
    });
    console.log(`top speed (m/s): Kin ${(kin / 10).toFixed(2)}, Shieldbearer ${(shield / 10).toFixed(2)}, Shade ${(shade / 10).toFixed(2)}, Shade sneaking ${(sneak / 10).toFixed(2)}`);
    expect(kin).toBeCloseTo(33, 0);
    expect(shield).toBeCloseTo(33, 0);
    expect(shade).toBeCloseTo(33, 0);
    expect(sneak).toBeCloseTo(18, 0);
  });
});

describe('Step 10b: warrior orders and dummies', () => {
  it('attack-move stops to attack a dummy that comes within reach on the way', () => {
    const w = matchWorld(1, 12, 0, 0);
    const [u] = warriors(w, 1, ROLE_SHIELD);
    const far = ahead(u, 30);
    // A dummy 12 m along the way, a little to the side (within a spear's reach of the line).
    const d = ahead(u, 12);
    w.issue({ kind: 'placeDummy', target: d, dummy: DUMMY_STRAW });
    w.issue({ kind: 'attackMove', ids: [u.id], target: far });
    let hits = 0, last = -1;
    run(w, 200, () => {
      const dm = w.units.dummies[0];
      if (dm && dm.hit !== last) {
        last = dm.hit;
        hits++;
      }
    });
    expect(u.order).toBe(ORDER_ATTACK);
    expect(cm(dist(u.p, w.units.dummies[0].p))).toBeLessThan(WAR.rangeCm[0] + 5);
    expect(cm(dist(u.p, far))).toBeGreaterThan(1000);
    expect(w.units.dummies[0].hitKind).toBe(HIT_MELEE);
    expect(hits).toBeGreaterThan(2);
  });

  it('guard: it strikes a dummy near its spot and comes back to the spot when the dummy is gone', () => {
    const w = matchWorld(1, 12, 0, 0);
    const [u] = warriors(w, 1, ROLE_SHIELD);
    const spot = ahead(u, 8);
    w.issue({ kind: 'guard', ids: [u.id], target: spot });
    run(w, 80);
    expect(u.order).toBe(ORDER_GUARD);
    const g = [...u.guard];
    expect(cm(dist(u.p, g))).toBeLessThan(100);
    // A dummy 6 m from the spot: it goes and strikes it.
    w.issue({ kind: 'placeDummy', target: ahead(u, 6), dummy: DUMMY_STRAW });
    run(w, 120);
    expect(cm(dist(u.p, g))).toBeGreaterThan(300);
    expect(w.units.dummies[0].hit).toBeGreaterThan(0);
    // The dummy goes: back to the spot.
    w.issue({ kind: 'clearDummies' });
    run(w, 120);
    expect(u.order).toBe(ORDER_GUARD);
    expect(cm(dist(u.p, g))).toBeLessThan(100);
  });

  it('stand ground never moves: not for a dummy out of reach, nor when crowded; it strikes one within reach', () => {
    const w = matchWorld(1, 12, 0, 0);
    const [u, v] = warriors(w, 2, ROLE_SHIELD);
    w.issue({ kind: 'holdGround', ids: [u.id], on: true });
    run(w, 10);
    const at = [...u.p];
    w.issue({ kind: 'placeDummy', target: ahead(u, 4), dummy: DUMMY_STRAW });
    // Another unit walks right through its place.
    w.issue({ kind: 'moveUnits', ids: [v.id], target: ahead(u, -0.1) });
    let moved = 0;
    run(w, 300, () => (moved = Math.max(moved, cm(dist(u.p, at)))));
    expect(moved).toBeLessThan(1);
    expect(w.units.dummies[0].hit).toBe(-1);
    // A dummy within reach: struck, still without a step.
    w.issue({ kind: 'placeDummy', target: ahead(u, 1.2), dummy: DUMMY_STRAW });
    run(w, 100, () => (moved = Math.max(moved, cm(dist(u.p, at)))));
    expect(w.units.dummies[1].hit).toBeGreaterThan(0);
    expect(moved).toBeLessThan(1);
    expect(u.order).toBe(ORDER_NONE);
  });

  it('idle warriors never join village life (by day, in the evening and at night) and practise', () => {
    const w = matchWorld(6, 24, 0, 3);
    const lodge = finishedLodge(w, LODGE_SHIELD);
    const ids = mine(w).slice(0, 8).map((u) => u.id);
    trainAll(w, lodge.id, ids.slice(0, 4));
    trainAll(w, lodge.id, ids.slice(4, 8));
    const war = ids.map((id) => w.units.byId(id)!);
    // Sent to village life: refused.
    w.issue({ kind: 'wander', ids, on: true });
    w.issue({ kind: 'talk', ids });
    // From 16:30 through the evening and the night (fast clock: 60 game seconds a tick).
    w.issue({ kind: 'clock', s: 16 * 3600 + 1800, rate: 60 });
    let practised = 0, sat = 0, bad = 0;
    run(w, 1000, () => {
      for (const u of war) {
        if (u.order === ORDER_WANDER || u.eve !== EVE_NONE || u.group || u.homeId) bad++;
        if (u.drill === 1) practised++;
        if (u.drill === 2) sat++;
      }
    });
    expect(bad).toBe(0);
    expect(practised).toBeGreaterThan(0);
    expect(sat).toBeGreaterThan(0);
    for (const u of war) expect(u.state).toBe(ALIVE);
  });

  it('a group move ends in formation: Shieldbearers in front, then Emberthrowers, Truthsingers and Shades, facing the way', () => {
    const w = matchWorld(1, 20, 0, 0);
    const us = [...warriors(w, 4, ROLE_SHADE), ...warriors(w, 4, ROLE_SINGER), ...warriors(w, 4, ROLE_EMBER), ...warriors(w, 4, ROLE_SHIELD)];
    // The way of travel is measured from the group's middle, as the formation itself does (from one unit, the axis
    // tilts and a wide row's end seems to fall back; step 38's speeds showed it).
    const c = [0, 1, 2].map((i) => us.reduce((a, u) => a + u.p[i], 0) / us.length);
    const t = ahead(us[0], 25);
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: t });
    run(w, 250);
    // Along the way of travel (from where they started to the target): the front is furthest along.
    const dir = [t[0] - c[0], t[1] - c[1], t[2] - c[2]];
    const along = (u: Unit): number => (u.p[0] - t[0]) * dir[0] + (u.p[1] - t[1]) * dir[1] + (u.p[2] - t[2]) * dir[2];
    const mean = (role: number): number => {
      const r = us.filter((u) => u.role === role);
      return r.reduce((a, u) => a + along(u), 0) / r.length;
    };
    expect(mean(ROLE_SHIELD)).toBeGreaterThan(mean(ROLE_EMBER));
    expect(mean(ROLE_EMBER)).toBeGreaterThan(mean(ROLE_SINGER));
    expect(mean(ROLE_SINGER)).toBeGreaterThan(mean(ROLE_SHADE));
    for (const u of us) expect(cm(dist(u.p, t))).toBeLessThan(900);
  });

  it('fireballs land after their flight and char a dummy; a chant seats nearby Kin-dummies (an effect only)', () => {
    const w = matchWorld(1, 12, 0, 0);
    const [e] = warriors(w, 1, ROLE_EMBER);
    const [s] = warriors(w, 1, ROLE_SINGER);
    w.issue({ kind: 'placeDummy', target: ahead(e, 10), dummy: DUMMY_STRAW });
    w.issue({ kind: 'placeDummy', target: ahead(s, 5), dummy: DUMMY_KIN });
    w.issue({ kind: 'placeDummy', target: ahead(s, 25), dummy: DUMMY_KIN });
    w.step();
    const [straw, near, far] = w.units.dummies;
    w.issue({ kind: 'attack', ids: [e.id], dummy: straw.id });
    w.issue({ kind: 'attack', ids: [s.id], dummy: near.id });
    let swing = -1, landed = -1;
    run(w, 200, () => {
      if (e.swing >= 0 && swing < 0) swing = e.swing;
      if (straw.hit >= 0 && landed < 0) landed = straw.hit;
    });
    expect(straw.hitKind).toBe(HIT_FIRE);
    expect(landed - swing).toBeGreaterThan(WAR.fireLeave);
    expect(straw.char).toBe(WAR.charMax);
    expect(s.chant).toBe(true);
    expect(near.sitUntil).toBeGreaterThan(w.tick);
    expect(far.sitUntil).toBe(-1);
    // Dummies have no health: they never fall (still there, still standing).
    expect(w.units.dummies.length).toBe(3);
  });

  it('a recorded command list with training, orders and dummies replays to the same checksums', () => {
    const record = (): number[] => {
      const w = matchWorld(7, 16, 10, 3);
      const b = finishedLodge(w, LODGE_EMBER);
      const sums: number[] = [];
      const ids = mine(w).slice(0, 6).map((u) => u.id);
      for (let t = 0; t < 1500; t++) {
        if (t === 5) w.issue({ kind: 'trainAt', ids, lodge: b.id });
        if (t === 40) w.issue({ kind: 'trainCall', lodge: b.id });
        if (t === 60) w.issue({ kind: 'rally', lodge: b.id, target: [...mine(w)[8].p] as [number, number, number] });
        if (t === 300) w.issue({ kind: 'cancelTrain', lodge: b.id });
        if (t === 700) w.issue({ kind: 'placeDummy', target: [...mine(w)[9].p] as [number, number, number], dummy: DUMMY_STRAW });
        if (t === 710) w.issue({ kind: 'attackMove', ids, target: [...mine(w)[9].p] as [number, number, number] });
        if (t === 1100) w.issue({ kind: 'guard', ids: ids.slice(0, 2), target: [...mine(w)[10].p] as [number, number, number] });
        if (t === 1200) w.issue({ kind: 'holdGround', ids: ids.slice(2, 4), on: true });
        w.step();
        if (t % 50 === 0) sums.push(w.checksum());
      }
      return sums;
    };
    expect(record()).toEqual(record());
  });
});
