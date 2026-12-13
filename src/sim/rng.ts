/**
 * Seeded random number generator (mulberry32), integer maths only.
 * Deterministic across machines: every step uses 32-bit integer ops.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed | 0;
  }

  /** Current internal state (for checksums and save/restore). */
  getState(): number {
    return this.state;
  }

  setState(state: number): void {
    this.state = state | 0;
  }

  /** Next unsigned 32-bit integer in [0, 2^32). */
  nextU32(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Integer in [0, n). n must be a positive integer below 2^32. */
  nextInt(n: number): number {
    // Multiply-high trick keeps it integer-exact (both factors < 2^32, product < 2^64 split).
    const r = this.nextU32();
    const hi = Math.floor(r / 65536);
    const lo = r & 0xffff;
    return Math.floor((hi * n + Math.floor((lo * n) / 65536)) / 65536);
  }
}
