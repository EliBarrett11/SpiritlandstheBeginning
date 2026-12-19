/**
 * Step 58 (Elliott: switching between animations super smooth): when a person's clips cut in a way a cross-fade
 * doesn't cover, the bone pass (people.ts) dead-blends: it fades from the pose they had, still moving, into the new
 * clips. This is the test for a cut, kept apart so it is tested on its own.
 */

/** One side of a person's two-clip blend: the clip, its time (s), and whether it is a one-shot (held at its end). */
export interface Side {
  readonly clip: string;
  readonly t: number;
  readonly hold: boolean;
}

/** Last frame's blend, as kin.ts keeps it. */
export interface LastPose {
  readonly a: string;
  readonly at: number;
  readonly ah: boolean;
  readonly b: string;
  readonly bt: number;
  readonly bh: boolean;
  readonly w: number;
}

/**
 * Whether this frame's blend cuts away from last frame's: a clip that was showing (over 6 %) loses more than 30 % of
 * its weight in one frame, or a one-shot clip jumps in time (restarted, or skipped ahead).
 */
export function poseCut(L: LastPose, pose: { a: Side; b: Side; w: number }, dt: number): boolean {
  const sides: [string, number, boolean, number][] = [[L.a, L.at, L.ah, 1 - L.w], [L.b, L.bt, L.bh, L.w]];
  for (const [c, t, hold, wt] of sides) {
    if (wt < 0.06) continue;
    let wNow = 0, tNow = t, hNow = hold;
    if (pose.a.clip === c) {
      wNow += 1 - pose.w;
      tNow = pose.a.t;
      hNow = pose.a.hold;
    }
    if (pose.b.clip === c) {
      wNow += pose.w;
      if (pose.w >= 0.5 || pose.a.clip !== c) {
        tNow = pose.b.t;
        hNow = pose.b.hold;
      }
    }
    if (wNow < wt - 0.3) return true;
    if (wNow > 0.06 && (hold || hNow) && (tNow < t - 0.12 || tNow > t + 0.35 + dt * 3)) return true;
  }
  return false;
}
