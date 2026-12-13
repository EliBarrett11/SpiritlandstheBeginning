import type { Vector3 } from 'three';

/** Planet radius in metres (sea-level sphere). */
export const PLANET_RADIUS = 500;

/** Height of the ground above PLANET_RADIUS for a unit direction from the planet centre. */
export type GroundHeightFn = (dir: Vector3) => number;

/** Placeholder: a smooth ball. Step 2's terrain replaces this. */
export const groundHeight: GroundHeightFn = () => 0;
