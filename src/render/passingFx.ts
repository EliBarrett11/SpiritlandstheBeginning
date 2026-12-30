/**
 * Step 258: the light of the dead. A Spiritcaller's spirit tears out of her as a pillar in her tribe's colour, with a
 * wave through the grass, and the mana taken streams to whoever felled her; it comes down on her Spirit Circle when she
 * returns, and glimmers there while she is awaited. From everyone else who falls rises one small wisp. All of it is
 * ribbons of one mesh (strands.ts): one draw, and nothing to build when the first one falls. Graphics only.
 *
 * Its group is not cut by the fog (your own Shaman may have been the only one who saw the place), so what is unseen must
 * not be added here: the callers of fell / back / wisps answer for that, and the stream looks with `sees` as it goes.
 */
import * as THREE from 'three/webgpu';
import { otherWhirls } from './blast';
import type { FireSource } from './fireLight';
import { BREAK_S, descent, GONE_S, MANA_FROM_S, MANA_TO_S, pillar, UP_S, wave, WAVE_M } from './passing';
import { AURA_LIGHT } from './spiritAura';
import { R } from './terrainMath';
import { Strands } from './strands';

/** How high the pillar stands (m): over the horizon of a planet of 200 m from far round it. */
const HIGH = 130;
const TAU = Math.PI * 2;
const WISPS = 60, WISP_FAR = 90;
/** Colours: each tribe's light, then each tribe's wisp (silver with a breath of the tribe's). */
const SILVER = new THREE.Color(0.72, 0.86, 1);
const HUES = [...AURA_LIGHT, ...AURA_LIGHT.map((c) => SILVER.clone().lerp(c, 0.3).multiplyScalar(0.75))];

interface Fall { at: THREE.Vector3; up: THREE.Vector3; a: THREE.Vector3; b: THREE.Vector3; tribe: number; t: number; mana: boolean; by: number; ring: Float32Array | null }
interface Rise { at: THREE.Vector3; to: THREE.Vector3; up: THREE.Vector3; a: THREE.Vector3; b: THREE.Vector3; tribe: number; t: number }
export interface Wisp { id: number; at: THREE.Vector3; tribe: number; t: number }

const ease = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
/** A number 0..1 of its own for each (a, b). */
const own = (a: number, b: number): number => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const sides = (up: THREE.Vector3): [THREE.Vector3, THREE.Vector3] => {
  const a = new THREE.Vector3(up.y, up.z, up.x).cross(up).normalize();
  return [a, new THREE.Vector3().crossVectors(up, a)];
};

export class PassingFx {
  readonly group = new THREE.Group();
  private readonly S = new Strands('passing', { core: new THREE.Color(1, 1, 1), glow: SILVER, deep: SILVER, coreK: 3.2, glowK: 1.5, pace: 1.3, hues: HUES }, 7000);
  private readonly falls: Fall[] = [];
  private readonly rises: Rise[] = [];
  private t = 0;
  private readonly v = new THREE.Vector3();
  private readonly cam = new THREE.Vector3();
  private warm = false;

  /** ground: the drawn height over a direction (m). takerAt: where a village's living Spiritcaller is drawn, or its Circle. */
  constructor(private readonly ground: (x: number, y: number, z: number) => number, private readonly takerAt: (village: number) => THREE.Vector3 | null, private readonly sees: (at: THREE.Vector3) => boolean, private readonly viewer: () => number) {
    this.group.add(this.S.mesh);
    this.group.name = 'passing';
  }

  /** While the game loads: drawn once out of sight, so the first death builds nothing. */
  prepare(on: boolean): void { this.warm = on; }

  fell(at: THREE.Vector3, tribe: number, by: number, mana: boolean): void {
    const up = at.clone().normalize(), [a, b] = sides(up);
    this.falls.push({ at: at.clone(), up, a, b, tribe: tribe & 3, t: 0, mana, by, ring: null });
    if (this.falls.length > 4) this.falls.shift();
  }

  /** at: the middle of her Spirit Circle; to: where she steps out. */
  back(at: THREE.Vector3, to: THREE.Vector3, tribe: number): void {
    const up = at.clone().normalize(), [a, b] = sides(up);
    this.rises.push({ at: at.clone(), to: to.clone(), up, a, b, tribe: tribe & 3, t: 0 });
    if (this.rises.length > 4) this.rises.shift();
  }

  /** awaited: the player's own Spirit Circle while she is on her way back (k: 0..1, how near it is). */
  update(dt: number, camera: THREE.Camera, wisps: readonly Wisp[], awaited: { at: THREE.Vector3; tribe: number; k: number } | null, fireSrc: FireSource[]): void {
    this.t += dt;
    const S = this.S;
    S.begin(camera, this.t % 1000);
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    if (this.warm) {
      for (let i = 0; i < 2; i++) { S.pts[i].set(0, i, 0); S.wid[i] = 0.01; S.str[i] = 0.01; }
      S.ribbon(2, 0.5);
    }
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i];
      f.t += dt;
      if (f.t > GONE_S + 0.5) { this.falls.splice(i, 1); continue; }
      this.fall(f, fireSrc);
    }
    for (let i = this.rises.length - 1; i >= 0; i--) {
      const r = this.rises[i];
      r.t += dt;
      if (r.t > UP_S) { this.rises.splice(i, 1); continue; }
      this.rise(r, fireSrc);
    }
    if (awaited) {
      const up = this.v.copy(awaited.at).normalize().clone(), [a, b] = sides(up), k = ease(awaited.k), high = 2 + 9 * k;
      this.column(awaited.at, up, 0, high, 0.35 + 0.25 * k, 0.1 + 0.3 * k, awaited.tribe & 3, 0.3);
      this.spiral(awaited.at, up, a, b, 2, 0, high * 0.8, 1.7, 0.1 + 0.32 * k, awaited.tribe & 3, 0.5);
      fireSrc.push(this.lamp(awaited.at, up, 2, awaited.tribe & 3, 1.2 * k, 12, 77));
    }
    let n = 0;
    for (const w of wisps) if (n < WISPS && w.t < WISP_S && w.at.distanceToSquared(this.cam) < WISP_FAR * WISP_FAR) { n++; this.wisp(w); }
    S.end();
  }

  private lamp(at: THREE.Vector3, up: THREE.Vector3, high: number, tribe: number, k: number, range: number, seed: number): FireSource {
    const c = AURA_LIGHT[tribe];
    return { x: at.x + up.x * high, y: at.y + up.y * high, z: at.z + up.z * high, r: c.r * k, g: c.g * k, b: c.b * k, range, flicker: 0.05, seed };
  }

  /** As wide as this, but never thinner than a line from far off. */
  private wide(at: THREE.Vector3, m: number): number { return Math.max(m, at.distanceTo(this.cam) * 0.0035 * Math.min(1, m)); }

  /** An upright beam from `foot` to `top` m over a place, thinning upward. */
  private column(at: THREE.Vector3, up: THREE.Vector3, foot: number, top: number, w: number, k: number, hue: number, seed: number): void {
    const S = this.S, N = 26;
    if (top - foot < 0.05 || k < 0.004) return;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), y = foot + (top - foot) * u * u;
      S.pts[i].copy(at).addScaledVector(up, y);
      S.wid[i] = this.wide(S.pts[i], w * (0.55 + 0.45 * Math.sin(Math.min(1, u * 5 + 0.15) * Math.PI * 0.5)) * (1 - 0.6 * u));
      S.str[i] = k * (1 - u * u * u) * (foot > 0 ? ease(u * 6) : 1);
    }
    S.ribbon(N, hue + seed);
  }

  /** Strands winding upward round a beam. */
  private spiral(at: THREE.Vector3, up: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, many: number, foot: number, top: number, r: number, k: number, hue: number, turns: number): void {
    const S = this.S, N = 60;
    if (k < 0.004 || top - foot < 0.2) return;
    for (let s = 0; s < many; s++) {
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1), y = foot + (top - foot) * u ** 1.6, w = (s / many) * TAU + y * turns - this.t * (3.2 + s * 0.4), out = r * (0.6 + 0.5 * u + 0.25 * Math.sin(y * 0.8 + s * 2 + this.t));
        S.pts[i].copy(at).addScaledVector(up, y).addScaledVector(a, Math.cos(w) * out).addScaledVector(b, Math.sin(w) * out);
        S.wid[i] = this.wide(S.pts[i], 0.13);
        S.str[i] = k * ease(u * 8) * (1 - u) ** 0.8;
      }
      S.ribbon(N, hue + 0.05 + 0.9 * (s / many));
    }
  }

  private fall(f: Fall, fireSrc: FireSource[]): void {
    const S = this.S, p = pillar(f.t), since = f.t - BREAK_S, breath = 1 + 0.06 * Math.sin(this.t * 23) + 0.05 * Math.sin(this.t * 37);
    if (p.k > 0) {
      const top = HIGH * p.top, foot = HIGH * 0.5 * p.foot;
      this.column(f.at, f.up, foot, top, 2.6 * breath, 0.42 * p.k, f.tribe, 0.21);
      this.column(f.at, f.up, foot, top, 0.8 * breath, p.k, f.tribe, 0.63);
      this.spiral(f.at, f.up, f.a, f.b, 5, foot, Math.min(top, 46 + foot), 1.35, 0.85 * p.k, f.tribe, 0.55);
      fireSrc.push(this.lamp(f.at, f.up, 3, f.tribe, 9 * p.k * (1 - 0.6 * ease(since)), 34, 71));
    }
    // The staff's light flies apart: streaks thrown out, falling as they fade.
    if (since > 0 && since < 0.9) for (let i = 0; i < 26; i++) {
      const w = own(i, 1) * TAU, v = 4 + 9 * own(i, 2), rise = 2 + 7 * own(i, 3), life = 0.45 + 0.45 * own(i, 4);
      if (since > life) continue;
      for (let j = 0; j < 4; j++) {
        const t = Math.max(0, since - 0.09 * (1 - j / 3)), out = v * t * (1 - 0.35 * t);
        S.pts[j].copy(f.at).addScaledVector(f.up, 1.1 + rise * t - 5 * t * t).addScaledVector(f.a, Math.cos(w) * out).addScaledVector(f.b, Math.sin(w) * out);
        S.wid[j] = this.wide(S.pts[j], 0.05 + 0.03 * j);
        S.str[j] = (j / 3) * (1 - since / life);
      }
      S.ribbon(4, f.tribe + own(i, 5) * 0.98);
    }
    // The wave, over the ground and through the grass.
    const wv = wave(f.t);
    if (wv.k > 0) {
      const N = 65, r = 0.8 + WAVE_M * wv.r;
      for (let i = 0; i < N; i++) {
        const w = (i / (N - 1)) * TAU, d = this.v.copy(f.at).addScaledVector(f.a, Math.cos(w) * r).addScaledVector(f.b, Math.sin(w) * r).normalize();
        S.pts[i].copy(d).multiplyScalar(R + Math.max(0, this.ground(d.x, d.y, d.z)) + 0.25);
        S.wid[i] = 0.5 + 1.3 * wv.r;
        S.str[i] = 0.55 * wv.k;
      }
      S.ribbon(N, f.tribe + 0.4, true);
      otherWhirls.push({ at: f.at, out: 4 + WAVE_M * wv.r, push: Math.min(1, 1.3 * wv.k), spin: -0.01 });
    }
    if (f.mana) this.stream(f);
  }

  /** The mana taken: three threads flying to her slayer's Spiritcaller, over the ground between. */
  private stream(f: Fall): void {
    if (f.t < MANA_FROM_S || f.t > MANA_TO_S + 0.4) return;
    const to = this.takerAt(f.by);
    if (!to) return;
    const S = this.S, all = f.by === this.viewer(), N = 40, a = f.at.length(), b = to.length(), dir = to.clone().normalize(), far = f.up.angleTo(dir), arch = Math.min(16, 2 + 0.22 * far * a);
    const axis = new THREE.Vector3().crossVectors(f.up, dir), side = axis.lengthSq() > 1e-10 ? axis.normalize() : f.a;
    for (let k = 0; k < 4; k++) {
      const go = (f.t - MANA_FROM_S - k * 0.22) / (MANA_TO_S - MANA_FROM_S - 0.66), head = ease(go) * 1.35;
      if (go <= 0 || head >= 1.35) continue;
      for (let i = 0; i < N; i++) {
        const u = Math.min(1, Math.max(0, head - 0.35 * (1 - i / (N - 1)))), swing = Math.sin(u * 9 + k * 1.6 + this.t * 3) * 0.7 * Math.sin(Math.PI * u) * (k % 2 ? 1 : -1);
        const p = S.pts[i].copy(f.up).applyAxisAngle(side, far * u).multiplyScalar(a + (b - a) * u + 1.3 + arch * Math.sin(Math.PI * u) * (0.8 + 0.12 * k)).addScaledVector(side, swing);
        S.wid[i] = this.wide(p, 0.24);
        S.str[i] = (i / (N - 1)) * 0.95 * ease(u * 12) * (all || this.sees(p) ? 1 : 0) * (u >= 1 ? 0.25 : 1);
      }
      S.ribbon(N, f.tribe + 0.12 + 0.2 * k);
    }
  }

  private rise(r: Rise, fireSrc: FireSource[]): void {
    const S = this.S, d = descent(r.t), foot = HIGH * (1 - d.down);
    this.column(r.at, r.up, foot, HIGH, 2.2, 0.4 * d.k, r.tribe, 0.33);
    this.column(r.at, r.up, foot, HIGH, 0.65, 0.95 * d.k, r.tribe, 0.71);
    if (d.down >= 1) this.spiral(r.at, r.up, r.a, r.b, 4, 0, 26, 1.6, 0.7 * d.k, r.tribe, -0.5);
    fireSrc.push(this.lamp(r.at, r.up, 3, r.tribe, 7 * d.k * d.down, 28, 73));
    // From there she steps out: her spirit leaps in an arch from the Circle to where she stands, and closes round her.
    const go = (r.t - 0.4) / 0.75, N = 30;
    if (go <= 0) return;
    const leave = 1 - ease((r.t - 1.2) / 1.2), far = r.at.distanceTo(r.to), arch = Math.min(9, 0.8 + 0.42 * far), long = 0.55;
    for (let k = 0; k < 4; k++) {
      const head = ease(go - 0.07 * k) * (1 + long);
      if (head <= 0 || head >= 1 + long) continue;
      for (let i = 0; i < N; i++) {
        const u = Math.min(1, Math.max(0, head - long * (1 - i / (N - 1)))), w = u * 11 + (k / 4) * TAU + this.t * 5, off = 0.55 * Math.sin(Math.PI * u);
        const p = S.pts[i].copy(r.at).lerp(r.to, u).addScaledVector(r.up, 0.9 + arch * Math.sin(Math.PI * u) + Math.sin(w) * off).addScaledVector(r.a, Math.cos(w) * off);
        S.wid[i] = this.wide(p, 0.06 + 0.16 * (i / (N - 1)));
        S.str[i] = 0.85 * (i / (N - 1)) ** 1.5 * (u >= 1 ? 0.25 : 1);
      }
      S.ribbon(N, r.tribe + 0.15 + 0.2 * k);
    }
    if (go > 0.8) this.column(r.to, r.up, 0, 16 * leave, 0.9, 0.6 * leave * ease((go - 0.8) / 0.3), r.tribe, 0.47);
    if (go > 1) this.spiral(r.to, r.up, r.a, r.b, 3, 0, 3.4, 0.75, 0.8 * leave, r.tribe, 1.6);
  }

  /** One small spirit, let go: it uncurls out of the body and is drawn up. */
  private wisp(w: Wisp): void {
    const S = this.S, N = 11, up = this.v.copy(w.at).normalize().clone(), [a, b] = sides(up), t = w.t, k = ease(t / 0.4) * (1 - ease((t - 1.5) / (WISP_S - 1.5)));
    const head = 0.35 + 0.5 * t + 0.55 * t * t, long = Math.min(head - 0.1, 0.5 + 0.55 * t), turn = own(w.id, 7) * TAU;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), y = head - long * (1 - u), r = 0.05 + 0.11 * Math.min(1.6, y * 0.6), s = turn + y * 2.3 - t * 1.5;
      S.pts[i].copy(w.at).addScaledVector(up, y).addScaledVector(a, Math.cos(s) * r).addScaledVector(b, Math.sin(s) * r);
      S.wid[i] = this.wide(S.pts[i], 0.035 + 0.085 * u * (1.25 - u));
      S.str[i] = 0.75 * k * u;
    }
    S.ribbon(N, 4 + (w.tribe & 3) + own(w.id, 9) * 0.98);
  }
}
/** How long a wisp is seen (s). */
export const WISP_S = 3;
