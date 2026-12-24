/**
 * Step 119 (Elliott: fights clearer, more exaggerated, more aggressive, more natural): which blow each fighter strikes,
 * their own stance between blows and their steps on guard. Pure maths (no three.js), shared by the renderer and the
 * tests; the clips come from the people repo (tools/brawl.mjs, tools/gaits.mjs). Looks only: the rules decide when a
 * swing starts and when it does its damage; every clip carries the frame its blow lands on (`prop.hit`).
 */
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER } from '../sim/units';
import type { PeopleClip } from './peopleClips';

/** Each role's attacks: the clip and how often it comes up. */
export const BLOWS: Readonly<Record<number, readonly (readonly [PeopleClip, number])[]>> = {
  [ROLE_KIN]: [['kin-hook', 3], ['kin-smash', 2], ['kin-kick', 1.5]],
  [ROLE_SHIELD]: [['shield-cut', 3], ['shield-sweep', 2.5], ['shield-stab', 2]],
  [ROLE_SHADE]: [['shade-slash', 3], ['shade-gut', 2.5], ['shade-leap', 2]],
  [ROLE_EMBER]: [['ember-hurl', 3], ['ember-over', 2], ['ember-sweep', 2]],
  [ROLE_SINGER]: [['truth-rap', 3], ['truth-drum', 2]],
};
/** The stance between blows. */
export const FIGHT_STAND: Readonly<Record<number, PeopleClip>> = {
  [ROLE_KIN]: 'kin-guard', [ROLE_SHIELD]: 'shield-guard', [ROLE_SHADE]: 'shade-guard', [ROLE_EMBER]: 'ember-guard', [ROLE_SINGER]: 'truth-guard',
};
/** Steps taken on guard, in place of a walk. */
const FIGHT_STEP: Readonly<Record<number, PeopleClip>> = {
  [ROLE_KIN]: 'kin-step', [ROLE_SHIELD]: 'shield-step', [ROLE_SHADE]: 'shade-step', [ROLE_EMBER]: 'ember-step', [ROLE_SINGER]: 'truth-step',
};
/** How long a blow is drawn (s): on to its follow-through and back on guard before the rules' next swing (1.2 s or more). */
export const BLOW_S = 1.15, CAST_S = 1.4;

/** 0..1 from a fighter and one of their swings. */
function roll(id: number, swing: number): number {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(swing + 7, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * The blow this fighter strikes with the swing that began at tick `swing`: a free choice, but not the same one twice
 * running (`last`). `shove`: the rules' shove (a Shieldbearer drives the shield; anyone else pushes with both hands).
 */
export function blowOf(role: number, id: number, swing: number, shove: boolean, last = ''): PeopleClip {
  if (shove) return role === ROLE_SHIELD ? 'shield-bash' : 'push';
  const set = BLOWS[role] ?? BLOWS[ROLE_KIN];
  const w = set.map(([c, n]) => (c === last ? 0 : n));
  let x = roll(id, swing) * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < set.length; k++) if ((x -= w[k]) < 0) return set[k][0];
  return set[0][0];
}

/** A walk while fighting: on guard. Any other clip as it is (nobody keeps their guard at a run). */
export const fightGait = (role: number, clip: string): string => ((clip === 'walk' || clip === 'brisk') && FIGHT_STEP[role] ? FIGHT_STEP[role] : clip);

/** Clips the Shade has its dagger in hand for. */
export const daggerOut = (clip: string): boolean => /^shade-(guard|step|leap|slash|gut)$/.test(clip);
