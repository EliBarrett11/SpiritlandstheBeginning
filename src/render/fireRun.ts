/**
 * When everything in a Fire Mountain happens (its new look, step 256). `c` counts seconds from the start of her cast, `t`
 * from when the land begins to rise (the rules' rising takes RISE_S), `e` from the blast; `last`: how long it pours. Pure.
 */
import { LAND, SPELL_MOUNTAIN, SPELLS } from '../sim/spells';

export const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

export const CAST_S = SPELLS[SPELL_MOUNTAIN].castTicks / 10, RISE_S = LAND.mountain.ticks / 10, HEAVE_S = LAND.mountain.heaveTick / 10;
/** Her palm meets the earth (s into the cast: the clip's). */
export const PALM = 1.15;
/** The last marks of it are gone this long after the lava has stopped (s). */
export const AFTER = 55;

/** How far the crack has run from her palm to the spot, 0..1: slow at first, then it races. */
export const run = (c: number): number => { const x = Math.min(1, Math.max(0, (c - PALM) / (CAST_S - 0.2 - PALM))); return x * x * (1.7 - 0.7 * x); };
/** How hard the ground jumps at the spot before it breaks. */
export const jumps = (c: number): number => smooth(PALM, CAST_S, c);
/** How far out the land has split (0..1.1), and how loose a slab is that lies f of the way out. */
export const split = (t: number): number => 1.1 * smooth(-0.1, 1.5, t);
/** How far out the turf is broken (0..; everything once it is past 1.6 s): the bare rock shows up to there. */
export const bare = (t: number): number => (t >= 1.6 ? 9 : Math.max(0, (t - 0.08) / 0.85));
export const loose = (f: number, t: number): number => smooth(0.1 + 0.9 * f, 0.7 + 1.1 * f, t);
/** The moment of silence before the blast: 1 as everything holds its breath. */
export const hush = (t: number): number => smooth(RISE_S - 0.62, RISE_S - 0.4, t) * (t < RISE_S ? 1 : 0);
/** The slabs slide down the flanks and are ground into the rock. */
export const slide = (t: number): number => { const x = Math.max(0, t - 0.7); return 1 - Math.exp(-x * x * 0.13); };
export const buried = (f: number, t: number): number => smooth(RISE_S + 1.5 + 3 * f, RISE_S + 6 + 4 * f, t);

/** How strongly it pours, 0..1. */
export const pour = (e: number, last: number): number => (e < 0 ? 0 : smooth(0, 0.5, e) * (1 - smooth(last - 3, last + 3, e)));
/** The head of the column (m over the crater): it shoots up, then slows; and how far its roof has spread (0..1). */
export const TOP = 30;
export const head = (e: number): number => (e <= 0 ? 0 : (TOP + 6) * (1 - Math.exp(-e * 0.95)));
export const roof = (e: number): number => (e <= 1.6 ? 0 : 1 - Math.exp(-(e - 1.6) * 0.3));
/** After it: the column's foot lifts off the crater (m), and the roof thins (0 whole .. 1 gone). */
export const foot = (e: number, last: number): number => 26 * smooth(last - 1, last + 12, e);
export const thin = (e: number, last: number): number => smooth(last + 1, last + 22, e);
/** Heat in the cracks of its flanks: it cools long after the lava. */
export const heat = (t: number, last: number): number => {
  const e = t - RISE_S;
  return e < 0 ? 0.35 + 0.65 * smooth(0, 1.4, t) - 0.55 * hush(t) : Math.max(0, 1 - 0.55 * smooth(0, last, e) - 0.45 * smooth(last, last + 45, e));
};
/** Ash that comes down like snow. */
export const ash = (e: number, last: number): number => smooth(3, 9, e) * (1 - smooth(last + 14, last + 30, e));
