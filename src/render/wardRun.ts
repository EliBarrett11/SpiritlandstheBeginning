/**
 * Spirit Ward's timing (seconds since the rules ward them; the cast is the 0.9 s before): pure, tested. The ring is
 * drawn as she casts, the guardian rises out of it, breathes, bows and comes apart into threads, and those are woven
 * round each one, from the feet up. (They are warded from 0: a blow before the weave is done meets a shield all the same.)
 */
export const CAST_S = 0.9, RING_FROM = -0.78, WEAVE_FROM = 1.5, WEAVE_TO = 2.5, SPIRIT_GONE = 2.75, RING_GONE = 4.2, FRAY_S = 4, UNRAVEL_S = 2;
/** A hit: how long the shield stands before the blow, and the guardian that holds one who would have been thrown. */
export const GUARD_S = 0.55, HOLD_S = 0.85;

export const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

/** The ring: how far it is drawn round (0..1) and how bright. */
export function ringAt(t: number): { drawn: number; glow: number } {
  return { drawn: smooth(RING_FROM, 0.05, t), glow: smooth(RING_FROM, RING_FROM + 0.15, t) * (1 - smooth(2.8, RING_GONE, t)) * (1 + 0.8 * Math.exp(-(((t - 0.05) / 0.18) ** 2))) };
}
/** The guardian: how far risen, how deep its breath, how low it bows, how far it has come apart (all 0..1). */
export function spiritAt(t: number): { rise: number; breath: number; bow: number; melt: number } | null {
  if (t < -0.42 || t > SPIRIT_GONE) return null;
  return { rise: smooth(-0.42, 0.55, t), breath: smooth(0.35, 0.65, t) * (1 - smooth(0.9, 1.25, t)), bow: smooth(0.95, 1.7, t), melt: smooth(1.5, SPIRIT_GONE, t) };
}
/** A mantle: how far woven (0..1), how bright, how frayed (0..1). t since warded, left till it ends (s). */
export function mantleAt(t: number, left: number, own: number): { weave: number; glow: number; fray: number } {
  const from = WEAVE_FROM + (own % 1) * 0.25, weave = smooth(from, from + WEAVE_TO - WEAVE_FROM - 0.25 + 0.2, t), settle = Math.exp(-Math.max(0, t - WEAVE_TO) / 0.5), end = 1 - Math.min(1, Math.max(0, left / FRAY_S));
  const flick = end > 0 ? 1 - end * 0.55 * (0.5 + 0.5 * Math.sin(t * (9 + 14 * end) + own * 40)) : 1;
  return { weave, glow: weave * (1 + 1.5 * settle) * flick, fray: 0.3 * end * end };
}
/** The held one's guardian, s after the throw: how much of it there is. */
export const holdAt = (s: number): number => smooth(0, 0.1, s) * (1 - smooth(0.4, HOLD_S, s));
/** The shield that meets a blow, s after it: how far it has swung there, and its flare. */
export const guardAt = (s: number): { there: number; flare: number } => ({ there: smooth(-0.02, 0.05, s) * (1 - smooth(GUARD_S * 0.55, GUARD_S + 0.35, s)), flare: s < 0 ? 0 : Math.exp(-s / 0.16) });
