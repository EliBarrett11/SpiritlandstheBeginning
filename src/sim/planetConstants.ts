/**
 * Shared planet constants. Used by the game rules (src/sim) and by rendering (src/render).
 */

/** Grid cells along one cube face edge. Each face has GRID_N x GRID_N cells and (GRID_N + 1)^2 corner points. */
export const GRID_N = 256;
/** Planet (sea level) radius in metres. */
export const PLANET_RADIUS_M = 500;
/** Heights are stored as int32 centimetres above sea level. */
export const CM_PER_M = 100;
/** Points per face. */
export const FACE_POINTS = (GRID_N + 1) * (GRID_N + 1);
