import { describe, expect, it } from 'vitest';
import { LAND, SPELLS, SPELL_EMBERS } from '../src/sim/spells';
import { Burn, CAST_S, CLEAR, CREEP, FIRE_OUT, GREEN, LAST, NEVER, OVER, ash, copper, cover, drift, fallen, green, heat, hole, streaks } from '../src/render/emberRun';

// Step 251: Ember Rain's look keeps to the rules' storm, and everything it draws ends.
describe('Ember Rain', () => {
  it('has the cast and the length the rules give it', () => {
    expect(SPELLS[SPELL_EMBERS].castTicks / 10).toBe(CAST_S);
    expect(LAND.embers.lastTicks / 10).toBe(LAST);
  });
  it('covers the sky, burns through, and lets the light back in', () => {
    expect(cover(-CAST_S)).toBe(0);
    expect(cover(1.2)).toBe(1);
    expect(hole(LAST - 1)).toBe(0);
    expect(hole(CLEAR)).toBe(1);
    expect(copper(CLEAR)).toBe(0);
    for (let t = -CAST_S; t < OVER; t += 0.05) { expect(heat(t)).toBeGreaterThanOrEqual(0); expect(heat(t)).toBeLessThanOrEqual(1.01); }
  });
  it('drifts before it pours, and ash falls after', () => {
    expect(drift(0.5)).toBeGreaterThan(streaks(0.5));
    expect(streaks(6)).toBeGreaterThan(0.95);
    expect(streaks(LAST + 1)).toBe(0);
    expect(ash(5)).toBe(0);
    expect(ash(LAST + 3)).toBe(1);
    expect(ash(OVER)).toBe(0);
    expect(green(GREEN)).toBe(0);
    expect(green(OVER)).toBe(1);
    expect([fallen(0), fallen(1)]).toEqual([0, 1]);
  });
  it('spreads fire outward from where a coal lies, and hardly past the storm', () => {
    const b = new Burn(32), half = 16, step = 1, at = (x: number, z: number): number => b.at[Math.floor((z + half) / step) * 32 + Math.floor((x + half) / step)];
    expect(at(0, 0)).toBe(NEVER);
    b.light(0, 0, 2, 0.85, half, 12);
    expect(at(0, 0)).toBeCloseTo(2, 5);
    expect(at(5, 0)).toBeGreaterThan(2 + 4 / CREEP);
    b.light(5, 0, 4, 0.85, half, 12);
    expect(at(5, 0)).toBeCloseTo(4, 0);
    expect(at(0, 0)).toBeCloseTo(2, 5);
    expect(at(15, 15)).toBeGreaterThan(FIRE_OUT);
  });
});
