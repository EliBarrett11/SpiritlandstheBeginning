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

/** How fast the old motion's speed dies away after a switch (1/s), and its largest turn (rad). */
export const DEAD_DECAY = 9;
export const DEAD_MAX_TURN = 0.6;

/** Mixes turn b into a (both 4 numbers from their offsets, b by w), the short way. */
function nlerpInto(a: Float64Array, b: Float64Array, w: number): void {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -w : w;
  for (let i = 0; i < 4; i++) a[i] = a[i] * (1 - w) + b[i] * s;
  const l = Math.hypot(a[0], a[1], a[2], a[3]) || 1;
  for (let i = 0; i < 4; i++) a[i] /= l;
}

/**
 * Step 198: one bone's dead blending on the processor, the same maths as the bone pass (boneCompute, people.ts), so that
 * a sword or shield stays in the hand while the body fades from one move into the next. A pose is (turn x y z w, place x y z).
 */
export class BoneFade {
  /** The last frame this was told, and the pose drawn then. */
  frame = -10;
  readonly out = new Float64Array(7);
  private readonly prev = new Float64Array(7);
  private readonly from = new Float64Array(7);
  private readonly vel = new Float64Array(6);
  private readonly tmp = new Float64Array(7);
  private count = 0;
  private ok = false;

  /** This frame's clip pose in, the pose drawn out (`out`); true while it fades. `as is`: a ragdoll's pose, never faded. */
  step(pose: Float64Array, frame: number, since: number, dur: number, switched: boolean, dt: number, asIs = false): boolean {
    const L = this.out, P = this.prev, F = this.from, V = this.vel;
    if (this.frame !== frame - 1) this.count = 0;
    if (this.count === 0) this.ok = false;
    this.frame = frame;
    if (switched && this.count >= 2) {
      this.ok = true;
      const sg = L[0] * P[0] + L[1] * P[1] + L[2] * P[2] + L[3] * P[3] < 0 ? -1 : 1;
      const x = -P[0] * sg, y = -P[1] * sg, z = -P[2] * sg, w = P[3] * sg;
      const dw = L[3] * w - L[0] * x - L[1] * y - L[2] * z, k = ((dw < 0 ? -1 : 1) * 2) / Math.max(dt, 1e-3);
      V[0] = (L[3] * x + w * L[0] + L[1] * z - L[2] * y) * k;
      V[1] = (L[3] * y + w * L[1] + L[2] * x - L[0] * z) * k;
      V[2] = (L[3] * z + w * L[2] + L[0] * y - L[1] * x) * k;
      for (let i = 0; i < 3; i++) V[3 + i] = (L[4 + i] - P[4 + i]) / Math.max(dt, 1e-3);
      F.set(L);
    } else if (switched) this.ok = false;
    this.count++;
    P.set(L);
    L.set(pose);
    if (asIs || !this.ok || since >= dur) return false;
    const k = Math.min(1, Math.max(0, since / Math.max(dur, 1e-3))), fade = k * k * k * (k * (k * 6 - 15) + 10);
    const carry = (1 - Math.exp(-since * DEAD_DECAY)) / DEAD_DECAY;
    const rx = V[0] * carry, ry = V[1] * carry, rz = V[2] * carry, rl = Math.max(Math.hypot(rx, ry, rz), 1e-6);
    const ra = Math.min(rl, DEAD_MAX_TURN) / 2, s = Math.sin(ra) / rl, a = rx * s, b = ry * s, c = rz * s, w = Math.cos(ra);
    const T = this.tmp;
    T[0] = w * F[0] + F[3] * a + b * F[2] - c * F[1];
    T[1] = w * F[1] + F[3] * b + c * F[0] - a * F[2];
    T[2] = w * F[2] + F[3] * c + a * F[1] - b * F[0];
    T[3] = w * F[3] - a * F[0] - b * F[1] - c * F[2];
    nlerpInto(T, pose, fade);
    for (let i = 0; i < 4; i++) L[i] = T[i];
    for (let i = 4; i < 7; i++) {
      const e = F[i] + V[i - 1] * carry;
      L[i] = e + (pose[i] - e) * fade;
    }
    return true;
  }
}
