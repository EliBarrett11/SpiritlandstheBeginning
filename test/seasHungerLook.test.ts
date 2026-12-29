import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/render/cameraRig';
import { ARRIVE, BURST, CALM, column, cracks, dip, eye, FANGS, foam, jaw, OVER, outline, pour, runner, SHUT, SPENT, STAND, sunk, tooth, whirl } from '../src/render/hungerRun';
import { CELLS } from '../src/render/hungerSlabs';
import { LAND } from '../src/sim/spells';

describe("Sea's Hunger's look", () => {
  it('the shape reaches the spot before the land gives, and circles in toward the middle', () => {
    expect(runner(-1.2).k).toBe(0);
    expect(runner(ARRIVE).way).toBe(1);
    expect(runner(0.7).out).toBeLessThan(runner(0).out);
    expect(cracks(0)).toBeGreaterThan(0.9);
  });
  it('the jaws stand with fangs along the crest, bend over the middle and are gone when the water bursts up', () => {
    const u = 0.5 / FANGS;
    expect(tooth(u)).toBeGreaterThan(tooth(1 / FANGS) + 0.5);
    const up = outline(jaw(STAND, u), 12), shut = outline(jaw(SHUT, u), 12);
    expect(up[12][1]).toBeGreaterThan(5);
    expect(shut[12][1]).toBeLessThan(up[12][1]);
    for (let k = 0; k < 40; k++) expect(jaw(SPENT + 0.2, k / 40).there).toBe(0);
    expect(jaw(0.3, 0).long).toBeCloseTo(jaw(0.3, 1).long, 2); // (its ends meet)
    expect(column(BURST).high).toBe(0);
    expect(column(BURST + 1).high).toBeGreaterThan(10);
  });
  it('the land drawn sinks as the rules sink it: the middle first, the rim last, all in their time', () => {
    const S = LAND.hunger, out = (S.radiusCm + S.beachCm) / 100;
    expect(sunk(0, 10, 1)).toBeGreaterThan(sunk(9, 10, 1));
    expect(sunk(out, 10, S.ticks / 10)).toBe(1);
    expect(sunk(0, 10, 0)).toBe(0);
  });
  it('the whirlpool is deepest in the middle, the eye opens in it once, and all is calm at the end', () => {
    expect(dip(0, 10, 1)).toBeLessThan(-3);
    expect(Math.abs(dip(14, 10, 1))).toBeLessThan(0.3);
    expect(eye(4)).toBe(0);
    expect(eye(6.3)).toBeGreaterThan(0.95);
    expect(whirl(6.3)).toBeGreaterThan(0.95);
    expect(eye(8.6)).toBe(0);
    for (const f of [whirl, eye, pour]) expect(f(CALM)).toBe(0);
    expect(foam(OVER)).toBe(0);
  });
  it('the slabs of turf cover the whole bite', () => {
    let area = 0;
    for (const c of CELLS) for (let i = 0; i < c.ring.length; i++) { const a = c.ring[i], b = c.ring[(i + 1) % c.ring.length]; area += (a[0] * b[1] - b[0] * a[1]) / 2; }
    expect(Math.abs(area)).toBeGreaterThan(0.85 * Math.PI);
    expect(Math.abs(area)).toBeLessThan(1.25 * Math.PI);
  });
});

describe('the view as the land sinks away under it', () => {
  it('a still camera comes down only half as far; once it moves on it comes down to the land again', () => {
    let deep = 0;
    const rig = new CameraRig(16 / 9, () => 10 - deep);
    rig.pose();
    const was = rig.focus.length();
    for (let k = 0; k < 40; k++) { deep = k / 4; rig.pose(); }
    expect(rig.focus.length()).toBeCloseTo(was - 39 / 8, 1);
    for (let k = 0; k < 400; k++) { rig.moveBy(0, 1); rig.update(1 / 60); }
    expect(rig.focus.length()).toBeLessThan(was - 9);
  });
});
