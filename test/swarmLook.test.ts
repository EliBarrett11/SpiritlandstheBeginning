import { describe, expect, it } from 'vitest';
import { hornetFar, hornetGeometry, hornetPoints, WING } from '../src/render/hornetShape';
import { ending, FLIGHT, giantAt, LONG, LOOSE, POUR, REAR, STRIKE, THROW, WHOLE } from '../src/render/swarmRun';

describe('Stinging Swarm, how it looks', () => {
  it('the river is all there before the giant hornet rears, and it strikes before it is loose', () => {
    expect(THROW + POUR + FLIGHT).toBeLessThan(WHOLE);
    expect(WHOLE).toBeLessThan(REAR);
    expect(REAR).toBeLessThan(STRIKE);
    expect(STRIKE).toBeLessThan(LOOSE);
  });
  it('the giant one stays over the crowd, then drives its sting just into the ground', () => {
    const sting = (t: number): number => { const g = giantAt(t); return g.high - 0.6 * LONG * Math.sin(g.nose); };
    expect(giantAt(0).high).toBeGreaterThan(3);
    expect(sting(REAR)).toBeGreaterThan(1);
    expect(sting(STRIKE)).toBeLessThan(0);
    expect(sting(STRIKE)).toBeGreaterThan(-0.6);
    for (let t = -0.5; t < 3; t += 0.02) expect(Math.abs(giantAt(t + 0.02).high - giantAt(t).high)).toBeLessThan(0.6);
  });
  it('is whole until its last seconds', () => { expect(ending(5)).toBe(0); expect(ending(1)).toBeGreaterThan(0); expect(ending(0)).toBe(1); });
  it('a hornet is about 1 long, has two pairs of wings, and is light far off', () => {
    const g = hornetGeometry(), f = hornetFar();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.z - b.min.z).toBeGreaterThan(0.9);
    expect(b.max.z - b.min.z).toBeLessThan(1.4);
    expect(Math.abs(b.max.x + b.min.x)).toBeLessThan(1e-3);
    expect(f.index!.count).toBeLessThan(g.index!.count / 4);
    for (const x of g.attributes.normal.array) expect(Number.isFinite(x)).toBe(true);
  });
  it('the giant one is made of hornets everywhere on it, wings, legs and body', () => {
    const p = hornetPoints(hornetGeometry(14), 4000), kinds = new Map<number, number>();
    for (let i = 0; i < 4000; i++) {
      for (let k = 0; k < 8; k++) expect(Number.isFinite(p[i * 8 + k])).toBe(true);
      const k = Math.min(WING, Math.round(p[i * 8 + 3]));
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    expect(kinds.get(0)!).toBeGreaterThan(1200);
    expect(kinds.get(WING)!).toBeGreaterThan(400);
    expect(kinds.get(2)!).toBeGreaterThan(200);
  });
});
