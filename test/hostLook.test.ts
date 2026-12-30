import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { duskOver, setDusk } from '../src/render/eclipse';
import { HostFx, type HostOne } from '../src/render/hostFx';
import { CLIMB_S, climbs, darkLeft, DEEP, dusk, eyes, hands, herShadow, HOLD_S, moon, OVER, ownOf, pool, rag, RAGS_S, shadeNow, SINKS, sinks, stolen } from '../src/render/hostRun';
import { spellSight } from '../src/render/spellSight';
import { R } from '../src/render/terrainMath';

describe("Shadow Host's look", () => {
  it('her shadow lifts its arms, the moon covers the sun and the shadows have run before anyone climbs out', () => {
    expect(herShadow(-3).out).toBe(0);
    expect(herShadow(-1.3)).toMatchObject({ out: 1, arms: 1 });
    expect(herShadow(0).gone).toBe(1);
    expect(moon(-0.5)).toEqual({ way: 0, there: 1 });
    expect([dusk(-3), dusk(0), dusk(OVER)]).toEqual([0, 1, 0]);
    expect([stolen(-2.2), stolen(-0.3)]).toEqual([0, 1]);
    expect(pool(-0.3)).toBe(1);
    expect([pool(OVER), moon(OVER).there]).toEqual([0, 0]);
  });
  it('each stands deep until its hands have the brim, and all stand on the ground with lit eyes in the end', () => {
    for (const h of [0, 0.5, 1]) {
      expect(climbs(0, h)).toBe(-DEEP);
      let was = -9;
      for (let t = 0; t < 3; t += 0.05) { const y = climbs(t, h); expect(y).toBeGreaterThanOrEqual(was); was = y; if (y > -DEEP + 0.05) expect(hands(t, h).up).toBe(1); }
      expect(climbs(CLIMB_S, h)).toBeCloseTo(0, 6);
      expect(hands(CLIMB_S, h).gone).toBeGreaterThan(0.9);
      expect(eyes(CLIMB_S + 0.2, h)).toBe(1);
    }
  });
  it('a rival sees the dark run off them, and after that nothing at all tells them from real warriors', () => {
    for (let id = 1; id < 60; id++) {
      const h = ownOf(id);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(darkLeft(0, h)).toBe(1);
      for (const t of [3.2, 10, HOLD_S - 0.5, HOLD_S - 0.01]) expect(shadeNow(id, false, t, HOLD_S - t)).toEqual({ y: expect.closeTo(0, 9), veil: 0 });
      // (The numbers people.ts reads: its own side's over 2.505, never past 3.005; a rival's below.)
      for (let t = 0; t < HOLD_S; t += 0.37) {
        const mine = shadeNow(id, true, t, HOLD_S - t).veil, theirs = shadeNow(id, false, t, HOLD_S - t).veil;
        expect(mine).toBeGreaterThan(2.51); expect(mine).toBeLessThan(3.005);
        expect(theirs === 0 || (theirs > 2.005 && theirs <= 2.5055)).toBe(true);
      }
    }
  });
  it('those still standing sink into their own shadows in the last second', () => {
    expect(sinks(SINKS)).toBe(0);
    expect(sinks(0)).toBeCloseTo(-DEEP, 6);
    expect(shadeNow(4, true, HOLD_S - 0.1, 0.1).y).toBeLessThan(-1.5);
  });
  it('the rags fly out, fall to the ground and are gone', () => {
    for (const f of [0, 0.5, 1]) {
      expect(rag(0, f, false)).toMatchObject({ out: 0, high: 1, k: 1 });
      expect(rag(0.3, f, false).out).toBeGreaterThan(0.15);
      expect(rag(RAGS_S, f, false).k).toBe(0);
      expect(rag(1.3, f, false).high).toBeLessThan(0.05);
    }
  });
  it('the daylight dims only over a place the player sees', () => {
    const at = new THREE.Vector3(0, R, 0), was = spellSight.sees;
    setDusk([{ at, r: 20, deep: 0.8 }]);
    expect(duskOver(at)).toBeCloseTo(0.8, 6);
    expect(duskOver(new THREE.Vector3(0, 0, R))).toBe(0);
    spellSight.sees = () => false;
    setDusk([{ at, r: 20, deep: 0.8 }]);
    expect(duskOver(at)).toBe(0);
    spellSight.sees = was;
    setDusk([]);
  });
  it('a whole cast runs through, a blow bursts one and nothing is left over', () => {
    const fx = new HostFx(() => {}, () => 1, () => 1, (at) => [{ at: at.clone().add(new THREE.Vector3(8, 0, 0)), r: 1 }]), cam = new THREE.PerspectiveCamera(), to = new THREE.Vector3(0, R + 1, 0), feet = new THREE.Vector3(15, R, 0);
    cam.position.set(0, R + 20, 20); cam.updateMatrixWorld();
    const one = (t: number): HostOne => ({ id: 7, feet: to.clone(), face: new THREE.Vector3(1, 0, 0), own: true, t, left: HOLD_S - t });
    for (let t = 0; t < 3; t += 0.1) fx.update(0.1, cam, [{ key: 1, feet, to, t }], [], [], []);
    expect(fx.counts.calls).toBe(1);
    for (let t = 0; t < 2.5; t += 0.1) fx.update(0.1, cam, [], [{ id: 3, at: to, t }], [one(t)], []);
    expect(fx.counts).toMatchObject({ calls: 1, shades: 1, bursts: 0 });
    fx.update(0.1, cam, [], [], [], [to]);
    expect(fx.counts.bursts).toBe(1);
    for (let k = 0; k < 40; k++) fx.update(0.1, cam, [], [], [], []);
    expect(fx.counts).toMatchObject({ calls: 0, shades: 0, bursts: 0 });
    expect(fx.hollows.length).toBe(0);
  });
});
