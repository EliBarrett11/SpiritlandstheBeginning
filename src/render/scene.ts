import * as THREE from 'three/webgpu';

import { ATMO } from './atmosphere';
import { SkyBodyLight, SkyLight } from './lighting';
import { PLANET_RADIUS } from './planet';
export { PLANET_RADIUS };

export interface SceneParts {
  scene: THREE.Scene;
  /** The sun (casts the cascaded shadows) and the moon (soft cool light, no shadows). */
  sun: SkyBodyLight;
  moon: SkyBodyLight;
  /** Ambient light from the atmosphere. */
  sky: SkyLight;
}

/** Sun, moon and sky light (the sea is src/render/sea.ts). The sky itself is the atmosphere's background (main). */
export function buildScene(): SceneParts {
  const scene = new THREE.Scene();

  // Sun: white at the top of the air; the air colours it per point (lighting.ts). Shines from position to target.
  const sun = new SkyBodyLight(0xffffff, ATMO.sunIntensity);
  sun.name = 'sun';
  scene.add(sun);
  scene.add(sun.target);

  const moon = new SkyBodyLight(0xffffff, ATMO.sunIntensity * 0.075); // step 153: brighter moonlight (was 0.05, step 21; 0.03 before)
  moon.name = 'moon';
  moon.isMoon = true;
  moon.tint.setRGB(0.55, 0.7, 1.0); // step 21: bluer
  scene.add(moon);
  scene.add(moon.target);

  const sky = new SkyLight(0xffffff, 1);
  sky.name = 'sky light';
  scene.add(sky);

  return { scene, sun, moon, sky };
}

/** Points a sun/moon light along a unit world direction (towards the body). */
export function aimLight(light: SkyBodyLight, dir: THREE.Vector3): void {
  light.worldDir.copy(dir);
  light.position.copy(dir).multiplyScalar(2000);
  light.target.position.set(0, 0, 0);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
}
