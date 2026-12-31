/**
 * Step 14c: sight and the fog of war. Pure, integer-only, deterministic.
 *
 * Each tribe sees the grid points (about 3 m apart) near its people and buildings: a flood over the point graph from
 * each source's point, out to its sight radius (straight-line distance, no line of sight: hills do not block). What a
 * tribe has ever seen stays explored. One tribe is redone a tick in turn (each every VISION.every ticks, 0.4 s), so the
 * cost is spread. The rules do not read it yet (the drawing does; the computer rival will); it is derived from the
 * world, so it is not part of the checksum.
 */
import { SPHERE_UNITS } from './cube';
import { PLANET_RADIUS_M } from './planetConstants';

const unitsFromM = (m: number): number => Math.floor((m * SPHERE_UNITS) / PLANET_RADIUS_M);

export const VISION = {
  /** Ticks between two passes of one tribe (one tribe a tick). */
  every: 4,
  tribes: 4,
  /** Sight radii, metres. */
  kinM: 18,
  warriorM: 22,
  callerM: 30,
  /** Step 154: a Shade, and one settled on its Lookout (hidden, standing still). */
  shadeM: 35,
  lookoutM: 50,
  hutM: 16,
  lodgeM: 18,
  circleM: 26,
  /** Step 14d: a finished Watch Tower, and the warrior on its platform. */
  towerM: 45,
  /** A Storehouse's own lookout sees a little less far. */
  storeM: 38,
} as const;

/** What vision needs of the point graph (units.ts PointGraph). */
export interface VisionGraph {
  readonly count: number;
  readonly pos: Int32Array;
  readonly nStart: Int32Array;
  readonly nList: Int32Array;
}

/** Something that sees: its grid point, its exact position (sphere units), its tribe and its sight (metres). */
export interface Eye {
  point: number;
  p: readonly number[];
  tribe: number;
  sightM: number;
  /** Step 157: how far it sees a lantern in the dark, metres (people and Watch Towers; left out: no further than its sight). */
  glowM?: number;
}

/** Step 157: a lantern carried in the dark: other tribes see it, and the ground right round it, from Eye.glowM away. */
export interface Glow {
  point: number;
  p: readonly number[];
  tribe: number;
  /** What its light shows round it, metres. */
  ringM: number;
}

export class Vision {
  /** Per tribe, per point: 1 seen now. */
  readonly visible: Uint8Array[];
  /** Per tribe, per point: 1 ever seen. */
  readonly explored: Uint8Array[];
  /** Per tribe: bumped each time its sight is redone (the drawing repaints when it changes). */
  readonly version: number[];
  /** Points flooded in the last pass (for the speed check). */
  lastVisits = 0;
  private readonly stamp: Int32Array;
  private readonly queue: Int32Array;
  private stampNow = 0;
  /** Per point: the widest sight already flooded from it this pass (a second eye on the same point with no more sight is skipped). */
  private readonly srcStamp: Int32Array;
  private readonly srcR: Int32Array;
  private srcNow = 0;
  /**
   * Step 45 (cost only, same result): which flood of this pass reached each point (own, valid when ownAt is this
   * pass), and each flood's centre and reach. An eye on a point some flood reached, whose whole circle lies inside
   * that flood's circle, can only reach points that flood already reached: it is skipped.
   */
  private readonly own: Int32Array;
  private readonly ownAt: Int32Array;
  private fp: number[] = [];
  private fr: number[] = [];
  /** Tools: false floods every eye (to check the skip changes nothing). */
  static skipCovered = true;

  constructor(private readonly g: VisionGraph) {
    const n = g.count;
    this.visible = Array.from({ length: VISION.tribes }, () => new Uint8Array(n));
    this.explored = Array.from({ length: VISION.tribes }, () => new Uint8Array(n));
    this.version = new Array(VISION.tribes).fill(0);
    this.stamp = new Int32Array(n);
    this.queue = new Int32Array(n);
    this.srcStamp = new Int32Array(n);
    this.srcR = new Int32Array(n);
    this.own = new Int32Array(n);
    this.ownAt = new Int32Array(n);
  }

  /** Per tick: redo one tribe's sight (tick % every), from the eyes given (all tribes'; others are skipped). */
  step(tick: number, eyes: () => readonly Eye[], glows: () => readonly Glow[] = () => []): void {
    const t = tick % VISION.every;
    if (t >= VISION.tribes) return;
    this.redo(t, eyes(), glows());
  }

  /** Redo one tribe's sight now. */
  redo(tribe: number, eyes: readonly Eye[], glows: readonly Glow[] = []): void {
    const vis = this.visible[tribe], exp = this.explored[tribe];
    vis.fill(0);
    this.srcNow++;
    this.fp.length = 0;
    this.fr.length = 0;
    let visits = 0;
    for (const e of eyes) {
      if (e.tribe !== tribe || e.point < 0) continue;
      const r = unitsFromM(e.sightM);
      if (this.srcStamp[e.point] === this.srcNow && this.srcR[e.point] >= r) continue;
      if (Vision.skipCovered && this.ownAt[e.point] === this.srcNow) {
        const f = this.own[e.point], R = this.fr[f];
        const dx = e.p[0] - this.fp[f * 3], dy = e.p[1] - this.fp[f * 3 + 1], dz = e.p[2] - this.fp[f * 3 + 2];
        if (R >= r && dx * dx + dy * dy + dz * dz <= (R - r) * (R - r)) continue;
      }
      this.srcStamp[e.point] = this.srcNow;
      this.srcR[e.point] = r;
      this.fp.push(e.p[0], e.p[1], e.p[2]);
      this.fr.push(r);
      visits += this.flood(e.point, e.p, r * r, vis);
    }
    // Step 157: other tribes' lanterns in the dark within reach of an eye that would miss them otherwise.
    for (const l of glows) {
      if (l.tribe === tribe || l.point < 0 || vis[l.point]) continue;
      for (const e of eyes) {
        if (e.tribe !== tribe || !e.glowM) continue;
        const r = unitsFromM(e.glowM);
        const dx = e.p[0] - l.p[0], dy = e.p[1] - l.p[1], dz = e.p[2] - l.p[2];
        if (dx * dx + dy * dy + dz * dz > r * r) continue;
        const q = unitsFromM(l.ringM);
        visits += this.flood(l.point, l.p, q * q, vis);
        break;
      }
    }
    for (let k = 0; k < vis.length; k++) if (vis[k]) exp[k] = 1;
    this.version[tribe]++;
    this.lastVisits = visits;
  }

  /** Whether a tribe sees a point now / has ever seen it. */
  sees(tribe: number, point: number): boolean {
    return point >= 0 && this.visible[tribe][point] === 1;
  }
  knows(tribe: number, point: number): boolean {
    return point >= 0 && this.explored[tribe][point] === 1;
  }

  /** Marks every point within r2 (squared sphere units) of p reached from `start` over the graph; returns the points visited. */
  private flood(start: number, p: readonly number[], r2: number, vis: Uint8Array): number {
    const { pos, nStart, nList } = this.g;
    if (++this.stampNow >= 0x7fffffff) {
      this.stamp.fill(0);
      this.stampNow = 1;
    }
    const s = this.stampNow;
    const own = this.own, ownAt = this.ownAt, f = this.fr.length - 1, now = this.srcNow;
    let head = 0, tail = 0;
    this.queue[tail++] = start;
    this.stamp[start] = s;
    vis[start] = 1;
    own[start] = f;
    ownAt[start] = now;
    while (head < tail) {
      const a = this.queue[head++];
      for (let k = nStart[a]; k < nStart[a + 1]; k++) {
        const b = nList[k];
        if (this.stamp[b] === s) continue;
        this.stamp[b] = s;
        const x = pos[b * 3] - p[0], y = pos[b * 3 + 1] - p[1], z = pos[b * 3 + 2] - p[2];
        if (x * x + y * y + z * z > r2) continue;
        vis[b] = 1;
        own[b] = f;
        ownAt[b] = now;
        this.queue[tail++] = b;
      }
    }
    return tail;
  }
}
