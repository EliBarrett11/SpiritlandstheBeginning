import { Vector3 } from 'three';
import type { Terrain } from '../sim';
import { cubeToDir } from './terrainMath';

/**
 * Village centres for drawing. The game rules choose and store them (Terrain.villages, as cube grid points);
 * this only turns them into directions. Village 0 is the red (madder) village and the Home position.
 */
let dirs: Vector3[] = [new Vector3(0, 0, 1)];

/** Reads the village sites from the game rules (called once at boot). */
export function setVillages(terrain: Terrain): void {
  const d = [0, 0, 0];
  dirs = terrain.villages.map((v) => {
    cubeToDir(v.face, v.i, v.j, d);
    return new Vector3(d[0], d[1], d[2]).normalize();
  });
}

export function villageCount(): number {
  return dirs.length;
}

/** Unit direction of village i's centre. */
export function villageDir(i: number, out = new Vector3()): Vector3 {
  return out.copy(dirs[i]);
}
