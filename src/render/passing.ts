/**
 * Step 258: a Spiritcaller's death and her return (Elliott: it should feel like a special moment). This part is pure: it
 * reads from the rules who has fallen, to whom, and who is back, and holds the moment's timing for all that shows it (the
 * light: passingFx.ts; the staff and body: caller.ts; her people: kin.ts; the sounds, the screen and the news:
 * ui/farewell.ts). Reads only. A match just loaded or replayed tells nothing of what was there already.
 */
import type { World } from '../sim';
import { COMBAT } from '../sim/economy';
import { CALLER, DEAD, DROWNED, inFight, type Unit } from '../sim/units';

/** Seconds after her death: the hush ends and her staff breaks; the light stands at its height; it lets go of the ground; it is gone. */
export const BREAK_S = 0.35, FULL_S = 1.0, LEAVE_S = 2.6, GONE_S = 4.6;
/** The wave through the grass: how far (m) and how long (s, from the break). */
export const WAVE_M = 20, WAVE_S = 1.3;
/** The mana sets out for whoever took it, and is all there (s). */
export const MANA_FROM_S = 1.2, MANA_TO_S = 3.6;
/** How far her people and her slayer's are moved by it (m), and how long they grieve or cheer (s). */
export const MOVED_M = 28, GRIEF_S = 11, CHEER_S = 6;
/** Her return: the light is down; it lets go; it is gone (s). */
export const DOWN_S = 0.5, STAY_S = 1.7, UP_S = 2.8;

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The pillar at t seconds: its top and foot (0..1 of its height) and how strong it is. */
export function pillar(t: number): { top: number; foot: number; k: number } {
  if (t < BREAK_S || t > GONE_S) return { top: 0, foot: 0, k: 0 };
  const u = Math.min(1, (t - BREAK_S) / (FULL_S - BREAK_S));
  return { top: 1 - (1 - u) ** 3, foot: smooth(LEAVE_S, GONE_S, t) ** 1.6, k: smooth(BREAK_S, BREAK_S + 0.08, t) * (1 - smooth(LEAVE_S, GONE_S, t)) };
}
/** The wave at t seconds: its radius (0..1) and strength. */
export function wave(t: number): { r: number; k: number } {
  const u = (t - BREAK_S) / WAVE_S;
  return u <= 0 || u >= 1 ? { r: 0, k: 0 } : { r: 1 - (1 - u) ** 2, k: (1 - u) ** 1.2 };
}
/** The light of her return: how far down it has come (1: all the way) and how strong. */
export function descent(t: number): { down: number; k: number } {
  return t < 0 || t > UP_S ? { down: 0, k: 0 } : { down: smooth(0, DOWN_S, t), k: smooth(0, 0.15, t) * (1 - smooth(STAY_S, UP_S, t)) };
}

/** The dead: their colour goes in the first moments; then they lie; then they sink away (m) and are gone, long before the rules clear them. */
export const SINK_FROM_S = 6, SINK_TO_S = 8.5, SINK_M = 0.6;
export function remains(t: number, great = false): { drain: number; sink: number; fade: number } {
  const from = great ? SINK_FROM_S + 4 : SINK_FROM_S, to = from + SINK_TO_S - SINK_FROM_S;
  return { drain: great ? smooth(BREAK_S, 1.6, t) : smooth(0.15, 1.5, t), sink: SINK_M * smooth(from, to, t) * (great ? 1.4 : 1), fade: 1 - smooth(to - 0.8, to, t) };
}

/** Seconds dead, from the seconds the rules still keep the body. */
export const deadS = (left: number): number => COMBAT.bodyTicks / 10 - left;

export interface Fallen {
  id: number;
  /** Whose she was, and who felled her (villages; -1: nobody, as when she drowns by herself). */
  village: number;
  by: number;
  at: readonly number[];
  drowned: boolean;
  /** The mana taken with her fall (thousandths). */
  milli: number;
  /** Whether the player saw it (their own always). */
  seen: boolean;
}
export interface Returned { id: number; village: number; at: readonly number[]; seen: boolean }

export class Passings {
  private tick = -1;
  private readonly was = new Map<number, boolean>();

  constructor(private readonly world: World, private readonly viewer: () => number, private readonly sees: (u: Unit) => boolean) {}

  /** What is new since the last look (each frame; empty mostly). */
  update(): { fallen: Fallen[]; returned: Returned[] } {
    const U = this.world.units, T = this.world.tick, since = this.tick, fallen: Fallen[] = [], returned: Returned[] = [];
    if (T === since) return { fallen, returned };
    const quiet = since < 0 || T < since || T - since > 40;
    this.tick = T;
    const here = new Set<number>();
    for (const u of U.list) {
      // (A likeness of her is not her: step 257.)
      if (u.type !== CALLER || u.phantomT) continue;
      here.add(u.id);
      const lives = inFight(u), was = this.was.get(u.id);
      this.was.set(u.id, lives);
      if (quiet || lives === was) continue;
      const seen = u.village === this.viewer() || this.sees(u);
      if (lives && was === undefined && (U.callerDeaths[u.village] ?? 0) > 0) returned.push({ id: u.id, village: u.village, at: [...u.p], seen });
      else if (!lives && was && (u.state === DEAD || u.state === DROWNED)) {
        const took = U.plunders.find((p) => p.from === u.village && p.at >= since - 1);
        const by = took?.by ?? (u.hitV >= 0 && u.hitV !== u.village && T - u.hitVT <= COMBAT.plunderTicks + (T - since) ? u.hitV : -1);
        fallen.push({ id: u.id, village: u.village, by, at: [...u.p], drowned: u.state === DROWNED, milli: took?.milli ?? 0, seen });
      }
    }
    for (const id of this.was.keys()) if (!here.has(id)) this.was.delete(id);
    return { fallen, returned };
  }
}
