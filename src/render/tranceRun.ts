/**
 * Trance Song's times and movements: when her notes become moths and where they fly, how the great moth beats its wings,
 * when it comes apart and a small one goes to each head, how they sway and wake. Seconds since the rules took them
 * (below 0: her cast). Pure sums, no drawing. How long it holds them is the rules' (LAND.trance).
 */
import { LAND, SPELL_TRANCE, SPELLS } from '../sim/spells';

export const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

/** Her cast (s); the first moth leaves her hand, the last one, and how long each flies. */
export const CAST_S = SPELLS[SPELL_TRANCE].castTicks / 10;
export const SING = -0.85, SUNG = -0.05, FLIGHT = 0.6;
/** The great moth's three wingbeats (s). */
export const BEATS = [0.35, 0.8, 1.25] as const;
/** It comes apart; it is gone; the last of its moths are dust. */
export const APART = 1.6, GONE = 2.5, DUST = 5;
/** The pattern in the grass has faded. */
export const OVER = 10;
export const HOLD_S = LAND.trance.ticks / 10, SWAY_S = LAND.trance.swayTicks / 10;
/** A small moth sets off for each head from here on, and settles this long after. */
const TAKES = 1.15, SETTLES = 0.6;
/** The masks flicker in the last seconds; the moth is dust this long after it lets go. */
export const WAKES = 3, CRUMBLE_S = 1.5;

/** How far the great moth is there (0..1), and how far it has come apart. */
export const woven = (t: number): number => smooth(SING + FLIGHT - 0.1, 0.3, t);
export const apart = (t: number): number => smooth(APART, GONE, t);

/** The great moth's wings: 0 level, up is more. High before each beat, then driven down. */
export function flap(t: number): number {
  let a = 0.16 + 0.05 * Math.sin(t * 3.1);
  for (const b of BEATS) a += 0.72 * smooth(b - 0.3, b - 0.1, t) * (1 - smooth(b - 0.1, b + 0.05, t)) - 0.5 * smooth(b - 0.08, b + 0.05, t) * (1 - smooth(b + 0.05, b + 0.3, t));
  return a;
}
/** It is lifted by each beat (m) and sinks between them. */
export const lift = (t: number): number => BEATS.reduce((s, b) => s + 0.7 * smooth(b - 0.06, b + 0.12, t) * (1 - smooth(b + 0.12, b + 0.5, t)), 0);

/** A ring of light runs out from each beat: how far (0..1 of the way) and how strong. */
export function ring(t: number, beat: number): { out: number; k: number } {
  const g = Math.min(1, Math.max(0, (t - BEATS[beat]) / 1.1));
  return { out: 1 - (1 - g) ** 2.2, k: g > 0 && g < 1 ? smooth(0, 0.08, g) * (1 - g) ** 1.2 : 0 };
}

/** The pattern in the grass: how far it is drawn (each beat presses it further) and how bright it still is. */
export function pressed(t: number): { drawn: number; k: number } {
  const drawn = BEATS.reduce((s, b) => s + smooth(b - 0.02, b + 0.4, t) / BEATS.length, 0);
  return { drawn, k: drawn > 0 ? 1 - smooth(4, OVER, t) : 0 };
}

/** A small moth of the song, own number h 0..1: how far it has flown to its place on the great one. */
export const flown = (t: number, h: number): number => Math.min(1, Math.max(0, (t - SING - h * (SUNG - SING)) / FLIGHT));

/** The moth of one taken, own number h: how far it is on its way to the head (0..1), and how far its wings have closed. */
export function settles(t: number, h: number): { way: number; shut: number } {
  const from = TAKES + h * 0.4;
  return { way: smooth(from, from + SETTLES, t), shut: smooth(from + SETTLES - 0.08, from + SETTLES + 0.3, t) };
}
/** How strong the mask is with this long left: it flickers before they wake. */
export function hold(left: number, h: number): number {
  if (left >= WAKES) return 1;
  const f = Math.sin(left * 17 + h * 40) * Math.sin(left * 7.3 + h * 11);
  return 1 - (1 - left / WAKES) * (0.45 + 0.4 * f);
}
/** Everyone sways as one, to the wingbeats: leaning this far to a side (rad) this long after they were taken. */
export function sway(t: number): number {
  return 0.17 * Math.sin((t - 0.1) * Math.PI * 2 / (2 * (BEATS[1] - BEATS[0]))) * smooth(0.05, 0.4, t) * (1 - smooth(SWAY_S, SWAY_S + 0.45, t));
}
