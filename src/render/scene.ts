import * as THREE from 'three/webgpu';
import { color, mix, screenUV, smoothstep } from 'three/tsl';

import { PLANET_RADIUS } from './planet';
export { PLANET_RADIUS };

/** Sea (placeholder), sun, hemisphere light and sky gradient. The terrain is added by main (step 2a). */
export function buildScene(): { scene: THREE.Scene; sea: THREE.Mesh; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight } {
  const scene = new THREE.Scene();

  // Sky: deep blue overhead fading to a warm haze at the bottom of the screen.
  const deep = color(0x1d3a6e);
  const haze = color(0xe8c9a0);
  scene.backgroundNode = mix(deep, haze, smoothstep(0.15, 1.0, screenUV.y));

  // Placeholder sea: an opaque, slightly shiny sphere at sea level (real water is step 4).
  // 320 x 160 segments: the facets' sag (< 4 cm on the 700 m planet) is invisible at the close-up horizon and on beaches.
  const sea = new THREE.Mesh(
    new THREE.SphereGeometry(PLANET_RADIUS, 320, 160),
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

  return { scene, sea, sun, hemi };
}

/**
 * Places the sun relative to the home village, so home is always in warm afternoon light whatever the seed:
 * 38 degrees above its horizon, from the south-west. The sky light's "up" is the village's up.
 */
export function aimSun(sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, home: THREE.Vector3): void {
  const up = home.clone().normalize();
  const ref = Math.abs(up.y) > 0.999 ? new THREE.Vector3(0, 0, -Math.sign(up.y)) : new THREE.Vector3(0, 1, 0);
  const north = ref.addScaledVector(up, -ref.dot(up)).normalize();
  const east = new THREE.Vector3().crossVectors(north, up);
  const elev = THREE.MathUtils.degToRad(38);
  const az = THREE.MathUtils.degToRad(225); // clockwise from north: south-west
  const flat = north.multiplyScalar(Math.cos(az)).addScaledVector(east, Math.sin(az));
  const dir = up.multiplyScalar(Math.sin(elev)).addScaledVector(flat, Math.cos(elev)).normalize();
  sun.position.copy(dir).multiplyScalar(2000);
  hemi.position.copy(home).normalize();
}
