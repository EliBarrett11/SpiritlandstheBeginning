/**
 * Step 146 (Elliott): herds to hunt. Pure, integer-only and deterministic, like the rest of src/sim.
 *
 * A herd grazes at one place for a while, then walks on to the next of its three places, round and round. Up to
 * HERD.hunters Kin of a tribe hunt together: at its side they bring one animal down, the rest run to the next place, and
 * the fallen one gives HERD.baskets baskets, carried to a Storehouse one by one. A herd of two or more slowly grows back;
 * one hunted out is followed by a new, smaller one after a while. Any tribe may hunt any herd.
 */
import { isqrt, SPHERE_UNITS } from './cube';
import { FOOD, HERD } from './economy';
import { NO_WAY } from './food';
import { woodUnits } from './wood';
import { EMBERLEAF, FROSTMOOR, GOLDGRASS, GREENWOOD, STONECROWN, SUNSCAR } from './planetSettings';

type V = [number, number, number];
const d2 = (a: readonly number[], b: readonly number[]): number => {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z;
};
const sq = (cm: number): number => woodUnits(cm) * woodUnits(cm);

/** The terrains that have herds, and what walks there (the renderer's animal). */
export const HERD_KINDS: Readonly<Record<number, 'deer' | 'antelope' | 'zebra' | 'caribou' | 'goat'>> = {
  [GREENWOOD]: 'deer', [SUNSCAR]: 'antelope', [GOLDGRASS]: 'zebra', [FROSTMOOR]: 'caribou', [EMBERLEAF]: 'deer', [STONECROWN]: 'goat',
};

/** What a herd is doing. */
export const HERD_GRAZE = 0;
export const HERD_WALK = 1;
export const HERD_RUN = 2;

export interface Beast {
  readonly id: number;
  readonly p: V;
  point: number;
  /** Where it is going (it stands there grazing once it has arrived). */
  readonly goal: V;
  /** Baskets left on it once it has fallen (-1: alive), and the tick it fell. */
  meat: number;
  fell: number;
  /** Ticks it has been in the water. */
  wet: number;
}

export interface Herd {
  readonly id: number;
  terrain: number;
  /** Its grazing places (grid points), and the one it is at or going to. */
  readonly places: readonly number[];
  at: number;
  readonly p: V;
  mode: number;
  /** The tick it walks on. */
  until: number;
  route: number[];
  /** The grid points it came by last. */
  readonly trail: number[];
  readonly beasts: Beast[];
  /** The animal being hunted (its id, 0 none), how far the hunters are with it, and the tick they last struck. */
  prey: number;
  hurt: number;
  struck: number;
  /** Unit ids of those hunting it or carrying from it. */
  readonly hunters: number[];
  /** Step 247: and each one's village. */
  readonly sides: number[];
  /** Ticks towards the next young one, or while there is none left, towards a new herd. */
  breed: number;
}

/** What the herds need to know about the world (the units' rules give it). */
export interface HerdGround {
  readonly graph: { readonly count: number; readonly pos: ArrayLike<number>; readonly nStart: ArrayLike<number>; readonly nList: ArrayLike<number>; nearest(p: readonly number[], near: number): number; locate(p: readonly number[]): number };
  villagePos(v: number): V;
  walkFrom(point: number): Int32Array;
  /** Whether an animal can stand at a point: dry, gentle, no tree, rock or building there. */
  open(point: number): boolean;
  /** Whether one can step from a point to its neighbour. */
  step(a: number, b: number): boolean;
  around(c: readonly number[], rCm: number, a: number): V;
  /** Step 204: how much of the land round a point can be built on (per cent of the Hut plots there). */
  roomAt(point: number): number;
  /** Step 204: eases the slopes round a point; put back as they were if `stays` says no. */
  ease(c: readonly number[], stays: () => boolean): boolean;
  /** Whether a Storehouse could stand near by (FOOD.siteCm away). */
  storeSite(p: readonly number[]): boolean;
  terrainAt(point: number): number;
  heightAt(point: number): number;
  /** Whether p (its nearest point given) is out of the water. */
  dry(p: readonly number[], point: number): boolean;
}

export class Herds {
  readonly list: Herd[] = [];
  private ground: HerdGround | null = null;
  private nextBeast = 1;
  /** Bumped when an animal falls, is born or is used up. */
  version = 0;

  herd(id: number): Herd | undefined {
    return id > 0 ? this.list[id - 1] : undefined;
  }
  static live(h: Herd): number {
    let n = 0;
    for (const b of h.beasts) if (b.meat < 0) n++;
    return n;
  }
  /** The baskets lying on its fallen animals. */
  static meat(h: Herd): number {
    let n = 0;
    for (const b of h.beasts) n += Math.max(0, b.meat);
    return n;
  }

  private pos(p: number): V {
    const g = this.ground!.graph;
    return [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  }

  /** Puts the herds down at the start of a match, about equally far from every side and away from the groves. */
  place(sides: readonly number[], w: HerdGround, groves: readonly { p: readonly number[]; owner: number }[]): void {
    this.ground = w;
    this.list.length = 0;
    if (sides.length < 2) return;
    const centres = sides.map((v) => w.villagePos(v));
    this.placeFor(centres, HERD.herds[Math.min(HERD.herds.length - 1, sides.length - 2)], w, groves);
    // On islands of their own: one each, where it can walk.
    if (!this.list.length) for (const c of centres) this.placeFor([c], this.list.length + 1, w, groves);
    this.version++;
  }

  /** Herds until there are `want`, where every one of these sides can walk to. */
  private placeFor(centres: readonly V[], want: number, w: HerdGround, groves: readonly { p: readonly number[]; owner: number }[]): void {
    const g = w.graph;
    // (Step 251: by the way on foot.)
    const foot = centres.map((c) => w.walkFrom(g.nearest(c, g.locate(c))).map((cm) => (cm < 0 ? NO_WAY : woodUnits(cm))));
    const minD = woodUnits(HERD.minCm);
    // (And 100 more where it is far off, for want of anything nearer: the far side of the planet is no use to anyone.)
    let side = centres.length > 1 ? Infinity : Math.trunc((woodUnits(HERD.aloneCm) * 100) / HERD.farPct);
    centres.forEach((c, k) => { for (let j = 0; j < k; j++) side = Math.min(side, foot[j][g.nearest(c, g.locate(c))]); });
    // How unequal its distances to the sides are (per cent of the longest), by point: 1000 where no herd can be.
    const uneven = new Int32Array(g.count).fill(1000);
    for (let p = 0; p < g.count; p++) {
      if (foot.some((f) => f[p] === NO_WAY) || w.heightAt(p) < HERD.minHeightCm) continue;
      let mn = Infinity, mx = 0;
      for (const f of foot) {
        const d = f[p];
        mn = Math.min(mn, d);
        mx = Math.max(mx, d);
      }
      if (mn >= minD) uneven[p] = Math.trunc(((mx - mn) * 100) / mx) + (mx * 100 <= side * HERD.farPct ? 0 : 100);
    }
    const bad = new Uint8Array(g.count);
    // Step 216 (Elliott: big contested places): first beside a shared grove, one herd each, where there is most room.
    for (const o of groves) {
      if (this.list.length >= want) break;
      if (o.owner >= 0) continue;
      const cand: number[] = [];
      for (let p = 0; p < g.count; p++) {
        const d = d2(this.pos(p), o.p);
        if (d >= sq(HERD.besideCm[0]) && d <= sq(HERD.besideCm[1]) && uneven[p] <= FOOD.fairPct + 8 && HERD_KINDS[w.terrainAt(p)]) cand.push(p);
      }
      cand.sort((a, b) => w.roomAt(b) - w.roomAt(a) || a - b);
      for (let k = 0, tries = 0; k < cand.length && tries < 12; k++) {
        if (bad[cand[k]]) continue;
        tries++;
        if (this.found(cand[k], FOOD.fairPct, uneven, groves)) break;
        const at = this.pos(cand[k]);
        for (const p of cand) if (d2(this.pos(p), at) < sq(400)) bad[p] = 1;
      }
    }
    // (Step 204: first where there is room for an outpost.)
    for (const [pct, room] of [0, 100].flatMap((f) => FOOD.roomPct.flatMap((r) => HERD.spreadPct.filter((x) => !r || x <= FOOD.fairPct).map((x) => [x + f, r])))) {
      if (this.list.length >= want) break;
      const cand: number[] = [];
      for (let p = 0; p < g.count; p++) if (uneven[p] <= pct && w.roomAt(p) >= room && HERD_KINDS[w.terrainAt(p)]) cand.push(p);
      let tries = 0;
      while (this.list.length < want && tries++ < 80) {
        const taken = [...groves.map((o) => o.p), ...this.list.map((h) => this.pos(h.places[0]))];
        let best = -1, bd = sq(HERD.apartCm);
        for (const p of cand) {
          if (bad[p]) continue;
          const at = this.pos(p);
          let d = Infinity;
          for (const o of taken) d = Math.min(d, d2(at, o));
          if (d > bd) { bd = d; best = p; }
        }
        if (best < 0) break;
        if (this.found(best, pct, uneven, groves)) continue;
        // Not here, nor right beside it.
        const at = this.pos(best);
        for (const p of cand) if (d2(this.pos(p), at) < sq(600)) bad[p] = 1;
      }
    }
  }

  /** A herd at grid point `at`, if a Storehouse and its three places find room there. */
  private found(at: number, pct: number, uneven: Int32Array, groves: readonly { p: readonly number[] }[]): boolean {
    const w = this.ground!;
    let places: number[] | null = null;
    w.ease(this.pos(at), () => (places = w.open(at) && w.storeSite(this.pos(at)) ? this.places(at, pct, uneven, groves) : null) !== null);
    if (!places) return false;
    const h: Herd = {
      id: this.list.length + 1, terrain: w.terrainAt(at), places, at: 0, p: this.pos(at), mode: HERD_GRAZE, until: HERD.grazeTicks + this.list.length * 170,
      route: [], trail: [], beasts: [], prey: 0, hurt: 0, struck: -1, hunters: [], sides: [], breed: 0,
    };
    for (let k = 0; k < HERD.max; k++) this.born(h);
    this.list.push(h);
    return true;
  }

  /** A herd's three places: its first, and two more HERD.legCm away that it can walk to, far from each other. */
  private places(first: number, pct: number, uneven: Int32Array, groves: readonly { p: readonly number[] }[]): number[] | null {
    const w = this.ground!, g = w.graph, out = [first];
    const lo = sq(HERD.legCm[0]), hi = sq(HERD.legCm[1]), off = sq(HERD.groveCm);
    while (out.length < HERD.places) {
      let best = -1, bd = -1;
      for (let p = 0; p < g.count; p++) {
        if (uneven[p] > pct + HERD.placePct) continue;
        const at = this.pos(p);
        let mn = Infinity, mx = 0;
        for (const o of out) {
          const d = d2(at, this.pos(o));
          mn = Math.min(mn, d);
          mx = Math.max(mx, d);
        }
        if (mn < lo || mx > hi || mn <= bd || groves.some((o) => d2(at, o.p) < off) || !w.open(p)) continue;
        bd = mn;
        best = p;
      }
      if (best < 0 || !this.route(out[out.length - 1], best).length) return null;
      out.push(best);
    }
    return this.route(out[out.length - 1], first).length ? out : null;
  }

  /** The grid points from one place to another the short way, clear of trees and buildings if there is such a way; empty if none. */
  private route(from: number, to: number): number[] {
    const w = this.ground!, g = w.graph;
    for (const clear of [true, false]) {
      const back = new Int32Array(g.count).fill(-1);
      const q = [from];
      back[from] = from;
      for (let n = 0; n < q.length && q.length < HERD.routePoints && back[to] < 0; n++) {
        const a = q[n];
        for (let k = g.nStart[a]; k < g.nStart[a + 1]; k++) {
          const b = g.nList[k];
          if (back[b] >= 0 || !w.step(a, b) || w.heightAt(b) < HERD.wadeCm || !w.dry(this.pos(b), b) || (clear && b !== to && !w.open(b))) continue;
          back[b] = a;
          q.push(b);
        }
      }
      if (back[to] < 0) continue;
      const out = [to];
      for (let p = to; p !== from; p = back[p]) out.push(back[p]);
      return out.reverse();
    }
    return [];
  }

  /** A mixed number from a few others: which way an animal strays, and when (no random state to keep). */
  private static mix(a: number, b: number, c = 0): number {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 1, 0x27d4eb2f);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return (h ^ (h >>> 13)) >>> 0;
  }

  /** A spot by the herd's middle for one animal (salt: another each time). */
  private spot(h: Herd, id: number, salt: number, rCm: number): V {
    const w = this.ground!;
    for (let k = 0; k < 4; k++) {
      const m = Herds.mix(id, salt, k);
      const q = w.around(h.p, 150 + (m % rCm), (m >>> 12) % 60);
      const at = w.graph.nearest(q, w.graph.locate(q));
      if (w.open(at) && w.dry(q, at)) return q;
    }
    return [h.p[0], h.p[1], h.p[2]];
  }

  private born(h: Herd): void {
    const id = this.nextBeast++, p = this.spot(h, id, 0, HERD.roamCm), g = this.ground!.graph;
    h.beasts.push({ id, p: [p[0], p[1], p[2]], point: g.nearest(p, g.locate(p)), goal: [p[0], p[1], p[2]], meat: -1, fell: 0, wet: 0 });
    this.version++;
  }

  /** Off to its next place, walking or (frightened) running. */
  private leave(h: Herd, run: boolean, tick: number): void {
    const g = this.ground!.graph;
    const from = g.nearest(h.p, g.locate(h.p));
    for (let k = 1; k <= h.places.length; k++) {
      const next = (h.at + k) % h.places.length;
      if (h.places[next] === from) continue;
      const r = this.route(from, h.places[next]);
      if (!r.length) continue;
      h.at = next;
      h.route = r;
      h.trail.length = 0;
      h.trail.push(from);
      h.mode = run ? HERD_RUN : HERD_WALK;
      return;
    }
    // Shut in (walls of buildings, or water all round): it stays.
    h.mode = HERD_GRAZE;
    h.until = tick + HERD.grazeTicks;
  }

  /** Moves p towards goal by at most `units`; true once there. */
  private static go(p: V, goal: readonly number[], units: number): boolean {
    const l = isqrt(d2(p, goal));
    if (l <= units) {
      p[0] = goal[0]; p[1] = goal[1]; p[2] = goal[2];
      return true;
    }
    const x = p[0] + Math.trunc(((goal[0] - p[0]) * units) / l), y = p[1] + Math.trunc(((goal[1] - p[1]) * units) / l), z = p[2] + Math.trunc(((goal[2] - p[2]) * units) / l);
    const r = isqrt(x * x + y * y + z * z);
    p[0] = Math.trunc((x * SPHERE_UNITS) / r); p[1] = Math.trunc((y * SPHERE_UNITS) / r); p[2] = Math.trunc((z * SPHERE_UNITS) / r);
    return false;
  }

  /** Each tick. */
  step(tick: number): void {
    const w = this.ground;
    if (!w) return;
    for (const h of this.list) {
      const live = Herds.live(h);
      // Young ones; or, hunted out, a new herd at another of its places.
      if (live >= 2 && live < HERD.max) {
        if (++h.breed >= HERD.breedTicks) {
          h.breed = 0;
          this.born(h);
        }
      } else if (live < 2) {
        if (++h.breed >= HERD.newTicks) {
          h.breed = 0;
          if (!live) {
            h.at = (h.at + 1) % h.places.length;
            const p = this.pos(h.places[h.at]);
            h.p[0] = p[0]; h.p[1] = p[1]; h.p[2] = p[2];
            h.mode = HERD_GRAZE;
            h.until = tick + HERD.grazeTicks;
          }
          while (Herds.live(h) < HERD.newSize) this.born(h);
        }
      } else h.breed = 0;
      // The hunt.
      if (h.prey) {
        const b = h.beasts.find((x) => x.id === h.prey && x.meat < 0);
        if (!b) {
          h.prey = 0;
          h.hurt = 0;
        } else if (h.hurt >= HERD.killWork) {
          b.meat = HERD.baskets;
          b.fell = tick;
          h.prey = 0;
          h.hurt = 0;
          this.version++;
          this.leave(h, true, tick);
        } else if (tick - h.struck > HERD.loseTicks) {
          h.prey = 0;
          h.hurt = 0;
        }
      }
      // The herd's middle: grazing, or on its way.
      const units = woodUnits(h.mode === HERD_RUN ? HERD.runCm : HERD.walkCm);
      if (h.mode === HERD_GRAZE) {
        if (live && tick >= h.until && !h.hurt) this.leave(h, false, tick);
      } else {
        const to = h.route[0];
        if (to === undefined) {
          h.mode = HERD_GRAZE;
          h.until = tick + HERD.grazeTicks + (Herds.mix(h.id, tick) % HERD.grazeTicks);
        } else if (Herds.go(h.p, this.pos(to), units)) {
          h.trail.push(to);
          if (h.trail.length > HERD.trail) h.trail.shift();
          h.route.shift();
        }
      }
      this.move(h, tick);
      // What nobody fetches is gone after a while.
      for (let k = h.beasts.length - 1; k >= 0; k--) {
        const b = h.beasts[k];
        b.wet = w.dry(b.p, b.point) ? 0 : b.wet + 1;
        if (b.meat === 0 || (b.meat > 0 && tick - b.fell > HERD.rotTicks) || b.wet > HERD.swimTicks) {
          h.beasts.splice(k, 1);
          this.version++;
        }
      }
    }
  }

  private move(h: Herd, tick: number): void {
    const w = this.ground!, g = w.graph;
    for (const b of h.beasts) {
      if (b.meat >= 0 || (b.id === h.prey && h.hurt > 0)) continue;
      let cm: number = HERD.strayCm;
      if (h.mode === HERD_GRAZE) {
        // A few steps to fresh grass now and then.
        if ((tick + b.id * 37) % HERD.strayTicks === 0 || d2(b.goal, h.p) > sq(HERD.roamCm + 400)) {
          const q = this.spot(h, b.id, tick, HERD.roamCm);
          b.goal[0] = q[0]; b.goal[1] = q[1]; b.goal[2] = q[2];
        }
        if (d2(b.p, h.p) > sq(HERD.roamCm + 300)) cm = HERD.walkCm * 2;
      } else {
        // On the way each keeps its own place in the herd.
        const m = Herds.mix(b.id, 7), q = w.around(h.p, 100 + (m % 420), (m >>> 12) % 60);
        b.goal[0] = q[0]; b.goal[1] = q[1]; b.goal[2] = q[2];
        cm = Math.trunc(((h.mode === HERD_RUN ? HERD.runCm : HERD.walkCm) * (d2(b.p, q) > sq(400) ? 130 : 105)) / 100);
      }
      const from: V = [b.p[0], b.p[1], b.p[2]];
      Herds.go(b.p, b.goal, woodUnits(cm));
      const pt = g.nearest(b.p, b.point);
      if (w.dry(b.p, pt) && (h.mode !== HERD_GRAZE || pt === b.point || w.open(pt))) {
        b.point = pt;
        continue;
      }
      // Water, a tree or a building in the way: grazing it stays where it was, on the march it keeps to the herd's trail,
      // which goes round them. One left far behind goes straight through.
      const far = b.wet > 0 || d2(from, h.p) > sq(HERD.farCm);
      b.p[0] = from[0]; b.p[1] = from[1]; b.p[2] = from[2];
      if (h.mode === HERD_GRAZE && !far) { b.goal[0] = from[0]; b.goal[1] = from[1]; b.goal[2] = from[2]; continue; }
      let k = 0;
      for (let t = 1; t < h.trail.length; t++) if (d2(this.pos(h.trail[t]), from) <= d2(this.pos(h.trail[k]), from)) k = t;
      const next = !far && k + 1 < h.trail.length ? this.pos(h.trail[k + 1]) : h.p;
      Herds.go(b.p, next, woodUnits(cm));
      const by = g.nearest(b.p, b.point);
      if (far || w.dry(b.p, by)) b.point = by;
      else { b.p[0] = from[0]; b.p[1] = from[1]; b.p[2] = from[2]; }
    }
  }

  // ---------------------------------------------------------------- what the hunters ask
  /** Whether a herd takes one more hunter of village v. */
  room(h: Herd, v: number): boolean {
    let n = 0;
    for (const s of h.sides) if (s === v) n++;
    return n < HERD.hunters;
  }
  /** Joins a unit to the hunt; false if its side's party is full. */
  join(h: Herd, id: number, v: number): boolean {
    if (h.hunters.includes(id)) return true;
    if (!this.room(h, v)) return false;
    h.hunters.push(id);
    h.sides.push(v);
    return true;
  }
  leaveHunt(h: Herd | undefined, id: number): void {
    const k = h ? h.hunters.indexOf(id) : -1;
    if (k < 0) return;
    h!.hunters.splice(k, 1);
    h!.sides.splice(k, 1);
  }
  /** The fallen animal nearest to p with a basket on it, or undefined. */
  fallen(h: Herd, p: readonly number[]): Beast | undefined {
    let best: Beast | undefined, bd = Infinity;
    for (const b of h.beasts) if (b.meat > 0 && d2(b.p, p) < bd) { best = b; bd = d2(b.p, p); }
    return best;
  }
  /** The animal the party is after: the one it already hunts, else the nearest to p. */
  quarry(h: Herd, p: readonly number[], tick: number): Beast | undefined {
    const now = h.beasts.find((b) => b.id === h.prey && b.meat < 0);
    if (now) {
      h.struck = tick;
      return now;
    }
    let best: Beast | undefined, bd = Infinity;
    for (const b of h.beasts) if (b.meat < 0 && !b.wet && d2(b.p, p) < bd) { best = b; bd = d2(b.p, p); }
    if (best) {
      h.prey = best.id;
      h.hurt = 0;
      h.struck = tick;
    }
    return best;
  }
  /** A hunter at its side, each tick. */
  strike(h: Herd, tick: number): void {
    h.hurt++;
    h.struck = tick;
  }
  /** A basket cut from a fallen animal: false if there is none left on it. */
  cut(h: Herd, id: number): boolean {
    const b = h.beasts.find((x) => x.id === id);
    if (!b || b.meat <= 0) return false;
    b.meat--;
    this.version++;
    return true;
  }

  checksum(mix: (v: number) => void): void {
    for (const h of this.list) {
      mix(h.at); mix(h.p[0]); mix(h.p[1]); mix(h.p[2]); mix(h.mode); mix(h.until); mix(h.prey); mix(h.hurt); mix(h.breed); mix(h.beasts.length);
      for (const b of h.beasts) { mix(b.id); mix(b.p[0]); mix(b.p[1]); mix(b.p[2]); mix(b.meat); }
      for (const id of h.hunters) mix(id);
    }
  }
}
