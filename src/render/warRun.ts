/**
 * War Fever's timing (Elliott's new look): the beats of her fist, the war mask's rise, roar and end, how the paint draws
 * itself on and cools, and the heartbeat everything pulses with, which slows at the end. Its sounds keep the same time.
 * Seconds. Pure, tested. Graphics only.
 */

/** When each beat on her chest lands (s into the cast): the clip in the people repo, tools/spells/war.mjs. */
export const WAR_BEATS = [0.38, 0.68] as const;

const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

/** The mask, seconds since it lands: whole, roaring, breaking apart, gone. */
export const MASK_UP = 0.62, MASK_BREAK = 1.62, MASK_GONE = 2.7;
/** up: how far it has risen; jaw: how far it is open; apart: how far it has broken. */
export function maskAt(t: number): { up: number; jaw: number; apart: number } {
  return { up: smooth(0, MASK_UP, t), jaw: smooth(0.42, 0.72, t) * (1 + 0.1 * Math.sin(t * 46) * smooth(0.6, 0.7, t)), apart: Math.max(0, Math.min(1, (t - MASK_BREAK) / (MASK_GONE - MASK_BREAK))) };
}

/** The paint starts as the mask roars, and is all there this much later; it cools over its last seconds. */
export const PAINT_FROM = 0.75, PAINT_S = 1.2, COOL_S = 5;
/** One number for the paint, from seconds since it took them and seconds left: 0 to 0.5 as it draws itself on, 0.5 to 1 as it cools. */
export function paintAt(age: number, left: number): number {
  if (left <= 0) return 0;
  if (left < COOL_S) return 0.5 + 0.5 * (1 - left / COOL_S);
  return 0.5 * Math.min(1, Math.max(0, (age - PAINT_FROM) / PAINT_S));
}

/** The beat: two blows and a rest, this long, until the last LAST_S seconds, where each comes later than the one before. */
export const BEAT_S = 1.2, LAST_S = 6;
export const LAST_BEATS = [0, 1.3, 2.75, 4.4] as const;
/** How strong the beat is (0..1) with this many seconds left. */
export function heartbeat(left: number): number {
  if (left <= 0) return 0;
  const hit = (s: number): number => (s < 0 ? 0 : Math.exp(-s / 0.16) + (s > 0.24 ? 0.6 * Math.exp(-(s - 0.24) / 0.2) : 0));
  if (left > LAST_S) return Math.min(1, hit((((LAST_S - left) % BEAT_S) + BEAT_S) % BEAT_S));
  const t = LAST_S - left;
  let from = 0;
  for (const b of LAST_BEATS) if (t >= b) from = b;
  return Math.min(1, hit(t - from)) * (1 - 0.6 * (t / LAST_S));
}
