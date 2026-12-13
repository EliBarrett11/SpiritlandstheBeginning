import { describe, expect, it } from 'vitest';
import { Rng } from '../src/sim/rng';

describe('Rng', () => {
  it('gives the same first 10 values for seed 12345 (golden)', () => {
    const r = new Rng(12345);
    const got = Array.from({ length: 10 }, () => r.nextU32());
    expect(got).toEqual(GOLDEN);
  });

  it('nextInt stays in range', () => {
    const r = new Rng(7);
    for (let i = 0; i < 10000; i++) {
      const v = r.nextInt(6);
      expect(v >= 0 && v < 6 && Number.isInteger(v)).toBe(true);
    }
  });
});

const GOLDEN = [
  4207900869, 1317490944, 2079646450, 3513001552, 2187978186, 1492380277, 316786230, 3291647763, 4281336957, 3543444592,
];
