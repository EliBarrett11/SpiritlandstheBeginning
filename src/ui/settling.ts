/**
 * The Food web (Elliott, https://claude.ai/artifact/331ieNuqeKXMKsTNi5fGBo): what the player is told while settling: which
 * regions are theirs and have room for a Hut, how many Huts a group of linked Storehouses allows, which Food Source is nearest.
 * Reads the rules, changes nothing.
 */
import type { World } from '../sim';
import { CAMPFIRE, DESTROYED, HUT, STOREHOUSE, type Building } from '../sim/buildings';
import { FISHING, HUNTING } from '../sim/web';

type P = readonly number[];
export const d2 = (a: P, b: P): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** What a Food Source is called. */
export const sourceName = (kind: number): string => (kind === HUNTING ? 'Hunting ground' : kind === FISHING ? 'Fishing water' : 'Berries');

/** Whether a tribe has a Storehouse, standing or being built. */
export const hasHeart = (w: World, v: number): boolean => w.buildings.list.some((b) => b.type === STOREHOUSE && b.state !== DESTROYED && w.units.villageOfSite(b) === v);

/** The regions of a tribe that a Hut or a Campfire may go in (their Food Sources' numbers), and whether each takes one more now. */
export function openRegions(w: World, v: number, type: number): { source: number; room: boolean }[] {
  const U = w.units;
  if (!U.food.on || (type !== HUT && type !== CAMPFIRE)) return [];
  return U.food.groves.flatMap((g) => {
    const b = U.keeps(v, g.id);
    if (!b) return [];
    const h = U.hutsOf(b.id);
    return [{ source: g.id, room: type === HUT ? h.n < h.of : !U.litAt(v, g.id) }];
  });
}

/** The homes a Campfire at p would light. */
export function litFrom(w: World, v: number, p: P): readonly Building[] {
  return w.units.settlement(w.units.townAt(v, p))?.homes ?? [];
}

/** Of these Food Sources the one nearest to p that no building holds, within `most` (squared), or 0. */
export function nearestFree(w: World, among: Iterable<number>, p: P, most = Infinity): number {
  let best = 0, bd = most;
  for (const s of among) {
    const g = w.units.food.grove(s);
    if (!g || w.units.holder(s)) continue;
    const d = d2(g.p, p);
    if (d <= bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
