/**
 * Step 133 (Elliott's brother: "sometimes the screen shook and I didn't know why"): the screen shakes only for what the
 * player can see happening. Each spell's effect asks how much of its shake is felt from where it happens: all of it
 * when the place is on screen and out of the fog, none otherwise. main.ts sets the answer; the default feels everything.
 */
import * as THREE from 'three/webgpu';

export const shakeGate = {
  felt: (_at: THREE.Vector3): number => 1,
};

const p = new THREE.Vector3();

/** Whether a place is on screen, with a little room round the edge (a mountain's foot may be just off it). */
export function onScreen(at: THREE.Vector3, camera: THREE.Camera, room = 1.2): boolean {
  p.copy(at).project(camera);
  return p.z < 1 && Math.abs(p.x) <= room && Math.abs(p.y) <= room;
}
