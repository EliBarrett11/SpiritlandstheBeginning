import * as THREE from 'three/webgpu';
import { color, mix, screenUV, smoothstep } from 'three/tsl';

import { PLANET_RADIUS } from './planet';
export { PLANET_RADIUS };

/** Sea (placeholder), sun, hemisphere light and sky gradient. The terrain is added by main (step 2a). */
export function buildScene(): { scene: THREE.Scene; sea: THREE.Mesh; sun: THREE.DirectionalLight } {
  const scene = new THREE.Scene();

  // Sky: deep blue overhead fading to a warm haze at the bottom of the screen.
  const deep = color(0x1d3a6e);
  const haze = color(0xe8c9a0);
  scene.backgroundNode = mix(deep, haze, smoothstep(0.15, 1.0, screenUV.y));

  // Placeholder sea: an opaque, slightly shiny sphere at sea level (real water is step 4).
  // 256 x 128 segments: the facets' sag (< 4 cm) is invisible at the close-up horizon and on beaches.
  const sea = new THREE.Mesh(
    new THREE.SphereGeometry(PLANET_RADIUS, 256, 128),
    new THREE.MeshStandardNodeMaterial({ color: 0x3e5a6b, roughness: 0.35, metalness: 0 }),
  );
  sea.name = 'sea';
  sea.matrixAutoUpdate = false;
  scene.add(sea);

  // Warm low-angle sun. Directional lights shine from position towards target (origin).
  const sun = new THREE.DirectionalLight(0xffd9a8, 3.0);
  sun.position.set(-0.75, 0.35, 0.55).normalize().multiplyScalar(2000);
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0x9db4d6, 0x4a4030, 1.4);
  scene.add(hemi);

  return { scene, sea, sun };
}
