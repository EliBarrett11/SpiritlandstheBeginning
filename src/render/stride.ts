/**
 * Step 117 (Elliott: movement more natural, relaxed and alive): how each person moves. Which walk and run is theirs,
 * how the body leans into a turn, a start and a stop, and how the feet meet sloping ground. Pure maths, shared by the
 * renderer and the tests; the clips come from the people repo (tools/gaits.mjs).
 */
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER } from '../sim/units';
import type { PeopleClip } from './peopleClips';

const WAYS: Readonly<Record<number, Readonly<Record<string, readonly PeopleClip[]>>>> = {
  [ROLE_KIN]: { run: ['run', 'run-b', 'run-c'], walk: ['walk', 'walk-b', 'walk-c'], brisk: ['brisk', 'brisk-b', 'brisk-c'] },
  [ROLE_SHIELD]: { run: ['shield-run'], walk: ['shield-walk'], brisk: ['shield-walk'] },
  [ROLE_EMBER]: { run: ['ember-run'], walk: ['ember-walk'], brisk: ['ember-walk'] },
  [ROLE_SINGER]: { run: ['truth-run'], walk: ['truth-walk'], brisk: ['truth-walk'] },
  [ROLE_SHADE]: { run: ['shade-run'], walk: ['shade-walk'], brisk: ['shade-walk'] },
  [ROLE_WANDERER]: { run: ['nomad-run'], flee: ['nomad-run'], walk: ['nomad-stroll'], brisk: ['nomad-walk', 'nomad-trudge'] },
};
/** This person's own way of a gait (theirs for life); any other clip as it is. */
export function gaitOf(role: number, id: number, clip: string): string {
  const w = WAYS[role]?.[clip];
  if (!w) return clip;
  const h = Math.imul(id ^ 0x2f6b, 0x9e3779b1);
  return w[((h ^ (h >>> 15)) >>> 0) % w.length];
}

/** The runs were captured starting on the other foot than the walks: this much of a cycle later, so a walk that becomes a run keeps its step. */
const OTHER_FOOT = 0.45;
export const footShift = (clip: string): number => (clip === 'flee' || clip === 'run' || clip.startsWith('run-') || clip.endsWith('-run') ? OTHER_FOOT : 0);

// ---------------------------------------------------------------- the lean

/** The body's lean (rad): x forward, y to the left; springs, a little loose, so a stop rocks back and settles. */
export interface Lean { x: number; y: number; vx: number; vy: number }
export const newLean = (): Lean => ({ x: 0, y: 0, vx: 0, vy: 0 });
export const LEAN_MAX = 0.2;
const G = 9.81, STIFF = 85, DAMP = 12;
/**
 * One frame of the lean: turnRate (rad/s, to the left +), speed (m/s) and how it changes (m/s2). A runner leans into a
 * bend, forward as they set off and back as they pull up.
 */
export function stepLean(l: Lean, dt: number, speed: number, accel: number, turnRate: number): void {
  const lim = (x: number, m: number): number => Math.max(-m, Math.min(m, x));
  const wx = lim((accel / G) * 0.45, 0.13), wy = lim((Math.min(speed, 4) * lim(turnRate, 4) / G) * 0.4, LEAN_MAX);
  let left = Math.min(0.1, dt);
  while (left > 0) {
    const h = Math.min(left, 1 / 60);
    left -= h;
    l.vx += ((wx - l.x) * STIFF - l.vx * DAMP) * h;
    l.vy += ((wy - l.y) * STIFF - l.vy * DAMP) * h;
    l.x += l.vx * h;
    l.y += l.vy * h;
  }
}

// ---------------------------------------------------------------- the feet on a slope

/** The steepest ground the feet follow (rise over run). */
export const SLOPE_MAX = 0.7;
/** Clips with the feet on the ground under a standing or moving body (not kneeling, falling, lying or jumping). */
export const onFeet = (clip: string): boolean => !/^(nomad-(down|sit|up)|kneel|rise|pray|knocked|die|drown|jump|spirit(?!-strut|-boss|-guard|-advance|-smash|-sweep|-thrust|-kick|-fell|-hurt))/.test(clip);
/**
 * How far the hips come down on a slope (m, <= 0): to where the lower foot still reaches the ground. a, b: each foot's
 * place (x left, z ahead, m, person's frame); sx, sz: the ground's rise per metre to the left and ahead.
 */
export function hipDrop(ax: number, az: number, bx: number, bz: number, sx: number, sz: number): number {
  const low = Math.min(ax * sx + az * sz, bx * sx + bz * sz);
  return low < 0 ? low * 0.92 : 0;
}
