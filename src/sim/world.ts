import { Rng } from './rng';
import { generateTerrain, type Terrain } from './terrain';
import { plantTrees, treeChecksum, type TreeList } from './trees';
import { boulderChecksum, placeBoulders, type BoulderList } from './boulders';

/** Game rules run at a fixed 10 ticks per second. */
export const TICKS_PER_SECOND = 10;
export const TICK_MS = 1000 / TICKS_PER_SECOND;

/**
 * The deterministic game world. Integers only.
 * Step 2a: a tick counter, a seeded RNG stream and the planet's height grid.
 */
export class World {
  tick = 0;
  readonly seed: number;
  readonly rng: Rng;
  /** The planet's height grid, generated from the seed. */
  readonly terrain: Terrain;
  /** Every tree on the planet (a resource: where each stands is part of the rules). */
  readonly trees: TreeList;
  /** Every big boulder (they will block walking), placed after the trees. */
  readonly boulders: BoulderList;
  /** Placeholder integer state so the checksum covers real data. */
  private accum = 0;

  constructor(seed: number) {
    this.seed = seed | 0;
    this.rng = new Rng(seed);
    this.terrain = generateTerrain(this.seed);
    this.trees = plantTrees(this.terrain, this.seed);
    this.boulders = placeBoulders(this.terrain, this.trees, this.seed);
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
    mix(this.terrain.checksum());
    mix(treeChecksum(this.trees));
    mix(boulderChecksum(this.boulders));
    return h >>> 0;
  }
}
