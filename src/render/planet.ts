import type { Vector3 } from 'three';
import { PLANET_RADIUS_M } from '../sim/planetConstants';

/** Planet radius in metres (sea-level sphere). Shared with the game rules (src/sim/planetConstants.ts). */
export const PLANET_RADIUS = PLANET_RADIUS_M;

/** Height of the ground above PLANET_RADIUS for a unit direction from the planet centre. */
export type GroundHeightFn = (dir: Vector3) => number;

let impl: (x: number, y: number, z: number) => number = () => 0;

/**
 * Ground height (metres above sea level, negative under the sea) at a direction from the planet centre.
 * Matches the drawn terrain mesh. A smooth ball (0) until the terrain is plugged in with setGroundHeight().
 */
export const groundHeight: GroundHeightFn = (dir) => impl(dir.x, dir.y, dir.z);

/** Height of whatever is underfoot: the land, or the sea surface (0) over the sea. Used by the camera. */
export const surfaceHeight: GroundHeightFn = (dir) => Math.max(0, impl(dir.x, dir.y, dir.z));

let canopy: (x: number, y: number, z: number) => number = () => -Infinity;

/**
 * Top of whatever the camera must stay above: the ground, the sea surface, or tree crowns (metres above sea level).
 * The camera keeps its clearance over this, so it never ends up inside a crown.
 */
export const clearanceHeight: GroundHeightFn = (dir) => Math.max(0, impl(dir.x, dir.y, dir.z), canopy(dir.x, dir.y, dir.z));

/** Plugs in the tree crowns (called once the trees are placed). */
export function setCanopyHeight(fn: (x: number, y: number, z: number) => number): void {
  canopy = fn;
}

/** Plugs in the terrain (called once at boot). */
export function setGroundHeight(fn: (x: number, y: number, z: number) => number): void {
  impl = fn;
}
