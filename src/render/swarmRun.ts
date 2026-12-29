/**
 * The timing of Stinging Swarm's flight: when each part of it happens and how the giant hornet moves. Seconds since the
 * rules' swarm landed (before that: negative). Pure, tested. Graphics only.
 */
/** Her thrust; how long one hornet flies; the last leaves this long after the first. */
export const THROW = -0.55, FLIGHT = 0.5, POUR = 0.42;
/** The giant one is whole, rears up, strikes; and has burst apart into the swarm. */
export const WHOLE = 0.72, REAR = 1.02, STRIKE = 1.24, LOOSE = 1.75;
/** How long the giant one is (m). */
export const LONG = 5.6;

const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

/** The giant hornet's middle above the ground (m), its nose up (rad), its wing beat (rad since the start). */
export function giantAt(t: number): { high: number; nose: number; beat: number } {
  const rear = smooth(WHOLE - 0.3, REAR, t), down = Math.min(1, Math.max(0, (t - REAR) / (STRIKE - REAR))) ** 2.4;
  // (Upright, its sting is 0.6 of its length below its middle: at the strike it goes into the ground.)
  return { high: 3.7 + 1.2 * rear - (4.9 - LONG * 0.55) * down, nose: 0.15 + 1.05 * rear + 0.2 * down, beat: t * 34 };
}

/** How far the swarm is gone at its end: 0 until its last seconds, 1 when it is over. */
export const END = 1.9;
export const ending = (left: number): number => Math.min(1, Math.max(0, 1 - left / END));
