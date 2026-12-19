/**
 * Step 65: the Sky Stone, the third ancient site (Elliott's design, 2026-12-19). Pure, integer-only.
 *
 *  - One per map: a fallen star lies in a shallow crater, about as far from every village. Kin hammer at it (the hammer
 *    clip with a maul). The more Kin (up to capKin), the faster it cracks: about 2 minutes with 8 Kin.
 *  - The cracks stay: work done is never lost. While Kin of two tribes hammer at it, it cracks for no one.
 *  - When it breaks, it is an egg: a Starwyrm hatches and fights for the tribe whose Kin struck the last blow. It flies
 *    over the whole planet hunting that tribe's enemies for 3 minutes, choosing prey far from its last kill, and
 *    strikes harder than a Night Raptor: its prey dies, those round it are hurt and thrown, enemy buildings there burn.
 *  - Once hatched, the crater stays empty for the rest of the match.
 *
 * The crater is dug and the stone placed by units.ts (which owns the point graph and the obstacles).
 */

export const SKY_RULES = {
  /** A hammering Kin's actId at the stone (never a building id, a Watcher Head's or the Hall's). */
  actId: 3_000_000,
  /** More Kin than this add nothing. */
  capKin: 12,
  /** Work needed (Kin-ticks): 8 Kin x 2 minutes. */
  needKinTicks: 8 * 1200,
  /** How often the work is counted (ticks). */
  every: 5,
  /** The stone (cm radius, for walking round it) and the rings the Kin stand on to strike it (cm). */
  stoneCm: 180,
  rings: [330, 450],
  /** The crater: bowl radius and depth (cm), then a raised lip out to rimCm. */
  bowlCm: 1200,
  depthCm: 330,
  rimCm: 1900,
  lipCm: 150,
  /** Placement: no nearer a village site than this (cm); this far from the Hall (cm); ground under the crater at
   * least this high (cm, no sea in it) and no rougher than roughCm between its highest and lowest point. */
  awayFromVillageCm: 9000,
  awayFromHallCm: 6000,
  dryCm: 250,
  roughCm: 1200,
  /** Candidates looked at for trees and rocks, best first (keeps placement quick). */
  tryBest: 4000,
  /** The Starwyrm: hunts for ticks (3 minutes) at cmPerTick (25 m/s), strikes within strikeCm, then rests restTicks.
   * It prefers prey at least farCm from its last strike. Round a strike: others within splashCm take splashDmg and are
   * thrown; enemy buildings within burnCm catch fire and take burnPermille of their health. */
  wyrm: { ticks: 1800, cmPerTick: 250, strikeCm: 220, restTicks: 60, farCm: 6000, splashCm: 500, splashDmg: 40, burnCm: 500, burnPermille: 250, hatchTicks: 30 },
} as const;

export interface SkyStone {
  /** Its grid point and sphere position (the crater's middle). */
  readonly point: number;
  readonly p: readonly [number, number, number];
  /** Which way it lies (0..359 degrees; the renderer's business, kept here so it is fixed). */
  readonly turn: number;
  /** Work done (Kin-ticks), 0..needKinTicks. */
  work: number;
  /** Per village, Kin hammering now (counted every `every` ticks). */
  readonly hammering: number[];
  /** The tick it broke and who released the wyrm (-1: not yet). */
  hatchedAt: number;
  releasedBy: number;
}

/** A Starwyrm on the hunt. */
export interface Wyrm {
  readonly id: number;
  readonly village: number;
  /** Where it is (on the sphere; it flies above), whom it hunts, where it last struck. */
  readonly p: [number, number, number];
  foe: number;
  readonly last: [number, number, number];
  /** With no prey in sight it roams: where it is flying to (a point on the sphere). */
  readonly roam: [number, number, number];
  /** Resting until this tick; the tick it last struck; kills so far. */
  rest: number;
  struck: number;
  kills: number;
  readonly t0: number;
  readonly until: number;
}

export function newSkyStone(point: number, p: readonly [number, number, number], turn: number, villages: number): SkyStone {
  return { point, p, turn, work: 0, hammering: new Array<number>(villages).fill(0), hatchedAt: -1, releasedBy: -1 };
}

/**
 * Counts the hammering (per village, Kin striking now): one tribe alone adds its Kin (capped); two or more stall it.
 * Returns the village that broke it this time, or -1.
 */
export function skyStep(s: SkyStone, hammering: readonly number[]): number {
  for (let v = 0; v < s.hammering.length; v++) s.hammering[v] = hammering[v] ?? 0;
  if (s.hatchedAt >= 0) return -1;
  let who = -1, n = 0;
  for (let v = 0; v < s.hammering.length; v++) {
    if (s.hammering[v] <= 0) continue;
    if (who >= 0) return -1;
    who = v;
    n = s.hammering[v];
  }
  if (who < 0) return -1;
  s.work = Math.min(SKY_RULES.needKinTicks, s.work + Math.min(n, SKY_RULES.capKin) * SKY_RULES.every);
  return s.work >= SKY_RULES.needKinTicks ? who : -1;
}

/** 0..1000: how far it has cracked. */
export function skyCracked(s: SkyStone): number {
  return Math.trunc((s.work * 1000) / SKY_RULES.needKinTicks);
}

export function skyChecksum(s: SkyStone | null, mix: (n: number) => void): void {
  if (!s) return;
  mix(s.work);
  mix(s.hatchedAt);
  mix(s.releasedBy);
  for (const n of s.hammering) mix(n);
}
