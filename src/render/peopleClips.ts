/**
 * Step 13a: the new people's motion (MetaHuman Kin and the first three warriors). Which approved clip plays for
 * each game action, and when its key frames fall. Pure maths (no three.js, no DOM), shared by the renderer and the
 * tests. The clips themselves (`<who>_clips.json`) come from the private people repo, copied in at build time.
 */
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER } from '../sim/units';

/** The 40 approved clips (Elliott). */
export const PEOPLE_CLIPS = [
  'idle', 'walk', 'brisk', 'run', 'chop', 'carry-idle', 'carry-brisk', 'carry-run', 'pick-up', 'put-down', 'hammer', 'lift',
  'tie', 'jump', 'kneel', 'kneel-hold', 'rise', 'pray-down', 'pray', 'pray-up', 'dance', 'punch', 'push', 'knocked-down',
  'knocked-down-2', 'flee', 'wade', 'drown', 'talk', 'listen', 'point', 'wave', 'shield-stand', 'ember-stand', 'truth-stand',
  'turn-left', 'turn-right', 'die', 'die-back', 'die-landed',
  // Step 13b: the Shade's and the Spiritcaller's own stands.
  'shade-stand', 'spirit-stand',
  // Step 11a (made in 13c, merged in by tools/people.mjs): the sword, the twin-fireball push, the chant.
  'shield-attack', 'ember-attack', 'truth-chant',
  // U10 (merged in by tools/people.mjs, woman only): the new Spiritcaller's boss stance and her run-pace strut.
  'spirit-boss', 'spirit-strut',
  // Step 27c (tools/spells in the people repo, woman only): each spell's own cast. Ember Rain: the staff whirl and slam.
  'spirit-ember', 'spirit-call', 'spirit-wind', 'spirit-ward', 'spirit-mountain', 'spirit-quake', 'spirit-level', 'spirit-rise',
  // Step 59: her Wasting Fever cast (woman only), and the sick's cough (both, tools/cough.mjs).
  'spirit-fever', 'cough',
  // Step 60: her Sea's Hunger cast (woman only).
  'spirit-hunger',
  'spirit-swarm',
  // Step 159: her Mist Veil cast (woman only).
  'spirit-veil',
  // Step 162: her Trance Song cast (woman only).
  'spirit-trance',
  // Step 170: her Night Drake cast (woman only).
  'spirit-raptor',
  // Step 164: her War Fever cast (woman only).
  'spirit-war',
  // Step 165: her Shadow Host cast (woman only).
  'spirit-host',
  // Step 166: her Spirit Step cast (woman only).
  'spirit-step',
  // Step 167: her Last Gathering cast (woman only).
  'spirit-gather',
  // Step 116 (tools/idles.mjs): standing about: the Kin's ways, and the warriors' off duty (see rest.ts).
  'rest-hip', 'rest-look', 'rest-fold', 'rest-hips', 'rest-stretch', 'rest-dust', 'shield-rest', 'shield-check', 'ember-rest', 'ember-play',
  'truth-rest', 'truth-tap', 'shade-rest', 'shade-watch',
  // Step 117 (tools/gaits.mjs): more walks and runs for the Kin, and each warrior's own (see stride.ts).
  'run-b', 'run-c', 'walk-b', 'walk-c', 'brisk-b', 'brisk-c', 'shield-run', 'shield-walk', 'ember-run', 'ember-walk', 'truth-run', 'truth-walk',
  'shade-run', 'shade-walk',
  // Step 118: work with more weight in it (tools/work.mjs), more ways to talk and listen, a laugh, catching breath, a wipe of the brow.
  'chop-b', 'hammer-b', 'lift-b', 'tie-b', 'talk-b', 'talk-c', 'listen-b', 'listen-c', 'laugh', 'rest-breath', 'work-wipe',
  // Step 119 (tools/brawl.mjs): each fighter's stance, attacks and steps on guard (see brawl.ts).
  'kin-guard', 'kin-hook', 'kin-smash', 'kin-kick', 'kin-step', 'shield-guard', 'shield-cut', 'shield-sweep', 'shield-stab', 'shield-bash', 'shield-step',
  'shade-guard', 'shade-leap', 'shade-slash', 'shade-gut', 'shade-step', 'ember-guard', 'ember-hurl', 'ember-over', 'ember-sweep', 'ember-step',
  'truth-guard', 'truth-rap', 'truth-drum', 'truth-call', 'truth-step', 'truth-over', 'truth-rap-low', 'truth-drum-low', 'truth-hurt-high', 'truth-hurt-low', 'truth-hurt-down', 'ember-slap', 'ember-palm', 'ember-scoop', 'ember-slap-low', 'ember-palm-low', 'ember-scoop-low', 'ember-hurt-high', 'ember-hurt-low', 'ember-hurt-down',
  // Step 207 (tools/brawl.mjs): the Kin's left and right, uppercut and blows at one on the ground; and what each blow does to them.
  'kin-combo', 'kin-upper', 'kin-stomp', 'kin-pound', 'kin-hurt-side', 'kin-hurt-face', 'kin-hurt-down', 'kin-hurt-gut',
  // And the Shieldbearer against them: its blows at one on the ground, what its blade does to a Kin, what a Kin's blows do to it.
  'shield-fire', 'shield-chop', 'shield-spike', 'shield-hurt-high', 'shield-hurt-side', 'shield-hurt-low', 'shield-hurt-down', 'shade-pin', 'shade-rake', 'shade-hurt-high', 'shade-hurt-low', 'shade-hurt-down', 'kin-hurt-lift', 'kin-hurt-cut', 'kin-hurt-sweep', 'kin-hurt-stab',
  // Blows brought down to a crouching Shade.
  'kin-hook-low', 'kin-combo-low', 'kin-upper-low', 'shield-sweep-low', 'shield-stab-low', 'shield-bash-low', 'shade-slash-low', 'shade-gut-low',
  // Under a Truthsinger's chant: knees giving, swaying to the drum, rising changed.
  'heed-sink', 'heed-sway', 'heed-rise', 'heed-sink-shield', 'heed-sway-shield', 'heed-rise-shield', 'heed-sink-shade', 'heed-sway-shade', 'heed-rise-shade', 'heed-sink-ember', 'heed-sway-ember', 'heed-rise-ember',
  // The Shaman's staff in a fight (woman only; callerFight.ts).
  'spirit-guard', 'spirit-advance', 'spirit-smash', 'spirit-sweep', 'spirit-thrust', 'spirit-smash-low', 'spirit-sweep-low', 'spirit-thrust-low', 'spirit-kick', 'spirit-fell', 'spirit-hurt-low', 'spirit-hurt-side',
  // The Wanderers (tools/nomad.mjs): travellers with a tall staff; and sitting down by their fire.
  'nomad-walk', 'nomad-trudge', 'nomad-stroll', 'nomad-run', 'nomad-rest', 'nomad-lean', 'nomad-look', 'nomad-down', 'nomad-sit', 'nomad-up',
  // Step 238 (tools/paddle.mjs): rowing a canoe, on the left and on the right; and the paddle at rest (rowing.ts).
  'paddle-l', 'paddle-r', 'paddle-rest-l', 'paddle-rest-r',
] as const;
export type PeopleClip = (typeof PEOPLE_CLIPS)[number];
/** Clips only the woman's file has (the Spiritcaller is always a woman). */
export const WOMAN_ONLY_CLIPS: ReadonlySet<string> = new Set(['spirit-boss', 'spirit-strut', 'spirit-ember', 'spirit-call', 'spirit-wind', 'spirit-ward', 'spirit-mountain', 'spirit-quake', 'spirit-level', 'spirit-rise', 'spirit-fever', 'spirit-hunger', 'spirit-swarm', 'spirit-veil', 'spirit-trance', 'spirit-raptor', 'spirit-war', 'spirit-host', 'spirit-step', 'spirit-gather', 'spirit-guard', 'spirit-advance', 'spirit-smash', 'spirit-sweep', 'spirit-thrust', 'spirit-smash-low', 'spirit-sweep-low', 'spirit-thrust-low', 'spirit-kick', 'spirit-fell', 'spirit-hurt-low', 'spirit-hurt-side']);

/** Step 59: the clips a sick person plays 'cough' in place of (standing idle, a warrior's stand, talking, listening). */
export function coughsFor(clip: string): boolean {
  return clip === 'idle' || clip.startsWith('talk') || clip.startsWith('listen') || clip === 'shield-stand' || clip === 'ember-stand' || clip === 'truth-stand' || clip === 'shade-stand';
}

/** Roles drawn by the new people (the Spiritcaller is drawn by caller.ts). */
export const PEOPLE_ROLES: readonly number[] = [ROLE_KIN, ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER, ROLE_SHADE, ROLE_WANDERER];
/** How long a Wanderer takes to sit down or get up (s): nomad-down, nomad-up. */
export const NOMAD_DOWN_S = 43 / 30;
/** The crowd outfits (instanced for both bodies). Step 13b: the Shade. */
export const OUTFITS = ['kin', 'shield3', 'ember', 'truth', 'shade'] as const;
/** 'shield4', 'kin4', 'ember4', 'truth4', 'shade4': the Bison Shieldbearer's, Kin's, Emberthrower's, Truthsinger's and Shade's own clothes; 'shield5', 'kin5', 'ember5', 'truth5', 'shade5': the Lion's; 'shield6', 'kin6', 'ember6', 'truth6', 'shade6': the Serpent's; 'shield7', 'kin7', 'ember7', 'truth7', 'shade7': the Owl's (tribe identities; `?proof=0` leaves them out). */
export type Outfit = (typeof OUTFITS)[number] | 'shield4' | 'kin4' | 'ember4' | 'truth4' | 'shade4' | 'shield5' | 'kin5' | 'ember5' | 'truth5' | 'shade5' | 'shield6' | 'kin6' | 'ember6' | 'truth6' | 'shade6' | 'shield7' | 'kin7' | 'ember7' | 'truth7' | 'shade7' | 'nomad';
/** Every drawn outfit: the crowd's, and the Spiritcaller's (a woman, always near, never in the crowd). */
export type DrawOutfit = Outfit | 'spirit';
export const outfitOf = (role: number): Outfit =>
  role === ROLE_SHIELD ? 'shield3' : role === ROLE_EMBER ? 'ember' : role === ROLE_SINGER ? 'truth' : role === ROLE_SHADE ? 'shade' : role === ROLE_WANDERER ? 'nomad' : 'kin';

/** A warrior's guard / ready stance (the Shade's also its prowl). */
export const STAND_OF: Record<number, PeopleClip> = { [ROLE_SHIELD]: 'shield-stand', [ROLE_EMBER]: 'ember-stand', [ROLE_SINGER]: 'truth-stand', [ROLE_SHADE]: 'shade-stand' };

/** Walking slower than this (m/s) plays `walk` (0.87 m/s); faster, `brisk` (1.39 m/s). */
export const BRISK_FROM = 1.12;

/**
 * The game's action clips (the old renderer's names, src/render/kin.ts) to the approved clips. `null`: no clip (Elliott:
 * no flinch, fights are quick): the overlay is dropped and the person goes on with what it was doing.
 * Context: the person's role, whether it carries a log, whether it is praying (kneel / rise frame prayer) and its speed.
 */
export interface ClipContext {
  role: number;
  carrying: boolean;
  praying: boolean;
  /** Ground speed, m/s. */
  speed: number;
}

export function mapClip(old: string, c: ClipContext): PeopleClip | null {
  const name = old.replace(/\+carry$/, '');
  const carry = c.carrying || old.endsWith('+carry');
  const warrior = c.role !== ROLE_KIN && STAND_OF[c.role] !== undefined;
  switch (name) {
    case 'idle-a': case 'idle-b': case 'idle-c':
      return carry ? 'carry-idle' : warrior ? STAND_OF[c.role] : 'idle';
    case 'walk': case 'walk-up':
      return carry ? 'carry-brisk' : c.speed < BRISK_FROM ? 'walk' : 'brisk';
    case 'run':
      return carry ? 'carry-run' : 'run';
    case 'panic-run':
      return 'flee';
    case 'turn-left': case 'turn-right':
      return carry ? 'carry-idle' : name;
    case 'talk-a': case 'talk-b': case 'talk-c':
      // Step 11a: a Truthsinger's held chant is its own clip (drum and rattle).
      if (c.role === ROLE_SINGER) return 'truth-chant';
      return carry ? 'carry-idle' : 'talk';
    case 'listen-a': case 'listen-b': case 'listen-c':
      return carry ? 'carry-idle' : 'listen';
    case 'chop': return 'chop';
    case 'hammer': return 'hammer';
    case 'pick-up': case 'put-down': case 'lift': case 'tie': case 'rise': case 'point': case 'wave': case 'wade': case 'drown':
      // Step 13b: a Shade's sabotage (setting a fire) kneels, then holds the kneel (stand-in).
      if (name === 'rise' && c.role === ROLE_SHADE && !c.praying) return 'kneel-hold';
      return c.praying && name === 'rise' ? 'pray-up' : name;
    case 'dig': return 'jump';
    case 'kneel': return c.praying ? 'pray-down' : 'kneel';
    case 'pray': return 'pray';
    case 'dance-a': case 'dance-b': case 'dance-c': case 'celebrate':
      return 'dance';
    // Kin fight with fists (Elliott); the warriors' attacks are stand-ins until their own clips are made.
    case 'club-ready':
      return c.role === ROLE_SHIELD ? 'shield-stand' : c.role === ROLE_SHADE ? 'shade-stand' : 'punch';
    case 'club-swing-a': case 'club-swing-b': case 'swipe':
      // Step 11a: the warriors' own attack clips (a fight's overlay names them directly too).
      if (c.role === ROLE_SHIELD) return 'shield-attack';
      if (c.role === ROLE_EMBER && name === 'club-swing-b') return 'ember-attack';
      return 'punch';
    case 'shove': case 'push':
      return 'push';
    case 'block': case 'flinch-front': case 'flinch-back': case 'hurt': case 'startle':
      return null;
    case 'knock-back': case 'knock-front': case 'get-up-front': case 'get-up-back':
      return 'knocked-down';
    // Thrown forward: stagger, then face down; thrown back: on the back.
    case 'die-a': return 'die-back';
    case 'die-b': return 'die';
    default:
      return null;
  }
}

/** Every old action name the game can ask for (the old clips, without their +carry copies). */
export const OLD_ACTIONS = [
  'idle-a', 'idle-b', 'idle-c', 'walk', 'run', 'walk-up', 'turn-left', 'turn-right', 'talk-a', 'talk-b', 'talk-c', 'listen-a', 'listen-b',
  'listen-c', 'chop', 'pick-up', 'put-down', 'hammer', 'lift', 'tie', 'dig', 'kneel', 'pray', 'rise', 'dance-a', 'dance-b', 'dance-c',
  'point', 'wave', 'celebrate', 'club-ready', 'club-swing-a', 'club-swing-b', 'block', 'flinch-front', 'flinch-back', 'panic-run',
  'knock-back', 'knock-front', 'get-up-front', 'get-up-back', 'die-a', 'die-b', 'wade', 'drown',
] as const;
/** Old actions with no approved clip on purpose (dropped). */
export const NO_CLIP = new Set(['block', 'flinch-front', 'flinch-back']);

/** Game actions with no approved clip of their own: what stands in (listed in the build log). */
export const STAND_INS: readonly [string, string][] = [
  ['evening seat by the fire', 'kneel-hold'],
  ['night watch warming hands at the fire', 'idle'],
  ['walk uphill / Shade-style sneak', 'walk'],
  ['bucking a fallen trunk', 'hammer (stone maul)'],
  ['block, flinch, hurt, startle', 'none (Elliott: fights are quick)'],
  ['get-up after a knock-down', 'none: knocked-down ends standing'],
  // Step 13b.
  ['Shade sabotage / setting a fire', 'kneel, then kneel-hold'],
  ['Shade sneak (moving)', 'walk'],
  ['Spiritcaller cast (small, big, channel, appear, strike)', 'point at the target, the stone glowing brighter'],
];

// ---------------------------------------------------------------- step 13b: the Shade's disguise, the Spiritcaller

/**
 * What a Shade looks like to the player. Disguised, enemies see an ordinary Kin of the imitated tribe (in that tribe's
 * dye); its own side (and anyone who has it selected) sees the Shade, in its own tribe's dye.
 */
export function shadeLook(u: { role: number; tribe: number; disguisedAs: number }, ownSide: boolean, selected: boolean): { role: number; tribe: number } {
  if (u.role !== ROLE_SHADE || u.disguisedAs < 0 || ownSide || selected) return { role: u.role, tribe: u.tribe };
  return { role: ROLE_KIN, tribe: u.disguisedAs };
}

/** The tribes' names as the Spiritcaller's v1 parts spell them (TRIBE_NAMES order: Bison, Lion (was Heron), Serpent, Owl). */
export const SPIRIT_TRIBES = ['bison', 'heron', 'serpent', 'owl'] as const;
/**
 * Which tribe's Spiritcaller shows an outfit part: -1 every tribe; else only that tribe. Each tribe has its own mask
 * (cMask_<tribe>) and headdress (cHd_<tribe>_*); the horns and their wraps (chorn*) and the brow band are Bison's.
 */
export function spiritGate(part: string): number {
  const m = /^c(?:Mask_|Hd_)([a-z]+)/.exec(part);
  if (m) return (SPIRIT_TRIBES as readonly string[]).indexOf(m[1]);
  if (/^chorn/.test(part) || part === 'cbrowBand') return 0;
  return -1;
}
/** Spiritcaller materials that keep their own colours (never take the tribe dye): the masks and the headdresses; and
 *  every piece of the U10 outfit (already painted in its tribe's colours: p_q* Bison, p_l* Lion, their manes). */
export const spiritKeepsColour = (mat: string): boolean =>
  /^p_(cmask_|chd_|q)/.test(mat) || /^p_[lso](breast|belt|disc|panel|flap|collar|armcuff|wristcuff|anklet|strand|f\d|scale|snake)$/.test(mat) || /^tuft(Dark|Lion)$/.test(mat);

/** U10 (Elliott 2026-12-16): the Bison and Lion Spiritcallers wear the new look (little dress, tribe tattoos, 3D mask and
 *  headdress, slim staff, boss stance, run-pace strut); step 41 adds the Serpent, step 42 the Owl: every tribe now. */
export const spiritV2 = (tribe: number): boolean => tribe >= 0 && tribe <= 3;

/** The Spiritcaller's state as caller.ts sees it, for her clip. */
export interface SpiritState {
  /** 'alive' | 'down' (thrown, knocked down) | 'dead' | 'drowned'. */
  state: 'alive' | 'down' | 'dead' | 'drowned';
  /** Ground speed, m/s. */
  speed: number;
  wading: boolean;
  /** Her action (caller.ts names): cast-small, cast-big, channel, appear, strike, prayer, cast-bolt, cast-spear; or null. */
  act: string | null;
}
/** Her clip: spirit-stand idle, the normal gaits, pray, die, drown; every cast points at its target.
 *  U10 tribes (spiritV2): the boss stance for her idle and the strut (long strides at the Kin's run pace) for every gait. */
export function spiritClip(s: SpiritState, tribe = 0): PeopleClip {
  const v2 = spiritV2(tribe);
  if (s.state === 'dead') return 'die';
  if (s.state === 'drowned') return 'drown';
  // (Drawn only when there is no room for her ragdoll: caller.ts.)
  if (s.state === 'down') return 'die-landed';
  if (s.wading && s.speed > 0.1) return 'wade';
  // 14e: she never runs; at the Kin's jog she keeps her brisk walk (caller.ts caps its playback rate).
  if (s.speed > 0.3) return v2 ? 'spirit-strut' : s.speed < BRISK_FROM ? 'walk' : 'brisk';
  if (s.act === 'prayer') return 'pray';
  // Spirit Bolt: a swift, aggressive reach with her free hand (the punch clip's left jab).
  if (s.act === 'cast-bolt') return 'punch';
  if (s.act === 'cast-spear') return 'lift';
  // Ember Rain: her own cast (step 27c): the staff whirled overhead, then slammed into the ground.
  if (s.act === 'cast-ember') return 'spirit-ember';
  // Call of Kin (step 28): arms wide, drawn to her chest, the free hand opened forward.
  if (s.act === 'cast-call') return 'spirit-call';
  // Whirlwind (step 29): staff planted, a spin, the free arm flung at the target.
  if (s.act === 'cast-wind') return 'spirit-wind';
  // Spirit Ward (step 30): the staff crosswise overhead in both hands, swept down and out at the target.
  if (s.act === 'cast-ward') return 'spirit-ward';
  // Fire Mountain (step 31): the staff driven into the ground, down on one knee, her free palm pressed to the earth.
  if (s.act === 'cast-mountain') return 'spirit-mountain';
  // Earthshake (step 32): the staff raised high in both hands and slammed down, a deep wide stance.
  if (s.act === 'cast-quake') return 'spirit-quake';
  if (s.act === 'cast-level') return 'spirit-level';
  if (s.act === 'cast-rise') return 'spirit-rise';
  if (s.act === 'cast-fever') return 'spirit-fever';
  if (s.act === 'cast-hunger') return 'spirit-hunger';
  if (s.act === 'cast-swarm') return 'spirit-swarm';
  if (s.act === 'cast-veil') return 'spirit-veil';
  if (s.act === 'cast-trance') return 'spirit-trance';
  if (s.act === 'cast-drake') return 'spirit-raptor';
  if (s.act === 'cast-war') return 'spirit-war';
  if (s.act === 'cast-host') return 'spirit-host';
  if (s.act === 'cast-step') return 'spirit-step';
  if (s.act === 'cast-gather') return 'spirit-gather';
  if (s.act) return 'point';
  return v2 ? 'spirit-boss' : 'spirit-stand';
}

// ---------------------------------------------------------------- clip data and timing

/** What the timing needs from a clip (`<who>_clips.json`). */
export interface ClipData {
  fps: number;
  frames: number;
  speed: number;
  hold?: boolean;
  q: number[][];
  prop?: { kind: string; bone?: string; hit?: number; track?: number[]; land?: number; level?: number; deep?: boolean };
}
export interface ClipsFile {
  bones: string[];
  clips: Record<string, ClipData>;
}

export const clipSeconds = (c: ClipData): number => c.frames / c.fps;

/**
 * The frame of a clip at time t (s): loops wrap, held clips (and one-shots asked to hold) stop on their last frame.
 * Returns the two frames to blend and the fraction.
 */
export function frameAt(c: ClipData, t: number, hold: boolean): [number, number, number] {
  const f = t * c.fps;
  if (hold || c.hold) {
    const x = Math.min(c.frames - 1, Math.max(0, f));
    const i = Math.floor(x);
    return [i, Math.min(i + 1, c.frames - 1), x - i];
  }
  const x = ((f % c.frames) + c.frames) % c.frames;
  const i = Math.floor(x);
  return [i, (i + 1) % c.frames, x - i];
}

/** Gait clips: played by the step phase (0..1) at ground speed over the clip's own speed, so the feet don't slide. */
export const GAITS = new Set<string>(['walk', 'brisk', 'run', 'flee', 'carry-brisk', 'carry-run', 'wade', 'dance', 'spirit-strut', 'spirit-advance',
  'run-b', 'run-c', 'walk-b', 'walk-c', 'brisk-b', 'brisk-c', 'shield-run', 'shield-walk', 'ember-run', 'ember-walk', 'truth-run', 'truth-walk', 'shade-run', 'shade-walk',
  'kin-step', 'shield-step', 'shade-step', 'ember-step', 'truth-step',
  'nomad-walk', 'nomad-trudge', 'nomad-stroll', 'nomad-run']);

/** Strokes per log: the chop plays exactly this many swings over the rules' cut, the last landing on the cut tick. */
export const CHOP_STROKES = 4;

/** The chop's time (s) at the rules' work counter (ticks into the cut, with the tick fraction): impact at work = 0 mod the stroke. */
export function chopTime(c: ClipData, work: number, cutTicks: number): number {
  const per = cutTicks / CHOP_STROKES;
  const k = (((work / per) % 1) + 1) % 1;
  return ((c.prop?.hit ?? 0) / c.fps) + k * clipSeconds(c);
}

/** Angle (rad) of a bone's local rotation in a frame (how far it bends from rest). */
function bend(q: readonly number[], f: number): number {
  return 2 * Math.acos(Math.min(1, Math.abs(q[4 * f + 3])));
}

/** The punch's strike frame: the right arm's cross, where the right elbow is straightest. */
export function punchStrikeFrame(file: ClipsFile): number {
  const c = file.clips.punch;
  const q = c.q[file.bones.indexOf('lowerarm_r')];
  let best = 0;
  for (let f = 1; f < c.frames; f++) if (bend(q, f) < bend(q, best)) best = f;
  return best;
}

/**
 * Step 25c: a fight clip's contact frame (the sword meeting the body, the shove's hands landing): the end of the
 * right arm's fastest move (shoulder and elbow together), measured from the clip itself.
 */
export function contactFrame(file: ClipsFile, clip: string): number {
  const c = file.clips[clip];
  // Step 119: the new blows know the frame they land on.
  if (c.prop?.kind === 'blow' && c.prop.hit !== undefined) return c.prop.hit;
  const ang = (q: readonly number[], i: number, j: number): number => {
    let d = 0;
    for (let k = 0; k < 4; k++) d += q[4 * i + k] * q[4 * j + k];
    return 2 * Math.acos(Math.min(1, Math.abs(d)));
  };
  // (Step 198: the hammer is in the left hand.)
  const arm = clip.startsWith('hammer') ? 'l' : 'r';
  const up = c.q[file.bones.indexOf(`upperarm_${arm}`)], lo = c.q[file.bones.indexOf(`lowerarm_${arm}`)];
  if (!up || !lo) return Math.floor(c.frames / 2);
  let best = 1, bs = -1;
  for (let f = 1; f < c.frames; f++) {
    const s = ang(up, f, f - 1) + ang(lo, f, f - 1);
    if (s > bs) {
      bs = s;
      best = f;
    }
  }
  // The contact is the end of that fastest frame step.
  return Math.min(c.frames - 1, best + 1);
}

/**
 * Step 118: the livelier clip drawn for an approved one: the same strokes and timing with more weight in them, and one of
 * three ways to talk or listen (old: the action's own name, 'talk-a'..'listen-c').
 */
export function livelier(clip: string, old: string): string {
  if (clip === 'chop' || clip === 'hammer' || clip === 'lift' || clip === 'tie') return clip + '-b';
  if ((clip === 'talk' || clip === 'listen') && (old.endsWith('-b') || old.endsWith('-c')) && old.startsWith(clip)) return old;
  return clip;
}

/** The time (s) to start the punch at so its strike lands `landTicks` rules ticks (0.1 s) after the swing starts. */
export function punchStart(file: ClipsFile, landTicks: number): number {
  return punchStrikeFrame(file) / file.clips.punch.fps - landTicks * 0.1;
}

/** Put-down: the frame the log comes to rest on the ground (its track stops moving). Pick-up: the frame it leaves it. */
export function logRestFrame(c: ClipData, putDown: boolean): number {
  const tr = c.prop?.track;
  if (!tr) return Math.floor(c.frames / 2);
  const z = (f: number): number => tr[16 * f + 13];
  if (putDown) {
    const end = z(c.frames - 1);
    for (let f = 0; f < c.frames; f++) if (Math.abs(z(f) - end) < 0.05) return f;
    return c.frames - 1;
  }
  const start = z(0);
  for (let f = 0; f < c.frames; f++) if (Math.abs(z(f) - start) > 0.05) return Math.max(0, f - 1);
  return 0;
}

/**
 * Put-down and pick-up start part-way in, so the log reaches the ground (put-down) or leaves it (pick-up) one rules
 * tick (0.1 s) after the tick the rules drop or take it: the clip's time at the moment the rules change `carrying`.
 */
export const LOG_LEAD_S = 0.1;
export function logClipStart(c: ClipData, putDown: boolean): number {
  return Math.max(0, logRestFrame(c, putDown) / c.fps - LOG_LEAD_S);
}
