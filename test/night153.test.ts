/** Step 153: midnight blue nights: brighter and bluer at night, nothing changed by day. */
import { describe, expect, it } from 'vitest';
import { GRADE_TABLE, gradeAt } from '../src/render/post';
import { NIGHT_FROM, NIGHT_FULL, SkyLight } from '../src/render/lighting';

describe('step 153: the look of the night', () => {
  it('leaves the day alone', () => {
    for (const mu of [0.02, 0.1, 0.35, 1]) expect(gradeAt(mu).moonlit).toBe(0);
    expect(gradeAt(1)).toMatchObject({ exposure: 3.2, sat: 1.12, gamma: 1.1 });
    expect(NIGHT_FROM).toBeLessThan(0.1);
    expect(NIGHT_FULL).toBeLessThan(NIGHT_FROM);
  });
  it('turns to moonlight step by step as the sun goes down', () => {
    let last = 0;
    for (let mu = 0.02; mu > -0.35; mu -= 0.01) {
      const m = gradeAt(mu).moonlit;
      expect(m).toBeGreaterThanOrEqual(last - 1e-9);
      last = m;
    }
    expect(last).toBe(GRADE_TABLE[0].moonlit);
  });
  it('fills the night with blue light, well above the old floor', () => {
    const s = new SkyLight(0xffffff, 1);
    expect(s.nightFill.b).toBeGreaterThan(s.nightFill.g);
    expect(s.nightFill.g).toBeGreaterThan(s.nightFill.r);
    expect(s.nightFill.g).toBeGreaterThan(s.nightFloor.g * 3);
  });
});
