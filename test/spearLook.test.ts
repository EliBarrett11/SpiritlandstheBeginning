import { describe, expect, it } from 'vitest';
import * as run from '../src/render/spearRun';

/** Sky Spear's look (src/render/spearRun.ts): it follows the rules' timing (a 0.6 s cast) and never jumps. */
describe('Sky Spear look', () => {
  it('gathers within the cast and lands with the strike', () => {
    expect(run.CAST_S).toBeCloseTo(0.6);
    expect(run.LET_GO).toBeLessThan(0);
    expect(run.LET_GO).toBeGreaterThan(-run.CAST_S);
    const lands = run.spearAt(0)!;
    expect(lands).not.toBeNull();
    // (In the storm's own frame, m: its point is buried in the earth just where it struck, its shaft standing out.)
    expect(Math.abs(lands.tip[0])).toBeLessThan(0.6);
    expect(lands.tip[1]).toBeLessThanOrEqual(0);
    expect(lands.tip[1]).toBeGreaterThan(-run.SPEAR_M / 4);
  });
  it('comes down from high above, and is gone after it has stood', () => {
    expect(run.spearAt(run.LET_GO)!.tip[1]).toBeGreaterThan(run.spearAt(run.LET_GO / 3)!.tip[1]);
    expect(run.spearAt(run.STANDS_S + 0.5)).toBeNull();
  });
  it('the storm opens before the strike and has thinned away at the end', () => {
    expect(run.stormAt(-run.CAST_S - 0.05).cloud).toBeLessThan(0.05);
    expect(run.stormAt(0).cloud).toBeGreaterThan(0.8);
    const end = run.stormAt(run.CLOUD_GONE + 0.1);
    expect(end.cloud * end.thick).toBeLessThan(0.02);
    for (let t = -0.6; t < 7; t += 0.02) {
      const a = run.stormAt(t), b = run.stormAt(t + 0.02);
      expect(Math.abs(a.cloud - b.cloud)).toBeLessThan(0.15);
      expect(Math.abs(a.thick - b.thick)).toBeLessThan(0.15);
    }
  });
  it('the stroke is brightest at once and dark within a second or so', () => {
    expect(run.strokeAt(-0.01, 5).b).toBe(0);
    expect(run.strokeAt(0.02, 5).b).toBeGreaterThan(0.6);
    expect(run.strokeAt(1.6, 5).b).toBe(0);
    for (let t = 0; t < 1.6; t += 0.01) { const s = run.strokeAt(t, 5); expect(s.i).toBeGreaterThanOrEqual(0); expect(s.i).toBeLessThan(5); expect(Number.isFinite(s.b)).toBe(true); }
  });
  it('those struck flash and then are themselves again', () => {
    let most = 0;
    for (let t = 0; t < run.ZAP_S; t += 0.02) { const k = run.zapAt(t); most = Math.max(most, k); expect(k).toBeGreaterThanOrEqual(0); expect(k).toBeLessThanOrEqual(1); }
    expect(most).toBeGreaterThan(0.8);
    expect(run.zapAt(run.ZAP_S + 0.01)).toBe(0);
  });
});
