/**
 * Earthshake's look (step 32, the coordinator's design with Elliott's change: the middle is torn apart for good).
 * The cast: as her staff's foot slams down, a ring of dust and grit bursts out from it.
 * The quake (8 s over 20 m): a deep rolling camera shake; waves of dust roll out across the ground from the middle, one
 * with each of the rules' waves; a web of jagged cracks tears open and spreads, glowing faintly from below, pulsing
 * with the waves; dust puffs and small stones jump off the ground all over it; buildings in it rock and jolt (the
 * building view) and shed thatch and planks. At 3 s the rifts tear open at the middle (the rules' deep trenches): a
 * jolt, a burst of dust out of them and a hot glow from their depths that dies down.
 * After: the cracks stay as dark scars for about a minute, then fade; dust settles. (The trenches are the ground's own.)
 *
 * The cracks are two dynamic ribbons of flat quads on the ground (an additive glow and a dark scar). Every number and
 * colour is in QUAKE_LOOK (src/render/spellLooks.ts). Graphics only. No sound yet.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { shakeGate } from './shakeGate';
import { QUAKE_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

/** An Earthshake cast under way (key; her feet; the target; seconds since the cast began). */
export interface QuakeCast { key: number; feet: THREE.Vector3; at: THREE.Vector3; t: number }
/** An Earthshake the rules have (id; centre; seconds since it began; how long it shakes; when the rifts open (s);
 *  each rift arm as points on the ground, in order; the shaking's reach m; seconds between waves). */
export interface QuakeNow { id: number; at: THREE.Vector3; t: number; last: number; riftAt: number; arms: THREE.Vector3[][]; r: number; wave: number }
/** A building near a quake (where; whether its roof is thatch). */
export interface QuakeBuilding { at: THREE.Vector3; thatch: boolean }

interface Crack { pts: number[]; w: number; from: number }
interface Shake { id: number; at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; web: Crack[]; t: number; last: number; riftAt: number; r: number; wave: number; arms: THREE.Vector3[][]; end: number; lastWave: number; rifted: boolean; dustT: number; stoneT: number }

const MAX_SEG = 2400;
/** The longest straight piece of crack, m. */
const LAY_M = 0.6;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const DUST0 = new THREE.Color(0.34, 0.29, 0.22);
const DUST1 = new THREE.Color(0.52, 0.47, 0.4);
const STONE = new THREE.Color(0.2, 0.18, 0.15);
const STONE1 = new THREE.Color(0.28, 0.25, 0.21);
const THATCH = new THREE.Color(0.55, 0.45, 0.25);
const THATCH1 = new THREE.Color(0.42, 0.34, 0.18);
const PLANK = new THREE.Color(0.3, 0.2, 0.12);
const PLANK1 = new THREE.Color(0.22, 0.15, 0.09);

/** A jagged crack from (x0, y0) heading `ang` for `len` m, forking now and then. */
function crackLine(x0: number, y0: number, ang: number, len: number, step: number, wig: number, w: number, from: number, out: Crack[], forks: number): void {
  const pts = [x0, y0];
  let x = x0, y = y0, a = ang;
  const n = Math.max(2, Math.round(len / step));
  for (let i = 0; i < n; i++) {
    a += rnd(wig);
    a = ang + Math.max(-0.7, Math.min(0.7, a - ang));
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    pts.push(x, y);
    if (forks > 0 && i > 0 && i < n - 1 && Math.random() < 0.22)
      crackLine(x, y, a + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6), (n - i) * step * (0.3 + Math.random() * 0.4), step * 0.8, wig, w * 0.6, from + (i / n) * 0.8, out, forks - 1);
  }
  out.push({ pts, w, from });
}

/** A strip of flat quads on the ground, rebuilt every frame (additive glow, or a dark scar). */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly a: Float32Array;
  n = 0;
  private readonly side = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  /** torn: a crack in the ground, ragged and glowing in patches, not a smooth strip of light. */
  constructor(glow: boolean, name: string, torn = false) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 18);
    this.col = new Float32Array(MAX_SEG * 18);
    this.a = new Float32Array(MAX_SEG * 6);
    const uvs = new Float32Array(MAX_SEG * 12);
    for (let s = 0; s < MAX_SEG; s++) uvs.set([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], s * 12);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending });
    // (Never below 0, even by a hair at the edge: a power of that is no number, and the bloom smears it into a white ball.)
    const across = tsl.float(1).sub(tsl.abs(tsl.uv().y.mul(2).sub(1))).max(0);
    // Bent waves over the ground, 0 to 1: `bite` eats into the edges, `patch` is where it glows.
    const p = tsl.positionLocal;
    const wave = (x: number, y: number, z: number, bend: number) => tsl.sin(p.dot(tsl.vec3(x, y, z)).add(tsl.sin(p.dot(tsl.vec3(y, z, x)).mul(0.7)).mul(bend)));
    const bite = wave(5.1, 3.7, -4.3, 1.6).add(wave(-9.7, 11.3, 8.9, 1.2).mul(0.6)).mul(0.3125).add(0.5);
    const patch = wave(1.9, -1.3, 2.2, 1.4).add(wave(-3.1, 4.4, 2.7, 1.1).mul(0.7)).mul(0.294).add(0.5);
    if (glow && torn) {
      const deep = across.sub(bite.mul(0.55)).max(0).mul(1.9).min(1);
      const heat = patch.mul(0.85).add(0.15);
      const col = tsl.attribute('color', 'vec3');
      mat.colorNode = col.mul(tsl.smoothstep(0, 0.35, deep)).mul(heat.mul(heat)).mul(0.16).add(col.mul(tsl.vec3(1, 3.2, 1)).mul(deep.pow(4)).mul(heat.pow(3)).mul(0.9));
    } else if (glow) mat.colorNode = tsl.attribute('color', 'vec3').mul(across.pow(1.8).add(across.pow(8)));
    else {
      // A dark ragged scar: darkest down its middle, its edges soft.
      mat.colorNode = tsl.attribute('color', 'vec3');
      mat.opacityNode = tsl.attribute('alpha', 'float').mul(torn ? tsl.smoothstep(0.02, 0.22, across.sub(bite.mul(0.4))) : tsl.smoothstep(tsl.float(0), tsl.float(0.55), across));
    }
    mat.name = name;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = glow ? 5 : 4;
  }
  /** snap: puts a corner on the ground (for wide pieces, which would hang over a slope). */
  quad(a: THREE.Vector3, b: THREE.Vector3, up: THREE.Vector3, w: number, c: THREE.Color, k: number, alpha: number, snap?: (p: THREE.Vector3) => void): void {
    if (this.n >= MAX_SEG) return;
    const side = this.side.subVectors(b, a).cross(up);
    if (side.lengthSq() < 1e-8) return;
    side.normalize().multiplyScalar(w * 0.5);
    const o = this.n * 18, P = this.pos;
    const set = (i: number, p: THREE.Vector3, sgn: number): void => {
      const q = this.corner.copy(p).addScaledVector(side, sgn);
      snap?.(q);
      P[o + i * 3] = q.x;
      P[o + i * 3 + 1] = q.y;
      P[o + i * 3 + 2] = q.z;
    };
    set(0, a, -1); set(1, a, 1); set(2, b, -1); set(3, b, -1); set(4, a, 1); set(5, b, 1);
    for (let i = 0; i < 6; i++) {
      this.col[o + i * 3] = c.r * k;
      this.col[o + i * 3 + 1] = c.g * k;
      this.col[o + i * 3 + 2] = c.b * k;
      this.a[this.n * 6 + i] = alpha;
    }
    this.n++;
  }
  finish(): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }
}

export class QuakeFx {
  readonly group = new THREE.Group();
  /** Camera shake this frame (main.ts takes the largest of the spells'). */
  shake = 0;
  /** Quakes shaking now, for the building view (where, reach m, strength 0..1). */
  readonly shakers: { at: THREE.Vector3; r: number; k: number }[] = [];
  /** For the tools: crack quads drawn last frame. */
  readonly counts = { glow: 0, scar: 0 };
  private readonly glow = new Ribbon(true, 'quake-cracks-glow', true);
  private readonly scar = new Ribbon(false, 'quake-cracks-scar', true);
  private readonly quakes = new Map<number, Shake>();
  private readonly slams = new Set<number>();
  private readonly cam = new THREE.Vector3();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Vector3();
  private readonly _a = new THREE.Vector3();
  private readonly _b = new THREE.Vector3();
  private readonly _v = new THREE.Vector3();

  constructor(
    private readonly fire: FireFx,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'earthshake';
    this.group.add(this.scar.mesh, this.glow.mesh);
  }

  private n(k: string): number {
    return lookNum(QUAKE_LOOK, k);
  }

  private onGround(p: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** A piece of crack from a to b, in short lengths that lie on the ground: one long one hung over the torn ground's dips. */
  private lay(rib: Ribbon, a: THREE.Vector3, b: THREE.Vector3, up: THREE.Vector3, w: number, lift: number, c: THREE.Color, k: number, alpha: number): void {
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / LAY_M));
    const snap = w > 0.5 ? (p: THREE.Vector3): void => void this.onGround(p, lift, p) : undefined;
    const p = this._p.copy(a), q = this._q;
    for (let i = 1; i <= n; i++) {
      this.onGround(q.lerpVectors(a, b, i / n), lift, q);
      rib.quad(p, q, up, w, c, k, alpha, snap);
      p.copy(q);
    }
  }

  private flat(q: Shake, x: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(q.at).addScaledVector(q.e1, x).addScaledVector(q.e2, y);
    return this.onGround(out, lift, out);
  }

  /** dt: effect time (slowed with the game); realDt: wall time. */
  update(dt: number, camera: THREE.Camera, casts: QuakeCast[], quakes: QuakeNow[], buildings: (at: THREE.Vector3, r: number) => QuakeBuilding[], fireSrc: FireSource[], realDt = dt): void {
    this.cam.copy(camera.position);
    this.glow.n = 0;
    this.scar.n = 0;
    this.shakers.length = 0;
    let shake = 0;
    const L = QUAKE_LOOK;
    const glowCol = lookColour(L.glowColour), riftCol = lookColour(L.riftColour), scarCol = lookColour(L.scarColour);
    // ---- the cast: a ring of dust and grit from the staff's foot as it slams down
    const live = new Set<number>();
    for (const c of casts) {
      live.add(c.key);
      if (this.slams.has(c.key) || c.t < this.n('slamAt')) continue;
      this.slams.add(c.key);
      if (this.cam.distanceTo(c.feet) > 150) continue;
      const up = c.feet.clone().normalize();
      const fwd = c.at.clone().sub(c.feet);
      fwd.addScaledVector(up, -fwd.dot(up)).normalize();
      const foot = this.onGround(c.feet.clone().addScaledVector(fwd, 0.55), 0.1);
      const side = new THREE.Vector3().crossVectors(up, fwd);
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        const out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(fwd, Math.sin(a));
        this.fire.cloud(foot.clone().addScaledVector(out, 0.3), out.multiplyScalar(4.5 + Math.random() * 2.5).addScaledVector(up, 0.4 + Math.random() * 0.8), 0.35, 1.1, 1.8, DUST0, DUST1, 0.1, 2.2);
      }
      for (let k = 0; k < 16; k++) this.fire.cloud(foot.clone(), new THREE.Vector3(rnd(2), rnd(2), rnd(2)).addScaledVector(up, 3 + Math.random() * 3), 0.05, 0, 1.2, STONE, STONE1, -9.8, 0.2);
      shake = Math.max(shake, this.n('slamShake') * Math.max(0, 1 - this.cam.distanceTo(foot) / 80) * shakeGate.felt(foot));
    }
    for (const k of this.slams) if (!live.has(k)) this.slams.delete(k);
    // ---- the quakes
    const seen = new Set<number>();
    for (const q of quakes) {
      seen.add(q.id);
      let S = this.quakes.get(q.id);
      if (!S) {
        const at = this.onGround(q.at, 0);
        const up = at.clone().normalize();
        const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
        const web: Crack[] = [];
        const arms = this.n('webArms');
        for (let k = 0; k < arms; k++) crackLine(rnd(1.2), rnd(1.2), (k / arms) * Math.PI * 2 + rnd(0.3), q.r * (0.55 + 0.45 * Math.random()), 0.9, 0.55, this.n('webWidth'), Math.random() * 0.3, web, 2);
        // A few cracks across the web, not from the middle.
        for (let k = 0; k < this.n('webCross'); k++) {
          const a = Math.random() * Math.PI * 2, d = q.r * (0.35 + 0.5 * Math.random());
          crackLine(Math.cos(a) * d, Math.sin(a) * d, a + Math.PI / 2 + rnd(0.5), 2 + Math.random() * 3, 0.7, 0.6, this.n('webWidth') * 0.7, 0.3 + Math.random() * 0.5, web, 1);
        }
        S = { id: q.id, at, up, e1, e2, web, t: 0, last: q.last, riftAt: q.riftAt, r: q.r, wave: q.wave, arms: [], end: -1, lastWave: -1, rifted: false, dustT: 0, stoneT: 0 };
        this.quakes.set(q.id, S);
      }
      S.t = q.t;
      S.arms = q.arms;
    }
    for (const [id, S] of this.quakes) {
      if (!seen.has(id)) {
        // The rules have let it go: carry its clock on (the scars fade on their own time).
        S.t += dt;
      }
      if (S.t > S.last + this.n('scarLast') + this.n('scarFade')) {
        this.quakes.delete(id);
        continue;
      }
      shake = Math.max(shake, this.quakeFx(S, dt, realDt, glowCol, riftCol, scarCol, buildings, fireSrc));
    }
    this.shake = Math.max(this.shake, shake);
    this.glow.finish();
    this.scar.finish();
    this.counts.glow = this.glow.n;
    this.counts.scar = this.scar.n;
  }

  private quakeFx(S: Shake, dt: number, realDt: number, glowCol: THREE.Color, riftCol: THREE.Color, scarCol: THREE.Color, buildings: (at: THREE.Vector3, r: number) => QuakeBuilding[], fireSrc: FireSource[]): number {
    const t = S.t, up = S.up;
    const shaking = t < S.last;
    // How hard it shakes now: up fast, rolling with the waves, dying away over its last 2 s.
    const env = smooth(0, 0.4, t) * (1 - smooth(S.last - 2.2, S.last, t));
    const waveT = (t % S.wave) / S.wave;
    const roll = env * (0.55 + 0.45 * Math.exp(-waveT * 4));
    if (shaking) this.shakers.push({ at: S.at, r: S.r + 3, k: roll });
    const d = this.cam.distanceTo(S.at);
    const near = Math.max(0, Math.min(1, (160 - d) / 100)) * shakeGate.felt(S.at);
    let shake = this.n('rollShake') * roll * near;
    // ---- the cracks: the web spreads over the first seconds; glows faintly, pulsing with each wave; dark scars after
    const lift = this.n('crackLift');
    const reach = smooth(0, this.n('webGrow'), t);
    const glowK = env * this.n('webGlow') * (0.5 + 0.5 * Math.exp(-waveT * 3));
    const scarK = smooth(0, 1.5, t) * (1 - smooth(S.last + this.n('scarLast'), S.last + this.n('scarLast') + this.n('scarFade'), t));
    if (d < 260) for (const c of S.web) {
      const r = (reach - c.from) / Math.max(0.05, 1 - c.from);
      if (r <= 0) continue;
      const n = c.pts.length / 2 - 1, upto = Math.min(n, r * n);
      for (let i = 0; i < upto; i++) {
        const f = Math.min(1, upto - i);
        const x0 = c.pts[i * 2], y0 = c.pts[i * 2 + 1];
        const x1 = x0 + (c.pts[i * 2 + 2] - x0) * f, y1 = y0 + (c.pts[i * 2 + 3] - y0) * f;
        const w = c.w * (1 - 0.6 * (i / n));
        const a = this.flat(S, x0, y0, lift, this._a), b = this.flat(S, x1, y1, lift, this._b);
        if (scarK > 0.01) this.lay(this.scar, a, b, up, w * 1.8, lift, scarCol, 1, scarK * this.n('scarDark'));
        if (glowK > 0.01) this.lay(this.glow, a, b, up, w, lift, glowCol, glowK, 1);
      }
    }
    // ---- the rifts: a jolt and a burst of dust as they tear open, a hot glow from their depths that dies down
    if (!S.rifted && t >= S.riftAt && S.arms.length) {
      S.rifted = true;
      shake = Math.max(shake, this.n('riftShake') * near);
      if (d < 200) for (const arm of S.arms) for (const p of arm) {
        const g = this.onGround(p, 0.3);
        for (let k = 0; k < 3; k++) this.fire.cloud(g.clone().add(new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6))), new THREE.Vector3(rnd(1.5), rnd(1.5), rnd(1.5)).addScaledVector(up, 2 + Math.random() * 2.5), 1, 1.4, 3.5, DUST0, DUST1, 0.2, 1.2);
        for (let k = 0; k < 3; k++) this.fire.cloud(g.clone(), new THREE.Vector3(rnd(2.5), rnd(2.5), rnd(2.5)).addScaledVector(up, 4 + Math.random() * 4), 0.07, 0, 1.6, STONE, STONE1, -9.8, 0.1);
      }
    }
    if (S.rifted && d < 260) {
      const since = t - S.riftAt;
      const hot = this.n('riftGlow') * (0.25 + 0.75 * Math.exp(-since / 1.2)) * (1 - smooth(S.last, S.last + 3, t));
      const sk = scarK;
      for (const arm of S.arms) for (let i = 0; i + 1 < arm.length; i++) {
        // Arms are grid points in order (about 1.4 m apart, the fork starting mid-arm): skip long jumps.
        if (arm[i].distanceTo(arm[i + 1]) > 3.5) continue;
        const a = this.onGround(arm[i], lift, this._a), b = this.onGround(arm[i + 1], lift, this._b);
        if (sk > 0.01) this.lay(this.scar, a, b, up, this.n('riftWidth') * 1.6, lift, scarCol, 1, sk);
        if (hot > 0.02) this.lay(this.glow, a, b, up, this.n('riftWidth'), lift, riftCol, hot, 1);
      }
      if (hot > 0.05 && S.arms[0]?.length) {
        const c = this.onGround(S.arms[0][0], 0.5, this._v);
        const s = this.n('riftLight') * hot;
        fireSrc.push({ x: c.x, y: c.y, z: c.z, r: s, g: 0.45 * s, b: 0.12 * s, range: 12, flicker: 0.3, seed: S.id * 0.7 });
      }
    }
    if (d > 220) return shake;
    // ---- rolling dust waves: a ring of dust rolling out from the middle with each wave
    if (shaking) {
      const ring = smooth(0, 0.75, waveT) * S.r;
      const nw = Math.ceil(realDt * this.n('waveRate') * env * (waveT < 0.8 ? 1 : 0));
      for (let k = 0; k < nw; k++) {
        const a = Math.random() * Math.PI * 2;
        const p = this.flat(S, Math.cos(a) * ring, Math.sin(a) * ring, 0.2, new THREE.Vector3());
        const out = p.clone().sub(S.at);
        out.addScaledVector(up, -out.dot(up)).normalize();
        this.fire.cloud(p, out.multiplyScalar(2.5).addScaledVector(up, 0.6 + Math.random()), 0.45, 0.9, 2.2, DUST0, DUST1, 0.1, 1.8);
      }
      // Dust and small stones jumping all over it.
      S.dustT += realDt * this.n('dustRate') * roll;
      while (S.dustT > 1) {
        S.dustT -= 1;
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * S.r;
        const p = this.flat(S, Math.cos(a) * rr, Math.sin(a) * rr, 0.05, new THREE.Vector3());
        this.fire.cloud(p, up.clone().multiplyScalar(1 + Math.random() * 1.5).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))), 0.25, 0.6, 1.4, DUST0, DUST1, -1, 1.5);
      }
      S.stoneT += realDt * this.n('stoneRate') * roll;
      while (S.stoneT > 1) {
        S.stoneT -= 1;
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * S.r;
        const p = this.flat(S, Math.cos(a) * rr, Math.sin(a) * rr, 0.05, new THREE.Vector3());
        this.fire.cloud(p, up.clone().multiplyScalar(1.5 + Math.random() * 2).add(new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6))), 0.045, 0, 0.9, STONE, STONE1, -9.8, 0.1);
      }
      // Buildings shed thatch and planks.
      const wave = Math.floor(t / S.wave);
      if (wave !== S.lastWave) {
        S.lastWave = wave;
        for (const b of buildings(S.at, S.r + 3)) {
          const bu = b.at.clone().normalize();
          const top = this.onGround(b.at, 2.6);
          for (let k = 0; k < this.n('shedBits'); k++) {
            const thatch = b.thatch && Math.random() < 0.7;
            this.fire.cloud(top.clone().add(new THREE.Vector3(rnd(1.4), rnd(1.4), rnd(1.4))), new THREE.Vector3(rnd(2), rnd(2), rnd(2)).addScaledVector(bu, 0.5 + Math.random()), thatch ? 0.09 : 0.12, 0, 1.6, thatch ? THATCH : PLANK, thatch ? THATCH1 : PLANK1, -6, 0.6);
          }
          this.fire.cloud(this.onGround(b.at, 0.4), bu.clone().multiplyScalar(0.6), 1.2, 1.2, 2.5, DUST0, DUST1, 0.1, 1);
        }
      }
    } else if (t < S.last + 10) {
      // Dust settling.
      if (Math.random() < realDt * 3 * (1 - (t - S.last) / 10)) {
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * S.r;
        this.fire.cloud(this.flat(S, Math.cos(a) * rr, Math.sin(a) * rr, 0.6, new THREE.Vector3()), up.clone().multiplyScalar(0.15), 1.4, 0.8, 5, DUST0, DUST1, -0.05, 0.3);
      }
    }
    void dt;
    return shake;
  }
}
