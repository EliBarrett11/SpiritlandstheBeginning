/**
 * Level Ground's look: she calms the land like water. Peaceful, but heavy: no shake.
 * As she sweeps her staff level, light winds along it; as she presses it down the light sinks into the soil and races
 * under the grass to the spot as glowing roots. There the turf wakes: seams of light open, the grass shivers, stones and
 * crumbs of earth rise to the knee and hang. Then the rules' ground flows, and slow swells of real earth run out from the
 * middle over it (swell.ts: the terrain itself, the grass and people's feet), torn dark along their crests. As the last
 * reaches the rim everything drops at once and dust rolls out low. A pattern of rings and paw prints is left pressed and
 * glowing in the flat turf, and fades.
 *
 * Every number and colour is in LEVEL_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { daylight } from './boltFx';
import { Debris } from './debris';
import type { FireSource } from './fireLight';
import { LEVEL_LOOK, lookColour, lookNum } from './spellLooks';
import { SpiritFire } from './spiritFire';
import { setSwells, type Swell, WAVES } from './swell';
import { R } from './terrainMath';

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag: number, up: number) => void;

/** A Level Ground the rules have: centre; seconds since the ground began to move; when it is done (s); the flat middle's
 *  radius and the whole reach (m); whether a building stands on it (the swells run low there). */
export interface LevelNow { id: number; at: THREE.Vector3; t: number; last: number; r: number; outer: number; home: boolean }
/** Her cast: her staff's stone and foot, where the spell goes, seconds into it, when she presses it down (s), and the spell's flat middle and reach (m). */
export interface LevelCast { id: number; stone: THREE.Vector3; foot: THREE.Vector3; to: THREE.Vector3; t: number; cue: number; r: number; outer: number }

interface Lev { id: number; at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; t: number; last: number; r: number; outer: number; high: number; dropped: boolean; dust: number; mote: number; crumb: number; swell: Swell }
interface Root { pts: THREE.Vector3[]; run: number[]; seed: number; t: number; delay: number }
interface Staff { stone: THREE.Vector3; foot: THREE.Vector3; t: number; cue: number; gone: number; seen: boolean; rooted: boolean; seed: number; past: { stone: THREE.Vector3; foot: THREE.Vector3; t: number }[]; pool: number; feet: THREE.Vector3 }

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
export const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

/** Where each swell's crest is and how high (m), t s into a spell that is done at `last`: all of them have run out by then. */
export function swellRings(t: number, last: number, outer: number, high: number, time: number, gap: number): [number, number][] {
  const out: [number, number][] = [];
  // (In step with the rules' ground, whatever they make of its time.)
  const fit = last / (time + gap * (WAVES - 1));
  for (let k = 0; k < WAVES; k++) {
    const f = (t / fit - k * gap) / time;
    if (f <= 0 || f >= 1) { out.push([0, 0]); continue; }
    out.push([f * outer, high * smooth(0, 0.22, f) * (1 - smooth(0.8, 1, f)) * (1 - 0.14 * k)]);
  }
  return out;
}

export class LevelFx {
  readonly group = new THREE.Group();
  /** For the tools: what is at work. */
  readonly counts = { levels: 0, roots: 0 };
  private readonly flame: SpiritFire;
  private readonly debris: Debris;
  private readonly levels = new Map<number, Lev>();
  private readonly staffs = new Map<number, Staff>();
  private roots: Root[] = [];
  private readonly tint: THREE.Color;
  private readonly soil: THREE.Color;
  private readonly lit = new THREE.Color();
  private time = 0;

  constructor(private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'level-ground';
    const L = LEVEL_LOOK, g = this.n('glow');
    this.tint = lookColour(L.ringColour).clone().multiplyScalar(g);
    this.soil = lookColour(L.soilColour).clone();
    this.flame = new SpiritFire('level-light', { core: lookColour(L.coreColour).clone().multiplyScalar(g * 6), tint: this.tint.clone(), deep: lookColour(L.deepColour).clone().multiplyScalar(g * 0.7) }, 1600);
    this.debris = new Debris('level', lookColour(L.earthColour), lookColour(L.dustColour), lookColour(L.grassColour), this.tint.clone().multiplyScalar(0.5), ground);
    this.group.add(this.debris.group, this.flame.mesh);
  }

  private n(k: string): number {
    return lookNum(LEVEL_LOOK, k);
  }

  private onGround(p: THREE.Vector3, lift: number): THREE.Vector3 {
    p.normalize();
    return p.multiplyScalar(R + this.ground(p.x, p.y, p.z) + lift);
  }

  private flat(L: Lev, a: number, r: number, lift: number): THREE.Vector3 {
    return this.onGround(L.at.clone().addScaledVector(L.e1, Math.cos(a) * r).addScaledVector(L.e2, Math.sin(a) * r), lift);
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, levels: readonly LevelNow[], casts: readonly LevelCast[], fireSrc: FireSource[]): void {
    this.time += dt;
    const day = daylight();
    this.debris.day = day;
    this.flame.begin(camera, this.time);
    this.cast(dt, casts, fireSrc);
    this.drawRoots(dt);
    const seen = new Set<number>();
    for (const q of levels) {
      seen.add(q.id);
      let L = this.levels.get(q.id);
      if (!L) this.levels.set(q.id, (L = this.begin(q)));
      L.t = q.t;
      L.last = q.last;
    }
    const swells: Swell[] = [];
    // The turf at the spot stirs as she casts: that is the warning.
    for (const c of casts) {
      const k = this.n('early') * smooth(0.3, c.cue, c.t);
      if (k <= 0) continue;
      const at = this.onGround(c.to.clone(), 0);
      swells.push({ at, e1: new THREE.Vector3(0, 1, 0).cross(at).normalize(), outer: c.outer, flat: c.r, rings: [], seams: k * this.n('seams'), shiver: k, mark: 0, press: 0, drawn: 0 });
    }
    for (const [id, L] of this.levels) {
      // The rules let it go when the ground is done: carry its clock on for the pattern.
      if (!seen.has(id)) L.t += dt;
      if (L.t > L.last + this.n('markTime')) { this.levels.delete(id); continue; }
      this.one(L, dt, fireSrc);
      swells.push(L.swell);
    }
    // (Softer by night: against the dark, the full light would burn out to white.)
    setSwells(swells, this.time, this.lit.copy(this.tint).multiplyScalar(this.n('nightGlow') + (1 - this.n('nightGlow')) * day), this.soil);
    this.debris.update(dt, camera);
    this.flame.end();
    this.counts.levels = this.levels.size;
    this.counts.roots = this.roots.length;
  }

  private begin(q: LevelNow): Lev {
    const at = this.onGround(q.at.clone(), 0), up = at.clone().normalize();
    const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
    // (Low under homes, whose floors do not roll.)
    const high = this.n('swell') * (q.home ? 0.25 : 1);
    if (q.t < q.last - 1) this.debris.hang(at, q.outer * 0.92, Math.round(this.n('stones')), this.n('stoneHigh'), Math.max(0.2, q.last - q.t), 9);
    const swell: Swell = { at, e1, outer: q.outer, flat: q.r, rings: [], seams: 0, shiver: 0, mark: 0, press: 0, drawn: 0 };
    return { id: q.id, at, up, e1, e2, t: q.t, last: q.last, r: q.r, outer: q.outer, high, dropped: false, dust: 0, mote: 0, crumb: 0, swell };
  }

  private one(L: Lev, dt: number, fireSrc: FireSource[]): void {
    const { t, last, up, swell: S } = L, moving = t < last, after = t - last;
    // The middle goes up or down with the rules' ground.
    this.onGround(L.at, 0);
    S.rings = moving ? swellRings(t, last, L.outer, L.high, this.n('swellTime'), this.n('swellGap')) : [];
    const early = this.n('early'), wake = (early + (1 - early) * smooth(0, 0.45, t)) * (1 - smooth(last - 0.15, last + 0.25, t));
    S.seams = this.n('seams') * wake;
    S.shiver = this.n('shiver') * (early + (1 - early) * smooth(0, 0.2, t)) * (1 - smooth(0.7, 1.6, t));
    const end = this.n('markTime');
    S.drawn = after > 0 ? 1.12 * smooth(0, this.n('markDraw'), after) : 0;
    S.press = after > 0 ? smooth(0, 0.12, after) * (1 - smooth(end * 0.55, end, after)) : 0;
    S.mark = after > 0 ? this.n('markGlow') * (0.85 + 0.15 * Math.sin(after * 4)) * (1 - smooth(end * 0.4, end * 0.95, after)) : 0;
    if (moving) {
      // Crumbs tossed and dust smoking off the crests.
      for (const [r, h] of S.rings) {
        if (h < 0.12) continue;
        L.crumb += (dt * this.n('crumbs') * r) / 6;
        for (; L.crumb >= 1; L.crumb--) this.debris.burst(this.flat(L, Math.random() * 6.283, r + 0.4, h * 0.8), 0.3, 2, Math.random() < 0.4 ? 1 : 0, 1.9, 3.5, 0, 1);
        L.dust += (dt * this.n('crestDust')) / WAVES;
        for (; L.dust >= 1; L.dust--) this.debris.skirt(this.flat(L, Math.random() * 6.283, r, h * 0.7), 0.3, 1, 1.1, this.n('dustSize') * 0.7, 0.38);
      }
    } else if (!L.dropped) {
      L.dropped = true;
      // (Seen late, long after it settled: nothing left to throw.)
      if (after < 0.5) this.debris.skirt(L.at, L.outer * 0.9, Math.round(this.n('skirt')), this.n('skirtSpeed'), this.n('dustSize'), 0.35 + 0.25 * daylight());
    }
    L.mote += dt * this.n('moteRate') * (moving ? wake : 0.5 * S.press);
    for (; L.mote >= 1; L.mote--) {
      const p = this.flat(L, Math.random() * 6.283, Math.sqrt(Math.random()) * L.outer * 0.9, 0.1 + Math.random() * 0.5);
      this.spawn(p, new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15)).addScaledVector(up, 0.35 + Math.random() * 0.4), 1.6 + Math.random() * 1.4, 0.05, 0.01, this.tint.clone().multiplyScalar(this.n('moteGlow')), 0.4, 0.05);
    }
    const li = this.n('light') * Math.max(wake, 0.6 * (S.mark / this.n('markGlow')), 1.6 * Math.exp(-(((after - 0.1) / 0.16) ** 2)));
    if (li > 0.05) fireSrc.push({ x: L.at.x + up.x * 1.8, y: L.at.y + up.y * 1.8, z: L.at.z + up.z * 1.8, r: this.tint.r * li, g: this.tint.g * li, b: this.tint.b * li, range: L.outer + 5, flicker: 0, seed: L.id * 0.3 });
  }

  /** Light winds along her staff from the stone to its foot; pressed down, it goes into the ground. */
  private cast(dt: number, casts: readonly LevelCast[], fireSrc: FireSource[]): void {
    for (const s of this.staffs.values()) s.seen = false;
    for (const c of casts) {
      let s = this.staffs.get(c.id);
      if (!s || s.gone > 0) this.staffs.set(c.id, (s = { stone: c.stone.clone(), foot: c.foot.clone(), t: c.t, cue: c.cue, gone: 0, seen: true, rooted: false, seed: Math.random() * 6, past: [], pool: -1, feet: new THREE.Vector3() }));
      s.stone.copy(c.stone);
      s.foot.copy(c.foot);
      s.t = c.t;
      s.cue = c.cue;
      s.seen = true;
      s.past.unshift({ stone: c.stone.clone(), foot: c.foot.clone(), t: this.time });
      if (!s.rooted && c.t > c.cue - this.n('rootTime') * 0.75) {
        s.rooted = true;
        s.pool = 0;
        this.onGround(s.feet.copy(c.stone).lerp(c.foot, 0.5), 0.08);
        this.grow(c.stone.clone().lerp(c.foot, 0.5), c.to);
      }
    }
    const F = this.flame, way = new THREE.Vector3(), a1 = new THREE.Vector3(), a2 = new THREE.Vector3();
    for (const [id, s] of this.staffs) {
      if (!s.seen) s.gone += dt;
      if (s.gone > 0.7) { this.staffs.delete(id); continue; }
      while (s.past.length && (this.time - s.past[s.past.length - 1].t > this.n('sweep') || s.past.length > 60)) s.past.pop();
      // A ring of light opens round her feet as it goes into the ground.
      if (s.pool >= 0 && s.pool < 1) {
        s.pool += dt / this.n('poolTime');
        const k = Math.min(1, s.pool), m = 60, up = s.feet.clone().normalize(), e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
        for (let j = 0; j < m; j++) {
          const a = (j / (m - 1)) * Math.PI * 2, r = 0.25 + this.n('poolSize') * (1 - (1 - k) ** 2) * (1 + 0.05 * Math.sin(a * 7 + s.seed));
          this.onGround(F.pts[j].copy(s.feet).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r), 0.13);
          F.wid[j] = 0.2;
          F.down[j] = 0.12 + 0.4 * k;
          F.run[j] = a * 0.7;
        }
        F.ribbon(m, s.seed * 0.1, 1.1, k * 0.95);
      }
      const on = smooth(0.1, 0.8, s.t) * Math.max(0, 1 - s.gone / 0.35), sink = smooth(s.cue - 0.2, s.cue + 0.1, s.t);
      if (on <= 0.02) continue;
      way.copy(s.foot).sub(s.stone);
      a1.crossVectors(way, s.stone).normalize();
      a2.crossVectors(way, a1).normalize();
      const n = 30, len = way.length();
      // What its two ends leave in the air.
      if (s.past.length > 3) for (const at of ['stone', 'foot'] as const) {
        for (let j = 0; j < s.past.length; j++) {
          const q = j / (s.past.length - 1);
          F.pts[j].copy(s.past[j][at]);
          F.wid[j] = this.n('staffWidth') * 1.3 * (1 - q * 0.7);
          F.down[j] = 0.1 + 0.8 * q;
          F.run[j] = q * 1.5;
        }
        F.ribbon(s.past.length, at === 'stone' ? 0.7 : 0.2, 0.9 * on, 0.15);
      }
      for (let k = 0; k < 3; k++) {
        for (let j = 0; j < n; j++) {
          const q = j / (n - 1), a = s.seed + k * 2.094 + q * 13 - s.t * 9, r = this.n('staffRound') * (0.65 + 0.35 * Math.sin(q * 9 + s.t * 4 + k));
          F.pts[j].copy(s.stone).addScaledVector(way, q * on).addScaledVector(a1, Math.cos(a) * r).addScaledVector(a2, Math.sin(a) * r);
          // (It falls from the staff as it is pressed down.)
          F.pts[j].addScaledVector(s.stone, (-sink * 0.9 * (0.6 + 0.4 * Math.sin(q * 20 + k * 2))) / s.stone.length());
          F.wid[j] = this.n('staffWidth');
          F.down[j] = 0.1 + 0.5 * q;
          F.run[j] = q * len * 1.6;
        }
        F.ribbon(n, k * 0.31 + 0.05, 0.6 + 0.7 * on, sink * 0.6 + s.gone * 1.1);
      }
      const li = this.n('light') * 0.45 * on;
      const m = s.stone.clone().addScaledVector(way, 0.45);
      fireSrc.push({ x: m.x, y: m.y, z: m.z, r: this.tint.r * li, g: this.tint.g * li, b: this.tint.b * li, range: 5, flicker: 0, seed: 8000 + id });
    }
  }

  /** Roots of light from under her to the spot: apart in the middle, crooked, some with a branch. */
  private grow(from: THREE.Vector3, to: THREE.Vector3): void {
    const a = from.clone().normalize(), b = to.clone().normalize(), far = a.distanceTo(b) * R;
    const side = new THREE.Vector3().crossVectors(b.clone().sub(a), a).normalize(), way = b.clone().sub(a).normalize();
    const n = Math.max(8, Math.min(60, Math.round(far / 0.4)));
    for (let k = 0; k < this.n('roots'); k++) {
      const off = (k - (this.n('roots') - 1) / 2) * 0.55 + rnd(0.25), p1 = Math.random() * 6, p2 = Math.random() * 6, end = 2.5 + Math.random() * 3, turn = Math.random() * 6.283;
      const pts: THREE.Vector3[] = [], run: number[] = [];
      for (let j = 0; j < n; j++) {
        const q = j / (n - 1), belly = Math.sin(Math.PI * Math.min(1, q * 1.15)) ** 0.7;
        const w = off * belly + (Math.sin(q * far * 0.9 + p1) * 0.22 + Math.sin(q * far * 2.3 + p2) * 0.1) * Math.min(1, q * 5);
        const p = a.clone().lerp(b, q).multiplyScalar(R).addScaledVector(side, w);
        // At the spot they part and run on, each its own way.
        const over = smooth(0.8, 1, q) * end;
        p.addScaledVector(side, Math.sin(turn) * over).addScaledVector(way, Math.cos(turn) * over);
        this.onGround(p, 0.13);
        run.push(j ? run[j - 1] + p.distanceTo(pts[j - 1]) : 0);
        pts.push(p);
      }
      this.roots.push({ pts, run, seed: Math.random(), t: 0, delay: Math.random() * 0.06 });
    }
  }

  private drawRoots(dt: number): void {
    const F = this.flame, T = this.n('rootTime'), stay = this.n('rootStay'), w = this.n('rootWidth');
    for (const r of this.roots) {
      r.t += dt;
      const t = r.t - r.delay, n = r.pts.length;
      if (t <= 0) continue;
      const head = Math.min(1, t / T) * (n - 1), m = Math.min(n, Math.floor(head) + 1);
      if (m < 2) continue;
      // From the head back: hot in front, thinning behind, all going as it sinks in.
      for (let j = 0; j < m; j++) {
        const i = m - 1 - j, q = j / Math.max(1, m - 1);
        F.pts[j].copy(r.pts[i]);
        F.wid[j] = w * (0.75 + 0.25 * Math.sin(r.run[i] * 3 + r.seed * 9));
        F.down[j] = 0.1 + 0.55 * q;
        F.run[j] = r.run[i];
      }
      F.ribbon(m, r.seed, 1.1, smooth(T, T + stay, t));
    }
    this.roots = this.roots.filter((r) => r.t - r.delay < T + stay);
  }
}
