/**
 * Step 13a-fix: the training line rings the lodge (the rules).
 * - Ring places: round the outside of each lodge, about 1 m outside its walls, ~1.1 m apart, from the door round;
 *   a full ring starts a second one further out; one ring (plus the one inside) is the lodge's queue max.
 * - In the world: the first goes in, the rest stand round the walls; when one comes out everyone moves up one place.
 * - The per-lodge queue max refuses the rest; Train takes the nearest working Kin when none is idle (its log dropped);
 *   12b's work never takes a Kin out of a line; a recorded match replays to the same checksums.
 */
import { describe, expect, it } from 'vitest';
import { LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH } from '../src/sim/buildings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { WAR } from '../src/sim/economy';
import { queueMaxOf, ringCap, ringSpot } from '../src/sim/lodgeLine';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { ORDER_TRAIN, isWarrior } from '../src/sim/units';
import { finishedLodge, lodgeSpot, matchWorld, mine } from './train10b.helpers';

const cm = (u: number): number => (u * PLANET_RADIUS_M * 100) / SPHERE_UNITS;
const dist = (a: readonly number[], b: readonly number[]): number => cm(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
const LODGES = [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE];

describe('13a-fix: the line rings the lodge', () => {
  it('places run round the plot from the door, ~1.1 m apart, just outside it; a full ring starts a second further out', () => {
    for (const p of [400, 413, 450, 484]) for (const diag of [false, true]) {
      const cap = ringCap(p, 0, diag);
      for (let k = 0; k < 4; k++) expect(WAR.queueMax[k] - 1, 'one ring holds the line').toBeLessThanOrEqual(cap);
      expect(WAR.queueMax[0] - 1).toBeGreaterThanOrEqual(ringCap(400, 0) - 1);
      // How far outside the plot's square a place is (cm), in the grid's axes.
      const out = (x: number, z: number): number => {
        const [a, b] = diag ? [(x + z) * Math.SQRT1_2, (z - x) * Math.SQRT1_2] : [x, z];
        const dx = Math.max(0, Math.abs(a) - p), dz = Math.max(0, Math.abs(b) - p);
        return Math.hypot(dx, dz);
      };
      for (const doorX of diag ? [0] : [-95, 0]) {
        let prev = ringSpot(p, diag, doorX, 0);
        // The first is in front, just beside the door.
        expect(prev.z).toBeGreaterThan(p);
        expect(Math.abs(prev.x - doorX)).toBeLessThan(130);
        let behind = 0;
        for (let j = 0; j < cap; j++) {
          const s = ringSpot(p, diag, doorX, j);
          expect(s.ring).toBe(0);
          expect(out(s.x, s.z), `plot ${p} ${diag} place ${j} outside the plot`).toBeGreaterThan(65);
          expect(out(s.x, s.z), `plot ${p} ${diag} place ${j} close to it`).toBeLessThan(85);
          if (s.z < -p) behind++;
          if (j) {
            const d = Math.hypot(s.x - prev.x, s.z - prev.z);
            expect(d).toBeGreaterThan(95);
            expect(d).toBeLessThanOrEqual(111);
            // Each faces the one ahead of it.
            expect([s.fx, s.fz]).toEqual([prev.x, prev.z]);
          }
          prev = s;
        }
        // Right round: some behind the lodge, and the last back near the first.
        expect(behind).toBeGreaterThan(3);
        const first = ringSpot(p, diag, doorX, 0);
        expect(Math.hypot(prev.x - first.x, prev.z - first.z)).toBeLessThan(230);
        const outer = ringSpot(p, diag, doorX, cap);
        expect(outer.ring).toBe(1);
        expect(out(outer.x, outer.z)).toBeGreaterThan(170);
      }
    }
  });

  it('6 Kin sent to each lodge (straight and diagonal plots): 1 goes in, 5 stand round it; when one comes out the ring moves up', () => {
    // Seed 1 places the lodges facing straight along the grid, seed 2 facing a corner.
    for (const [seed, type] of LODGES.flatMap((t) => [[1, t], [2, t]])) {
      const w = matchWorld(seed, 10, 30, 3);
      // Step 50: the bigger plots change which spot comes first, so take the first spot facing straight (seed 1) or
      // a corner (seed 2).
      let s = lodgeSpot(w, type);
      // (Step 242: map 2's village fills the ground over the join too: a plot with room for the whole ring round it.)
      const tight = (q: typeof s): boolean => w.buildings.list.some((b) => b.face === q.face && Math.max(Math.abs(b.i - q.i), Math.abs(b.j - q.j)) < 8);
      for (let k = 1; (s.facing & 1) !== (seed === 2 ? 1 : 0) || tight(s); k++) s = lodgeSpot(w, type, 0, k);
      const nb = w.buildings.list.length;
      w.issue({ kind: 'place', ...s, progress: 1000, type });
      w.step();
      const b = w.buildings.list[nb];
      b.village = 0;
      w.units.spells.tribes[0].start = 0; // step 135: training at the pace of the tribe's own mana
      expect(b.facing & 1).toBe(seed === 2 ? 1 : 0);
      const ids = mine(w).slice(0, 6).map((u) => u.id);
      w.issue({ kind: 'trainAt', ids, lodge: b.id });
      let inAt = -1;
      for (let t = 0; t < 900 && inAt < 0; t++) {
        w.step();
        if (w.units.list.some((u) => u.inside)) inAt = t;
      }
      expect(inAt, `lodge ${type}: the first went in`).toBeGreaterThan(0);
      // Let the rest settle into their places (Kin from the far side of the village take a while; by then the
      // first may have come out and the next gone in).
      const q = w.units.queueOf(b.id)!;
      const settled = () => q.ids.length >= 4 && w.units.byId(q.ids[0])!.inside && q.ids.slice(1).every((id) => !w.units.byId(id)!.walking);
      for (let t = 0; t < 900 && !settled(); t++) w.step();
      expect(settled(), `lodge ${type} seed ${seed}: the line settled`).toBe(true);
      const head = w.units.byId(q.ids[0])!;
      const waiting = q.ids.slice(1).map((id) => w.units.byId(id)!);
      for (const u of waiting) {
        expect(u.order).toBe(ORDER_TRAIN);
        expect(dist(u.p, u.target), `lodge ${type} seed ${seed}: Kin ${u.id} at its place`).toBeLessThan(90);
      }
      for (let k = 1; k < waiting.length; k++) {
        const d = dist(waiting[k].target, waiting[k - 1].target);
        expect(d).toBeGreaterThan(90);
        expect(d).toBeLessThan(125);
      }
      // Moving up: when the one inside comes out, each takes the place of the one ahead.
      const before = waiting.map((u) => [...u.target]);
      for (let t = 0; t < 300 && !isWarrior(head); t++) w.step();
      expect(isWarrior(head)).toBe(true);
      w.step();
      expect(dist(w.units.byId(q.ids[1])!.target, before[0])).toBeLessThan(5);
      expect(dist(w.units.byId(q.ids[waiting.length - 1])!.target, before[waiting.length - 2])).toBeLessThan(5);
    }
  });

  it('each lodge refuses Kin past its queue max', () => {
    for (const type of LODGES) {
      const max = queueMaxOf(type - LODGE_SHIELD);
      const w = matchWorld(1, max + 4, 30, 3);
      const b = finishedLodge(w, type);
      w.issue({ kind: 'trainAt', ids: mine(w).map((u) => u.id), lodge: b.id });
      w.step();
      expect(w.units.queueOf(b.id)!.ids.length).toBe(max);
      expect(mine(w).filter((u) => u.order !== ORDER_TRAIN).length).toBe(4);
    }
  });

  it('Train with no idle Kin takes the nearest working one (its log dropped on the ground)', () => {
    const w = matchWorld(1, 6, 30, 3);
    const b = finishedLodge(w, LODGE_SHIELD);
    const us = mine(w);
    // Everyone to work (a task run: they go out to the trees and chop).
    w.issue({ kind: 'taskRun', ids: us.map((u) => u.id) });
    for (let t = 0; t < 30; t++) w.step();
    // Give one of them a log in hand, as a carrier has.
    const carrier = us[us.length - 1];
    carrier.log = 1;
    carrier.carrying = true;
    expect(us.every((u) => u.order !== ORDER_TRAIN)).toBe(true);
    const groundBefore = w.woods.ground.length;
    // Train until all have gone: idle ones first would be taken, but none is idle.
    for (let n = 0; n < us.length; n++) {
      w.issue({ kind: 'trainCall', lodge: b.id });
      w.step();
    }
    expect(us.every((u) => u.order === ORDER_TRAIN)).toBe(true);
    expect(carrier.log).toBe(0);
    expect(w.woods.ground.length).toBe(groundBefore + 1);
    // With every Kin in the line, another Train adds no one.
    w.issue({ kind: 'trainCall', lodge: b.id });
    w.step();
    expect(w.units.queueOf(b.id)!.ids.length).toBe(us.length);
  });

  it('Kin working on their own (12b) never leave a training line', () => {
    const w = matchWorld(1, 10, 60, 3);
    const b = finishedLodge(w, LODGE_TRUTH);
    // A Hut plot to build and the village busy: free Kin go and work on it.
    const s = lodgeSpot(w, LODGE_SHADE, 0, 3);
    w.issue({ kind: 'placeHut', village: 0, face: s.face, i: s.i, j: s.j, facing: s.facing, ids: [], type: LODGE_SHADE });
    w.issue({ kind: 'setBusy', village: 0, on: true });
    const ids = mine(w).slice(0, 5).map((u) => u.id);
    w.issue({ kind: 'trainAt', ids, lodge: b.id });
    for (let t = 0; t < 400; t++) {
      w.step();
      for (const id of ids) {
        const u = w.units.byId(id)!;
        if (!isWarrior(u)) expect(u.order, `Kin ${id} at tick ${t}`).toBe(ORDER_TRAIN);
      }
      // findJob itself refuses a Kin in a line.
      if (t === 100) for (const id of ids) if (!isWarrior(w.units.byId(id)!)) expect(w.units.findJob(w.units.byId(id)!)).toBe(false);
    }
    // The others did take the work.
    expect(mine(w).some((u) => !ids.includes(u.id) && u.order !== ORDER_TRAIN && u.self)).toBe(true);
  });

  it('a recorded match with ring lines replays to the same checksums', () => {
    const play = (): number[] => {
      const w = matchWorld(3, 16, 40, 3);
      const a = finishedLodge(w, LODGE_SHIELD);
      const sums: number[] = [];
      const ids = mine(w).map((u) => u.id);
      for (let t = 0; t < 900; t++) {
        if (t === 5) w.issue({ kind: 'trainAt', ids: ids.slice(0, 8), lodge: a.id });
        if (t === 40) w.issue({ kind: 'trainCall', lodge: a.id, count: 3 });
        if (t === 200) w.issue({ kind: 'cancelTrain', lodge: a.id, id: ids[4] });
        w.step();
        if (t % 50 === 0) sums.push(w.checksum());
      }
      return sums;
    };
    expect(play()).toEqual(play());
  });
});

