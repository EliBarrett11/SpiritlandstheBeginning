/**
 * Step 268 (Elliott: "computer players should need to scout too"): how a computer rival finds Wanderer camps. Nothing tells
 * it where they are: it sees them or it doesn't. With no camp known and people to spare for it, one Kin walks round
 * its home, the nearest unseen land first, ring by ring, until it comes across one. The rings are only places to look
 * from, a Kin's sight apart; a place looked at is left alone until bands may have moved there.
 */
import { isqrt, SPHERE_UNITS } from '../sim/cube';
import { ALIVE, onSphere, ORDER_MOVE, ORDER_NONE, ORDER_WANDER, unitsFromCm, type Unit } from '../sim/units';
import type { World } from '../sim';

type V = readonly number[];

export const SEEK = {
  /** How far from home it looks (cm), and into how many places (of 24 all round) each ring is cut. */
  rings: [[5500, 12], [8500, 12], [11500, 24]] as readonly (readonly [number, number])[],
  /** A place seen is worth another look after this long (ticks). */
  staleTicks: 4200,
  /** The walk there counts this many times as much as the place's distance from home. */
  walk: 2,
  /** A walk that has not got there by now is given up (ticks). */
  legTicks: 700,
  /** After the first minutes it needs this many people before one goes looking. */
  earlyMin: 12,
  laterPeople: 20,
} as const;

/** The circle in 24 parts, in thousandths. */
const COS = [1000, 966, 866, 707, 500, 259, 0, -259, -500, -707, -866, -966, -1000, -966, -866, -707, -500, -259, 0, 259, 500, 707, 866, 966];

interface Look { readonly p: [number, number, number]; readonly point: number; readonly far: number; at: number }

const d2 = (a: V, b: V): number => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);

export class Seeker {
  private looks: Look[] | null = null;
  private who = 0;
  private to: Look | null = null;
  private since = 0;
  /** Walks begun (tests). */
  walks = 0;

  constructor(private readonly world: World, private readonly village: number) {}

  /** The places to look from: dry, and nearer to its home than to any other. */
  private places(): Look[] {
    const w = this.world, G = w.units.graph, home = w.units.villagePos(this.village), out: Look[] = [];
    const others = w.match.sides.filter((v) => v !== this.village).map((v) => w.units.villagePos(v));
    const side = (a: V, b: V): number[] => { const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.max(1, Math.abs(c[0]) + Math.abs(c[1]) + Math.abs(c[2])); return onSphere([Math.trunc((c[0] / l) * SPHERE_UNITS), Math.trunc((c[1] / l) * SPHERE_UNITS), Math.trunc((c[2] / l) * SPHERE_UNITS)]); };
    const e = side(home, Math.abs(home[1]) * 10 < SPHERE_UNITS * 9 ? [0, SPHERE_UNITS, 0] : [SPHERE_UNITS, 0, 0]), f = side(home, e);
    for (const [cm, n] of SEEK.rings) {
      const r = unitsFromCm(cm);
      for (let k = 0; k < n; k++) {
        const a = (k * 24) / n, x = COS[a] * r, y = COS[(a + 18) % 24] * r, at = (i: number): number => home[i] + Math.trunc((e[i] * x + f[i] * y) / (SPHERE_UNITS * 1000));
        const p = onSphere([at(0), at(1), at(2)]), point = G.nearest(p, G.locate(p));
        if (!w.units.paths.isDry(point) || others.some((o) => d2(p, o) <= d2(p, home))) continue;
        out.push({ p: [p[0], p[1], p[2]], point, far: cm, at: -1 });
      }
    }
    return out;
  }

  /** Every time the rival thinks: `known` whether it knows of Wanderers it could call, `free` its Kin that could go. */
  step(known: boolean, people: number, free: readonly Unit[]): void {
    const w = this.world, T = w.tick;
    this.looks ??= this.places();
    for (const l of this.looks) if (w.vision.sees(this.village % 4, l.point)) l.at = T;
    const u = this.who ? w.units.byId(this.who) : undefined;
    if (this.who && (!u || u.state !== ALIVE || u.village !== this.village)) this.who = 0;
    if (known || (T > SEEK.earlyMin * 600 && people < SEEK.laterPeople)) {
      this.who = 0;
      this.to = null;
      return;
    }
    if (u && this.who && this.to) {
      const going = u.order === ORDER_MOVE && !u.noWay && T - this.since < SEEK.legTicks;
      if (going && this.to.at < this.since) return;
      // (Not reached: it counts as looked at, so the next is tried.)
      this.to.at = T;
    }
    const go = this.who && u && (u.order === ORDER_MOVE || u.order === ORDER_NONE || u.order === ORDER_WANDER) ? u : free[0];
    if (!go) return;
    const m = unitsFromCm(100), score = (l: Look): number => l.far + SEEK.walk * 100 * Math.trunc(isqrt(d2(l.p, go.p)) / m);
    const next = this.looks.filter((l) => l.at < 0 || T - l.at > SEEK.staleTicks).sort((a, b) => score(a) - score(b) || a.point - b.point)[0];
    this.to = next ?? null;
    if (!next) {
      this.who = 0;
      return;
    }
    this.who = go.id;
    this.since = T;
    this.walks++;
    w.issue({ kind: 'moveUnits', ids: [go.id], target: next.p });
  }
}
