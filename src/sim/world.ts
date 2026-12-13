import { Rng } from './rng';

/** Game rules run at a fixed 10 ticks per second. */
export const TICKS_PER_SECOND = 10;
export const TICK_MS = 1000 / TICKS_PER_SECOND;

/**
 * The deterministic game world. Integers only.
 * Step 0: just a tick counter and a seeded RNG stream.
 */
export class World {
  tick = 0;
  readonly seed: number;
  readonly rng: Rng;
  /** Placeholder integer state so the checksum covers real data. */
  private accum = 0;

  constructor(seed: number) {
    this.seed = seed | 0;
    this.rng = new Rng(seed);
  }

  step(): void {
    this.tick++;
    this.accum = (this.accum + this.rng.nextInt(1000)) | 0;
  }

  /** FNV-1a style 32-bit checksum over all world state. */
  checksum(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h = Math.imul(h ^ (v | 0), 0x01000193);
    };
    mix(this.seed);
    mix(this.tick);
    mix(this.accum);
    mix(this.rng.getState());
    return h >>> 0;
  }
}
