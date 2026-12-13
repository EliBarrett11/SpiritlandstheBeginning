import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';

describe('World determinism', () => {
  it('two worlds with the same seed give identical checksums after 1,000 ticks', () => {
    const a = new World(2026);
    const b = new World(2026);
    for (let i = 0; i < 1000; i++) {
      a.step();
      b.step();
      expect(a.checksum()).toBe(b.checksum());
    }
    expect(a.tick).toBe(1000);
    expect(Number.isInteger(a.checksum())).toBe(true);
  });

  it('different seeds diverge', () => {
    const a = new World(1);
    const b = new World(2);
    for (let i = 0; i < 100; i++) { a.step(); b.step(); }
    expect(a.checksum()).not.toBe(b.checksum());
  });
});
