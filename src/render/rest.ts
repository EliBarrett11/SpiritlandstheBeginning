/**
 * Step 116 (Elliott: standing about more natural, relaxed and alive): how people stand when nothing is asked of them.
 * Everyone goes from one way of standing to another (their own favourites more often); a warrior off duty lets the
 * weapons hang and takes up its guard when an enemy is near. Also where people look. Pure maths (no three.js), shared
 * by the renderer and the tests; the clips come from the people repo (tools/idles.mjs).
 */
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER } from '../sim/units';
import type { PeopleClip } from './peopleClips';

/** Step 145: stands as a role of its own: a Kin of a hungry tribe. */
export const HUNGRY_KIN = 90;
/** Each role's ways of standing: the clip and how often it comes up. The first is what they come to a halt in. */
export const RESTS: Readonly<Record<number, readonly (readonly [PeopleClip, number])[]>> = {
  [ROLE_KIN]: [['rest-hip', 4], ['idle', 2], ['rest-look', 1.2], ['rest-fold', 2], ['rest-hips', 2], ['rest-stretch', 0.7], ['rest-dust', 0.8]],
  [ROLE_SHIELD]: [['shield-rest', 3], ['shield-check', 1]],
  [ROLE_EMBER]: [['ember-rest', 3], ['ember-play', 1.4]],
  [ROLE_SINGER]: [['truth-rest', 2], ['truth-tap', 1.4]],
  [ROLE_SHADE]: [['shade-rest', 3], ['shade-watch', 1.4], ['rest-fold', 0.8]],
  // The Wanderers: at rest with the staff, leaning on it, looking out over the land.
  [ROLE_WANDERER]: [['nomad-rest', 3], ['nomad-lean', 2.4], ['nomad-look', 1.2]],
  // Step 145: a hungry Kin: arms held over the belly, bent and tired.
  [HUNGRY_KIN]: [['rest-fold', 3], ['rest-breath', 2.4], ['idle', 0.8]],
};
/** Moves, not postures: played once, never twice running. */
const ONCE: ReadonlySet<string> = new Set(['rest-stretch', 'rest-dust', 'rest-look', 'shield-check', 'ember-play', 'shade-watch', 'nomad-look']);
/** The change from one way of standing to the next (s), and into a guard (quicker). */
export const REST_FADE = 0.9, GUARD_FADE = 0.45;
/** An enemy this near (m) puts an idle warrior on its guard, for this long (s) after it is gone. */
export const GUARD_M = 22, GUARD_HOLD_S = 4;

export interface RestState {
  clip: string;
  t: number;
  /** Seconds left in this one. */
  left: number;
  /** The one before, still fading out. */
  prev: string;
  prevT: number;
  /** 0..1 how far the change has come, and its length (s). */
  fade: number;
  dur: number;
  /** The guard it stands on ('' off duty). */
  guard: string;
  role: number;
}
export const newRest = (): RestState => ({ clip: '', t: 0, left: 0, prev: '', prevT: 0, fade: 1, dur: REST_FADE, guard: '', role: -1 });

/** This person's own liking for a way of standing (0.35..2.2), steady for life. */
export function liking(id: number, k: number): number {
  let h = Math.imul(id ^ 0x5bd1e995, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return 0.35 + 1.85 * (((h ^ (h >>> 13)) >>> 0) / 4294967296);
}

/** The next way of standing for this person (rnd 0..1). */
export function nextRest(role: number, id: number, now: string, rnd: number): string {
  const set = RESTS[role] ?? RESTS[ROLE_KIN];
  const w = set.map(([c, n], k) => (c === now ? 0 : n * liking(id, k)));
  let x = rnd * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < set.length; k++) if ((x -= w[k]) < 0) return set[k][0];
  return set[0][0];
}

/** A change to another clip, fading from the present one. */
function change(s: RestState, clip: string, t: number, left: number, dur: number): void {
  if (clip !== s.clip) {
    s.prev = s.clip;
    s.prevT = s.t;
    s.fade = 0;
    s.dur = dur;
    s.clip = clip;
    s.t = t;
  }
  s.left = left;
}

/**
 * One frame of standing about. `fresh`: they were doing something else until now (start in the calm one, no fade).
 * `first`: what they start with then (out of breath after a long run). `guard`: the clip of the guard they take up ('' off duty). `len(clip)`: its length (s). rnd: a random source (looks only).
 */
export function stepRest(s: RestState, id: number, role: number, guard: string, fresh: boolean, dt: number, len: (clip: string) => number, rnd: () => number, first?: string): void {
  const set = RESTS[role] ?? RESTS[ROLE_KIN];
  if (fresh || s.role !== role || !s.clip) {
    s.role = role;
    s.guard = guard;
    s.clip = guard || set[0][0];
    s.t = rnd() * len(s.clip);
    s.left = guard ? 1e9 : 3 + rnd() * 7;
    if (first && !guard) {
      s.clip = first;
      s.t = 0;
      s.left = len(first) - REST_FADE;
    }
    s.prev = '';
    s.fade = 1;
    return;
  }
  s.t += dt;
  s.prevT += dt;
  s.fade = Math.min(1, s.fade + dt / s.dur);
  if (s.fade >= 1) s.prev = '';
  s.left -= dt;
  if (guard !== s.guard && s.fade >= 1) {
    s.guard = guard;
    if (guard) change(s, guard, rnd() * len(guard), 1e9, GUARD_FADE);
    else change(s, set[0][0], 0, len(set[0][0]), REST_FADE);
  } else if (!s.guard && s.left <= 0 && s.fade >= 1) {
    const c = nextRest(role, id, s.clip, rnd());
    // Moves play once from their start to their (calm) end; a posture may be held for a second turn.
    change(s, c, 0, len(c) * (ONCE.has(c) || rnd() < 0.6 ? 1 : 2) - REST_FADE, REST_FADE);
  }
}

/** The way the fade goes: slow, quick, slow. */
export const restBlend = (s: RestState): number => s.fade * s.fade * (3 - 2 * s.fade);

// ---------------------------------------------------------------- where people look

/** The head's largest turn to the side, up and down (rad). */
export const LOOK_YAW = 1.05, LOOK_UP = 0.35, LOOK_DOWN = 0.45;
/** A run this long (s) can leave a Kin out of breath. */
export const BREATHLESS_S = 9;
/** Past this (rad, to the side or behind) nobody cranes their neck: they don't look. */
export const LOOK_GIVE_UP = 1.75;

/**
 * The head's turn on top of what the clip does: from the point looked at in the person's own frame (x left, y up from
 * the eyes, z ahead) and the clip's own head turn. Null: too far behind them.
 */
export function lookTurn(x: number, y: number, z: number, clipYaw: number, clipPitch: number): [number, number] | null {
  const yaw = Math.atan2(x, z);
  if (Math.abs(yaw) > LOOK_GIVE_UP) return null;
  const pitch = -Math.atan2(y, Math.hypot(x, z));
  return [Math.max(-LOOK_YAW, Math.min(LOOK_YAW, yaw)) - clipYaw, Math.max(-LOOK_UP, Math.min(LOOK_DOWN, pitch)) - clipPitch];
}

/** Clips under which the head is free to look about (work, worship, falls and blows keep their own). */
export const looksAbout = (clip: string): boolean =>
  clip === 'idle' || clip.startsWith('rest-') || clip.endsWith('-rest') || clip.endsWith('-stand') || clip.endsWith('-guard') || clip.endsWith('-step') || clip === 'shield-check' || clip === 'shade-watch' || clip === 'nomad-lean' || clip === 'nomad-stroll' || clip === 'nomad-trudge' || clip === 'truth-tap' ||
  clip.startsWith('talk') || clip.startsWith('listen') || /^(walk|brisk|run|carry)/.test(clip) || clip.endsWith('-walk') || clip.endsWith('-run') || clip === 'kneel-hold';
