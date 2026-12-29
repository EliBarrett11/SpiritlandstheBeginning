/**
 * Step 225 (Elliott: "idle units nearby the Shaman should worship in her direction, she is their leader after all!").
 * People with nothing to do turn to their own Shaman, go down on one knee and honour her: Kin raise their arms and bow
 * to the ground, warriors keep the knee and bow the head (their hands are full). Only drawn: the rules know nothing of
 * it, so it makes no mana, holds nobody back from an order, work or a fight, and changes no saved match. Pure maths (no
 * three.js), shared by the renderer (kin.ts) and the tests.
 */
import {
  ACT_IDLE, ACT_TALK, ALIVE, DRILL_PRACTICE, ORDER_NONE, ORDER_WANDER, ROLE_KIN, ROLE_WANDERER, type Unit,
} from '../sim/units';
import type { PeopleClip } from './peopleClips';

/** They kneel within this of her (m), and stay until she is farther off than that. */
export const WORSHIP_M = 12, WORSHIP_END_M = 15;
/** An enemy the player sees this near (m) and nobody kneels (as far as a warrior takes up its guard). */
export const WORSHIP_ALARM_M = 22;
/** Someone struck keeps to their feet for this long (ticks). */
const STRUCK_TICKS = 60;

/** Whom an onlooker takes this person to follow: a disguised Shade kneels to the Shaman of the tribe it poses as. */
export const followsTribe = (u: Pick<Unit, 'tribe' | 'disguisedAs'>): number => (u.disguisedAs >= 0 ? u.disguisedAs : u.tribe);

/** Nothing to do, on their feet and on dry ground (village life's standing and talking count; its evening does not). */
export function mayWorship(u: Unit, tick: number): boolean {
  if (u.state !== ALIVE || u.role === ROLE_WANDERER || u.walking || u.inside || u.vessel || u.onTower || u.carrying) return false;
  if (u.foeU || u.foeB || u.fireB || u.listen || u.callT || u.sneak || u.lookout || u.wading || u.floatT > tick || u.sickT > tick) return false;
  if (u.hitT >= 0 && tick - u.hitT < STRUCK_TICKS) return false;
  if (u.chant && u.drill !== DRILL_PRACTICE) return false;
  if (u.order === ORDER_WANDER) return u.activity === ACT_IDLE || u.activity === ACT_TALK;
  return u.order === ORDER_NONE;
}
/** Seconds until village life moves them on (they are up again by then); warriors stay where they are. */
export const leavesIn = (u: Unit): number => (u.order === ORDER_WANDER ? Math.max(0, u.wait) / 10 : Infinity);

/** The clips' lengths (s): kneel and rise; pray-down and pray-up (whose first, or last, KNEEL_S are the kneel); one bow. */
export const KNEEL_S = 43 / 30, PRAY_S = 106 / 30, BOW_S = 132 / 30;
/** Getting up with an enemy near goes this much quicker. */
const HURRY = 1.8;
/** Someone about to be moved on doesn't kneel at all for less than this (s). */
const WORTH_S = 5;

/** off, waiting their own moment, turning to her, down on a knee, kneeling, down to the ground, bowing, back to the knee, getting up. */
export type WorshipPhase = 'off' | 'wait' | 'face' | 'kneel' | 'hold' | 'sink' | 'bow' | 'lift' | 'up';
export interface Worship {
  phase: WorshipPhase;
  /** Time in the present clip, or left to wait (s). */
  t: number;
  /** Seconds left kneeling; bows left. */
  left: number;
  bows: number;
  /** Getting up from the ground (else from the knee), and quickly. */
  low: boolean;
  quick: boolean;
}
export const newWorship = (): Worship => ({ phase: 'off', t: 0, left: 0, bows: 0, low: false, quick: false });
/** On their knees or on the way down or up: the worship's own clip is drawn. */
export const kneels = (s: Worship): boolean => s.phase !== 'off' && s.phase !== 'wait' && s.phase !== 'face';
/** Turned to her. */
export const facesHer = (s: Worship): boolean => s.phase !== 'off' && s.phase !== 'wait';

/** Up at once, whatever they were at: an order, a blow. */
export function breakWorship(s: Worship): void {
  s.phase = 'off';
  s.t = 0;
}

export interface WorshipIn {
  /** She is near and all is quiet. */
  want: boolean;
  /** She stands still (nobody starts to kneel to one walking by). */
  still: boolean;
  alarm: boolean;
  /** Drawn as a Kin: bows to the ground. */
  bows: boolean;
  /** Down on a knee already (a warrior sitting at night). */
  down: boolean;
  /** How far they still have to turn to face her (rad). */
  off: number;
  /** Seconds until they are moved on. */
  leaves: number;
}

/** One frame. rnd: a random source (looks only). */
export function stepWorship(s: Worship, w: WorshipIn, dt: number, rnd: () => number): void {
  const go = (phase: WorshipPhase, t = 0): void => { s.phase = phase; s.t = t; };
  const rest = (): void => { go('hold'); s.left = w.bows ? 2 + rnd() * 5 : 1; };
  const up = (low: boolean, t = 0): void => { s.low = low; s.quick = w.alarm; go('up', t); };
  s.t += s.phase === 'up' && (s.quick ||= w.alarm) ? dt * HURRY : dt;
  switch (s.phase) {
    case 'off':
      // Each in their own time, so a crowd goes down in a ripple.
      if (w.want && w.still && w.leaves > WORTH_S) { go('wait'); s.left = 0.3 + rnd() * 2.2; }
      break;
    case 'wait':
      if (!w.want || !w.still || w.leaves < WORTH_S) go('off');
      else if (s.t >= s.left) go('face');
      break;
    case 'face':
      if (!w.want) go('off');
      else if (w.down) rest();
      else if (w.off < 0.3 || s.t > 2) go('kneel');
      break;
    case 'kneel':
      // (The rise is the kneel played backwards.)
      if (!w.want) up(false, Math.max(0, KNEEL_S - s.t));
      else if (s.t >= KNEEL_S) rest();
      break;
    case 'hold':
      if (!w.want || w.leaves < KNEEL_S + 0.5) {
        // (One who sits here anyway stays down.)
        if (w.down) go('off');
        else up(false);
      } else if (w.bows && !w.down && (s.left -= dt) <= 0 && w.leaves > 2 * PRAY_S + BOW_S) {
        s.bows = 1 + Math.floor(rnd() * 3);
        go('sink', KNEEL_S);
      }
      break;
    case 'sink':
      if (w.alarm || !w.bows) up(true, Math.max(0, PRAY_S - s.t));
      else if (s.t >= PRAY_S) go('bow', s.t - PRAY_S);
      break;
    case 'bow':
      if (w.alarm || !w.bows) up(true);
      else if (s.t >= BOW_S) {
        // A bow is finished before they get up.
        if (!w.want || w.leaves < PRAY_S + 0.5) up(true);
        else if (--s.bows > 0 && w.leaves > BOW_S + PRAY_S + 0.5) s.t -= BOW_S;
        else go('lift');
      }
      break;
    case 'lift':
      if (!w.want) { s.low = true; s.quick = w.alarm; s.phase = 'up'; }
      else if (s.t >= PRAY_S - KNEEL_S) rest();
      break;
    case 'up':
      if (s.t >= (s.low ? PRAY_S : KNEEL_S)) go('off');
      break;
  }
}

/** The clip drawn and its time, while kneels(s). */
export function worshipPose(s: Worship, loopT: number): { clip: PeopleClip; t: number; hold: boolean } {
  switch (s.phase) {
    case 'kneel': return { clip: 'kneel', t: s.t, hold: true };
    case 'sink': return { clip: 'pray-down', t: s.t, hold: true };
    case 'bow': return { clip: 'pray', t: s.t, hold: false };
    case 'lift': return { clip: 'pray-up', t: s.t, hold: true };
    case 'up': return { clip: s.low ? 'pray-up' : 'rise', t: s.t, hold: true };
    default: return { clip: 'kneel-hold', t: loopT, hold: false };
  }
}

/** How far the head is bowed (rad) on one knee: a warrior's goes down and slowly comes up to look at her; a Kin looks at her. */
export function bowedHead(s: Worship, kin: boolean): number {
  if (s.phase !== 'hold' || kin) return 0;
  const k = s.t % 9;
  return k > 0.6 && k < 6 ? 0.42 : 0;
}
export const bowsLow = (drawRole: number): boolean => drawRole === ROLE_KIN;
