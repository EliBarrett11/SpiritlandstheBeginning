import type * as THREE from 'three/webgpu';

/**
 * Step 17e: effects stay readable from far away. Beyond `near` metres from the camera, a particle effect (flames,
 * embers, smoke, spell dust and motes, fireballs) grows with the distance, up to `max` times its size, so a fire, a
 * smoke column or a spell still shows as a clear mark from the planet view. Up close nothing changes.
 */
export const FAR_FX = { near: 80, max: 7 } as const;

/** The size multiplier for an effect at x seen from the camera at cam. */
export function farBoost(cam: THREE.Vector3, x: THREE.Vector3): number {
  const d = cam.distanceTo(x);
  return d <= FAR_FX.near ? 1 : Math.min(FAR_FX.max, d / FAR_FX.near);
}
