import { onBody } from '../src/input/orders';
/** Step 212 (Elliott): canoes and balloons can be clicked anywhere on them, and it is known what the selected people can do with one. */
import { describe, expect, it } from 'vitest';
import { boarding, pickVessel, type VesselItem } from '../src/input/vesselPick';
import { BALLOON, BOAT } from '../src/sim/vessels';
import { vesselMark } from '../src/ui/markInfo';
import { matchWorld, mine } from './train10b.helpers';

const R = 200, S = Math.SQRT1_2;
const balloon: VesselItem = { id: 3, kind: BALLOON, up: [0, 1, 0], fwd: [0, 0, 1], base: 24 }, canoe: VesselItem = { id: 4, kind: BOAT, up: [0, 1, 0], fwd: [0, 0, 1], base: 0 };
/** Looking down at 45 degrees at a point (x, y over the sphere, z). */
const look = (x: number, y: number, z: number, items: VesselItem[]): number => pickVessel([x, R + y + 40, z + 40], [0, -S, -S], items, R)?.id ?? 0;

describe('step 212: picking canoes and balloons', () => {
  it('a balloon: its basket, its ropes and anywhere on its envelope, not the air beside it', () => {
    expect(look(0, 24.6, 0, [balloon])).toBe(3);
    expect(look(0, 27, 0, [balloon])).toBe(3);
    expect(look(2.8, 32.2, 0, [balloon])).toBe(3);
    expect(look(4.5, 32.2, 0, [balloon])).toBe(0);
    expect(look(3, 24.6, 0, [balloon])).toBe(0);
  });
  it('a canoe: from bow to stern, not the water beside it', () => {
    expect(look(0, 0.3, 3, [canoe])).toBe(4);
    expect(look(0, 0.3, -3, [canoe])).toBe(4);
    expect(look(2, 0.3, 0, [canoe])).toBe(0);
  });
  it('the nearer of two is meant', () => {
    expect(look(0, 24.6, 0, [canoe, { ...balloon, id: 9, base: 30, up: [0, 1, 0] }, balloon])).toBeGreaterThan(0);
    const below = pickVessel([0, R + 60, 0.1], [0, -1, 0], [canoe, balloon], R);
    expect(below?.id).toBe(3);
  });
  it('tells climbing in, taking, a full one and one held by enemies apart', () => {
    const w = matchWorld(1, 6, 0, 1), VS = w.units.vessels, k = mine(w);
    w.issue({ kind: 'spawnVessel', village: 1, vkind: BALLOON, at: [k[0].p[0], k[0].p[1], k[0].p[2]] });
    w.step();
    const v = VS.list[0];
    expect(boarding(VS, v, 0)).toBe('take');
    expect(vesselMark(w, v, 0, true).foot).toContain('it is yours');
    expect(boarding(VS, v, 1)).toBe('climb');
    w.issue({ kind: 'board', ids: [k[0].id, k[1].id], vessel: v.id });
    w.step();
    for (let n = 0; n < 600 && VS.aboard(v) < 2; n++) w.step();
    expect(VS.aboard(v)).toBe(2);
    expect(boarding(VS, v, 0)).toBe('full');
    expect(boarding(VS, v, 1)).toBe('held');
    expect(vesselMark(w, v, 0, false).pips?.l).toBe('2 of 2 seats taken');
    v.grounded = false;
    expect(boarding(VS, v, 0)).toBe('away');
  });
});

describe('step 212: a click on a person', () => {
  it('is on the body, and never on someone beside the camera who comes out millions of pixels tall', () => {
    expect(onBody({ x: 640, y: 345, ph: 25 }, 640, 351)).toBe(true);
    expect(onBody({ x: 660, y: 345, ph: 25 }, 640, 351)).toBe(false);
    expect(onBody({ x: 22182, y: 1064599, ph: 3126074 }, 640, 351)).toBe(false);
  });
});
