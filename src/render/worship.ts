/**
 * Step 225 (Elliott: "idle units nearby the Shaman should worship in her direction, she is their leader after all!").
 * People with nothing to do turn to their own Shaman, kneel and pray to her, Kin and warriors alike: arms raised, then
 * down to the ground, again and again (step 260, Elliott: "it should be the pray animation with both arms down and up",
 * not one knee). Only drawn: the rules know nothing of it, so it makes no mana, holds nobody back from an order, work or a fight, and changes no saved match. Pure maths (no
 * three.js), shared by the renderer (kin.ts) and the tests.
 */
import {
  ACT_IDLE, ACT_TALK, ALIVE, DRILL_PRACTICE, ORDER_NONE, ORDER_WANDER, ROLE_WANDERER, type Unit,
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

/** The clips' lengths (s): going down and getting up (whose first, or last, KNEEL_S are one knee); arms up, down and up again. */
export const KNEEL_S = 43 / 30, PRAY_S = 106 / 30, BOW_S = 132 / 30;
/** Getting up with an enemy near goes this much quicker. */
const HURRY = 1.8;
/** Someone about to be moved on doesn't kneel at all for less than one bow (s). */
export const WORTH_S = 2 * PRAY_S + BOW_S + 0.5;

/** off, waiting their own moment, turning to her, going down, praying, getting up. */
export type WorshipPhase = 'off' | 'wait' | 'face' | 'sink' | 'bow' | 'up';
export interface Worship {
  phase: WorshipPhase;
  /** Time in the present clip (s). */
  t: number;
  /** How long to wait (s). */
  left: number;
  /** Getting up quickly. */
  quick: boolean;
}
export const newWorship = (): Worship => ({ phase: 'off', t: 0, left: 0, quick: false });
/** On their knees or on the way down or up: the worship's own clip is drawn. */
export const kneels = (s: Worship): boolean => s.phase === 'sink' || s.phase === 'bow' || s.phase === 'up';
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
  /** Down on a knee already (a warrior sitting at night), and back to it afterwards. */
  down: boolean;
  /** How far they still have to turn to face her (rad). */
  off: number;
  /** Seconds until they are moved on. */
  leaves: number;
}

/** One frame. rnd: a random source (looks only). */
export function stepWorship(s: Worship, w: WorshipIn, dt: number, rnd: () => number): void {
  const go = (phase: WorshipPhase, t = 0): void => { s.phase = phase; s.t = t; };
  const up = (t = 0): void => { s.quick = w.alarm; go('up', t); };
  s.t += s.phase === 'up' && (s.quick ||= w.alarm) ? dt * HURRY : dt;
  switch (s.phase) {
    case 'off':
      // Each in their own time, so a crowd goes down in a ripple.
      if (w.want && w.still && w.leaves > WORTH_S + 1) { go('wait'); s.left = Math.min(0.3 + rnd() * 2.2, w.leaves - WORTH_S - 0.7); }
      break;
    case 'wait':
      if (!w.want || !w.still || w.leaves < WORTH_S) go('off');
      else if (s.t >= s.left) go('face');
      break;
    case 'face':
      if (!w.want || w.leaves < WORTH_S - 1) go('off');
      else if (w.off < 0.3 || s.t > 2) go('sink', w.down ? KNEEL_S : 0);
      break;
    case 'sink':
      // (Getting up is going down played backwards.)
      if (!w.want) up(Math.max(0, PRAY_S - s.t));
      else if (s.t >= PRAY_S) go('bow', s.t - PRAY_S);
      break;
    case 'bow':
      if (w.alarm) up();
      else if (s.t >= BOW_S) {
        // The arms come up again before they rise.
        if (!w.want || w.leaves < BOW_S + PRAY_S + 0.3) up();
        else s.t -= BOW_S;
      }
      break;
    case 'up':
      if (s.t >= PRAY_S - (w.down ? KNEEL_S : 0)) go('off');
      break;
  }
}

/** The clip drawn and its time, while kneels(s). */
export function worshipPose(s: Worship): { clip: PeopleClip; t: number; hold: boolean } {
  return s.phase === 'bow' ? { clip: 'pray', t: s.t, hold: false } : { clip: s.phase === 'up' ? 'pray-up' : 'pray-down', t: s.t, hold: true };
}
