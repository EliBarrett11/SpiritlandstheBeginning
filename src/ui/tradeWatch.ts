/**
 * Step 216 (Elliott): what each trade route of the player's carries, and whether its carriers are being attacked. Watches
 * the carriers from outside the rules: a load is counted as its carrier sets out with it. Reads the rules, changes nothing.
 */
import type { World } from '../sim';
import { CARRY_FOOD, CARRY_WOOD, type Route } from '../sim/food';
import { ALIVE, JOB_STORE, type Unit } from '../sim/units';

/** What is counted: the loads of the last minute (ticks). A route counts as attacked this long after a carrier was last hit. */
export const TRADE_TICKS = 600;
const RAID_TICKS = 80;

export interface Trade { food: number; wood: number; carriers: number; raided: boolean }

interface Seen { loads: { t: number; food: number; wood: number }[]; hit: number }

export class TradeWatch {
  private readonly seen = new Map<number, Seen>();
  /** Per carrier under way with a load: the route (the store it starts from). */
  private readonly laden = new Map<number, number>();
  private lastTick = -1;

  /** The route a unit carries a load on now, or undefined. */
  static ladenOn(w: World, u: Unit): Route | undefined {
    return u.state === ALIVE && u.job === JOB_STORE && (u.basket || u.log) ? w.units.routeOf(u) : undefined;
  }

  /** Looks at village v's carriers (at least once a second or so: a trip takes longer). */
  update(w: World, v: number): void {
    if (w.tick === this.lastTick) return;
    this.lastTick = w.tick;
    const U = w.units, F = U.food;
    for (const [id, q] of this.seen) {
      while (q.loads.length && w.tick - q.loads[0].t >= TRADE_TICKS) q.loads.shift();
      if (F.routes.get(id)?.village !== v && !q.loads.length) this.seen.delete(id);
    }
    if (!F.routes.size) return this.laden.clear();
    for (const u of U.list) {
      if (u.village !== v) continue;
      const r = U.routeOf(u);
      if (r && r.village === v && u.hurt >= 0 && w.tick - u.hurt <= 5) this.of(r.from).hit = u.hurt;
      const on = TradeWatch.ladenOn(w, u);
      if (!on) this.laden.delete(u.id);
      else if (this.laden.get(u.id) !== on.from) {
        this.laden.set(u.id, on.from);
        this.of(on.from).loads.push({ t: w.tick, food: u.basket ? Math.max(1, u.load) : 0, wood: u.log ? 1 : 0 });
      }
    }
  }

  private of(from: number): Seen {
    let q = this.seen.get(from);
    if (!q) this.seen.set(from, (q = { loads: [], hit: -1e9 }));
    return q;
  }

  /** What a route carried in the last minute, who is on it, and whether they are under attack. */
  trade(w: World, r: Route): Trade {
    const q = this.seen.get(r.from), sum = { food: 0, wood: 0 };
    for (const l of q?.loads ?? []) {
      sum.food += l.food;
      sum.wood += l.wood;
    }
    return { ...sum, carriers: w.units.carriersOn(r), raided: !!q && w.tick - q.hit < RAID_TICKS };
  }
}

const some = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** A route's goods in words: "9 baskets and 2 logs a minute", or what it is there to carry while nothing has gone yet. */
export function tradeText(r: Route, t: Pick<Trade, 'food' | 'wood'>): string {
  const got = [t.food ? some(t.food, 'basket') : '', t.wood ? some(t.wood, 'log') : ''].filter(Boolean);
  if (got.length) return `${got.join(' and ')} in the last minute`;
  return `${r.what === (CARRY_FOOD | CARRY_WOOD) ? 'food and wood' : r.what === CARRY_FOOD ? 'food' : 'wood'}, none in the last minute`;
}
