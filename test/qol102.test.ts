/**
 * Step 102, quality of life (the rules): Shift lines up any order, patrols, lodges on repeat, "+5", the wood share,
 * Kin kept free, and the end screen's numbers.
 */
import { describe, expect, it } from 'vitest';
import type { World } from '../src/sim/world';
import { LODGE_SHIELD, PROGRESS_FULL } from '../src/sim/buildings';
import { ALIVE, DEAD, isWarrior, KIN, ORDER_AMOVE, ORDER_BUILD, ORDER_CHOP, ORDER_GUARD, ORDER_MOVE, ORDER_NONE, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { pointIndex } from '../src/sim/cube';
import { finishedLodge, lodgeSpot, matchWorld, mine } from './train10b.helpers';

const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
const until = (w: World, n: number, ok: () => boolean): boolean => {
  for (let k = 0; k < n; k++) {
    if (ok()) return true;
    w.step();
  }
  return ok();
};
const gap = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const near = (u: Unit, p: readonly number[], m: number): boolean => gap(u.p, p) < unitsFromCm(m * 100);
/** A place m metres from the village centre towards a unit's side, on open ground. */
const place = (w: World, k: number): [number, number, number] => {
  const s = lodgeSpot(w, LODGE_SHIELD, 0, k);
  const g = w.units.graph, id = g.idOf[s.face][pointIndex(s.i, s.j)];
  return [g.pos[id * 3], g.pos[id * 3 + 1], g.pos[id * 3 + 2]];
};
const treeNear = (w: World, u: Unit): number => {
  const W = w.woods;
  let best = -1, bd = Infinity;
  for (let t = 0; t < W.count; t++) {
    if (W.cleared[t] || !W.hasWork(t) || !W.room(t)) continue;
    const d = gap(W.pos(t), u.p);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
};
const quiet = (w: World): void => {
  w.issue({ kind: 'setBusy', village: 0, on: false });
  w.step();
};
function warriors(w: World, n: number): Unit[] {
  const us = mine(w).slice(0, n);
  w.issue({ kind: 'train', ids: us.map((u) => u.id), role: ROLE_SHIELD });
  w.issue({ kind: 'stop', ids: us.map((u) => u.id) });
  w.step();
  return us;
}

describe('step 102: the order queue', () => {
  it('chop here, then build there', () => {
    const w = matchWorld(1, 6, 30);
    quiet(w);
    const u = mine(w)[0];
    const tree = treeNear(w, u);
    const s = lodgeSpot(w, LODGE_SHIELD);
    w.issue({ kind: 'chop', ids: [u.id], tree });
    w.step();
    w.issue({ kind: 'placeHut', village: 0, ...s, ids: [u.id], type: LODGE_SHIELD, queue: true });
    w.step();
    expect(u.order).toBe(ORDER_CHOP);
    expect(u.queue.length).toBe(1);
    const site = w.buildings.list[w.buildings.list.length - 1];
    expect(until(w, 6000, () => u.order === ORDER_BUILD && u.site === site.id)).toBe(true);
    expect(w.woods.hasWork(tree), 'the whole tree first').toBe(false);
    expect(w.units.logsCut[0]).toBeGreaterThanOrEqual(4);
  });

  it('two plots one after the other, then a move', () => {
    const w = matchWorld(1, 6, 60);
    quiet(w);
    const ids = mine(w).slice(0, 4).map((u) => u.id);
    const at = w.units.villagePos(0);
    for (const queue of [false, true]) {
      w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, LODGE_SHIELD), ids, type: LODGE_SHIELD, queue });
      w.step();
    }
    w.issue({ kind: 'moveUnits', ids, target: at, queue: true });
    w.step();
    const [a, b] = w.buildings.list.slice(-2);
    const us = ids.map((id) => w.units.byId(id)!);
    expect(us.every((u) => u.site === a.id && u.queue.length === 2)).toBe(true);
    expect(until(w, 6000, () => a.progress >= PROGRESS_FULL)).toBe(true);
    expect(b.progress).toBeLessThan(PROGRESS_FULL);
    expect(until(w, 6000, () => b.progress >= PROGRESS_FULL)).toBe(true);
    expect(until(w, 900, () => us.every((u) => u.order === ORDER_NONE && !u.queue.length))).toBe(true);
    expect(us.every((u) => near(u, at, 12))).toBe(true);
  });

  it('warriors: a move, an attack-move, then a guard; an order without Shift clears the queue', () => {
    const w = matchWorld(1, 8, 10);
    const us = warriors(w, 3), ids = us.map((u) => u.id);
    const a = place(w, 0), b = place(w, 60), c = place(w, 120);
    w.issue({ kind: 'moveUnits', ids, target: a });
    w.step();
    w.issue({ kind: 'attackMove', ids, target: b, queue: true });
    w.issue({ kind: 'guard', ids, target: c, queue: true });
    w.step();
    expect(us.every((u) => u.order === ORDER_MOVE && u.queue.length === 2)).toBe(true);
    expect(until(w, 900, () => us.every((u) => u.order === ORDER_AMOVE || u.order === ORDER_GUARD))).toBe(true);
    expect(until(w, 1500, () => us.every((u) => u.order === ORDER_GUARD && near(u, c, 6)))).toBe(true);
    w.issue({ kind: 'moveUnits', ids, target: a });
    w.step();
    w.issue({ kind: 'guard', ids, target: c, queue: true });
    w.step();
    w.issue({ kind: 'moveUnits', ids, target: b });
    w.step();
    expect(us.every((u) => !u.queue.length)).toBe(true);
  });

  it('train, then go where the queue says', () => {
    const w = matchWorld(1, 6, 10);
    const b = finishedLodge(w, LODGE_SHIELD);
    const u = mine(w)[0], to = place(w, 90);
    w.issue({ kind: 'trainAt', ids: [u.id], lodge: b.id });
    w.step();
    w.issue({ kind: 'moveUnits', ids: [u.id], target: to, queue: true });
    w.step();
    expect(until(w, 1500, () => isWarrior(u))).toBe(true);
    expect(until(w, 1500, () => u.order === ORDER_NONE && near(u, to, 4))).toBe(true);
  });

  it('a Kin on a job of its own takes a Shift order at once', () => {
    const w = matchWorld(1, 8, 30);
    w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, LODGE_SHIELD), ids: [], type: LODGE_SHIELD });
    run(w, 60);
    const u = mine(w).find((x) => x.self === 1 && x.order === ORDER_BUILD)!;
    expect(u).toBeTruthy();
    w.issue({ kind: 'moveUnits', ids: [u.id], target: w.units.villagePos(0), queue: true });
    w.step();
    expect(u.order).toBe(ORDER_MOVE);
  });
});

describe('step 102: patrol', () => {
  it('walks to the point and back, again and again, until another order', () => {
    const w = matchWorld(1, 8, 10);
    const us = warriors(w, 2), ids = us.map((u) => u.id);
    const from = us.map((u) => [u.p[0], u.p[1], u.p[2]]), to = place(w, 100);
    w.issue({ kind: 'patrol', ids, target: to });
    w.step();
    for (let lap = 0; lap < 2; lap++) {
      expect(until(w, 900, () => near(us[0], to, 5))).toBe(true);
      expect(until(w, 900, () => near(us[0], from[0], 5))).toBe(true);
    }
    w.issue({ kind: 'stop', ids });
    w.step();
    expect(us.every((u) => u.patrol === null)).toBe(true);
    const at = [...us[0].p];
    run(w, 100);
    expect(near(us[0], at, 2)).toBe(true);
  });

  it('fights what it meets, then goes on with its beat', () => {
    const w = matchWorld(1, 10, 10);
    const us = warriors(w, 5), ids = us.map((u) => u.id), to = place(w, 100);
    w.issue({ kind: 'spawnAt', village: 1, target: to, count: 1, role: ROLE_SHIELD });
    w.issue({ kind: 'patrol', ids, target: to });
    w.step();
    const foe = w.units.list.find((u) => u.village === 1 && u.type === KIN)!;
    // (Step 149: it may be knocked down first, now that shoves throw further.)
    expect(until(w, 2400, () => foe.state === DEAD)).toBe(true);
    expect(w.units.kills[0]).toBe(1);
    run(w, 100);
    const alive = us.filter((u) => u.state === ALIVE);
    expect(alive.length).toBeGreaterThan(0);
    expect(alive.every((u) => u.patrol !== null && u.order === ORDER_AMOVE)).toBe(true);
  });
});

describe('step 102: lodges and village work', () => {
  it('a lodge on repeat goes on training until it is switched off, and leaves the last Kin', () => {
    const w = matchWorld(1, 9, 10);
    const b = finishedLodge(w, LODGE_SHIELD);
    w.issue({ kind: 'repeatTrain', lodge: b.id, on: true });
    const made = (): number => w.units.list.filter((u) => u.village === 0 && isWarrior(u)).length;
    expect(until(w, 1800, () => made() >= 2)).toBe(true);
    w.issue({ kind: 'repeatTrain', lodge: b.id, on: false });
    run(w, 700);
    const n = made();
    run(w, 600);
    expect(made()).toBe(n);
    w.issue({ kind: 'repeatTrain', lodge: b.id, on: true });
    run(w, 3000);
    expect(mine(w).filter((u) => !isWarrior(u)).length).toBeGreaterThanOrEqual(4);
  });

  it('+5 takes five, idle ones first', () => {
    const w = matchWorld(1, 9, 10);
    const b = finishedLodge(w, LODGE_SHIELD);
    w.issue({ kind: 'trainCall', lodge: b.id, count: 5 });
    w.step();
    expect(w.units.queueOf(b.id)!.ids.length).toBe(5);
  });

  it('Kin kept free take no work of their own', () => {
    const w = matchWorld(1, 10, 40);
    w.issue({ kind: 'workPlan', village: 0, woodPct: 0, keepFree: 6 });
    w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, LODGE_SHIELD), ids: [], type: LODGE_SHIELD });
    run(w, 5);
    let least = 99, most = 0;
    for (let k = 0; k < 300; k++) {
      w.step();
      least = Math.min(least, w.units.idleKin(0));
      most = Math.max(most, w.units.list.filter((u) => u.self === 1 && u.order === ORDER_BUILD).length);
    }
    expect(least).toBeGreaterThanOrEqual(6);
    expect(most).toBeGreaterThan(0);
  });

  it('the wood share stocks the woodpile; without it nobody chops for it', () => {
    for (const woodPct of [0, 50]) {
      const w = matchWorld(1, 10, 5);
      w.issue({ kind: 'workPlan', village: 0, woodPct, keepFree: 0 });
      let most = 0;
      for (let k = 0; k < 1200; k++) {
        w.step();
        most = Math.max(most, w.units.list.filter((u) => u.order === ORDER_CHOP).length);
      }

      if (woodPct) {
        expect(w.units.logsCut[0]).toBeGreaterThan(8);
        // Half of them, and half of those born meanwhile (step 196); the rest are free for other work or at home.
        const half = Math.ceil(w.units.kinPop[0] / 2);
        expect(most).toBeGreaterThanOrEqual(5);
        expect(most).toBeLessThanOrEqual(half);
        expect(w.units.list.filter((u) => u.order === ORDER_CHOP).length).toBeLessThanOrEqual(half);
      } else expect(most).toBe(0);
    }
  });

  it('the end screen has kills, logs and a graph of the people', () => {
    const w = matchWorld(1, 8, 5);
    w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 5, wood: 5 });
    w.issue({ kind: 'startMatch', villages: [0, 1] });
    run(w, 700);
    expect(w.match.tally[0].history).toHaveLength(2);
    expect(w.match.tally[1].history[1]).toBeGreaterThanOrEqual(5);
  });
});
