/**
 * Step 7c: where the held props are, and where a worker stands so the tool meets its target (pure maths, tested).
 *
 * Contact by placement: the chop clip's impact frame is the one where the axe head reaches furthest forward at
 * working height. The chopper is turned so that frame's axe head points at the trunk's axis, and stands so it is
 * exactly on the bark. The swing itself is the mocap's, untouched.
 */
import { blendPose, qrot, type KinAnim, type V3 } from './kinPose';

/** A prop point (rest space, as baked) carried by a pose's wrist. */
export function propTip(rot: readonly (readonly number[])[], pos: readonly (readonly number[])[], head: readonly (readonly number[])[], wrist: number, tipRest: readonly number[]): V3 {
  const r = qrot(rot[wrist], [tipRest[0] - head[wrist][0], tipRest[1] - head[wrist][1], tipRest[2] - head[wrist][2]]);
  return [pos[wrist][0] + r[0], pos[wrist][1] + r[1], pos[wrist][2] + r[2]];
}

/** The tip over a clip's frames (model space). */
export function tipTrack(a: KinAnim, body: number, start: number, frames: number, wrist: number, tipRest: readonly number[]): V3[] {
  const out: V3[] = [];
  for (let f = 0; f < frames; f++) {
    const { rot, pos } = blendPose(a, body, start + f, start + f, 0);
    out.push(propTip(rot, pos, a.heads[body], wrist, tipRest));
  }
  return out;
}

export interface Placement {
  /** Impact frame. */
  frame: number;
  /** Turn the body by this about its up (rad) so the impact points at the target, */
  yaw: number;
  /** and stand this far (m) from the target's axis. */
  dist: number;
  /** The impact point's height (m). */
  height: number;
}

/** Where to stand for an axe (or any tool) to meet a vertical post of radius r at the impact frame. */
export function chopPlacement(track: readonly V3[], r: number, minY = 0.45, maxY = 1.5): Placement {
  let best = 0, reach = -Infinity;
  track.forEach((p, f) => {
    if (p[1] < minY || p[1] > maxY) return;
    if (p[2] > reach) {
      reach = p[2];
      best = f;
    }
  });
  const p = track[best];
  return { frame: best, yaw: Math.atan2(p[0], p[2]), dist: Math.hypot(p[0], p[2]) + r, height: p[1] };
}

/** The tool tip's distance from a post's surface (negative inside) at a frame, standing as placed. */
export function postGap(track: readonly V3[], pl: Placement, r: number, f: number): number {
  const p = track[f];
  // Turn the tip by -yaw (the body turned by yaw, the post straight ahead at dist).
  const c = Math.cos(-pl.yaw), s = Math.sin(-pl.yaw);
  const x = p[0] * c + p[2] * s, z = -p[0] * s + p[2] * c;
  return Math.hypot(x, z - pl.dist) - r;
}

/** Frames where a tip is lowest (strikes into the ground or a beam): local minima of its height below a limit. */
export function lowPoints(track: readonly V3[], below: number): number[] {
  const out: number[] = [];
  const n = track.length;
  for (let f = 0; f < n; f++) {
    const y = track[f][1];
    if (y < below && y <= track[(f + n - 1) % n][1] && y < track[(f + 1) % n][1]) out.push(f);
  }
  return out;
}
