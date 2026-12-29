/**
 * Sea's Hunger's times and shapes: when the thing in the deep runs, circles and bites, how its jaws of water stand, how
 * the whirlpool turns and settles, when its eye opens. Seconds since the rules' land began to sink (below 0: her cast).
 * Pure sums, no drawing. The land's own sinking is the rules' (LAND.hunger).
 */
import { LAND, SPELL_HUNGER, SPELLS } from '../sim/spells';

export const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Her cast (s), when the water leaves her staff, and when the shape reaches the spot. */
export const CAST_S = SPELLS[SPELL_HUNGER].castTicks / 10;
export const POUR = -0.98, ARRIVE = -0.5;
/** The jaws stand (s), meet over the middle, and are gone. */
export const STAND = 0.7, SHUT = 1.75, SPENT = 2.35;
/** The water is thrown up (s); all is calm. */
export const BURST = 1.8, CALM = 13.5;
/** All of it over: nothing more to draw, but what floats. */
export const OVER = 21;

const H = LAND.hunger, OUTER = H.radiusCm + H.beachCm;
/** The rules' ground `d` m out (of a bite of `r` m), 0..1 of its way down, t s after it began. */
export function sunk(d: number, r: number, t: number): number {
  const k = r / (H.radiusCm / 100), from = ((d * 100) / (OUTER * k)) * ((H.ticks - H.eachTicks) / 10);
  return smooth(from, from + H.eachTicks / 10, t);
}

/** Where the shape under the grass is: how far of the way from her (0..1), then how far round (rad) and how far out (of the rim). */
export function runner(t: number): { way: number; turn: number; out: number; k: number } {
  const way = smooth(POUR, ARRIVE, t), c = Math.max(0, t - ARRIVE);
  return { way, turn: c * 8.4, out: lerp(0.86, 0.2, smooth(0, 0.75, t)), k: smooth(POUR, POUR + 0.15, t) * (1 - smooth(0.35, 0.8, t)) };
}

/** The cracks and the water that wells up in them; the torn earth; how wet the land round it is. */
export const cracks = (t: number): number => smooth(-0.62, 0.05, t) * (1 - smooth(1.0, 2.3, t));
export const torn = (t: number): number => smooth(-0.1, 0.35, t) * (1 - smooth(5.5, 11, t));
export const wetAt = (t: number): number => Math.max(0.55 * smooth(-0.6, 0, t), smooth(1.9, 2.8, t)) * (1 - smooth(13, OVER, t));

/** How fast it turns and how deep it is drawn, 0..1. */
export const whirl = (t: number): number => smooth(1.9, 3.3, t) * (1 - smooth(7.2, 12.4, t));
/** Foam on the water, 0..1: all white where the waves met, then torn into streaks, then gone. */
export const foam = (t: number): number => smooth(0.5, 1.9, t) * (1 - 0.58 * smooth(2.5, 4.6, t)) * (1 - smooth(9, 15.5, t));
/** The eye: how far it is open. It opens slowly, blinks once and shuts. */
export function eye(t: number): number {
  return smooth(4.9, 5.7, t) * (1 - smooth(8, 8.5, t)) * (1 - 0.95 * Math.exp(-(((t - 7) / 0.09) ** 2)));
}

/** The whirlpool's surface `d` m from its middle (m over the sea). The same sum as in hungerGround.ts. */
export function dip(d: number, r: number, k: number): number {
  const q = d / (r * 0.2);
  return k * (-3.3 / (1 + q * q) + 0.3 * smooth(r * 0.35, r * 0.75, d) * (1 - smooth(r * 0.8, r * 1.1, d)));
}

export interface Jaw { /** Where it stands (of the rim), how long it is (m), how far it is bent over (rad), how thick with foam. */ foot: number; long: number; bend: number; white: number; there: number }
/** The jaws at t; u: 0..1 round. Each tooth is its own length, and they do not all rise at once. */
export function jaw(t: number, u: number): Jaw {
  const late = 0.09 * Math.sin(u * 6.283 * 3 + 1.3) + 0.05 * Math.sin(u * 6.283 * 7), q = t - late;
  const up = smooth(-0.12, STAND, q), over = smooth(STAND * 0.45, SHUT, q);
  return {
    foot: lerp(1.05, 0.62, over), long: (1.2 + 9.6 * up) * (0.5 + 0.5 * tooth(u)), bend: lerp(0.35, 2.75, over ** 1.2),
    white: 0.25 + 0.75 * over, there: smooth(-0.12, 0.12, q) * (1 - smooth(SHUT + 0.12, SPENT, q)),
  };
}
export const FANGS = 11;
/** Fangs along the crest, 0..1. */
export function tooth(u: number): number {
  const n = FANGS, x = u * n, i = Math.floor(x), f = x - i;
  return (1 - Math.abs(f * 2 - 1)) ** 0.8 * (0.62 + 0.38 * Math.abs(Math.sin(i * 2.7 + 0.8)));
}
/** A jaw's outline at v (0 its foot, 1 its tip): m in toward the middle, m up. `n` steps, from the foot. */
export function outline(j: Jaw, n: number): [number, number][] {
  const out: [number, number][] = [[0, 0]];
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    const a = j.bend * ((i + 0.5) / n) ** 1.35, s = j.long / n;
    x += Math.sin(a) * s; y += Math.cos(a) * s;
    out.push([x, y]);
  }
  return out;
}

/** The column where they meet: how high its top is (m), and how wide its foot (m). */
export function column(t: number): { high: number; wide: number; k: number } {
  const q = t - BURST;
  return { high: Math.max(0, 27 * q - 13 * q * q), wide: 1.5 + 1.1 * q, k: smooth(0, 0.12, q) * (1 - smooth(1.5, 2.15, q)) };
}
/** Water pouring over the torn rim, 0..1. */
export const pour = (t: number): number => smooth(2.9, 3.9, t) * (1 - smooth(6.5, 10.5, t));
/** The rain of what was thrown up. */
export const rain = (t: number): number => smooth(2.7, 3.4, t) * (1 - smooth(4.8, 6.4, t));
