/**
 * The Food web, for the eye only. In the rules the Kin who work a Storehouse live inside it; by day they are drawn in its
 * court, picking, curing hides or spearing fish off the jetties (staffAt). Traders cross water in a small canoe
 * (TradeBoats). Nothing here changes the rules.
 */
import * as THREE from 'three/webgpu';
import { DESTROYED, PROGRESS_FULL, type Building } from '../sim/buildings';
import { FISHING, HUNTING } from '../sim/web';
import { SPHERE_UNITS } from '../sim/cube';
import { DO_GATHER, DO_HUNT, EVE_INSIDE, ORDER_GATHER, type Unit } from '../sim/units';
import type { World } from '../sim';
import { CANOE_T, type HutTarget } from './buildings';
import { hutFrame, lodgeScale } from './hutFrame';
import { rowOf, type Row } from './rowing';
import { R } from './terrainMath';
import { VK } from './vesselKit';

type P2 = readonly [number, number];
/** Two places in the court (m: across, towards the door) one of them goes between, what each looks at, and what they do there. */
export interface Post { a: P2; b: P2; fa: P2; fb: P2; act: number; /** On a jetty, with a spear. */ jetty?: boolean; /** Goes round the court's middle, not across it. */ round?: boolean }
const HUNT_POSTS: readonly Post[] = [
  { a: [-1.9, -1.5], b: [-0.6, -1.85], fa: [-2.0, -2.5], fb: [-0.5, -2.7], act: DO_GATHER },
  { a: [2.0, -1.2], b: [2.0, 0.5], fa: [2.8, -1.2], fb: [2.8, 0.5], act: DO_GATHER },
  { a: [1.5, 1.05], b: [1.5, 1.05], fa: [1.5, 1.8], fb: [1.5, 1.8], act: DO_HUNT },
  { a: [-1.75, 1.0], b: [-0.6, 1.4], fa: [-1.8, 1.8], fb: [-0.7, 2.2], act: DO_GATHER },
  { a: [3.45, -1.1], b: [3.45, 0.4], fa: [2.7, -1.1], fb: [2.7, 0.4], act: DO_GATHER },
  { a: [-0.7, -0.1], b: [0.3, 1.0], fa: [0.3, -0.1], fb: [0.3, 0], act: DO_GATHER },
  { a: [-2.2, -3.0], b: [-1.0, -3.3], fa: [-2.1, -2.2], fb: [-0.9, -2.5], act: DO_GATHER },
  { a: [2.4, 1.9], b: [2.4, 1.9], fa: [2.0, 2.3], fb: [2.0, 2.3], act: DO_GATHER },
  { a: [-1.6, 2.6], b: [-0.5, 3.0], fa: [-1.5, 1.8], fb: [-0.4, 2.2], act: DO_GATHER },
];
const FISH_POSTS: readonly Post[] = [
  { a: [-0.95, -15.4], b: [-0.95, -9.5], fa: [-0.95, -19], fb: [-4, -10], act: DO_HUNT, jetty: true },
  { a: [1.55, -12.2], b: [1.55, -7.8], fa: [1.55, -16], fb: [5, -8.4], act: DO_HUNT, jetty: true },
  { a: [1.8, -1.0], b: [1.8, 0.4], fa: [2.6, -1.0], fb: [2.6, 0.4], act: DO_GATHER },
  { a: [-1.4, -1.65], b: [0.0, -1.65], fa: [-1.4, -2.5], fb: [0, -2.5], act: DO_GATHER },
  { a: [1.15, -10.4], b: [1.15, -6.4], fa: [-2, -10.8], fb: [-2, -6.8], act: DO_HUNT, jetty: true },
  { a: [0.2, -0.5], b: [0.2, 0.5], fa: [0.9, -0.5], fb: [0.9, 0.5], act: DO_GATHER },
  { a: [-0.55, -12.8], b: [-0.55, -7.0], fa: [3, -13.2], fb: [3, -7.4], act: DO_HUNT, jetty: true },
  { a: [3.2, -1.0], b: [3.2, 0.6], fa: [2.5, -1.0], fb: [2.5, 0.6], act: DO_GATHER },
  { a: [-1.7, 1.3], b: [-1.7, 1.3], fa: [-1.9, 0.5], fb: [-1.9, 0.5], act: DO_GATHER },
];
/** The jetties' planks over the plot (m; storeKit.ts). */
const JETTY_M = 0.27;
/** Ticks at one place, and metres a tick between them. */
const STAY = 190, PACE = 0.1;

/** Where someone at `post` is at a tick: the place (m), where they look, and whether they are walking. */
export function postAt(P: Post, tick: number): { at: P2; look: P2; walking: boolean } {
  const ra = Math.hypot(...P.a), rb = Math.hypot(...P.b), aa = Math.atan2(P.a[1], P.a[0]);
  let turn = Math.atan2(P.b[1], P.b[0]) - aa;
  turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2));
  const way = P.round ? Math.abs(turn) * Math.max(ra, rb) + Math.abs(ra - rb) : Math.hypot(P.a[0] - P.b[0], P.a[1] - P.b[1]);
  if (way < 0.05) return { at: P.a, look: P.fa, walking: false };
  const go = Math.ceil(way / PACE), t = tick % (2 * (STAY + go));
  if (t < STAY) return { at: P.a, look: P.fa, walking: false };
  if (t >= STAY + go && t < 2 * STAY + go) return { at: P.b, look: P.fb, walking: false };
  const k = t < STAY + go ? (t - STAY) / go : 1 - (t - 2 * STAY - go) / go, back = t >= STAY + go;
  const spot = (q: number): P2 => {
    if (!P.round) return [P.a[0] + (P.b[0] - P.a[0]) * q, P.a[1] + (P.b[1] - P.a[1]) * q];
    const r = Math.max(3.25, ra + (rb - ra) * q), a = aa + turn * q, ease = Math.min(1, Math.min(q, 1 - q) * 6), rr = (ra + (rb - ra) * q) * (1 - ease) + r * ease;
    return [Math.cos(a) * rr, Math.sin(a) * rr];
  };
  const at = spot(k), n = spot(Math.min(1, Math.max(0, k + (back ? -0.03 : 0.03))));
  return { at, look: [at[0] + (n[0] - at[0]) * 40, at[1] + (n[1] - at[1]) * 40], walking: true };
}

interface Court { key: string; posts: readonly Post[]; dir: THREE.Vector3; x: THREE.Vector3; z: THREE.Vector3; k: number; level: number }

/** The people who work the Storehouses, as the units' view should draw them. */
export class FoodWorkers {
  private readonly courts = new Map<number, Court>();
  private readonly drawn = new Map<number, { u: Unit; as: Unit; slot: number; tick: number }>();
  /** Who spears fish now, and who stands on a jetty (its place and the height of its planks). */
  readonly spears = new Set<number>();
  readonly onJetty = new Map<number, { dir: THREE.Vector3; groundM: number }>();

  private court(w: World, b: Building): Court {
    const key = `${b.levelCm}`, old = this.courts.get(b.id);
    if (old?.key === key) return old;
    const f = hutFrame(b), dir = new THREE.Vector3(...f.dir), z = new THREE.Vector3(...f.fwd), x = dir.clone().cross(z), k = lodgeScale(b, R)[0];
    let src = null as (typeof w.units.food.groves)[number] | null, bd = -1;
    for (const g of w.units.food.groves) {
      const d = (g.p[0] * dir.x + g.p[1] * dir.y + g.p[2] * dir.z) / SPHERE_UNITS;
      if (d > bd) { bd = d; src = g; }
    }
    const local = (p: readonly number[]): P2 => {
      const v = new THREE.Vector3(p[0], p[1], p[2]).normalize().sub(dir).multiplyScalar(R / k);
      return [v.dot(x), v.dot(z)];
    };
    const plants = (src?.plants ?? []).map((q) => ({ p: local(q.p), s: local(q.stand) })).filter((q) => Math.hypot(...q.p) > 1);
    const posts = src?.kind === FISHING ? FISH_POSTS : src?.kind === HUNTING || plants.length < 2 ? HUNT_POSTS
      : Array.from({ length: 9 }, (_, n): Post => {
          const a = plants[(n * 2) % plants.length], c = plants[(n * 2 + 1) % plants.length], off = n * 2 >= plants.length ? 0.55 : 0, by = (q: P2): P2 => [q[0] - q[1] * off * 0.2, q[1] + q[0] * off * 0.2];
          return { a: by(a.s), b: by(c.s), fa: a.p, fb: c.p, act: DO_GATHER, round: true };
        });
    const c = { key, posts, dir, x, z, k, level: b.levelCm / 100 };
    this.courts.set(b.id, c);
    return c;
  }

  private place(c: Court, at: P2, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(c.dir).addScaledVector(c.x, (at[0] * c.k) / R).addScaledVector(c.z, (at[1] * c.k) / R).normalize();
  }
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  /** The kind of Food Source someone is drawn working at now, or -1. */
  kindAt(w: World, u: Unit): number {
    return this.drawn.has(u.id) ? w.units.food.grove(w.units.food.sourceOf(u.hutId))?.kind ?? -1 : -1;
  }
  /** Per frame: `units` with everyone who works a Storehouse replaced by how they are drawn. */
  update(w: World, units: Unit[], sun: THREE.Vector3): void {
    this.spears.clear();
    this.onJetty.clear();
    const taken = new Map<number, number>();
    for (let i = 0; i < units.length; i++) {
      const u = units[i], S = u.eve === EVE_INSIDE ? w.units.staff.get(u.id) : undefined;
      if (!S || u.hutId !== S.store || u.way || u.walking) { this.drawn.delete(u.id); continue; }
      const b = w.buildings.byId(S.store);
      if (!b || b.state === DESTROYED || b.progress < PROGRESS_FULL || b.levelCm < 0) { this.drawn.delete(u.id); continue; }
      const c = this.court(w, b), day = c.dir.dot(sun) > 0.03;
      let d = this.drawn.get(u.id);
      if (!d || d.u !== u) this.drawn.set(u.id, (d = { u, as: Object.create(u) as Unit, slot: -1, tick: -1 }));
      const used = taken.get(b.id) ?? 0;
      if (d.slot < 0 || used & (1 << d.slot)) {
        // (One slot each: the first that nobody has or keeps.)
        const kept = [...this.drawn.values()].reduce((m, o) => (o !== d && o.slot >= 0 && w.units.staff.get(o.u.id)?.store === b.id ? m | (1 << o.slot) : m), used);
        d.slot = 0;
        while (kept & (1 << d.slot)) d.slot++;
      }
      taken.set(b.id, used | (1 << d.slot));
      const P = c.posts[d.slot % c.posts.length], as = d.as as unknown as { -readonly [K in keyof Unit]: Unit[K] };
      if (d.tick !== w.tick) {
        d.tick = w.tick;
        const q = postAt(P, w.tick + d.slot * 67), p = this.place(c, q.at, this.v), n = this.place(c, q.look, this.n), h = n.clone().sub(p);
        as.p = [p.x * SPHERE_UNITS, p.y * SPHERE_UNITS, p.z * SPHERE_UNITS];
        as.h = [h.x * 1e6, h.y * 1e6, h.z * 1e6];
        as.face = [n.x * SPHERE_UNITS, n.y * SPHERE_UNITS, n.z * SPHERE_UNITS];
        as.eve = 0;
        as.order = ORDER_GATHER;
        as.act = q.walking ? 0 : P.act;
        as.acting = !q.walking;
        as.walking = q.walking;
        as.running = false;
      }
      as.inside = !day;
      if (P.jetty) this.spears.add(u.id);
      units[i] = d.as;
    }
  }

  /** Where the feet of those on a jetty are, between two ticks (after update). */
  jetties(w: World, units: readonly Unit[], alpha: number): void {
    for (const u of units) {
      const d = this.drawn.get(u.id);
      if (!d || d.as !== u || !this.spears.has(u.id)) continue;
      const c = this.courts.get(w.units.staff.get(u.id)!.store)!, P = c.posts[d.slot % c.posts.length], t = w.tick - 1 + d.slot * 67;
      const a = postAt(P, t), b = postAt(P, t + 1);
      this.onJetty.set(u.id, { dir: this.place(c, [a.at[0] + (b.at[0] - a.at[0]) * alpha, a.at[1] + (b.at[1] - a.at[1]) * alpha], new THREE.Vector3()), groundM: c.level + JETTY_M });
    }
  }
}

/** The one-person canoes of traders who cross water. */
export class TradeBoats {
  private readonly tracks = new Map<number, { tick: number; p0: THREE.Vector3; p1: THREE.Vector3; h: THREE.Vector3; moved: number }>();
  readonly targets: HutTarget[] = [];
  /** Each paddler's place, for the units' view. */
  readonly seats = new Map<number, { dir: THREE.Vector3; groundM: number; face: THREE.Vector3; row: Row }>();

  update(units: readonly Unit[], tick: number, alpha: number, sees: (u: Unit) => boolean): void {
    this.targets.length = 0;
    this.seats.clear();
    for (const u of units) {
      if (!u.way || !u.wayWet) { this.tracks.delete(u.id); continue; }
      let t = this.tracks.get(u.id);
      if (!t) {
        const p = new THREE.Vector3(...u.p).normalize();
        this.tracks.set(u.id, (t = { tick, p0: p.clone(), p1: p, h: new THREE.Vector3(...u.h).normalize(), moved: tick }));
      } else if (t.tick !== tick) {
        t.tick = tick;
        t.p0.copy(t.p1);
        t.p1.set(u.p[0], u.p[1], u.p[2]).normalize();
        if (t.p1.distanceToSquared(t.p0) > 1e-12) t.moved = tick;
      }
      const dir = t.p0.clone().lerp(t.p1, alpha).normalize(), want = new THREE.Vector3(...u.h).normalize();
      t.h.lerp(want, 0.12).addScaledVector(dir, -t.h.dot(dir)).normalize();
      if (!sees(u)) continue;
      this.targets.push({ key: -3000000 - u.id, type: CANOE_T, dir: dir.toArray(), fwd: t.h.toArray(), levelM: 0.02, size: 0, fromSize: -1, progress: 1, finished: true, damage: 0, fire: 0, ruinS: -1, tribe: u.village % 4, use: 1, scale: [0.78, 0.56], moving: true });
      this.seats.set(u.id, { dir: dir.clone(), groundM: 0.02 + VK.canoeSeatY, face: dir.clone().addScaledVector(t.h, 4 / R).normalize().multiplyScalar(R), row: rowOf(u.id, u.id, t.moved, tick + alpha) });
    }
    for (const id of this.tracks.keys()) if (!units.some((u) => u.id === id)) this.tracks.delete(id);
  }
}
