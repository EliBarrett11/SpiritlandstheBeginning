/**
 * Step 182 (Elliott): where the player last saw each herd. A herd in sight is marked where it is; one lost sight of
 * leaves a faded mark there, until the player looks at that place again and it is empty. Only what the player has seen:
 * it never tells where a hidden herd went. Interface only (the rules know nothing of it).
 */
import type { Herd } from '../sim/herds';

export interface HerdSight {
  p: [number, number, number];
  point: number;
  /** In sight now (else: last seen here). */
  now: boolean;
}

export class HerdMemory {
  readonly sights = new Map<number, HerdSight>();

  update(herds: readonly Pick<Herd, 'id' | 'beasts'>[], sees: (point: number) => boolean): void {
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
  }
}
