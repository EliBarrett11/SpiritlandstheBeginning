/**
 * Step 13a-fix: a lodge's training line rings the building. The one at the front stands at the door (lodgePlaces);
 * the rest wait round the outside of the lodge, WAR.ringGapCm apart, starting beside the door and running round it.
 * A full ring starts a second one WAR.ringGapCm further out.
 *
 * The ring runs just outside the lodge's plot, WAR.ringOutCm beyond its edge: the plot (3 x 3 cells, about 9 x 9 m)
 * is solid to walking in the rules, so that is as close to the walls (1.5-2 m) as a Kin can stand, the same reach as a
 * builder's places. It is the plot's square with rounded corners, in the grid's axes: on a diagonal plot (the lodge
 * facing a corner) it is turned 45 degrees in the lodge's frame and starts at the corner in front of the door.
 *
 * Pure integer maths in the lodge's own frame (cm; x across, z towards the door): the corners are quarter circles
 * drawn from a fixed table (no float trig), the ring is walked by length with an integer square root.
 */
import { isqrt } from './cube';
import { WAR } from './economy';

/** sin(k * 22.5 degrees) * 1024, k = 0..15 (cos is the table a quarter turn on). */
const SIN16 = [0, 392, 724, 946, 1024, 946, 724, 392, 0, -392, -724, -946, -1024, -946, -724, -392] as const;

/**
 * Ring r (0 the first) round a plot of half-width p (cm), closed (the last point is the first), starting in front of
 * the door (x doorX on a straight-on plot; the front corner on a diagonal one) and running towards +x.
 */
function ringPoly(p: number, r: number, diag: boolean, doorX: number): [number, number][] {
  const m = WAR.ringOutCm + r * WAR.ringGapCm;
  // The four corners' quarter circles, clockwise seen from above (grid axes a, b; b towards the front).
  const pts: [number, number][] = [];
  const centres = [[p, p], [p, -p], [-p, -p], [-p, p]];
  for (let q = 0; q < 4; q++)
    for (let s = 0; s <= 4; s++) {
      const n = q * 4 + s;
      pts.push([centres[q][0] + Math.trunc((m * SIN16[n % 16]) / 1024), centres[q][1] + Math.trunc((m * SIN16[(n + 4) % 16]) / 1024)]);
    }
  let ring: [number, number][];
  if (diag) {
    // Turned 45 degrees: the first corner's middle (q 0, s 2) is in front of the door.
    ring = [...pts.slice(2), ...pts.slice(0, 2)].map(([a, b]) => [Math.trunc(((a - b) * 724) / 1024), Math.trunc(((a + b) * 724) / 1024)]);
  } else ring = [[Math.max(-p, Math.min(p, doorX)), p + m], ...pts];
  ring.push(ring[0]);
  return ring;
}

/** Length of ring r (cm). */
function ringLength(p: number, r: number, diag: boolean): number {
  const g = ringPoly(p, r, diag, 0);
  let n = 0;
  for (let i = 0; i + 1 < g.length; i++) n += isqrt((g[i + 1][0] - g[i][0]) ** 2 + (g[i + 1][1] - g[i][1]) ** 2);
  return n;
}

/** Waiting places ring r round a plot of half-width p (cm) holds. */
export function ringCap(p: number, r: number, diag = false): number {
  return Math.trunc((ringLength(p, r, diag) - WAR.ringStartCm) / WAR.ringGapCm) + 1;
}

/**
 * The j-th waiting place (0 next to the door) round a lodge's plot (half-width p cm; diag: facing a corner; doorX: its
 * door across the front, cm): the place and the one it faces (the one ahead of it, towards the door; the first faces
 * the front of its ring), cm in the lodge's frame.
 */
export function ringSpot(p: number, diag: boolean, doorX: number, j: number): { x: number; z: number; fx: number; fz: number; ring: number } {
  let r = 0;
  for (let cap = ringCap(p, 0, diag); j >= cap; cap = ringCap(p, r, diag)) {
    j -= cap;
    r++;
  }
  const g = ringPoly(p, r, diag, doorX);
  const at = (s: number): [number, number] => {
    let acc = 0;
    for (let i = 0; i + 1 < g.length; i++) {
      const dx = g[i + 1][0] - g[i][0], dz = g[i + 1][1] - g[i][1];
      const l = isqrt(dx * dx + dz * dz);
      if (s <= acc + l && l > 0) return [g[i][0] + Math.trunc((dx * (s - acc)) / l), g[i][1] + Math.trunc((dz * (s - acc)) / l)];
      acc += l;
    }
    return g[g.length - 1];
  };
  const s = WAR.ringStartCm + j * WAR.ringGapCm;
  const [x, z] = at(s);
  const [fx, fz] = j === 0 ? g[0] : at(s - WAR.ringGapCm);
  return { x, z, fx, fz, ring: r };
}

/** Most Kin a lodge takes (k: 0-3, Shieldbearer..Shade): one inside and one ring waiting (WAR.queueMax). */
export function queueMaxOf(k: number): number {
  return WAR.queueMax[k];
}
