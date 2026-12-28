/**
 * Step 204: the ground that keeps its shape when the slopes round food are eased (Units.easeGround): every natural
 * landmark, whichever terrain it belongs to. A landmark knows its face and its middle (ci, cj or i, j), and its size in
 * grid cells where it has one; long ones (dry stream beds, the singing dune) list their grid points.
 */
import { GRID_N } from './planetConstants';
import type { Terrain } from './terrain';

export interface LandmarkSpot {
  readonly face: number;
  readonly i: number;
  readonly j: number;
  /** Grid cells from its middle to its edge. */
  readonly r: number;
}

type Shape = Record<string, unknown>;
const num = (x: unknown): number | null => (typeof x === 'number' ? x : null);

export function landmarkSpots(t: Terrain): LandmarkSpot[] {
  const out: LandmarkSpot[] = [];
  const add = (s: Shape): void => {
    const face = num(s.face);
    // (A village's beach is no landmark, only a place by the sea.)
    if (face === null || s.bayCm !== undefined) return;
    const i = num(s.ci) ?? num(s.i), j = num(s.cj) ?? num(s.j);
    if (i !== null && j !== null) out.push({ face, i, j, r: num(s.crestCells) ?? num(s.rCells) ?? num(s.halfLen) ?? (num(s.lenCells) ?? 2) >> 1 });
    for (const line of [s.points, s.crest]) if (Array.isArray(line)) for (const k of line as number[]) out.push({ face, i: k % (GRID_N + 1), j: Math.trunc(k / (GRID_N + 1)), r: 1 });
  };
  for (const set of [t.crown, t.gorge, t.hotSprings, t.hollow]) if (set) add(set as unknown as Shape);
  for (const set of [t.desert, t.jungle, t.savanna, t.tundra, t.mire, t.ash, t.ember, t.highland, t.shoreMarks]) {
    if (!set) continue;
    for (const one of Object.values(set as unknown as Shape)) for (const s of Array.isArray(one) ? one : [one]) if (s && typeof s === 'object') add(s as Shape);
  }
  return out;
}
