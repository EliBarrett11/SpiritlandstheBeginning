/**
 * Shared planet constants. Used by the game rules (src/sim) and by rendering (src/render).
 */

/**
 * Planet (sea level) radius in metres. The only place the planet's size is set; everything else derives from it.
 * Step 44: the size grows with the number of tribes in the match (PLANET_SIZES). It is set once at boot, before the rest
 * of the game is loaded (src/boot.ts, the terrain workers' boot), with setPlanetSize; never during a match.
 */
export let PLANET_RADIUS_M = 200;
/**
 * Grid cells along one cube face edge. A face edge is a quarter of the circumference (314 m at 200 m radius), so
 * 104 cells are about 3.02 m each. GRID_N / 2^LOD_MAX_LEVEL must be a whole number (src/render/terrainMath.ts).
 * Each face has GRID_N x GRID_N cells and (GRID_N + 1)^2 corner points.
 */
export let GRID_N = 104;
/** Heights are stored as int32 centimetres above sea level. */
export const CM_PER_M = 100;
/** Points per face. */
export let FACE_POINTS = (GRID_N + 1) * (GRID_N + 1);

/**
 * Step 44 (Elliott 2026-12-18): the planet grows with the players so each tribe keeps about the same land: radius
 * proportional to the square root of the tribes (1v1 stays the 200 m planet). Grid cells stay about 3 m; GRID_N stays a
 * multiple of 4 (terrain LOD) and of 8 (tree buckets).
 */
export const PLANET_SIZES = [
  { tribes: 2, radiusM: 200, grid: 104 },
  { tribes: 3, radiusM: 245, grid: 128 },
  { tribes: 4, radiusM: 285, grid: 152 },
] as const;
/** The planet for a match of this many tribes (2 .. 4; fewer is the 1v1 planet, more the 4-tribe one). */
export function planetFor(tribes: number): { radiusM: number; grid: number } {
  const t = Math.max(2, Math.min(4, tribes | 0));
  return PLANET_SIZES.find((p) => p.tribes === t)!;
}
/** Sets the planet's size. Call before anything else of the game is loaded (module constants derive from it). */
export function setPlanetSize(radiusM: number, grid: number): void {
  PLANET_RADIUS_M = radiusM;
  GRID_N = grid;
  FACE_POINTS = (GRID_N + 1) * (GRID_N + 1);
}

/**
 * Match scale (step 5r). Elliott plays 1v1 matches of about an hour. Modern 1v1 RTS start bases are roughly
 * 40 s to 1.5 min apart for a worker; long matches come from rebuilding and escalation, not from walking.
 * On the 200 m planet, at these speeds:
 *  - the four villages are about 380 m apart (as far apart as a sphere allows four points): a Kin walks there in
 *    about 2.5 minutes, a warrior in about 2;
 *  - halfway round the planet is 628 m, about 4 minutes for a Kin.
 * Speeds are in cm per tick at the 10 Hz rules clock. Step 10b (Elliott approved, from 2.5 / 3): every Kin order 3.3 m/s,
 * warriors 3.6 m/s, the Shade sneaking 1.8 m/s; strolling stays 1.3 m/s.
 * Step 38 (Elliott 2026-12-17): every unit, the Spiritcaller included, moves at the same speed on orders, 3.3 m/s
 * (warriors from 3.6).
 */
export const MATCH_SCALE = {
  kinWalkCmPerTick: 33,
  warriorWalkCmPerTick: 33,
  sneakCmPerTick: 18,
} as const;
