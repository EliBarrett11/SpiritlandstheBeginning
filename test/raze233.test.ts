/** Step 233 (Elliott 2026-12-29): buildings fall faster to weapons, and show it: they jolt away from each blow, sag, lean and come down. */
import { describe, expect, it } from 'vitest';
import { atRest, bend, CRASH_S, FALLS, newRaze, RAZE_MOST, stepRaze, strike, type Raze } from '../src/render/razing';
import { jolted } from '../src/render/razeFx';
import { CIRCLE, DESTROYED, HUT, LODGE_SHIELD, TOWER, type Building } from '../src/sim/buildings';
import { ROLE_EMBER, ROLE_SHIELD, type Unit } from '../src/sim/units';
import type { World } from '../src/sim/world';
import { Happenings } from '../src/render/happenings';
import { lodgeSpot, matchWorld } from './train10b.helpers';

/** `n` warriors of tribe 1 set on an empty building of tribe 0: seconds from the first blow to its fall. */
function raze(type: number, role: number, n = 10, each?: (w: World, b: Building) => void): { w: World; b: Building; s: number } {
  const w = matchWorld(1, 0, 0), k = w.buildings.list.length;
  if (type !== CIRCLE) w.issue({ kind: 'place', ...lodgeSpot(w, type), type, progress: 1000 });
  w.step();
  const b = type === CIRCLE ? w.units.circleOf(0)! : w.buildings.list[k];
  b.village = 0;
  const c = w.units.info(b).c, l = Math.hypot(...c), q = [c[0], c[1], c[2] + (11 * l) / 200], ql = Math.hypot(...q);
  const had = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnArmy', village: 1, role, count: n, at: q.map((x) => Math.round((x / ql) * l)) as [number, number, number] });
  w.step();
  const us: Unit[] = w.units.list.filter((u) => !had.has(u.id));
  w.issue({ kind: 'attack', ids: us.map((u) => u.id), building: b.id });
  let first = -1;
  for (let t = 0; t < 900 && b.state !== DESTROYED; t++) {
    w.step();
    if (first < 0 && b.health < 1000) first = w.tick;
    each?.(w, b);
  }
  expect(b.state).toBe(DESTROYED);
  return { w, b, s: (w.tick - first) / 10 };
}

describe('step 233: how strong buildings are', () => {
  it('ten Shieldbearers fell an empty home in about 10 s; a tower, a lodge and the Spirit Circle take longer, in that order', () => {
    const [home, tower, lodge, circle] = [HUT, TOWER, LODGE_SHIELD, CIRCLE].map((t) => raze(t, ROLE_SHIELD).s);
    expect(home).toBeGreaterThan(8);
    expect(home).toBeLessThan(12.5);
    expect(tower).toBeGreaterThan(home);
    expect(lodge).toBeGreaterThan(tower);
    expect(circle).toBeGreaterThan(lodge);
    expect(circle).toBeLessThan(40);
  }, 60000);

  it('tells the drawing of every blow and where it came from, and keeps only the last second', () => {
    const how = new Set<string>();
    let most = 0, near = true;
    raze(HUT, ROLE_SHIELD, 10, (w, b) => {
      for (const h of w.units.struckB) {
        how.add(h.how);
        near &&= h.b === b.id && !!h.from && h.cost > 0;
      }
      most = Math.max(most, w.tick - (w.units.struckB[0]?.at ?? w.tick));
    });
    raze(HUT, ROLE_EMBER, 10, (w) => w.units.struckB.forEach((h) => how.add(h.how)));
    expect([...how].sort()).toEqual(['blow', 'fire']);
    expect(near).toBe(true);
    expect(most).toBeLessThanOrEqual(11);
  }, 60000);

  it('is heard to give way three times, to creak, and to come down', () => {
    const told: string[] = [];
    let h: Happenings | undefined;
    const { w } = raze(HUT, ROLE_SHIELD, 10, (world) => { (h ??= new Happenings(world, (what) => told.push(what), () => true, () => true)).update(); });
    w.step(); h!.update();
    expect(told.filter((x) => x === 'giveway').length).toBe(3);
    expect(told).toContain('hew');
    expect(told).toContain('creak');
    expect(told.filter((x) => x === 'collapse').length).toBe(1);
  }, 60000);
});

describe('step 233: how they move', () => {
  const run = (r: Raze, s: number, damage: number, ruin = -1, each?: () => void): void => {
    for (let t = 0; t < s; t += 1 / 60) { stepRaze(r, 1 / 60, damage, ruin < 0 ? -1 : ruin + t, FALLS.home); each?.(); }
  };
  it('jolts away from the blow, springs back and rests', () => {
    const r = newRaze(0.3, 0, -1);
    expect(atRest(r, 0, -1)).toBe(true);
    strike(r, 1, 0, 0.03);
    stepRaze(r, 1 / 60, 0, -1, FALLS.home);
    expect(r.leanX).toBeGreaterThan(0);
    let far = 0;
    run(r, 4, 0, -1, () => { far = Math.max(far, Math.abs(r.leanX)); });
    expect(far).toBeGreaterThan(0.015);
    expect(atRest(r, 0, -1)).toBe(true);
    expect(r.leanX).toBe(0);
  });
  it('shakes more under many blows, but never past its most, at 10 frames a second too', () => {
    for (const dt of [1 / 60, 0.1]) {
      const swing = (n: number): number => {
        const r = newRaze(0.3, 0, -1);
        let far = 0;
        for (let t = 0; t < 3; t += dt) {
          for (let k = 0; k < n; k++) if (Math.floor((t + dt) / 1.5 + k / n) > Math.floor(t / 1.5 + k / n)) strike(r, Math.sin(k), Math.cos(k), jolted('blow', 18));
          stepRaze(r, dt, 0, -1, FALLS.home);
          far = Math.max(far, Math.hypot(r.leanX, r.leanZ));
        }
        return far;
      };
      expect(swing(10)).toBeGreaterThan(swing(1));
      expect(swing(60)).toBeLessThanOrEqual(RAZE_MOST * 1.3);
    }
  });
  it('leans in the last stage towards where the blows drove it, falls that way and lies flat', () => {
    const r = newRaze(0.3, 0, -1);
    for (let k = 0; k < 20; k++) strike(r, 0, 1, 0.03);
    run(r, 5, 3.6);
    expect(r.leanZ).toBeGreaterThan(0.05);
    expect(Math.abs(r.leanX)).toBeLessThan(0.02);
    run(r, CRASH_S + 2, 4, 0);
    expect(r.crush).toBeGreaterThan(0.8);
    const top = { x: 0, y: 4, z: 0 }, foot = { x: 2, y: 0.05, z: 1 };
    bend(top, r); bend(foot, r);
    expect(top.y).toBeLessThan(1.3);
    expect(top.z).toBeGreaterThan(1);
    expect(foot).toEqual({ x: 2, y: 0.05, z: 1 });
  });
  it('stands whole again once mended', () => {
    const r = newRaze(0.3, 3, -1);
    run(r, 4, 0);
    expect(atRest(r, 0, -1)).toBe(true);
    expect(Math.hypot(r.leanX, r.leanZ)).toBe(0);
  });
});
