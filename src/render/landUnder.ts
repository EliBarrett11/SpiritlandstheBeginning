/** What the ground gives at a spot (its colours for a spell's dust and turf): sand, snow, ash, bare rock where it is steep. */
import * as THREE from 'three/webgpu';
import { ashAt, desertAt, tundraAt } from './groundcover';
import { across } from './callGround';
import type { Ground } from './swarmGround';
import { dirToFace, type FaceST, R } from './terrainMath';
import { landAt, smooth, type Land } from './windRun';

const FACE: FaceST = { face: 0, s: 0, t: 0 };
export function landUnder(ground: Ground, u: THREE.Vector3): Land {
  const h = ground(u.x, u.y, u.z), f = dirToFace(u.x, u.y, u.z, FACE), q = new THREE.Vector3();
  const slope = Math.max(...across(u).map((e) => { q.copy(u).addScaledVector(e, 1.5 / R).normalize(); return Math.abs(ground(q.x, q.y, q.z) - h) / 1.5; }));
  return landAt(h, { sand: desertAt(f.face, f.s, f.t), snow: 0.75 * tundraAt(f.face, f.s, f.t), ash: ashAt(f.face, f.s, f.t), rock: smooth(0.7, 1.3, slope), red: 0 });
}
