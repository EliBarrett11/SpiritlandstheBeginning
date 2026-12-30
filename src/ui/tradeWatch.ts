/**
 * Step 216 (Elliott), step 254: whether the traders of a route of the player's are being attacked. Reads the rules,
 * changes nothing.
 */
import type { World } from '../sim';
import type { Route } from '../sim/food';

/** A route counts as attacked this long after a trader was last hit (ticks). */
const RAID_TICKS = 80;

export class TradeWatch {
  private readonly hit = new Map<number, number>();
  private lastTick = -1;

  /** Looks at village v's traders. */
  update(w: World, v: number): void {
    if (w.tick === this.lastTick) return;
    this.lastTick = w.tick;
    const F = w.units.food;
    if (!F.routes.size) return this.hit.clear();
    for (const id of this.hit.keys()) if (!F.routes.has(id)) this.hit.delete(id);
    for (const u of w.units.list) {
      if (u.village !== v || u.hurt < 0 || w.tick - u.hurt > 5) continue;
      const r = w.units.routeOf(u);
      if (r?.village === v) this.hit.set(r.from, u.hurt);
    }
  }

  raided(w: World, r: Route): boolean {
    return w.tick - (this.hit.get(r.from) ?? -1e9) < RAID_TICKS;
  }
}
