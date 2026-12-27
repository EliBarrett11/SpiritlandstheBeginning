/**
 * Fire Mountain's look (step 31, the coordinator's design, approved by Elliott as is).
 * The cast: as she kneels and presses her palm to the earth, glowing red cracks spider from her hand toward the target,
 * and the ground there trembles (jumping dust and grit, a low rumble in the camera).
 * The rising (3 s): a star of glowing red cracks spreads over the spot as the ground heaves up into the mountain, hot
 * rock is flung off it, dust rolls out, and the camera shakes harder and harder (a jolt as everyone is thrown off).
 * The eruption (20 s): a blast of fire from the crater and a shockwave ring of dust racing out; a towering column of
 * black ash lit red from below; lava thrown up out of the crater; lava bombs hurled high in every direction with smoke
 * trails, bursting into fire where they land; ash falling round it, the light dimming and flickering red-orange, heat
 * haze over the mountain. (The lava rivers, their glow and crust, and the steam off them: spellView's lava and
 * volcanic.ts; the black peak stays.)
 *
 * The cracks are one dynamic ribbon of flat glowing quads on the ground; the rest is fire/smoke/spirit particles and
 * lights. Every number and colour is in MOUNTAIN_LOOK (src/render/spellLooks.ts). Graphics only. No sound yet.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { shakeGate } from './shakeGate';
import { MOUNTAIN_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

/** A Fire Mountain cast under way (key; her free palm or null; the target; seconds since the cast began; its length). */
export interface MountainCast { key: number; palm: THREE.Vector3 | null; at: THREE.Vector3; t: number; last: number }
/** A Fire Mountain the rules have (id; centre; seconds since it began to rise; seconds since it erupted, < 0 before;
 *  seconds the eruption lasts). */
export interface MountainNow { id: number; at: THREE.Vector3; t: number; erupt: number; last: number }
/** A lava bomb in the air (id; the crater; where it lands; 0..1 of its flight; seconds it flies). */
export interface MountainBomb { id: number; from: THREE.Vector3; to: THREE.Vector3; k: number; fly: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

/** A crack: a jagged line in a flat 2D frame (m), drawn from its start to `len` of the way along. */
interface Crack { pts: number[]; w: number; from: number }
interface Star { cracks: Crack[]; e1: THREE.Vector3; e2: THREE.Vector3; up: THREE.Vector3; at: THREE.Vector3 }
interface CastFx { star: Star; t: number; last: number; end: number; target: THREE.Vector3; dustT: number }
interface Mount { star: Star; seenHeave: boolean; seenErupt: boolean; wave: number; t: number; erupt: number; last: number; gone: number }

const MAX_SEG = 1600;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const ASH0 = new THREE.Color(0.035, 0.03, 0.028);
const ASH1 = new THREE.Color(0.12, 0.11, 0.1);
const DUST0 = new THREE.Color(0.32, 0.27, 0.21);
const DUST1 = new THREE.Color(0.5, 0.45, 0.38);
const SMOKE0 = new THREE.Color(0.08, 0.07, 0.065);
const SMOKE1 = new THREE.Color(0.22, 0.2, 0.19);
const FLAKE = new THREE.Color(0.2, 0.19, 0.18);
const FLAKE1 = new THREE.Color(0.32, 0.3, 0.29);

/** A jagged crack from (x0, y0) heading `ang` for `len` m, with a fork or two. */
function crackLine(x0: number, y0: number, ang: number, len: number, step: number, wig: number, w: number, from: number, out: Crack[], forks: number): void {
  const pts = [x0, y0];
  let x = x0, y = y0, a = ang;
  const n = Math.max(2, Math.round(len / step));
  for (let i = 0; i < n; i++) {
    a += rnd(wig);
    a = ang + Math.max(-0.6, Math.min(0.6, a - ang));
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    pts.push(x, y);
    if (forks > 0 && i > 1 && i < n - 2 && Math.random() < 0.18) {
      crackLine(x, y, a + (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.5), (n - i) * step * (0.35 + Math.random() * 0.3), step * 0.8, wig, w * 0.6, from + (i / n) * 0.9, out, forks - 1);
    }
  }
  out.push({ pts, w, from });
}

export class MountainFx {
  readonly group = new THREE.Group();
  /** Camera shake this frame (main.ts takes the largest of the spells'). */
  shake = 0;
  /** Heat haze for main.ts's shimmer (like Ember Rain's). */
  readonly haze = { at: new THREE.Vector3(), height: 14, strength: 0 };
  /** How dim the light is round an erupting mountain the camera is near (0..1; main.ts lowers the exposure). */
  gloom = 0;
  /** For the tools: crack segments drawn and the light added last frame. */
  readonly counts = { seg: 0, light: 0 };
  private readonly ribbon: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private seg = 0;
  private readonly casts = new Map<number, CastFx>();
  private readonly mounts = new Map<number, Mount>();
  private readonly bombsSeen = new Map<number, THREE.Vector3>();
  /** Landing flashes (a bomb's burst): where, seconds since. */
  private readonly flashes: { at: THREE.Vector3; t: number }[] = [];
  private readonly cam = new THREE.Vector3();
  private readonly _a = new THREE.Vector3();
  private readonly _b = new THREE.Vector3();
  private readonly _s = new THREE.Vector3();
  private readonly _v = new THREE.Vector3();

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'fire-mountain';
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 6 * 3);
    this.col = new Float32Array(MAX_SEG * 6 * 3);
    const uvs = new Float32Array(MAX_SEG * 6 * 2);
    for (let s = 0; s < MAX_SEG; s++) uvs.set([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], s * 12);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // Hot white-orange in the middle of the crack, deep red at its edges.
    // (Never below 0, even by a hair at the edge: a power of that is no number, and the bloom smears it into a white ball.)
    const across = tsl.float(1).sub(tsl.abs(tsl.uv().y.mul(2).sub(1))).max(0);
    mat.colorNode = tsl.attribute('color', 'vec3').mul(across.pow(1.6).add(across.pow(8).mul(1.5)));
    mat.name = 'mountain-cracks';
    this.ribbon = new THREE.Mesh(g, mat);
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 5;
    this.group.add(this.ribbon);
  }

  private n(k: string): number {
    return lookNum(MOUNTAIN_LOOK, k);
  }

  private onGround(p: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  private frame(at: THREE.Vector3, dir: THREE.Vector3 | null): Star {
    const up = at.clone().normalize();
    let e1: THREE.Vector3;
    if (dir) e1 = dir.clone().addScaledVector(up, -dir.dot(up)).normalize();
    else e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
    const e2 = up.clone().cross(e1);
    return { cracks: [], e1, e2, up, at: at.clone() };
  }

  private flat(s: Star, x: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(s.at).addScaledVector(s.e1, x).addScaledVector(s.e2, y);
    return this.onGround(out, lift, out);
  }

  /** Draw a star's cracks out to `reach` (0..1 of each crack's length past its start), glowing `col` x `k`. */
  private drawStar(s: Star, reach: number, k: number, col: THREE.Color): void {
    if (k <= 0.003) return;
    const lift = this.n('crackLift');
    for (const c of s.cracks) {
      const r = (reach - c.from) / Math.max(0.05, 1 - c.from);
      if (r <= 0) continue;
      const n = c.pts.length / 2 - 1, upto = Math.min(n, r * n);
      for (let i = 0; i < upto && this.seg < MAX_SEG; i++) {
        const f = Math.min(1, upto - i);
        const x0 = c.pts[i * 2], y0 = c.pts[i * 2 + 1];
        const x1 = x0 + (c.pts[i * 2 + 2] - x0) * f, y1 = y0 + (c.pts[i * 2 + 3] - y0) * f;
        // Thinner toward the tip; the newest part the brightest.
        const w = c.w * (1 - 0.6 * (i / n));
        const hot = k * (0.75 + 0.5 * Math.max(0, 1 - (upto - i) / 3)) * (0.85 + 0.15 * Math.sin(i * 1.7 + performance.now() * 0.004));
        this.quad(this.flat(s, x0, y0, lift, this._a), this.flat(s, x1, y1, lift, this._b), s.up, w, col, hot);
      }
    }
  }

  private quad(a: THREE.Vector3, b: THREE.Vector3, up: THREE.Vector3, w: number, c: THREE.Color, k: number): void {
    const side = this._s.subVectors(b, a).cross(up);
    if (side.lengthSq() < 1e-8) return;
    side.normalize().multiplyScalar(w * 0.5);
    const o = this.seg * 18;
    const P = this.pos;
    const set = (i: number, p: THREE.Vector3, sgn: number): void => {
      P[o + i * 3] = p.x + side.x * sgn;
      P[o + i * 3 + 1] = p.y + side.y * sgn;
      P[o + i * 3 + 2] = p.z + side.z * sgn;
    };
    // uv per corner: (0,0) a-, (0,1) a+, (1,0) b-, (1,0) b-, (0,1) a+, (1,1) b+
    set(0, a, -1); set(1, a, 1); set(2, b, -1); set(3, b, -1); set(4, a, 1); set(5, b, 1);
    for (let i = 0; i < 6; i++) {
      this.col[o + i * 3] = c.r * k;
      this.col[o + i * 3 + 1] = c.g * k;
      this.col[o + i * 3 + 2] = c.b * k;
    }
    this.seg++;
  }

  /** dt: effect time (slowed with the game); realDt: wall time. */
  update(dt: number, camera: THREE.Camera, casts: MountainCast[], mounts: MountainNow[], bombs: MountainBomb[], fireSrc: FireSource[], realDt = dt): void {
    this.cam.copy(camera.position);
    this.seg = 0;
    const lights0 = fireSrc.length;
    let shake = 0, gloom = 0, haze = 0;
    const L = MOUNTAIN_LOOK;
    const crackCol = lookColour(L.crackColour), hotCol = lookColour(L.hotColour), lavaCol = lookColour(L.lavaColour);
    // ---- casts: cracks from her palm toward the target, the target trembling
    const live = new Set<number>();
    for (const c of casts) {
      live.add(c.key);
      let f = this.casts.get(c.key);
      // The cracks start from her palm once it is on the ground (not before: it is not placed yet).
      if (!f && c.t < this.n('castKneel') - 0.1) continue;
      if (!f) {
        const palm = c.palm && c.palm.lengthSq() > 1 ? c.palm : c.at;
        const from = this.onGround(palm, 0);
        const to = this.onGround(c.at, 0);
        const d = to.clone().sub(from);
        const star = this.frame(from, d.lengthSq() > 0.01 ? d.normalize() : null);
        const reach = Math.min(this.n('castReach'), from.distanceTo(to));
        for (let k = 0; k < 3; k++) crackLine(0, 0, rnd(0.35), reach * (0.7 + 0.3 * Math.random()), 0.7, 0.5, this.n('castWidth') * (k === 0 ? 1 : 0.7), 0, star.cracks, 2);
        for (let k = 0; k < 4; k++) crackLine(0, 0, Math.random() * Math.PI * 2, 1 + Math.random() * 1.5, 0.35, 0.6, this.n('castWidth') * 0.5, 0, star.cracks, 0);
        f = { star, t: 0, last: c.last, end: -1, target: to, dustT: 0 };
        this.casts.set(c.key, f);
      }
      f.t = c.t;
      f.target.copy(this.onGround(c.at, 0));
    }
    for (const [key, f] of this.casts) {
      if (!live.has(key)) {
        if (f.end < 0) f.end = 0;
        f.end += dt;
        if (f.end > 2) { this.casts.delete(key); continue; }
      }
      const kneel = this.n('castKneel');
      const grow = smooth(kneel, f.last, f.t), fade = f.end < 0 ? 1 : Math.max(0, 1 - f.end / 2);
      this.drawStar(f.star, grow, (0.3 + 0.7 * grow) * fade * this.n('castGlow'), crackCol);
      // The target trembles: jumping dust and grit, more as the cast nears its end.
      const tr = smooth(kneel - 0.3, f.last, f.t) * (f.end < 0 ? 1 : 0);
      if (tr > 0) {
        const near = Math.max(0, 1 - this.cam.distanceTo(f.target) / 150);
        shake = Math.max(shake, this.n('castShake') * tr * near * shakeGate.felt(f.target));
        f.dustT += dt * this.n('castDust') * tr;
        const up = f.target.clone().normalize();
        const e1 = this._v.set(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
        while (f.dustT > 1) {
          f.dustT -= 1;
          const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * this.n('castDustR');
          const p = this.onGround(f.target.clone().addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d), 0.05);
          this.fire.cloud(p, up.clone().multiplyScalar(1.2 + Math.random() * 1.8).add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), 0.3, 0.6, 1.4, DUST0, DUST1, -1.5, 1.5);
        }
        // A deep red glow rising from under the target.
        const s = 6 * tr;
        fireSrc.push({ x: f.target.x + up.x * 0.3, y: f.target.y + up.y * 0.3, z: f.target.z + up.z * 0.3, r: 1 * s, g: 0.2 * s, b: 0.04 * s, range: 12, flicker: 0.4, seed: key % 97 });
      }
    }
    // ---- the mountains
    const seen = new Set<number>();
    for (const m of mounts) {
      seen.add(m.id);
      let M = this.mounts.get(m.id);
      if (!M) {
        const star = this.frame(m.at, null);
        const n = this.n('starArms');
        for (let k = 0; k < n; k++) crackLine(0, 0, (k / n) * Math.PI * 2 + rnd(0.25), this.n('starRadius') * (0.75 + 0.35 * Math.random()), 1.4, 0.4, this.n('starWidth'), 0, star.cracks, 2);
        M = { star, seenHeave: false, seenErupt: false, wave: -1, t: 0, erupt: -1, last: m.last, gone: -1 };
        this.mounts.set(m.id, M);
      }
      M.t = m.t;
      M.erupt = m.erupt;
      M.last = m.last;
      M.star.at.copy(m.at);
    }
    for (const [id, M] of this.mounts) {
      if (!seen.has(id)) {
        if (M.gone < 0) M.gone = 0;
        M.gone += dt;
        if (M.gone > 4) { this.mounts.delete(id); continue; }
      }
      this.mountFx(id, M, dt, realDt, crackCol, hotCol, lavaCol, fireSrc);
      const d = this.cam.distanceTo(M.star.at);
      const near = Math.max(0, Math.min(1, (200 - d) / 120)) * shakeGate.felt(M.star.at);
      const rising = M.erupt < 0 && M.gone < 0;
      if (rising) shake = Math.max(shake, near * (this.n('riseShake') * smooth(0, 2.5, M.t) + this.n('heaveShake') * Math.exp(-(((M.t - this.n('heaveAt')) / 0.15) ** 2))));
      const pour = M.erupt >= 0 ? smooth(0, 1.5, M.erupt) * (1 - smooth(M.last - 2, M.last + 4, M.erupt)) : 0;
      if (M.erupt >= 0) shake = Math.max(shake, near * (this.n('blastShake') * Math.exp(-M.erupt / 0.5) + this.n('eruptShake') * pour));
      gloom = Math.max(gloom, pour * Math.max(0, Math.min(1, (160 - d) / 90)));
      const h = pour * Math.max(0, Math.min(1, (110 - d) / 60));
      if (h > haze) {
        haze = h;
        this.haze.at.copy(this.onGround(M.star.at, 2, this._a));
      }
    }
    // ---- lava bombs
    const bseen = new Set<number>();
    for (const b of bombs) {
      bseen.add(b.id);
      const to = this.onGround(b.to, 0);
      this.bombsSeen.set(b.id, to);
      this.bombFx(b, to, dt, lavaCol, hotCol, fireSrc);
    }
    for (const [id, to] of this.bombsSeen) {
      if (bseen.has(id)) continue;
      this.bombsSeen.delete(id);
      this.land(to, hotCol, fireSrc);
      shake = Math.max(shake, this.n('bombShake') * Math.max(0, 1 - this.cam.distanceTo(to) / 60) * shakeGate.felt(to));
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      if (f.t > 0.8) { this.flashes.splice(i, 1); continue; }
      const k = this.n('bombLight') * (1 - f.t / 0.8) ** 2;
      fireSrc.push({ x: f.at.x, y: f.at.y, z: f.at.z, r: k, g: 0.38 * k, b: 0.08 * k, range: 14, flicker: 0.3, seed: i * 1.9 });
    }
    this.shake = Math.max(this.shake, shake);
    this.gloom += (gloom - this.gloom) * Math.min(1, realDt * 0.8);
    this.haze.strength = haze * this.n('haze');
    this.counts.seg = this.seg;
    this.counts.light = 0;
    for (let i = lights0; i < fireSrc.length; i++) this.counts.light += fireSrc[i].r;
    const g = this.ribbon.geometry;
    g.setDrawRange(0, this.seg * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.ribbon.visible = this.seg > 0;
  }

  private mountFx(id: number, M: Mount, dt: number, realDt: number, crackCol: THREE.Color, hotCol: THREE.Color, lavaCol: THREE.Color, fireSrc: FireSource[]): void {
    const s = M.star, up = s.up;
    const crater = this.onGround(s.at, 0.5, new THREE.Vector3());
    const near = this.cam.distanceTo(crater) < 220;
    // The crack star: spreads as it rises, burns brightest as it erupts, then dims as the crust forms.
    const reach = smooth(0, this.n('starGrow'), M.t);
    const glow = M.erupt < 0 ? 0.4 + 0.6 * smooth(0, 2.5, M.t) : Math.max(0, 1 - smooth(M.last * 0.6, M.last + 25, M.erupt));
    if (M.gone < 0) this.drawStar(s, reach, glow * this.n('starGlow'), crackCol);
    if (!near) return;
    const rnd3 = (k: number): THREE.Vector3 => this._v.set(rnd(k), rnd(k), rnd(k));
    const e1 = s.e1, e2 = s.e2;
    const onMountain = (r: number, lift: number): THREE.Vector3 => {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
      return this.onGround(s.at.clone().addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d), lift);
    };
    if (M.erupt < 0 && M.gone < 0) {
      // Rising: hot rock flung off it, dust rolling out from its foot.
      const k = smooth(0, 1, M.t);
      const nr = Math.ceil(dt * this.n('riseRocks') * k);
      for (let i = 0; i < nr; i++) {
        const p = onMountain(this.n('starRadius'), 0.3);
        const out = p.clone().sub(s.at).addScaledVector(up, -p.clone().sub(s.at).dot(up)).normalize();
        this.spawn(p, out.multiplyScalar(3 + Math.random() * 5).addScaledVector(up, 4 + Math.random() * 7), 1.4 + Math.random() * 0.8, 0.09 + Math.random() * 0.12, -0.03, hotCol.clone().multiplyScalar(0.5 + 0.6 * Math.random()), 0.1, -9.8);
      }
      if (Math.random() < dt * this.n('riseDust') * k) {
        const a = Math.random() * Math.PI * 2, rr = this.n('starRadius') * (0.85 + Math.random() * 0.3);
        const p = this.onGround(s.at.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0.3);
        const out = p.clone().sub(s.at).normalize();
        this.fire.cloud(p, out.multiplyScalar(2.5).addScaledVector(up, 0.8), 1.6, 1.8, 4.5, DUST0, DUST1, 0.15, 0.8);
      }
      // The heave: everyone thrown off: a burst of dust and rock all over it.
      if (!M.seenHeave && M.t >= this.n('heaveAt')) {
        M.seenHeave = true;
        for (let i = 0; i < 26; i++) this.fire.cloud(onMountain(this.n('starRadius'), 0.5), rnd3(1.5).clone().addScaledVector(up, 3 + Math.random() * 3), 1.4, 1.6, 3.5, DUST0, DUST1, 0.1, 1);
      }
      const sl = 6 * smooth(0, 2.5, M.t);
      fireSrc.push({ x: crater.x, y: crater.y, z: crater.z, r: 1 * sl, g: 0.22 * sl, b: 0.05 * sl, range: 26, flicker: 0.35, seed: id * 1.3 });
      return;
    }
    if (M.erupt < 0) return;
    // The blast: fire out of the crater and a shockwave ring racing out over the ground.
    if (!M.seenErupt) {
      M.seenErupt = true;
      M.wave = 0;
      for (let i = 0; i < 5; i++) this.fire.burst(crater.clone().addScaledVector(up, 1 + i * 1.2).add(rnd3(1.2)));
      this.fire.sparks(crater.clone().addScaledVector(up, 2), 60, 16, 2.4);
      for (let i = 0; i < 70; i++)
        this.spawn(crater.clone().addScaledVector(up, 1), rnd3(6).clone().addScaledVector(up, 10 + Math.random() * 14), 1.2 + Math.random(), 0.18, 0.2, hotCol.clone().multiplyScalar(1.2), 0.3, -9.8);
    }
    if (M.wave >= 0 && M.wave < 1.2) {
      const r0 = (this.n('waveRadius') * M.wave) / 1.0;
      M.wave += dt;
      const r1 = (this.n('waveRadius') * Math.min(1, M.wave)) / 1.0;
      const n = Math.ceil(dt * this.n('waveRate'));
      for (let i = 0; i < n && r1 > r0; i++) {
        const a = Math.random() * Math.PI * 2, rr = r0 + (r1 - r0) * Math.random();
        const p = this.onGround(s.at.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0.4);
        const out = p.clone().sub(s.at).addScaledVector(up, -p.clone().sub(s.at).dot(up)).normalize();
        this.fire.cloud(p, out.multiplyScalar(6).addScaledVector(up, 1), 1.2, 2.2, 2.2, DUST0, DUST1, 0.2, 1.6);
      }
    }
    const pour = smooth(0, 1.5, M.erupt) * (1 - smooth(M.last - 2, M.last + 4, M.erupt));
    const blast = Math.exp(-M.erupt / 0.4);
    // Light: the crater's red-orange flicker, a flash at the blast.
    const sl = this.n('craterLight') * pour + this.n('blastLight') * blast;
    if (sl > 0.5) fireSrc.push({ x: crater.x + up.x * 3, y: crater.y + up.y * 3, z: crater.z + up.z * 3, r: 1 * sl, g: 0.36 * sl, b: 0.08 * sl, range: 50, flicker: 0.45, seed: id * 2.7 });
    if (pour <= 0.01) return;
    // The ash column: thick black puffs climbing fast, spreading at the top; the lowest lit red by the crater.
    const nc = Math.ceil(realDt * this.n('columnRate') * pour);
    for (let i = 0; i < nc; i++) {
      const h = Math.random() * 6;
      const p = crater.clone().addScaledVector(up, 1 + h).add(rnd3(1.5));
      const v = up.clone().multiplyScalar(this.n('columnSpeed') * (0.7 + Math.random() * 0.5)).add(rnd3(1.2));
      const lit = h < 2.5;
      this.fire.cloud(p, v, 2 + Math.random() * 1.5, 1.8 + Math.random(), 9 + Math.random() * 4, lit ? lavaCol.clone().multiplyScalar(0.45) : ASH0, ASH1, 0.6, 0.25);
    }
    // The canopy: ash spreading out wide high over it (the sky goes dark round it).
    if (Math.random() < realDt * this.n('canopyRate') * pour) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * 18;
      const p = crater.clone().addScaledVector(up, this.n('canopyHeight') + rnd(4)).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr);
      this.fire.cloud(p, this._a.copy(e1).multiplyScalar(Math.cos(a) * 2.5).addScaledVector(e2, Math.sin(a) * 2.5), 7, 2.2, 14, ASH0, SMOKE1, 0.05, 0.1);
    }
    // Lava thrown up out of the crater.
    const nf = Math.ceil(dt * this.n('fountainRate') * pour);
    for (let i = 0; i < nf; i++)
      this.spawn(crater.clone().add(rnd3(1.5)), rnd3(3).clone().addScaledVector(up, 7 + Math.random() * 9), 1.2 + Math.random() * 0.8, 0.1 + Math.random() * 0.12, -0.04, (Math.random() < 0.3 ? hotCol : lavaCol).clone().multiplyScalar(0.8 + 0.6 * Math.random()), 0.1, -9.8);
    if (Math.random() < dt * 4 * pour) this.fire.sparks(crater.clone().addScaledVector(up, 1.5), 10, 10, 1.8);
    // Ash falling round it.
    const na = Math.ceil(realDt * this.n('ashRate') * pour);
    for (let i = 0; i < na; i++) {
      const p = onMountain(this.n('ashRadius'), 14 + Math.random() * 12);
      this.fire.cloud(p, up.clone().multiplyScalar(-(1.4 + Math.random())).add(rnd3(0.6)), 0.07, 0.02, 9, FLAKE, FLAKE1, 0, 0.05);
    }
  }

  private bombFx(b: MountainBomb, to: THREE.Vector3, dt: number, lavaCol: THREE.Color, hotCol: THREE.Color, fireSrc: FireSource[]): void {
    const from = this.onGround(b.from, 2, this._a);
    const p = this._b.copy(from).lerp(to, b.k);
    const up = p.clone().normalize();
    const span = from.distanceTo(to);
    const H = this.n('bombArc') + span * 0.35;
    p.copy(this.onGround(p, 0, p)).addScaledVector(up, (1 - b.k) * 2 + 4 * H * b.k * (1 - b.k));
    if (this.cam.distanceTo(p) > 220) return;
    // A glowing blob, a flame skin and a smoke trail behind it.
    this.spawn(p, new THREE.Vector3(), Math.max(0.04, dt * 1.6), this.n('bombSize'), 0, hotCol.clone().multiplyScalar(1.5), 0, 0);
    this.spawn(p.clone().add(new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15))), new THREE.Vector3(), 0.35, this.n('bombSize') * 0.8, -0.4, lavaCol.clone().multiplyScalar(1.1), 0, 0);
    if (Math.random() < dt * this.n('trailRate')) this.fire.cloud(p, up.clone().multiplyScalar(0.3), 0.35, 0.9, 2.6, SMOKE0, SMOKE1, 0.3, 1);
    fireSrc.push({ x: p.x, y: p.y, z: p.z, r: 3, g: 1.1, b: 0.2, range: 7, flicker: 0.3, seed: b.id * 0.7 });
  }

  private land(at: THREE.Vector3, hotCol: THREE.Color, fireSrc: FireSource[]): void {
    if (this.cam.distanceTo(at) > 220) return;
    const up = at.clone().normalize();
    this.fire.burst(at.clone().addScaledVector(up, 0.3));
    this.fire.blaze(at.clone(), this.n('bombBurn'), 1.2);
    for (let i = 0; i < 18; i++) this.spawn(at.clone().addScaledVector(up, 0.3), new THREE.Vector3(rnd(5), rnd(5), rnd(5)).addScaledVector(up, 3 + Math.random() * 4), 0.8 + Math.random() * 0.6, 0.08, -0.04, hotCol.clone().multiplyScalar(2), 0.3, -9.8);
    for (let i = 0; i < 5; i++) this.fire.cloud(at.clone().addScaledVector(up, 0.6), new THREE.Vector3(rnd(1.5), rnd(1.5), rnd(1.5)).addScaledVector(up, 1.5), 0.8, 1.5, 3.5, SMOKE0, SMOKE1, 0.4, 1.2);
    this.flashes.push({ at: at.clone().addScaledVector(up, 1), t: 0 });
    void fireSrc;
  }
}
