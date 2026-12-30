/**
 * Step 251 (Elliott: placing an Outpost chooses its trade route too): the way from an Outpost being placed to wherever the
 * mouse is, as its traders will walk it. One search from the Outpost finds the way from everywhere; it asks the rules' own
 * path finder and leaves nothing behind in them.
 */
import type { World } from '../sim';
import type { Plot } from '../sim/units';
import { TRADE } from '../sim/economy';
import { PLANET_RADIUS_M as R } from '../sim/planetConstants';

export type V3 = readonly [number, number, number];
/** The way to a plot: along these places (`open`: all the way; else as far as it goes), and how long it is in metres. */
export interface PlanWay { readonly pts: V3[]; readonly open: boolean; readonly metres: number }

/** Kin walk so far in a second, and a trader's stops at both ends take this long. */
const SPEED = 3.3, STOPS_S = 8, SOURCE_A_MINUTE = 13;

/** Baskets a minute four traders carry over a route this long, when that many food sources fill the Outpost. */
export function routeRate(metres: number, sources = Infinity): number {
  return Math.round(Math.min((TRADE.carriers * TRADE.load * 60) / ((2 * metres) / SPEED + STOPS_S), sources * SOURCE_A_MINUTE));
}

export function wayMetres(pts: readonly V3[]): number {
  let m = 0;
  for (let k = 1; k < pts.length; k++) {
    const [a, b] = [pts[k - 1], pts[k]];
    m += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * (R / Math.hypot(...a));
  }
  return m;
}

type Survey = ReturnType<World['units']['paths']['survey']>;

export class OutpostPlan {
  from: Plot | null = null;
  /** Food sources in the Outpost's reach. */
  sources = 0;
  private search: Survey | null = null;
  private land = '';
  private last: { key: string; way: PlanWay } | null = null;

  constructor(private readonly world: World) {}

  begin(from: Plot, sources: number): void {
    this.from = { face: from.face, i: from.i, j: from.j, facing: from.facing };
    this.sources = sources;
    this.land = '';
  }

  clear(): void {
    this.from = null;
    this.last = null;
  }

  /** The way to the door of a Storehouse at a plot. */
  way(to: Plot): PlanWay {
    const U = this.world.units, G = U.graph, land = U.landState(), goal = U.doorPoint(this.from!), at = U.doorPoint(to), key = `${goal}.${at}`;
    if (land !== this.land || !this.search) {
      this.search = U.paths.survey(goal, [], TRADE.wayPoints, this.search ?? undefined);
      this.land = land;
      this.last = null;
    }
    if (this.last?.key === key) return this.last.way;
    const s = this.search, open = at === goal || s.reached(at);
    let near = at;
    if (!open) {
      // As far as it goes: the place nearest the mouse that can be walked to.
      const c: V3 = [G.pos[at * 3], G.pos[at * 3 + 1], G.pos[at * 3 + 2]];
      near = goal;
      let best = G.d2(goal, c);
      for (let p = 0; p < G.count; p++) {
        const d = G.d2(p, c);
        if (d < best && s.reached(p)) {
          best = d;
          near = p;
        }
      }
    }
    const ids = near === goal ? [goal] : [near, ...s.pathFrom(near)!].reverse();
    const pts = ids.map((p): V3 => [G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]]), way = { pts, open, metres: wayMetres(pts) };
    this.last = { key, way };
    return way;
  }

  /** Whether a finished or planned building's plot may take the goods: far enough off, and a way to it. */
  fits(to: Plot): 'ok' | 'near' | 'way' {
    return !this.world.units.tradeApart(this.from!, to) ? 'near' : this.way(to).open ? 'ok' : 'way';
  }
}
