/**
 * Shadow Host's times and movements: her own shadow reaching out, the black moon over the sun, the shadows running into
 * the pool, the warriors climbing out of it, the dark running off them, and their end. Seconds since they rose by the
 * rules (below 0: her cast). Pure sums, no drawing. How long they last is the rules' (LAND.host).
 */
import { LAND, SPELL_HOST, SPELLS } from '../sim/spells';

export const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

export const CAST_S = SPELLS[SPELL_HOST].castTicks / 10, HOLD_S = LAND.host.ticks / 10;
/** All of it on the ground and in the sky is over. */
export const OVER = 5;

/** Her shadow: how long it has grown (0..1), how far its arms are up, and how far it has poured away into the pool. */
export const herShadow = (t: number): { out: number; arms: number; gone: number } => ({ out: smooth(-2.75, -1.45, t), arms: smooth(-2.2, -1.35, t), gone: smooth(-1.25, -0.35, t) });
/** The black moon: where it is on its way (-1 to one side, 0 over the sun, 1 past it), and how much of its fire shows. */
export const moon = (t: number): { way: number; there: number } => ({ way: smooth(-2.7, -1.1, t) - 1 + smooth(2.4, 4.1, t), there: smooth(-2.6, -1.3, t) * (1 - smooth(2.6, 4.1, t)) });
/** How deep the dark lies over the place (0..1). */
export const dusk = (t: number): number => smooth(-2.4, -1.1, t) * (1 - smooth(2.2, 4, t));
/** The stolen shadows: how far they have run (0..1). */
export const stolen = (t: number): number => Math.min(1, Math.max(0, (t + 2.15) / 1.75));
/** The pool: how wide (0..1). It closes when the last is out. */
export const pool = (t: number): number => smooth(-1.75, -0.35, t) * (1 - smooth(2.4, 4.2, t));

/** When each begins to climb (h: its own number 0..1). */
export const starts = (h: number): number => 0.02 + h * 0.5;
/** Its hands: how far up out of the glass, how far they have come down on it, and how far they have gone again. */
export const hands = (t: number, h: number): { up: number; grip: number; gone: number } => { const s = t - starts(h); return { up: smooth(0, 0.28, s), grip: smooth(0.24, 0.42, s), gone: smooth(0.95, 1.3, s) }; };
/** How deep it still stands under the ground (m, 0 or less). It heaves, sinks back a hand's breadth, and comes. */
export const DEEP = 1.95;
export function climbs(t: number, h: number): number {
  const s = t - starts(h), k = 0.42 * smooth(0.4, 0.75, s) + 0.58 * smooth(0.78, 1.35, s);
  return -DEEP * (1 - k);
}
/** It stands. */
export const CLIMB_S = 1.35 + starts(1);
/** Its eyes light (0..1), one after another. */
export const eyes = (t: number, h: number): number => smooth(1.3, 1.5, t - starts(h));
/** The dark on those that must look like people (a rival's, as the player sees them): it runs off them from the top down. */
export const darkLeft = (t: number, h: number): number => 1 - smooth(1.4, 2.5, t - starts(h));

/** Everyone's own number (0..1), from their id. */
export const ownOf = (id: number): number => { const x = Math.sin(id * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };

/** Its time is up: how deep its own side sees it sink in its last second (m, 0 or less). */
export const SINKS = 1;
export const sinks = (left: number): number => (left >= SINKS ? 0 : -DEEP * smooth(0, 1, 1 - Math.max(0, left) / SINKS));

/** One of them now, for the people's drawing: how deep it stands (m, 0 or less), and the number its colours are read from
 *  (people.ts: 2.005 to 2.505 the dark still on it, from its feet up; over that its own side's shadow, its eyes lighting). */
export function shadeNow(id: number, own: boolean, t: number, left: number): { y: number; veil: number } {
  const h = ownOf(id), y = climbs(t, h);
  if (own) return { y: Math.min(y, sinks(left)), veil: 2.515 + 0.48 * eyes(t, h) * smooth(0, 0.6, left) };
  const d = darkLeft(t, h);
  return { y, veil: d > 0.01 ? 2.006 + 0.499 * d : 0 };
}

/** A blow: how long its rags fly and drain away (s). */
export const RAGS_S = 1.7;
/** One rag's point (f 0 its foot .. 1 its head), t seconds after: how far out (0..1 of its way), how high (0..1 of where it was), how strong. */
export function rag(t: number, f: number, drains: boolean): { out: number; high: number; k: number } {
  const u = t * (drains ? 1.5 : 1), fall = smooth(0.2 + 0.2 * f, 0.8 + 0.4 * f, u);
  return { out: (drains ? 0.25 : 1) * (1 - Math.exp(-3.6 * u)) * (0.35 + 0.65 * f) * (1 - 0.75 * smooth(1.1, 1.65, u)), high: 1 - fall, k: 1 - smooth(1.25, 1.65, u) };
}
