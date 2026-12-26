/**
 * Step 154 (Elliott 2026-12-26): Shades are the tribe's eyes: they see further than anyone, further still from a Lookout
 * (hidden, standing still), mark enemies so the tribe can follow them, and steal secrets from another tribe's
 * buildings in disguise. The rules are in units.ts (scoutTick, errandTick); the numbers and the lists' shapes are here.
 */
import { CIRCLE, LODGE_SHADE, LODGE_SHIELD, STOREHOUSE, WOODPILE } from './buildings';

export const SCOUT = {
  /** Lookout: ticks of standing still before it is hidden and sees VISION.lookoutM. */
  settleTicks: 30,
  /** How near an enemy notices one (cm), how near an enemy Shade that isn't disguised does, and someone up on a Watch Tower; once
   *  noticed, it stays so until keepCm further off. */
  noticeCm: 800,
  noticeShadeCm: 1500,
  noticeTowerCm: 2500,
  keepCm: 300,
  /** A mark: how far off a Shade can place it (a settled Lookout: as far as it sees), the enemies round the one picked that it
   *  takes in, the most of them, and how long it lasts. A Shade's new mark ends its last one. */
  markCm: 3500,
  markLookoutCm: 5000,
  markGroupCm: 800,
  markMax: 12,
  markTicks: 600,
  /** Stealing: ticks beside the building, and how long what it learnt stays up to date. */
  stealTicks: 50,
  secretTicks: 1200,
} as const;

/** What a Shade is on its way to do (Unit.errand; the building or, for a mark, the unit is Unit.fireB). */
export const ERRAND_FIRE = 0;
export const ERRAND_STEAL = 1;
export const ERRAND_MARK = 2;

/** What a building tells: the tribe's warriors, its food and wood, its spells ready to cast. */
export const SECRET_ARMY = 0;
export const SECRET_STORES = 1;
export const SECRET_SPELLS = 2;

/** Enemies a tribe follows on its map: who marked them, whom, and until when. */
export interface Mark {
  tribe: number;
  by: number;
  ids: number[];
  until: number;
}

/** Something a tribe knows about a village until a tick. */
export interface Secret {
  tribe: number;
  of: number;
  kind: number;
  until: number;
}

/** The secret a building of this type holds, or -1. */
export function secretOf(type: number): number {
  if (type >= LODGE_SHIELD && type <= LODGE_SHADE) return SECRET_ARMY;
  if (type === STOREHOUSE || type === WOODPILE) return SECRET_STORES;
  return type === CIRCLE ? SECRET_SPELLS : -1;
}
