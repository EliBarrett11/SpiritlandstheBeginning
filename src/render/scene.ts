import * as THREE from 'three/webgpu';

import { ATMO } from './atmosphere';
import { SkyBodyLight, SkyLight } from './lighting';
import { PLANET_RADIUS } from './planet';
export { PLANET_RADIUS };

export interface SceneParts {
  scene: THREE.Scene;
  sea: THREE.Mesh;
  /** The sun (casts the cascaded shadows) and the moon (soft cool light, no shadows). */
  sun: SkyBodyLight;
  moon: SkyBodyLight;
  /** Ambient light from the atmosphere. */
  sky: SkyLight;
}

/** Sea (placeholder), sun, moon and sky light. The sky itself is the atmosphere's background (main). */
export function buildScene(): SceneParts {
  const scene = new THREE.Scene();

  // Placeholder sea: an opaque, slightly shiny sphere at sea level (real water is step 4).
  // 320 x 160 segments: the facets' sag (< 4 cm on the 700 m planet) is invisible at the close-up horizon and on beaches.
  const sea = new THREE.Mesh(
    new THREE.SphereGeometry(PLANET_RADIUS, 320, 160),
    new THREE.MeshStandardNodeMaterial({ color: 0x3e5a6b, roughness: 0.35, metalness: 0 }),
  );
  sea.name = 'sea';
  sea.matrixAutoUpdate = false;
  sea.receiveShadow = true;
  scene.add(sea);

  // Sun: white at the top of the air; the air colours it per point (lighting.ts). Shines from position to target.
  const sun = new SkyBodyLight(0xffffff, ATMO.sunIntensity);
  sun.name = 'sun';
  scene.add(sun);
  scene.add(sun.target);

  const moon = new SkyBodyLight(0xffffff, ATMO.sunIntensity * 0.03);
  moon.name = 'moon';
  moon.tint.setRGB(0.62, 0.74, 1.0);
  scene.add(moon);
  scene.add(moon.target);

  const sky = new SkyLight(0xffffff, 1);
  sky.name = 'sky light';
  scene.add(sky);

  return { scene, sea, sun, moon, sky };
}

/** Points a sun/moon light along a unit world direction (towards the body). */
export function aimLight(light: SkyBodyLight, dir: THREE.Vector3): void {
  light.worldDir.copy(dir);
  light.position.copy(dir).multiplyScalar(2000);
  light.target.position.set(0, 0, 0);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
}
