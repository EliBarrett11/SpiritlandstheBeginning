import { describe, expect, it } from 'vitest';
import { maskAt } from '../src/render/windMask';
import { dancerAt, ending, forming, landAt, pose, radiusAt, sizeAt, TALL, WAIST } from '../src/render/windRun';
import { HEALED_S, scarAt } from '../src/render/windTrack';

const none = { sand: 0, snow: 0, ash: 0, rock: 0, red: 0 };
describe("Whirlwind's look", () => {
  it('forms from above and below at once, and the two have met when the rules start it', () => {
    expect(forming(0).tip).toBeGreaterThan(TALL - 0.1);
    expect(forming(0).rise).toBe(0);
    const f = forming(1);
    expect(f.rise).toBeGreaterThan(f.tip);
  });
  it('is wider at the top than at its foot, and drawn in at the waist while she dances', () => {
    for (const k of [0, 1]) expect(radiusAt(TALL, k)).toBeGreaterThan(radiusAt(6, 0));
    expect(radiusAt(WAIST, 1)).toBeLessThan(radiusAt(WAIST, 0));
    expect(radiusAt(0, 1)).toBeGreaterThan(4);
    expect(sizeAt(0.3)).toBeLessThan(sizeAt(1));
  });
  it('shows the dancer now and then, and always at its end', () => {
    const last = 18;
    expect(dancerAt(0.5, last, 0)).toBe(0);
    expect(dancerAt(4, last, 0)).toBe(1);
    expect(dancerAt(7, last, 0)).toBe(0);
    expect(dancerAt(last - 0.1, last, 0)).toBe(1);
    expect(dancerAt(last + 3, last, 3)).toBe(0);
  });
  it('keeps her joints together however she stands, and folds her forward in the bow', () => {
    const d = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (let t = 0; t < 12; t += 0.37) for (const bow of [0, 0.5, 1]) {
      const p = pose(t, t * 0.7, bow, 0.3);
      for (const i of [0, 1] as const) { expect(d(p.shoulders[i], p.elbows[i])).toBeCloseTo(2.9, 3); expect(d(p.elbows[i], p.hands[i])).toBeCloseTo(3, 3); }
      expect(Math.hypot(...p.look)).toBeCloseTo(1, 5);
      expect(Math.abs(p.look[0] * p.crown[0] + p.look[1] * p.crown[1] + p.look[2] * p.crown[2])).toBeLessThan(1e-6);
      expect(p.crown[1]).toBeGreaterThan(-0.4);
    }
    expect(pose(3, 0, 1).head[1]).toBeLessThan(pose(3, 0, 0).head[1] - 2);
  });
  it('takes the colour of the land', () => {
    const earth = landAt(8, none), sand = landAt(8, { ...none, sand: 1 }), snow = landAt(8, { ...none, snow: 1 }), sea = landAt(-3, none);
    expect(sand.dust[0]).toBeGreaterThan(earth.dust[0] * 1.5);
    expect(snow.dust[2]).toBeGreaterThan(snow.dust[0]);
    expect(sea.water).toBe(1);
    expect(earth.grass).toBe(1);
    expect(snow.grass + sand.grass + sea.grass).toBe(0);
  });
  it('has gone, and its scar healed, in the end', () => {
    expect(ending(0)).toMatchObject({ bow: 0, gone: 0, cloud: 1 });
    expect(ending(5)).toMatchObject({ bow: 1, gone: 1, cloud: 0 });
    expect(scarAt(4, 0)).toBe(1);
    expect(scarAt(HEALED_S, 0)).toBe(0);
    expect(scarAt(6, 1)).toBe(0);
  });
  it('gives her a mask with a nose that stands out and nothing behind it', () => {
    expect(maskAt(0, -0.2, 0.52)).toBeLessThan(0);
    expect(maskAt(0.26, -0.2, 0.52)).toBeGreaterThan(0);
    expect(maskAt(0, 0, -0.1)).toBeGreaterThan(0);
  });
});
