/**
 * The herds that graze by the hunting sources (step 146; no longer hunted by anyone's order since the Food web: who works
 * at a Storehouse there is drawn hunting). Pure, integer-only and deterministic, like the rest of src/sim.
 *
 * A herd grazes at one place for a while, then walks on to the next of its places, round and round.
 */
import { isqrt, SPHERE_UNITS } from './cube';
import { HERD } from './economy';
import { HUNTING } from './web';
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
  /** Ticks it has been in the water. */
  wet: number;
}

export interface Herd {
  /** The number of the Food Source it grazes round. */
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
  /** Ticks towards the next young one, or while there is none left, towards a new herd. */
  breed: number;
}

/** What the herds need to know about the world (the units' rules give it). */
export interface HerdGround {
  readonly graph: { readonly count: number; readonly pos: ArrayLike<number>; readonly nStart: ArrayLike<number>; readonly nList: ArrayLike<number>; nearest(p: readonly number[], near: number): number; locate(p: readonly number[]): number };
  /** Whether an animal can stand at a point: dry, gentle, no tree, rock or building there. */
  open(point: number): boolean;
  /** Whether one can step from a point to its neighbour. */
  step(a: number, b: number): boolean;
  around(c: readonly number[], rCm: number, a: number): V;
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
    return h.beasts.length;
  }
  private pos(p: number): V {
    const g = this.ground!.graph;
    return [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  }

  /** A herd by each hunting source, at the start of a match (none where it finds no places to graze). */
  place(sources: readonly { id: number; p: readonly number[]; kind: number }[], w: HerdGround): void {
    this.ground = w;
    this.list.length = 0;
    const g = w.graph;
    for (const o of sources) {
      if (o.kind !== HUNTING) continue;
      // Places round the source, apart from each other, that it can walk between.
      const lo = sq(HERD.legCm[0]), hi = sq(HERD.legCm[1]), out: number[] = [];
      const cand: number[] = [];
      for (let p = 0; p < g.count; p++) {
        const d = d2(this.pos(p), o.p);
        if (d >= lo && d <= hi && w.heightAt(p) >= HERD.minHeightCm && w.open(p)) cand.push(p);
      }
      const near = cand.map(() => Number.MAX_SAFE_INTEGER);
      while (out.length < HERD.places) {
        let b = -1;
        for (let k = 0; k < cand.length; k++) if (near[k] > 0 && (b < 0 || near[k] > near[b])) b = k;
        if (b < 0 || (out.length && near[b] < lo)) break;
        const p = cand[b];
        if (out.length && !this.route(out[out.length - 1], p).length) { near[b] = 0; continue; }
        out.push(p);
        for (let k = 0; k < cand.length; k++) near[k] = Math.min(near[k], d2(this.pos(cand[k]), this.pos(p)));
      }
      if (!out.length) continue;
      // (What walks there: a terrain without grazers of its own has deer.)
      const t = w.terrainAt(out[0]);
      const h: Herd = {
        id: o.id, terrain: HERD_KINDS[t] ? t : 0, places: out, at: 0, p: this.pos(out[0]), mode: HERD_GRAZE, until: HERD.grazeTicks + this.list.length * 170,
        route: [], trail: [], beasts: [], breed: 0,
      };
      for (let k = 0; k < HERD.max; k++) this.born(h);
      this.list.push(h);
    }
    this.version++;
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
    h.beasts.push({ id, p: [p[0], p[1], p[2]], point: g.nearest(p, g.locate(p)), goal: [p[0], p[1], p[2]], wet: 0 });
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
      // The herd's middle: grazing, or on its way.
      const units = woodUnits(h.mode === HERD_RUN ? HERD.runCm : HERD.walkCm);
      if (h.mode === HERD_GRAZE) {
        if (live && tick >= h.until) this.leave(h, false, tick);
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
      for (let k = h.beasts.length - 1; k >= 0; k--) {
        const b = h.beasts[k];
        b.wet = w.dry(b.p, b.point) ? 0 : b.wet + 1;
        if (b.wet > HERD.swimTicks) {
          h.beasts.splice(k, 1);
          this.version++;
        }
      }
    }
  }

  private move(h: Herd, tick: number): void {
    const w = this.ground!, g = w.graph;
    for (const b of h.beasts) {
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

  checksum(mix: (v: number) => void): void {
    for (const h of this.list) {
      mix(h.at); mix(h.p[0]); mix(h.p[1]); mix(h.p[2]); mix(h.mode); mix(h.until); mix(h.breed); mix(h.beasts.length);
      for (const b of h.beasts) { mix(b.id); mix(b.p[0]); mix(b.p[1]); mix(b.p[2]); }
    }
  }
}
