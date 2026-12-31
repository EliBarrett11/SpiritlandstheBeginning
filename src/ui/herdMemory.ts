/**
 * Step 182 (Elliott): where the player last saw each herd. A herd in sight is marked where it is; one lost sight of
 * leaves a faded mark there, until the player looks at that place again and it is empty. Only what the player has seen:
 * it never tells where a hidden herd went. Interface only (the rules know nothing of it).
 * Step 209: the same for the Wanderers' camps (campsSeen).
 */
import type { Herd } from '../sim/herds';
import type { WildBand } from '../sim/wild';

/** Anything that goes about together: a herd, a band of Wanderers. */
type Group = Pick<Herd, 'id'> & { readonly beasts: readonly { readonly p: readonly number[]; readonly point: number }[] };

export interface HerdSight {
  p: [number, number, number];
  point: number;
  /** In sight now (else: last seen here). */
  now: boolean;
}

export class HerdMemory {
  readonly sights = new Map<number, HerdSight>();

  update(herds: readonly Group[], sees: (point: number) => boolean): void {
    for (const h of herds) {
      const b = h.beasts.find((x) => sees(x.point));
      const old = this.sights.get(h.id);
      if (b) {
        if (old) {
          old.p[0] = b.p[0]; old.p[1] = b.p[1]; old.p[2] = b.p[2];
          old.point = b.point;
          old.now = true;
        } else this.sights.set(h.id, { p: [b.p[0], b.p[1], b.p[2]], point: b.point, now: true });
      } else if (old) {
        old.now = false;
        if (sees(old.point)) this.sights.delete(h.id);
      }
    }
    // Those that are no more (a band that was called): their mark goes once the place is seen empty.
    for (const [id, s] of this.sights) {
      if (herds.some((h) => h.id === id)) continue;
      s.now = false;
      if (sees(s.point)) this.sights.delete(id);
    }
  }
}

/**
 * Step 209: the Wanderers' camps as the player knows them: one in sight is marked where its people
 * are; one lost sight of keeps a faded mark, as a herd does. (Its smoke no longer gives it away through the fog, Elliott.)
 */
export function campsSeen(memory: HerdMemory, bands: readonly Pick<WildBand, 'id' | 'ids'>[], unit: (id: number) => { readonly p: readonly number[]; readonly point: number } | undefined, sees: (point: number) => boolean): void {
  memory.update(bands.map((b): Group => ({ id: b.id, beasts: b.ids.map(unit).filter((u): u is NonNullable<typeof u> => !!u) })), sees);
}
