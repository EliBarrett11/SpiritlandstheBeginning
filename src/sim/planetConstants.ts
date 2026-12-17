/**
 * Shared planet constants. Used by the game rules (src/sim) and by rendering (src/render).
 */

/** Planet (sea level) radius in metres. The only place the planet's size is set; everything else derives from it. */
export const PLANET_RADIUS_M = 200;
/**
 * Grid cells along one cube face edge. A face edge is a quarter of the circumference (314 m at 200 m radius), so
 * 104 cells are about 3.02 m each. GRID_N / 2^LOD_MAX_LEVEL must be a whole number (src/render/terrainMath.ts).
 * Each face has GRID_N x GRID_N cells and (GRID_N + 1)^2 corner points.
 */
export const GRID_N = 104;
/** Heights are stored as int32 centimetres above sea level. */
export const CM_PER_M = 100;
/** Points per face. */
export const FACE_POINTS = (GRID_N + 1) * (GRID_N + 1);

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
