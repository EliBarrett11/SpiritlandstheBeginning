/**
 * Sky Spear's timing (Elliott's new look): the storm opens, its arm reaches out with the spear, draws back and hurls it so
 * that it lands on the very tick the rules strike; the spear stands in the ground for a heartbeat and bursts; the cloud
 * thins away. Seconds from the strike (below 0: her cast). Pure, tested. Graphics only.
 */

const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, t: number): number => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };

/** Her cast (s), when the hand lets go, how long the spear stands, when the arm is gone, when the cloud starts to thin and is gone. */
export const CAST_S = 0.6, LET_GO = -0.085, STANDS_S = 0.55, ARM_GONE = 1.35, THIN_S = 2.4, CLOUD_GONE = 6.2;

/** Where the hand is beside and above the spot struck (m), in the plane the camera sees best. */
const HAND: readonly (readonly [number, number, number])[] = [[-0.6, -6, 17.5], [-0.36, -7, 13.4], [-0.2, -10.4, 15.6], [LET_GO, -2.6, 11.2], [0.1, 0.2, 8.6], [0.5, -0.6, 8], [ARM_GONE, -1.6, 9.4]];
export const SHOULDER = [-6.2, 19.4] as const, ARM = [5.6, 5.8] as const;
/** The spear from its tip to where the hand holds it, and to its end (m). */
export const GRIP_M = 4.6, SPEAR_M = 9;
/** All of the storm (cloud, arm, spear) is worked out in these sizes and drawn this much smaller, so that it stays in the picture from where one plays. */
export const DRAWN = 0.62;

export interface StormPose { cloud: number; thick: number; arm: number; open: number; hand: readonly [number, number]; elbow: readonly [number, number] }
/** The storm t s from the strike. cloud: how far it has opened; thick: how much is left; arm: how solid it is; open: its fingers. */
export function stormAt(t: number): StormPose {
  let k = 0;
  while (k + 2 < HAND.length && t > HAND[k + 1][0]) k++;
  const a = HAND[k], b = HAND[k + 1], f = clamp((t - a[0]) / (b[0] - a[0])), e = b[0] === LET_GO ? f * f : f * f * (3 - 2 * f);
  const hand = [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e] as const;
  return { cloud: smooth(-CAST_S, -0.12, t) * 0.92 + 0.08 * clamp(t / 0.4), thick: 1 - smooth(THIN_S, CLOUD_GONE, t), arm: smooth(-0.56, -0.34, t) * (1 - smooth(0.3, ARM_GONE, t)), open: smooth(LET_GO - 0.02, LET_GO + 0.12, t), hand, elbow: elbowAt(hand) };
}
/** The elbow, bent back and out, for a hand there. */
export function elbowAt(hand: readonly [number, number]): readonly [number, number] {
  const dx = hand[0] - SHOULDER[0], dy = hand[1] - SHOULDER[1], d = Math.max(0.6, Math.hypot(dx, dy)), [u, l] = ARM;
  const D = Math.min(d, u + l - 0.02), along = Math.max(-u, Math.min(u, (u * u - l * l + D * D) / (2 * D))), off = Math.sqrt(Math.max(0, u * u - along * along));
  // (Off to the side away from the target: behind the hand.)
  return [SHOULDER[0] + (dx / d) * along + (dy / d) * off, SHOULDER[1] + (dy / d) * along - (dx / d) * off];
}

/** The spear's tip and the way it points (both in that plane), and how much of it there is; null when there is none. */
export function spearAt(t: number): { tip: readonly [number, number]; dir: readonly [number, number]; k: number; quiver: number } | null {
  if (t < -0.46 || t > STANDS_S) return null;
  const held = Math.min(t, LET_GO), h = stormAt(held).hand, l = Math.hypot(h[0], h[1]), dir = [-h[0] / l, -h[1] / l] as const;
  const from = [h[0] + dir[0] * GRIP_M, h[1] + dir[1] * GRIP_M] as const, to = [dir[0] * 1.1, dir[1] * 1.1] as const, f = t <= LET_GO ? 0 : clamp((t - LET_GO) / -LET_GO);
  return { tip: [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f], dir, k: smooth(-0.46, -0.3, t), quiver: t > 0 ? Math.exp(-t / 0.22) * Math.sin(t * 75) * 0.09 : 0 };
}

/** The strokes of the bolt: which shape shows and how bright (0..1). `count` shapes. */
export function strokeAt(t: number, count: number): { i: number; b: number } {
  const each = 0.085;
  if (t < 0 || t >= count * each + 0.16) return { i: 0, b: 0 };
  const i = Math.min(count - 1, Math.floor(t / each)), f = t - i * each;
  return { i, b: (1 - 0.13 * i) * (f < each * 0.62 ? 1 : i === count - 1 ? Math.max(0, 1 - (f - each * 0.62) / 0.19) : 0.22) };
}

/** How long the lightning sits in someone (s), and how strongly their bones show then: it beats, unevenly, and dies. */
export const ZAP_S = 1.4;
export function zapAt(t: number): number {
  if (t < 0 || t >= ZAP_S) return 0;
  const on = Math.sin(t * 47) + Math.sin(t * 29 + 1) > -0.35 ? 1 : 0.18;
  return on * (1 - smooth(0.45, ZAP_S, t));
}
