/** Step 133: the Sky Stone in words (hover note, the order's message, the alerts), so a player learns what the egg does. */
import { SKY_RULES, skyCracked, type SkyStone } from '../sim/skystone';
import { TICKS_PER_SECOND } from '../sim/world';

const HUNT_MIN = Math.round(SKY_RULES.wyrm.ticks / TICKS_PER_SECOND / 60);

/** Seconds left with this many Kin striking (Infinity with none). */
export function crackSeconds(s: SkyStone, kin: number): number {
  const n = Math.min(kin, SKY_RULES.capKin);
  return n > 0 ? Math.ceil((SKY_RULES.needKinTicks - s.work) / (n * TICKS_PER_SECOND)) : Infinity;
}

/** "about 2 min", "about 40 s". */
export function about(seconds: number): string {
  return seconds >= 90 ? `about ${Math.round(seconds / 60)} min` : `about ${Math.max(5, Math.round(seconds / 5) * 5)} s`;
}

/** What the order says: how long these Kin will take. */
export function crackingText(s: SkyStone | null, kin: number): string {
  if (!s) return '';
  return `${kin === 1 ? 'One Kin goes' : `${kin} Kin go`} to crack the Sky Stone open: ${about(crackSeconds(s, kin))} of hammering${kin < SKY_RULES.capKin ? ', faster with more Kin' : ''}`;
}

/** What it is, for the mouse resting on it. */
export function skyNote(s: SkyStone, me: number, names: readonly string[]): string {
  if (s.hatchedAt >= 0) return `The broken Sky Stone: its Starwyrm hatched for ${s.releasedBy === me ? 'your tribe' : `the ${names[s.releasedBy % names.length]} tribe`}. Nothing is left inside`;
  const cracked = Math.floor(skyCracked(s) / 10);
  return `The Sky Stone: something lives inside it. Right-click it with Kin to crack it open (8 Kin take 2 min, up to ${SKY_RULES.capKin} help). A Starwyrm hatches and hunts your enemies for ${HUNT_MIN} min${cracked ? ` · ${cracked}% cracked` : ''}`;
}
