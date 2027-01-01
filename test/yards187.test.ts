/**
 * Step 187 (Elliott 2026-12-27: "Building Balloons and Boats is currently not working at all"): the Dock and the Balloon
 * Hut take a click, their vessels get their wood, and they call their own Kin.
 */
import { describe, expect, it } from 'vitest';
import type { World } from '../src/sim/world';
import { BALLOON_HUT, DOCK, isKinBuilt, isLodge, isYard, PROGRESS_FULL, type Building } from '../src/sim/buildings';
import { BALLOON, BOAT, VESSEL } from '../src/sim/vessels';
import { RUTHLESS, Rival } from '../src/ai/rival';
import { allowed } from '../src/net/orders';
import { pickBuilding, PICK_BOXES } from '../src/input/buildingPick';
import { lodgeSpot, matchWorld, mine } from './train10b.helpers';

const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
function yard(w: World, type: number): Building {
  const s = type === DOCK ? new Rival(w, 0, RUTHLESS, 1)['dockPlot']()! : lodgeSpot(w, type, 0);
  const n = w.buildings.list.length;
  w.issue({ kind: 'place', ...s, progress: 1000, type });
  w.step();
  const b = w.buildings.list[n];
  b.village = 0;
  return b;
}
const made = (w: World): number => w.units.vessels.list.filter((v) => v.gone < 0).length;

describe('Step 187: the Dock and the Balloon Hut', () => {
  it('every building Kin make can be clicked, the Dock and the Balloon Hut on the roof too', () => {
    for (let t = 0; t < 20; t++) if (isKinBuilt(t) || isLodge(t) || isYard(t)) expect(PICK_BOXES[t], `type ${t}`).toBeTruthy();
    for (const [type, y] of [[DOCK, 4], [BALLOON_HUT, 8]] as const) {
      const it = { id: 7, type, up: [0, 1, 0], fwd: [0, 0, 1], base: 2, progress: PROGRESS_FULL };
      // Looking down at 45 degrees at a point y m up in the building: before, only the ground behind it was found.
      const s = Math.SQRT1_2;
      expect(pickBuilding([0, 202 + y + 30, 30], [0, -s, -s], [it], 200)?.id).toBe(7);
      expect(pickBuilding([20, 202 + y + 30, 30], [0, -s, -s], [it], 200)).toBeNull();
    }
  });

  it('with an empty woodpile the village cuts the wood, and the vessels are made', () => {
    for (const type of [DOCK, BALLOON_HUT]) {
      const w = matchWorld(1, 16, 0, 2);
      const b = yard(w, type);
      w.issue({ kind: 'yardCall', building: b.id, count: 2 });
      run(w, 2);
      expect(w.units.makersAt(b.id).length).toBe(2);
      for (let k = 0; k < 2400 && made(w) < 2; k++) w.step();
      expect(made(w)).toBe(2);
      expect(w.units.vessels.list.every((v) => v.kind === (type === DOCK ? BOAT : BALLOON) && v.village === 0)).toBe(true);
    }
  });

  it('calls no more than it has room for, and takes back the one you call off', () => {
    const w = matchWorld(1, 20, 10, 2);
    const b = yard(w, BALLOON_HUT);
    w.issue({ kind: 'yardCall', building: b.id, count: 12 });
    run(w, 2);
    const at = w.units.makersAt(b.id);
    expect(at.length).toBe(VESSEL.yardMost);
    expect(w.units.yardRoom(b)).toBe(0);
    w.issue({ kind: 'yardCancel', building: b.id, id: at[1].id });
    run(w, 2);
    expect(at[1].craft).toBe(0);
    expect(w.units.makersAt(b.id)).not.toContain(at[1]);
    // Your own Kin sent there fill what is left; one already at work goes on with its vessel.
    run(w, 150);
    const first = w.units.makersAt(b.id)[0], t = first.craftT;
    expect(t).toBeGreaterThan(0);
    w.issue({ kind: 'craft', ids: mine(w).map((u) => u.id), building: b.id });
    run(w, 2);
    expect(first.craftT).toBeGreaterThan(t);
    expect(w.units.makersAt(b.id).length).toBe(VESSEL.yardMost);
  });

  it('a maker sent elsewhere, or stopped, makes nothing more', () => {
    const w = matchWorld(1, 8, 10, 1);
    const b = yard(w, BALLOON_HUT);
    const [a, c] = mine(w);
    w.issue({ kind: 'craft', ids: [a.id, c.id], building: b.id });
    run(w, 3);
    w.issue({ kind: 'moveUnits', ids: [a.id], target: w.units.villagePos(0) });
    w.issue({ kind: 'stop', ids: [c.id] });
    run(w, 2);
    expect(w.units.makersAt(b.id)).toEqual([]);
  });

  it('online, only the building\'s own player may give its orders', () => {
    const w = matchWorld(1, 4, 0, 0);
    const b = yard(w, BALLOON_HUT);
    for (const kind of ['yardCall', 'yardCancel'] as const) {
      expect(allowed(w, 0, { kind, building: b.id })).toBeTruthy();
      expect(allowed(w, 1, { kind, building: b.id })).toBeNull();
    }
  });
});
