/**
 * Step 254 (Elliott, https://claude.ai/artifact/73pLXjjmFA166fgwZp7c7B): what the player is told while settling: which
 * Storehouse a home would belong to and whether there is Food for it, which homes a Campfire would light, how a linked
 * Outpost changes a Storehouse, and which Food source comes first. Reads the rules, changes nothing.
 */
import type { World } from '../sim';
import { DESTROYED, STOREHOUSE, type Building } from '../sim/buildings';
import { FOOD } from '../sim/economy';

type P = readonly number[];
export const d2 = (a: P, b: P): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Whether a tribe has a Storehouse, standing or being built. */
export const hasHeart = (w: World, v: number): boolean => w.buildings.list.some((b) => b.type === STOREHOUSE && b.state !== DESTROYED && w.units.villageOfSite(b) === v);

/** How a settlement stands: its homes, how many its Food sources can feed, how many they feed now. */
export function feedOf(w: World, store: number): { homes: number; of: number; fed: number } {
  const S = w.units.settlement(store), homes = S?.homes.length ?? 0;
  return { homes, of: (S?.rows.length ?? 0) * FOOD.homes, fed: Math.min(homes, w.units.fedHomes(store)) };
}

/** A home placed at p: its Storehouse (null: the tribe has none) and whether that has Food for one more. */
export function homeAt(w: World, v: number, p: P): { store: Building | null; homes: number; of: number; fed: boolean } {
  const id = w.units.townAt(v, p), store = id ? w.buildings.byId(id) ?? null : null, { homes, of } = feedOf(w, id);
  return { store, homes, of, fed: !w.units.food.on || (!!store && homes < of) };
}

/** The homes a Campfire at p would light: those of the Storehouse nearest to it. */
export function litFrom(w: World, v: number, p: P): readonly Building[] {
  return w.units.settlement(w.units.townAt(v, p))?.homes ?? [];
}

/** The way between two places over the land, as a line of points (sphere positions). */
export function straight(a: P, b: P, steps = 12): number[][] {
  return Array.from({ length: steps + 1 }, (_, k) => [0, 1, 2].map((c) => a[c] + ((b[c] - a[c]) * k) / steps));
}

/** How far a place is from a Food source (squared sphere units; a herd's: from its nearest grazing place). */
export const sourceFar = (w: World, source: number, p: P): number => Math.min(...w.units.sourceAt(source).map((q) => d2(q, p)));

/** Of these Food sources the one nearest to p that no building holds, within `most` (squared), or 0. */
export function nearestFree(w: World, among: Iterable<number>, p: P, most = Infinity): number {
  let best = 0, bd = most;
  for (const s of among) {
    if (w.units.holder(s)) continue;
    const d = sourceFar(w, s, p);
    if (d <= bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
