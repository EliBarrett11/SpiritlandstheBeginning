/**
 * When everything in a Last Gathering happens (its new look, step 262). `c` counts seconds from the start of her cast, `t`
 * from when everyone is torn away (they are light for FLY seconds), `d` from when it is decided. Pure.
 */
import { SPELL_GATHER, SPELLS } from '../sim/spells';
import { GATHER_FLY } from './stepFx';

export const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

export const CALL_S = SPELLS[SPELL_GATHER].castTicks / 10, FLY = GATHER_FLY;
/** How high over the ground the eye in the sky opens (m), and how wide its wheel of cloud is there. */
export const HIGH = 33, WIDE = 31;
/** A stone breaks out of the ground in RISE seconds; the first starts at FIRST, the last LAST seconds after it. */
export const RISE = 0.55, FIRST = 0.35, LAST = 1.5;
/** The end: the light has run in to the middle at BURST and goes up; the stones are gone at SINK. */
export const BURST = 0.7, SINK = 4.6;

/** Her sigil draws itself round her feet; the eye opens over her; the light in her rope has reached it. */
export const sigil = (c: number): number => smooth(0.2, 2.4, c);
export const eyeCall = (c: number): number => smooth(1.2, CALL_S - 0.4, c);
export const rope = (c: number): number => smooth(0.4, 2.6, c);
export const reach = (c: number): number => smooth(1.6, 3.9, c) ** 1.6;
/** The eye over the ring, and how bright the light is that falls out of it (it dies down for the fight). */
export const eyeOver = (t: number): number => smooth(0, 1, t);
export const beam = (t: number): number => smooth(0.2, 0.9, t) * (0.16 + 0.84 * (1 - smooth(FLY + 0.2, FLY + 1.8, t)));
/** When stone k of n starts (both ways round from the far side), and how far out of the ground it is: it overshoots a little. */
export const starts = (k: number, n: number): number => FIRST + (Math.min(k, n - k) / (n / 2)) * LAST;
export const risen = (t: number, t0: number): number => { const x = Math.min(1, Math.max(0, (t - t0) / RISE)); return x >= 1 ? 1 + 0.03 * Math.exp(-(t - t0 - RISE) * 9) : 1.03 * (1 - (1 - x) ** 2.6); };
/** The fire climbs in the stones' channels; the floor's signs draw in from the stones to the middle; the curtain rises. */
export const fill = (t: number): number => smooth(FIRST + 0.8, FIRST + LAST + 1.4, t);
export const floor = (t: number): number => smooth(0.7, 3, t);
export const curtain = (t: number): number => smooth(1.5, 3, t);
/** The end: how far the light has run in, the pillar that goes up, how much of the ring is left, how far a stone has sunk. */
export const inrush = (d: number): number => smooth(0, BURST, d);
export const pillar = (d: number): number => (d < BURST ? 0 : Math.min(1, (d - BURST) / 0.07) * Math.exp(-(d - BURST) * 1.15));
export const left = (d: number): number => (d < 0 ? 1 : 1 - smooth(0.05, BURST, d));
export const torn = (d: number): number => (d < BURST ? 0 : smooth(BURST, BURST + 2.6, d));
export const sunk = (d: number, k: number): number => smooth(1.6 + 0.9 * k, SINK - 0.9 + 0.9 * k, d);
