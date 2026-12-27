/**
 * step 175: a square patch laid over the ground, for burn marks, glows and shock rings. A flat square sinks into any
 * slope and loses half its picture; this one is a small grid whose points are each set on the ground when it is laid.
 */
import * as THREE from 'three/webgpu';
import { PLANET_RADIUS_M as R } from '../sim/planetConstants';

const CELLS = 18;
const Z = new THREE.Vector3(0, 0, 1);

/** The grid a patch is drawn on (1 by 1, its uv the same as a plain square's). Each patch needs its own. */
export function discGeometry(): THREE.PlaneGeometry {
  return new THREE.PlaneGeometry(1, 1, CELLS, CELLS);
}

/**
 * Lays patches that share one grid at a spot: `size` m across and `lift` m above the ground everywhere.
 * `ground` gives the height above the planet's radius (m) in a unit direction.
 */
export function layDisc(meshes: readonly THREE.Mesh[], at: THREE.Vector3, size: number, lift: number, ground: (x: number, y: number, z: number) => number): void {
  const up = at.clone().normalize(), q = new THREE.Quaternion().setFromUnitVectors(Z, up), back = q.clone().invert();
  const pos = meshes[0].geometry.attributes.position as THREE.BufferAttribute, uv = meshes[0].geometry.attributes.uv as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.set(uv.getX(i) - 0.5, uv.getY(i) - 0.5, 0).multiplyScalar(size).applyQuaternion(q).add(at).normalize();
    p.multiplyScalar(R + ground(p.x, p.y, p.z) + lift);
    p.sub(at).applyQuaternion(back).divideScalar(size);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  pos.needsUpdate = true;
  for (const m of meshes) {
    m.position.copy(at);
    m.quaternion.copy(q);
    m.scale.setScalar(size);
    m.visible = true;
  }
}
