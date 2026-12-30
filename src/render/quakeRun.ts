/**
 * When everything in an Earthshake happens (its new look). `c` counts seconds from the start of her cast, `t` from the
 * first shock (the rules' quake begins as the cast ends). Pure, no drawing.
 */
import { LAND, SPELL_QUAKE, SPELLS } from '../sim/spells';

export const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

export const CAST_S = SPELLS[SPELL_QUAKE].castTicks / 10;
/** Her staff's foot strikes (s into the cast: the clip's cue). */
export const SLAM = 1.4;
export const LAST = LAND.quake.ticks / 10, WAVE_S = LAND.quake.waveTicks / 10, RIFT_S = LAND.quake.riftTick / 10;
/** The broken plates lie until then, sink until then, and the last marks are gone. */
export const LIE = 46, SUNK = 58, OVER = 74;

/** What turns over below: how far it has come from her to the spot (0..1) and how high it lifts the land (0..1). */
export function back(c: number): { way: number; high: number } {
  const x = Math.min(1, Math.max(0, (c - 0.4) / (CAST_S - 0.45)));
  return { way: x * x * (1.6 - 0.6 * x), high: smooth(0.4, 0.7, c) * (1 - smooth(CAST_S, CAST_S + 0.35, c)) };
}

/** How hard it shakes: up fast, a kick with each wave, gone in the last two seconds. */
export function shaking(t: number): number {
  if (t < 0 || t > LAST) return 0;
  return smooth(0, 0.3, t) * (1 - smooth(LAST - 2.2, LAST, t)) * (0.5 + 0.5 * Math.exp(-((t % WAVE_S) / WAVE_S) * 3.5));
}

const SPEED = 9.5;
/** The shocks on their way out over a quake r m wide: how far out each is (m) and how high its crest (0..1). */
export function crests(t: number, r: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k * WAVE_S < LAST - 0.6; k++) {
    const a = t - k * WAVE_S, d = a * SPEED;
    if (a <= 0 || d > r + 3) continue;
    out.push([d, smooth(0, 1.6, d) * (1 - smooth(r * 0.75, r + 3, d)) * (k ? 1 - 0.09 * k : 1)]);
  }
  return out;
}

/** How loose a plate is, f of the way out (0..1): from the middle outward, with the first shocks. */
export const loose = (f: number, t: number): number => smooth(0.05 + 0.75 * f, 0.45 + 0.95 * f, t);
/** How much of its tilt it still has: hard against each other while it shakes, most of it settled after. */
export const settled = (t: number): number => 1 - 0.62 * smooth(LAST - 1.5, LAST + 2, t);
/** How far the plates have gone back into the land, 0..1. */
export const sinking = (t: number): number => smooth(LIE, SUNK, t);
/** The dark lines they leave, and the bare earth between them. */
export const scars = (t: number): number => smooth(0.3, 2, t) * (1 - smooth(SUNK, OVER, t));
export const bare = (t: number): number => smooth(0, 0.7, t) * (1 - smooth(LIE + 1, SUNK + 2, t));
/** How far out the ground has cracked (of the reach, 0..1.15). */
export const cracked = (t: number): number => 1.15 * smooth(-0.05, 1.5, t);
/** The heat far down in the rifts: a flare as they open, then it cools for a long time. */
export function heat(t: number): number {
  const a = t - RIFT_S;
  return a <= 0 ? 0 : smooth(0, 0.35, a) * (0.3 + 0.7 * Math.exp(-a / 5)) * (1 - smooth(18, LIE + 10, a));
}
/** A root across the gap: how taut (0..1), until it snaps (own 0..1) and its two ends whip down. */
export const SNAP = (own: number): number => RIFT_S + 0.55 + 1.3 * own;
