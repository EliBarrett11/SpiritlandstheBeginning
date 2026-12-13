import * as THREE from 'three/webgpu';
import { color, mix, screenUV, smoothstep } from 'three/tsl';

import { PLANET_RADIUS } from './planet';
export { PLANET_RADIUS };

/** Placeholder planet, sun, hemisphere light and sky gradient (terrain is step 2, sky is step 3). */
export function buildScene(): { scene: THREE.Scene; planet: THREE.Mesh; sun: THREE.DirectionalLight } {
  const scene = new THREE.Scene();

  // Sky: deep blue overhead fading to a warm haze at the bottom of the screen.
  const deep = color(0x1d3a6e);
  const haze = color(0xe8c9a0);
  scene.backgroundNode = mix(deep, haze, smoothstep(0.15, 1.0, screenUV.y));

  const planet = new THREE.Mesh(
    // 256 x 128 segments: the close-up shows the horizon ~100 m away, where 128 x 64 facets were visible
    // (~3 px kinks). At 256 x 128 the sag is < 1 px. Placeholder only: step 2's terrain replaces it.
    new THREE.SphereGeometry(PLANET_RADIUS, 256, 128),
    new THREE.MeshStandardNodeMaterial({ color: 0x5e6b3a, roughness: 0.9, metalness: 0 }),
  );
  planet.name = 'planet';
  scene.add(planet);

  // Warm low-angle sun. Directional lights shine from position towards target (origin).
  const sun = new THREE.DirectionalLight(0xffd9a8, 3.0);
  sun.position.set(-0.75, 0.35, 0.55).normalize().multiplyScalar(2000);
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0x9db4d6, 0x4a4030, 1.4);
  scene.add(hemi);

  return { scene, planet, sun };
}
