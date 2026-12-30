/**
 * Step 13a-fix: picking buildings by the camera ray against the buildings themselves. Each type has a box fitted to its
 * drawn size (walls, roof, chimney or pole ring, plus a little margin) in its own frame (up the ground's normal, z the
 * way the door looks, x = up x z, as the kits are laid out). The nearest box the ray enters wins.
 *
 * Before, a click picked the building whose middle (at sea level) was within 6 m of the ground point under the cursor:
 * with the villages 7-13 m above the sea nothing was ever within reach, and a click on a roof found the ground behind it.
 */
import { BALLOON_HUT, CAMPFIRE, CIRCLE, DOCK, HUT, LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, OUTPOST, PROGRESS_FULL, STOREHOUSE, TOWER, WOODPILE } from '../sim/buildings';

/** A building's pick box (m, in its frame): centre across (cx) and along (cz), half-widths, and from y0 up to y1 over its ground. */
export interface PickBox { cx: number; cz: number; hx: number; hz: number; y0: number; y1: number }

/** Margin round every box (m). */
const M = 0.3;

/** Pick boxes by building type (the kits' sizes: hutKit, lodgeKit, the campfire, circle and woodpile). */
export const PICK_BOXES: Readonly<Record<number, PickBox>> = {
  // A Hut: up to about 5 x 6 m on its 3 x 6 m kit plot, its cone about 4 m high.
  [HUT]: { cx: 0, cz: 0, hx: 2.7 + M, hz: 3.5 + M, y0: -0.5, y1: 4.2 + M },
  [CAMPFIRE]: { cx: 0, cz: 0, hx: 2.2 + M, hz: 2.2 + M, y0: -0.5, y1: 1.6 + M },
  [CIRCLE]: { cx: 0, cz: 0, hx: 4.2 + M, hz: 4.2 + M, y0: -0.5, y1: 2.2 + M },
  [WOODPILE]: { cx: 0, cz: 0, hx: 2.0 + M, hz: 2.0 + M, y0: -0.5, y1: 1.8 + M },
  // Shieldbearer: the gabled hall, its roof x -4.1..2.2, z -4.45..4.15 (porch), the crossed rafter ends to 5.4 m.
  // Step 50: the three big lodges drawn 4/3 wider and taller above the door; the Shade at a small Hut's size (0.66).
  [LODGE_SHIELD]: { cx: -1.27, cz: -0.2, hx: 4.2 + M, hz: 5.73 + M, y0: -0.5, y1: 6.5 + M },
  // Emberthrower: the round house (3 m) and its tall chimney (to about 6 m).
  [LODGE_EMBER]: { cx: -0.6, cz: -0.27, hx: 4.4 + M, hz: 4.4 + M, y0: -0.5, y1: 7.3 + M },
  // Truthsinger: the dome (3.05 m, 4.65 m high) and its ring of poles (4.05 m).
  [LODGE_TRUTH]: { cx: 0, cz: -0.47, hx: 5.47 + M, hz: 5.47 + M, y0: -0.5, y1: 5.7 + M },
  // Shade: the half-sunken pit-house, a low mound with the ramp in front (about 2 m above the ground).
  [LODGE_SHADE]: { cx: 0, cz: -0.13, hx: 2.0 + M, hz: 2.0 + M, y0: -1.2, y1: 2.2 + M },
  // Step 14d: the Watch Tower, legs spread 1.75 m at the foot, the ladder out to 2.5 m in front, the banner to 8 m.
  [TOWER]: { cx: 0, cz: 0.4, hx: 2.0 + M, hz: 2.2 + M, y0: -0.5, y1: 7.0 + M },
  // Step 144: the Storehouse: the barn at the back (to 4.1 m), its racks and shelf round it.
  [STOREHOUSE]: { cx: 0, cz: -0.3, hx: 4.0 + M, hz: 4.1 + M, y0: -0.5, y1: 4.1 + M },
  // Step 251: the Outpost: a tower in the middle, its goods round it.
  [OUTPOST]: { cx: 0, cz: 0, hx: 4.0 + M, hz: 4.1 + M, y0: -0.5, y1: 7.0 + M },
  // Step 187: the Dock (its shed at the back, the pier out over the water in front) and the Balloon Hut with its tall
  // frame. They were missing here since step 16a: a click on either went through it to the ground behind.
  [DOCK]: { cx: 0, cz: -0.3, hx: 3.2 + M, hz: 6.2 + M, y0: -1.2, y1: 4.6 + M },
  [BALLOON_HUT]: { cx: 0, cz: 0, hx: 4.3 + M, hz: 4.2 + M, y0: -0.5, y1: 9.8 + M },
};

/** One building to test: its id, type, frame (unit up, unit door way), ground height over the sphere (m), build progress. */
export interface PickItem { id: number; type: number; up: readonly number[]; fwd: readonly number[]; base: number; progress: number }

/** A box's top while being built: a plot or footings pick low, the whole height once the walls are up. */
export function boxTop(b: PickBox, progress: number): number {
  const f = Math.min(1, Math.max(0, progress / PROGRESS_FULL));
  return Math.max(1.2, b.y1 * Math.min(1, 0.25 + f));
}

/**
 * The building whose box the ray (origin o, unit direction d) enters first, and the distance to it (m), or null.
 * R: the sphere's radius (the items' base is over it).
 */
export function pickBuilding(o: readonly number[], d: readonly number[], items: readonly PickItem[], R: number): { id: number; t: number } | null {
  let best: { id: number; t: number } | null = null;
  for (const it of items) {
    const b = PICK_BOXES[it.type];
    if (!b) continue;
    const u = it.up, f = it.fwd;
    // x = up x z (the kits' frame).
    const s = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
    const h = R + it.base;
    const rel = [o[0] - u[0] * h, o[1] - u[1] * h, o[2] - u[2] * h];
    const lo = [b.cx - b.hx, b.y0, b.cz - b.hz], hi = [b.cx + b.hx, boxTop(b, it.progress), b.cz + b.hz];
    let t0 = 0, t1 = Infinity;
    for (const [k, ax] of [s, u, f].entries()) {
      const p = rel[0] * ax[0] + rel[1] * ax[1] + rel[2] * ax[2];
      const v = d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2];
      if (Math.abs(v) < 1e-9) {
        if (p < lo[k] || p > hi[k]) {
          t0 = Infinity;
          break;
        }
        continue;
      }
      let a = (lo[k] - p) / v, c = (hi[k] - p) / v;
      if (a > c) [a, c] = [c, a];
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 < Infinity && (!best || t0 < best.t)) best = { id: it.id, t: t0 };
  }
  return best;
}
