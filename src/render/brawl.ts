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
  [ROLE_KIN]: [['kin-hook', 3], ['kin-combo', 2.5], ['kin-upper', 2], ['kin-smash', 1.5], ['kin-kick', 1.5]],
  [ROLE_SHIELD]: [['shield-cut', 3], ['shield-sweep', 2.5], ['shield-stab', 2]],
  [ROLE_SHADE]: [['shade-slash', 3], ['shade-gut', 2.5], ['shade-leap', 2]],
  [ROLE_EMBER]: [['ember-hurl', 3], ['ember-over', 2], ['ember-sweep', 2]],
  [ROLE_SINGER]: [['truth-rap', 3], ['truth-drum', 2.5], ['truth-over', 2]],
};
/** Step 207: the Emberthrower's at one within arm's reach: burning hands, no fireball (the rules' weak swipe). */
export const CLOSE_BLOWS: Readonly<Record<number, readonly (readonly [PeopleClip, number])[]>> = {
  [ROLE_EMBER]: [['ember-slap', 3], ['ember-palm', 2.5], ['ember-scoop', 2]],
};
/** Step 207: at an enemy lying on the ground (who else has none strikes as ever). */
export const GROUND_BLOWS: Readonly<Record<number, readonly (readonly [PeopleClip, number])[]>> = {
  [ROLE_KIN]: [['kin-stomp', 3], ['kin-pound', 2]],
  [ROLE_SHIELD]: [['shield-chop', 3], ['shield-spike', 2.5]],
  [ROLE_SHADE]: [['shade-pin', 3], ['shade-rake', 2.5]],
};
/** Step 207: at one just getting up: low, or down on them. */
const RISING_BLOWS: Readonly<Record<number, readonly (readonly [PeopleClip, number])[]>> = {
  [ROLE_KIN]: [['kin-kick', 3], ['kin-smash', 2]], [ROLE_SHIELD]: [['shield-cut', 3], ['shield-chop', 2]],
  [ROLE_SHADE]: [['shade-leap', 3], ['shade-rake', 2]],
};
/**
 * Step 207: where each of the Kin's, the Shieldbearer's and the Shade's blows meets the other's body, so that it touches and does not fall short: how far in
 * front of the striker's feet the fist or foot is as it lands (m, the man's size), the bone it goes for, and how far in
 * front of that bone the body's surface is (m). `ground`: one on the ground.
 */
export const STRIKES: Readonly<Partial<Record<PeopleClip, { reach: number; at: 'head' | 'spine_04' | 'pelvis'; skin: number; ground?: boolean }>>> = {
  'kin-hook': { reach: 0.89, at: 'head', skin: 0.07 }, 'kin-combo': { reach: 0.94, at: 'head', skin: 0.11 }, 'kin-upper': { reach: 0.62, at: 'head', skin: 0.09 },
  'kin-hook-low': { reach: 0.89, at: 'head', skin: 0.07 }, 'kin-combo-low': { reach: 0.94, at: 'head', skin: 0.11 }, 'kin-upper-low': { reach: 0.66, at: 'head', skin: 0.09 },
  'kin-smash': { reach: 1.0, at: 'head', skin: 0.02 }, 'kin-kick': { reach: 0.94, at: 'pelvis', skin: 0.13 }, push: { reach: 0.89, at: 'spine_04', skin: 0.13 },
  'shield-sweep-low': { reach: 1.21, at: 'spine_04', skin: 0.08 }, 'shield-stab-low': { reach: 1.46, at: 'spine_04', skin: 0.1 },
  // The Shade's head is what a shield driven at it meets first.
  'shield-bash-low': { reach: 0.95, at: 'head', skin: 0.14 },
  'shield-cut': { reach: 1.12, at: 'head', skin: 0.04 }, 'shield-sweep': { reach: 1.19, at: 'spine_04', skin: 0.08 }, 'shield-stab': { reach: 1.46, at: 'spine_04', skin: 0.1 },
  'shield-bash': { reach: 0.95, at: 'spine_04', skin: 0.26 }, 'shield-chop': { reach: 1.1, at: 'spine_04', skin: 0, ground: true }, 'shield-spike': { reach: 1.08, at: 'spine_04', skin: 0, ground: true },
  'shade-slash': { reach: 1.17, at: 'spine_04', skin: 0.08 }, 'shade-gut': { reach: 1.12, at: 'spine_04', skin: 0.09 }, 'shade-leap': { reach: 1.23, at: 'head', skin: 0.03 },
  'shade-slash-low': { reach: 1.17, at: 'spine_04', skin: 0.08 }, 'shade-gut-low': { reach: 1.12, at: 'spine_04', skin: 0.09 },
  'ember-slap': { reach: 0.92, at: 'head', skin: 0.07 }, 'ember-palm': { reach: 0.88, at: 'spine_04', skin: 0.13 }, 'ember-scoop': { reach: 0.76, at: 'head', skin: 0.09 },
  'ember-slap-low': { reach: 0.92, at: 'head', skin: 0.07 }, 'ember-palm-low': { reach: 0.88, at: 'head', skin: 0.12 }, 'ember-scoop-low': { reach: 0.8, at: 'head', skin: 0.09 },
  'truth-rap': { reach: 0.99, at: 'head', skin: 0.07 }, 'truth-drum': { reach: 0.86, at: 'spine_04', skin: 0.13 }, 'truth-over': { reach: 0.86, at: 'head', skin: 0.02 },
  'truth-rap-low': { reach: 1.0, at: 'head', skin: 0.07 }, 'truth-drum-low': { reach: 0.84, at: 'head', skin: 0.12 },
  'shade-pin': { reach: 0.8, at: 'spine_04', skin: 0, ground: true }, 'shade-rake': { reach: 0.98, at: 'spine_04', skin: 0, ground: true },
  'kin-stomp': { reach: 0.9, at: 'pelvis', skin: 0, ground: true }, 'kin-pound': { reach: 0.88, at: 'spine_04', skin: 0, ground: true },
};
/** The Shaman's (she steps by her own rule, callerFight.ts): only what they go for. */
Object.assign(STRIKES, { 'spirit-smash': { reach: 1.85, at: 'head', skin: 0 }, 'spirit-sweep': { reach: 1.85, at: 'spine_04', skin: 0.1 },
  'spirit-thrust': { reach: 2.1, at: 'spine_04', skin: 0.14 }, 'spirit-kick': { reach: 1.24, at: 'spine_04', skin: 0.12 }, 'spirit-fell': { reach: 1.95, at: 'spine_04', skin: 0, ground: true } });
/** Step 207: blows at a Shade, which fights so crouched that they would pass over it. */
const LOWER: ReadonlySet<PeopleClip> = new Set<PeopleClip>(['kin-hook', 'kin-combo', 'kin-upper', 'shield-sweep', 'shield-stab', 'shield-bash', 'shade-slash', 'shade-gut', 'truth-rap', 'truth-drum', 'ember-slap', 'ember-palm', 'ember-scoop']);
export const lowBlow = (blow: PeopleClip, foe: number | undefined): PeopleClip =>
  foe === ROLE_SHADE && LOWER.has(blow) ? `${blow}-low` as PeopleClip : blow;
/** Step 207: how far in front of a Shieldbearer's body its shield keeps each of these blows (m, from the bone it goes for). */
export const SHIELD_FRONT: Readonly<Partial<Record<PeopleClip, number>>> = { 'kin-kick': 0.42, push: 0.36, 'kin-upper': 0.3, 'kin-hook': 0.18, 'kin-combo': 0.18,
  'shield-cut': 0.52, 'shield-sweep': 0.46, 'shield-stab': 0.42, 'shield-bash': 0.44,
  'shade-slash': 0.46, 'shade-gut': 0.4, 'shade-leap': 0.36,
  'ember-slap': 0.18, 'ember-palm': 0.4, 'ember-scoop': 0.3, 'truth-rap': 0.18, 'truth-drum': 0.42, 'truth-over': 0.3 };
/** Step 207: what a blow does to the Kin, the Shieldbearer or the Shade it lands on (any other blow: from the side). */
export const hurtBy = (blow: string, role = ROLE_KIN): PeopleClip =>
  blow.endsWith('-low') ? hurtBy(blow.slice(0, -4), role) :
  role === ROLE_EMBER ? (/kick|stab|sweep|gut|drum|slash|palm|thrust/.test(blow) ? 'ember-hurt-low' : /smash|leap|shield-cut|truth-over/.test(blow) ? 'ember-hurt-down' : 'ember-hurt-high') :
  role === ROLE_SINGER ? (/kick|stab|sweep|gut|drum|slash|palm|thrust/.test(blow) ? 'truth-hurt-low' : /smash|leap|shield-cut|truth-over/.test(blow) ? 'truth-hurt-down' : 'truth-hurt-high') :
  role === ROLE_SHADE ? (/kick|stab|sweep|gut|drum|palm|thrust/.test(blow) ? 'shade-hurt-low' : /smash|leap|shield-cut|truth-over/.test(blow) ? 'shade-hurt-down' : 'shade-hurt-high') :
  role === ROLE_SHIELD ? (/kick|stab|gut|drum|palm|thrust/.test(blow) ? 'shield-hurt-low' : /smash|leap|shield-cut|truth-over/.test(blow) ? 'shield-hurt-down' : /sweep|slash/.test(blow) ? 'shield-hurt-side' : 'shield-hurt-high') :
  blow === 'spirit-smash' || blow === 'spirit-fell' ? 'kin-hurt-down' : blow === 'spirit-sweep' ? 'kin-hurt-sweep' : blow === 'spirit-thrust' || blow === 'spirit-kick' ? 'kin-hurt-gut' :
  blow === 'shade-gut' ? 'kin-hurt-lift' : blow === 'shade-leap' ? 'kin-hurt-down' : blow === 'shield-cut' || blow === 'shade-slash' ? 'kin-hurt-cut' : blow === 'shield-sweep' ? 'kin-hurt-sweep' : blow === 'shield-stab' ? 'kin-hurt-stab' :
  blow === 'kin-combo' || blow === 'kin-upper' || blow === 'ember-scoop' ? 'kin-hurt-face' : blow === 'kin-smash' || blow === 'truth-over' ? 'kin-hurt-down' : blow === 'kin-kick' || blow === 'truth-drum' || blow === 'ember-palm' ? 'kin-hurt-gut' : 'kin-hurt-side';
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
 * `down`: the enemy lies on the ground, or is getting up from it.
 */
export function blowOf(role: number, id: number, swing: number, shove: boolean, last = '', down: '' | 'lying' | 'rising' = '', close = false): PeopleClip {
  if (shove) return role === ROLE_SHIELD ? 'shield-bash' : 'push';
  const set = (close && CLOSE_BLOWS[role]) || (down === 'lying' && GROUND_BLOWS[role]) || (down === 'rising' && RISING_BLOWS[role]) || (BLOWS[role] ?? BLOWS[ROLE_KIN]);
  const w = set.map(([c, n]) => (last === c || last === `${c}-low` ? 0 : n));
  let x = roll(id, swing) * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < set.length; k++) if ((x -= w[k]) < 0) return set[k][0];
  return set[0][0];
}

/** A walk while fighting: on guard. Any other clip as it is (nobody keeps their guard at a run). */
export const fightGait = (role: number, clip: string): string => ((clip === 'walk' || clip === 'brisk') && FIGHT_STEP[role] ? FIGHT_STEP[role] : clip);

/** Clips the Shade has its dagger in hand for. */
export const daggerOut = (clip: string): boolean => /^shade-(guard|step|leap|slash|gut|slash-low|gut-low|pin|rake|hurt-high|hurt-low|hurt-down)$/.test(clip);
