/**
 * Spirit Ward's look (step 30, the coordinator's design, approved by Elliott as is).
 * The forming: a shimmer of pale light races from her staff to the target; a soft pulse and a ring of light spread
 * over the ground (about 10 m across); round each warded one her tribe's marks rise glowing from the ground, spin once
 * and fold upward, and it is wrapped in its own close-fitting bubble of faint, rippling spirit light (soft cyan rim,
 * her tribe's colour running through its shimmer). While it lasts the bubble is subtle: a soft rim and slow drifting
 * motes. A hit lights a bright hexagonal ripple where the blow or spell landed and the attack sparks off it. Near the
 * end it flickers; at the end it cracks like thin ice and dissolves into falling motes.
 *
 * The bubbles are one instanced sphere (TSL: fresnel rim, noise shimmer, hex ripple, crack); the marks one instanced
 * quad set with a code-drawn atlas of the four tribes' marks (original designs); the rest are SpiritFx particles and
 * lights. Every number and colour is in WARD_LOOK (src/render/spellLooks.ts). Graphics only. No sound yet.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { WARD_LOOK, lookColour, lookNum } from './spellLooks';
import type { FireSource } from './fireLight';
import { R } from './terrainMath';

const {
  float, vec2, vec3, vec4, attribute, varying, normalize, cross, dot, abs, max, mix, smoothstep, mod, select, acos, clamp, exp, uv,
  positionLocal, positionGeometry, cameraPosition, mx_fractal_noise_float, time, texture, sin,
} = tsl as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** One warded person now (id; feet on the ground; seconds since warded; seconds left; tribe 0..3). */
export interface WardNow { id: number; feet: THREE.Vector3; t: number; left: number; tribe: number }
/** A Spirit Ward cast under way (key; her staff's bead or null; the target; 0..1 of the cast till it lands; tribe). */
export interface WardCast { key: number; staff: THREE.Vector3 | null; at: THREE.Vector3; k: number; tribe: number }
/** A ward's landing circle (id; centre; radius m; seconds since it landed; seconds it shows; tribe). */
export interface WardRing { id: number; at: THREE.Vector3; r: number; t: number; last: number; tribe: number }
/** A hit on a ward (whose; where it came from). */
export interface WardHit { id: number; from: THREE.Vector3; spell: boolean }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const TRIBE_GLOW = ['#ff8a5c', '#7aa8ff', '#6ee09a', '#ffd25a'];
const CAP = 64;

/** The same shape, set to be drawn many times over (a plain shape is only ever drawn once, whatever its count says). */
function instanced(g: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const out = new THREE.InstancedBufferGeometry();
  out.setIndex(g.index);
  for (const k of Object.keys(g.attributes)) out.setAttribute(k, g.attributes[k]);
  out.instanceCount = 0;
  return out;
}
const MARK_CAP = CAP * 6;
const CENTRE = 0.95; // m above the feet
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

interface Bubble {
  id: number; c: THREE.Vector3; up: THREE.Vector3; tribe: number; t: number; left: number;
  hit: THREE.Vector3; hitAge: number; crack: number; seen: boolean; moteT: number;
}

/** The four tribes' marks, drawn in code (white strokes, soft glow) in a 4 x 1 atlas: Bison horns, Lion sun-mane,
 *  Serpent coil, Owl eyes. */
function markAtlas(): THREE.Texture {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S * 4;
  cv.height = S;
  const g = cv.getContext('2d')!;
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = '#ffffff';
  g.shadowBlur = 10;
  g.lineWidth = 7;
  const at = (i: number, f: () => void): void => {
    g.save();
    g.translate(i * S + S / 2, S / 2);
    f();
    g.restore();
  };
  // Bison: two sweeping horns over a brow bar, three dots under.
  at(0, () => {
    g.beginPath(); g.moveTo(-14, 4); g.quadraticCurveTo(-46, 0, -40, -36); g.stroke();
    g.beginPath(); g.moveTo(14, 4); g.quadraticCurveTo(46, 0, 40, -36); g.stroke();
    g.beginPath(); g.moveTo(-18, 8); g.lineTo(18, 8); g.stroke();
    for (const x of [-14, 0, 14]) { g.beginPath(); g.arc(x, 28, 4.5, 0, Math.PI * 2); g.fill(); }
  });
  // Lion: a ring with eight rays (the mane), two eye dots.
  at(1, () => {
    g.beginPath(); g.arc(0, 0, 20, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 29, Math.sin(a) * 29); g.lineTo(Math.cos(a) * (k % 2 ? 40 : 46), Math.sin(a) * (k % 2 ? 40 : 46)); g.stroke();
    }
    for (const x of [-8, 8]) { g.beginPath(); g.arc(x, -3, 3.5, 0, Math.PI * 2); g.fill(); }
  });
  // Serpent: an S coil with a head dot and a forked tongue.
  at(2, () => {
    g.beginPath(); g.moveTo(-30, 34); g.bezierCurveTo(30, 34, 30, 0, 0, 0); g.bezierCurveTo(-30, 0, -30, -34, 26, -34); g.stroke();
    g.beginPath(); g.arc(28, -34, 6, 0, Math.PI * 2); g.fill();
    g.lineWidth = 4; g.beginPath(); g.moveTo(34, -34); g.lineTo(44, -40); g.moveTo(34, -34); g.lineTo(44, -28); g.stroke();
  });
  // Owl: two round eyes with pupils, ear tufts, a beak.
  at(3, () => {
    for (const x of [-17, 17]) { g.beginPath(); g.arc(x, -4, 14, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(x, -4, 4.5, 0, Math.PI * 2); g.fill(); }
    g.beginPath(); g.moveTo(-30, -20); g.lineTo(-36, -40); g.moveTo(30, -20); g.lineTo(36, -40); g.stroke();
    g.beginPath(); g.moveTo(-6, 14); g.lineTo(0, 28); g.lineTo(6, 14); g.stroke();
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class WardFx {
  readonly group = new THREE.Group();
  private readonly bubbles = new Map<number, Bubble>();
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly bA: THREE.InstancedBufferAttribute;
  private readonly bB: THREE.InstancedBufferAttribute;
  private readonly bC: THREE.InstancedBufferAttribute;
  private readonly mesh: THREE.Mesh;
  private readonly mGeo: THREE.InstancedBufferGeometry;
  private readonly mA: THREE.InstancedBufferAttribute;
  private readonly mB: THREE.InstancedBufferAttribute;
  private readonly mC: THREE.InstancedBufferAttribute;
  private readonly mD: THREE.InstancedBufferAttribute;
  private readonly marks: THREE.Mesh;
  private readonly heads = new Map<number, THREE.Vector3>();
  private readonly rings = new Map<number, number>();
  private readonly pulses: { at: THREE.Vector3; t: number; tribe: number }[] = [];
  private readonly flashes: { at: THREE.Vector3; t: number }[] = [];

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'spirit-wards';
    // ---- the bubbles
    this.geo = instanced(new THREE.SphereGeometry(1, 36, 24));
    this.bA = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
    this.bB = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
    this.bC = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
    for (const a of [this.bA, this.bB, this.bC]) a.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('wA', this.bA);
    this.geo.setAttribute('wB', this.bB);
    this.geo.setAttribute('wC', this.bC);
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, this.bubbleMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.group.add(this.mesh);
    // ---- the marks
    this.mGeo = instanced(new THREE.PlaneGeometry(1, 1));
    this.mA = new THREE.InstancedBufferAttribute(new Float32Array(MARK_CAP * 4), 4);
    this.mB = new THREE.InstancedBufferAttribute(new Float32Array(MARK_CAP * 4), 4);
    this.mC = new THREE.InstancedBufferAttribute(new Float32Array(MARK_CAP * 4), 4);
    this.mD = new THREE.InstancedBufferAttribute(new Float32Array(MARK_CAP * 4), 4);
    for (const a of [this.mA, this.mB, this.mC, this.mD]) a.setUsage(THREE.DynamicDrawUsage);
    this.mGeo.setAttribute('mA', this.mA);
    this.mGeo.setAttribute('mB', this.mB);
    this.mGeo.setAttribute('mC', this.mC);
    this.mGeo.setAttribute('mD', this.mD);
    this.mGeo.instanceCount = 0;
    this.marks = new THREE.Mesh(this.mGeo, this.markMaterial());
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 5;
    this.marks.visible = false;
    this.group.add(this.marks);
  }

  private bubbleMaterial(): THREE.MeshBasicNodeMaterial {
    const L = WARD_LOOK;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const A: N = attribute('wA', 'vec4'), B: N = attribute('wB', 'vec4'), C: N = attribute('wC', 'vec4');
    const up: N = normalize(A.xyz);
    const t1: N = normalize(cross(up, vec3(0.31, 0.87, 0.38)));
    const t2: N = cross(up, t1);
    // The shape's own points: positionLocal turns into the placed point once positionNode is set, and the rim needs these.
    const p: N = positionGeometry;
    const rx = float(lookNum(L, 'width')), ry = float(lookNum(L, 'height'));
    // Breathing a touch (slow ripple of its skin).
    const wob: N = float(1).add(sin(p.y.mul(6).add(time.mul(2.1)).add(A.x.mul(3))).mul(0.012));
    const world: N = A.xyz.add(t1.mul(p.x.mul(rx).mul(wob))).add(up.mul(p.y.mul(ry).mul(wob))).add(t2.mul(p.z.mul(rx).mul(wob)));
    m.positionNode = world;
    const vW: N = varying(world), vN: N = varying(t1.mul(p.x.div(rx)).add(up.mul(p.y.div(ry))).add(t2.mul(p.z.div(rx)))), vP: N = varying(p);
    const vA: N = varying(A.w), vB: N = varying(B), vC: N = varying(C);
    const n: N = normalize(vN);
    const view: N = normalize(cameraPosition.sub(vW));
    const fres: N = float(1).sub(abs(dot(n, view)));
    const rim: N = fres.pow(2.4);
    // The shimmer: soft noise drifting up its skin, her tribe's colour running through it.
    const nz: N = mx_fractal_noise_float(vP.mul(2.6).add(vec3(0, time.mul(-0.45), time.mul(0.2))), 3, 2.0, 0.5).mul(0.5).add(0.5);
    const shimmer: N = smoothstep(0.45, 0.85, nz);
    const edge: N = lookColour(L.edgeColour), pale: N = lookColour(L.paleColour);
    const base: N = mix(vec3(edge.r, edge.g, edge.b), vC.xyz, shimmer.mul(lookNum(L, 'tribeMix')));
    let col: N = base.mul(rim.mul(float(0.55).add(nz.mul(0.9)))).add(vec3(pale.r, pale.g, pale.b).mul(fres.pow(6).mul(0.6)));
    col = col.add(base.mul(shimmer.mul(0.07)));
    // A hit: a bright hexagonal ripple running out from where it landed, the heart flaring white.
    const hd: N = normalize(vB.xyz.add(vec3(1e-4, 0, 0)));
    const age: N = vB.w;
    const ang: N = acos(clamp(dot(n, hd), -1, 1));
    const front: N = age.mul(lookNum(L, 'rippleSpeed'));
    const fade: N = clamp(float(1).sub(age.div(lookNum(L, 'rippleTime'))), 0, 1);
    const band: N = smoothstep(0.45, 0.0, abs(ang.sub(front))).mul(fade);
    const heart: N = smoothstep(0.9, 0.0, ang).mul(exp(age.mul(-6)));
    const hs = lookNum(L, 'hexScale');
    const q: N = vec2(uv().x.mul(hs), uv().y.mul(hs * 0.5));
    const sx: N = vec2(1.0, 1.7320508);
    const ha: N = mod(q, sx).sub(sx.mul(0.5));
    const hb: N = mod(q.sub(sx.mul(0.5)), sx).sub(sx.mul(0.5));
    const g: N = select(dot(ha, ha).lessThan(dot(hb, hb)), ha, hb);
    const hexD: N = max(abs(g.x), abs(g.x).mul(0.5).add(abs(g.y).mul(0.8660254)));
    const line: N = smoothstep(0.38, 0.5, hexD);
    const hexLit: N = line.mul(band.add(heart.mul(0.8))).add(heart.mul(0.35)).add(band.mul(0.12));
    col = col.add(mix(vec3(edge.r, edge.g, edge.b), vec3(pale.r, pale.g, pale.b), heart).mul(hexLit.mul(3.2)));
    // The end: cracks like thin ice (bright lines first), then the pieces go.
    const crack: N = vC.w;
    const cz: N = mx_fractal_noise_float(vP.mul(3.4), 2, 2.0, 0.5).mul(0.5).add(0.5);
    const lines: N = smoothstep(0.035, 0.0, abs(cz.sub(0.5))).mul(smoothstep(0.0, 0.25, crack));
    const keep: N = smoothstep(crack.mul(1.3).sub(0.3), crack.mul(1.3).sub(0.1), mx_fractal_noise_float(vP.mul(1.6).add(7.1), 2, 2.0, 0.5).mul(0.5).add(0.5));
    col = col.mul(select(crack.greaterThan(0.0), keep, float(1))).add(vec3(pale.r, pale.g, pale.b).mul(lines.mul(keep).mul(2.5)));
    m.colorNode = col.mul(vA);
    m.opacityNode = float(1);
    m.fog = true;
    m.name = 'ward-bubble';
    return m;
  }

  private markMaterial(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const A: N = attribute('mA', 'vec4'), B: N = attribute('mB', 'vec4'), C: N = attribute('mC', 'vec4'), D: N = attribute('mD', 'vec4');
    const p: N = positionLocal;
    m.positionNode = A.xyz.add(B.xyz.mul(p.x.mul(A.w))).add(C.xyz.mul(p.y.mul(A.w)));
    const cell: N = varying(B.w);
    const vD: N = varying(D);
    const tex = typeof document !== 'undefined' ? markAtlas() : new THREE.Texture();
    const s: N = texture(tex, vec2(uv().x.add(cell).div(4), uv().y));
    m.colorNode = vD.xyz.mul(s.a.mul(vD.w).mul(2.2)).add(vec3(1, 1, 1).mul(s.r.mul(s.a).mul(vD.w).mul(0.6)));
    m.opacityNode = float(1);
    m.name = 'ward-marks';
    void vec4;
    return m;
  }

  /** The ground under a point, lifted. */
  private onGround(p: THREE.Vector3, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** dt: effect time (slowed with the workshop's Slow). */
  update(dt: number, wards: WardNow[], casts: WardCast[], rings: WardRing[], hits: WardHit[], fireSrc: FireSource[]): void {
    const L = WARD_LOOK;
    const pale = lookColour(L.paleColour), edge = lookColour(L.edgeColour);
    // ---- the shimmer from her staff to the target (after her sweep's cue, landing as the rules land the ward)
    const live = new Set<number>();
    for (const c of casts) {
      live.add(c.key);
      const k0 = 0.62;
      if (c.k < k0 || !c.staff) continue;
      const e = Math.min(1, (c.k - k0) / (1 - k0));
      const to = c.at.clone().addScaledVector(c.at.clone().normalize(), 0.6);
      const head = c.staff.clone().lerp(to, e).addScaledVector(to.clone().normalize(), 4 * lookNum(L, 'shimmerArc') * e * (1 - e));
      const prev = this.heads.get(c.key) ?? c.staff.clone();
      const tint = lookColour(TRIBE_GLOW[c.tribe & 3]);
      const n = Math.ceil(dt * lookNum(L, 'shimmerRate'));
      for (let i = 0; i < n; i++) {
        const p = prev.clone().lerp(head, Math.random()).add(new THREE.Vector3(rnd(0.12), rnd(0.12), rnd(0.12)));
        this.spawn(p, new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3)), 0.35 + Math.random() * 0.35, 0.05, -0.04, (Math.random() < 0.25 ? tint : Math.random() < 0.5 ? edge : pale).clone().multiplyScalar(2), 1.5, 0.2);
      }
      this.spawn(head, new THREE.Vector3(), Math.max(0.035, dt * 1.6), 0.35, 0, pale.clone().multiplyScalar(2.6), 0);
      fireSrc.push({ x: head.x, y: head.y, z: head.z, r: 0.5 * 10, g: 0.9 * 10, b: 1.2 * 10, range: 6, flicker: 0.1, seed: c.key });
      this.heads.set(c.key, head);
    }
    for (const k of this.heads.keys()) if (!live.has(k)) this.heads.delete(k);
    // ---- the landing: a soft pulse and a ring of light over the ground
    for (const r of rings) {
      if (!this.rings.has(r.id)) {
        this.rings.set(r.id, 0);
        this.pulses.push({ at: r.at.clone(), t: 0, tribe: r.tribe });
      }
      const up = r.at.clone().normalize();
      const s1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), s2 = up.clone().cross(s1);
      const spread = smooth(0, lookNum(L, 'ringTime'), r.t);
      const fadeOut = 1 - smooth(r.last * 0.6, r.last, r.t);
      const rr = r.r * (0.15 + 0.85 * spread);
      const n = Math.ceil(dt * lookNum(L, 'ringRate') * fadeOut * (0.4 + 0.6 * (1 - spread * 0.5)));
      const tint = lookColour(TRIBE_GLOW[r.tribe & 3]);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const p = r.at.clone().addScaledVector(s1, Math.cos(a) * rr).addScaledVector(s2, Math.sin(a) * rr);
        const g = this.onGround(p, 0.08, new THREE.Vector3());
        const out = s1.clone().multiplyScalar(Math.cos(a)).addScaledVector(s2, Math.sin(a));
        this.spawn(g, out.multiplyScalar(spread < 1 ? 2.2 : 0.1).addScaledVector(up, 0.25 + Math.random() * 0.3), 0.5 + Math.random() * 0.3, 0.07, 0.02, (Math.random() < 0.2 ? tint : edge).clone().multiplyScalar(1.5), 2, 0.1);
      }
    }
    for (const id of this.rings.keys()) if (!rings.some((r) => r.id === id)) this.rings.delete(id);
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt;
      if (p.t > 0.9) { this.pulses.splice(i, 1); continue; }
      const s = lookNum(L, 'pulseLight') * Math.exp(-p.t / 0.25) * Math.min(1, p.t / 0.05);
      const up = p.at.clone().normalize();
      fireSrc.push({ x: p.at.x + up.x * 2, y: p.at.y + up.y * 2, z: p.at.z + up.z * 2, r: 0.45 * s, g: 0.85 * s, b: 1.15 * s, range: 14, flicker: 0, seed: i });
      if (p.t - dt <= 0) this.spawn(p.at.clone().addScaledVector(up, 0.6), new THREE.Vector3(), 0.45, 1.6, 6, edge.clone().multiplyScalar(1.4), 0);
    }
    // ---- the bubbles
    for (const b of this.bubbles.values()) b.seen = false;
    for (const w of wards) {
      const up = w.feet.clone().normalize();
      const at = w.feet.clone().addScaledVector(up, CENTRE);
      let b = this.bubbles.get(w.id);
      if (!b) {
        if (this.bubbles.size >= CAP) continue;
        b = { id: w.id, c: at.clone(), up: up.clone(), tribe: w.tribe, t: w.t, left: w.left, hit: new THREE.Vector3(1, 0, 0), hitAge: 99, crack: -1, seen: true, moteT: Math.random() };
        this.bubbles.set(w.id, b);
      }
      b.seen = true;
      b.crack = -1;
      b.c.lerp(at, Math.min(1, dt * 12));
      b.up.copy(up);
      b.t = w.t;
      b.left = w.left;
      b.tribe = w.tribe;
    }
    // Hits: the ripple starts where it came from; the attack sparks off.
    for (const h of hits) {
      const b = this.bubbles.get(h.id);
      if (!b || b.crack >= 0) continue;
      const d = h.from.clone().sub(b.c);
      d.addScaledVector(b.up, -d.dot(b.up) * 0.7);
      if (d.lengthSq() < 1e-4) d.set(rnd(1), rnd(1), rnd(1)).addScaledVector(b.up, -0.5);
      d.normalize();
      b.hit.copy(d);
      b.hitAge = 0;
      const W = lookNum(L, 'width'), Hh = lookNum(L, 'height');
      const hp = b.c.clone().addScaledVector(d, W * 1.05).addScaledVector(b.up, d.dot(b.up) * (Hh - W));
      const tint = lookColour(TRIBE_GLOW[b.tribe & 3]);
      for (let i = 0; i < lookNum(L, 'hitSparks'); i++) {
        const v = d.clone().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3(rnd(2.5), rnd(2.5), rnd(2.5)));
        this.spawn(hp, v, 0.25 + Math.random() * 0.25, 0.04, -0.03, (h.spell ? (Math.random() < 0.4 ? tint : pale) : Math.random() < 0.5 ? edge : pale).clone().multiplyScalar(2.4), 3, -3);
      }
      this.spawn(hp, new THREE.Vector3(), 0.16, 0.45, 1.5, pale.clone().multiplyScalar(2.5), 0);
      this.flashes.push({ at: hp, t: 0 });
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      if (f.t > 0.3) { this.flashes.splice(i, 1); continue; }
      const s = lookNum(L, 'hitLight') * (1 - f.t / 0.3);
      fireSrc.push({ x: f.at.x, y: f.at.y, z: f.at.z, r: 0.5 * s, g: 0.9 * s, b: 1.2 * s, range: 5, flicker: 0, seed: 50 + i });
    }
    // Draw (and the ends: cracked like ice, dissolving into falling motes).
    let n = 0, nm = 0;
    const A = this.bA.array as Float32Array, B = this.bB.array as Float32Array, C = this.bC.array as Float32Array;
    const MA = this.mA.array as Float32Array, MB = this.mB.array as Float32Array, MC = this.mC.array as Float32Array, MD = this.mD.array as Float32Array;
    const markT = lookNum(L, 'markTime'), marks = lookNum(L, 'marks'), mSize = lookNum(L, 'markSize'), mRing = lookNum(L, 'markRing');
    const W = lookNum(L, 'width'), Hh = lookNum(L, 'height');
    for (const [id, b] of this.bubbles) {
      if (!b.seen && b.crack < 0) {
        b.crack = 0;
        for (let i = 0; i < lookNum(L, 'crackMotes'); i++) {
          const d = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize();
          const p = b.c.clone().addScaledVector(d, W).addScaledVector(b.up, d.dot(b.up) * (Hh - W));
          this.spawn(p, d.multiplyScalar(0.4).addScaledVector(b.up, 0.3), 0.9 + Math.random() * 0.7, 0.05, -0.02, (Math.random() < 0.5 ? edge : pale).clone().multiplyScalar(1.8), 1.2, -2.2);
        }
      }
      if (b.crack >= 0) {
        b.crack += dt / lookNum(L, 'crackTime');
        if (b.crack >= 1) { this.bubbles.delete(id); continue; }
      }
      b.hitAge += dt;
      const tint = lookColour(TRIBE_GLOW[b.tribe & 3]);
      // Forming after the marks fold up: a bright rim settling to subtle.
      const form = smooth(markT * 0.6, markT, b.t);
      const flash = Math.exp(-Math.max(0, b.t - markT) / 0.35) * form;
      let alpha = form * (lookNum(L, 'rim') + (lookNum(L, 'formFlash') - lookNum(L, 'rim')) * flash);
      // Flicker near the end, faster as it runs out.
      const fl = lookNum(L, 'flickerFrom');
      if (b.crack < 0 && b.left < fl) {
        const k = 1 - b.left / fl;
        const f = Math.sin(b.t * (14 + 26 * k) + id) * Math.sin(b.t * (5.3 + 9 * k) + id * 0.7);
        alpha *= f > 0.35 - 0.5 * k ? 1 : 0.2 + 0.25 * (1 - k);
      }
      if (b.crack >= 0) alpha *= 1.4;
      if (n < CAP) {
        const o = n * 4;
        A[o] = b.c.x; A[o + 1] = b.c.y; A[o + 2] = b.c.z; A[o + 3] = alpha;
        B[o] = b.hit.x; B[o + 1] = b.hit.y; B[o + 2] = b.hit.z; B[o + 3] = b.hitAge;
        C[o] = tint.r; C[o + 1] = tint.g; C[o + 2] = tint.b; C[o + 3] = Math.max(0, b.crack);
        n++;
      }
      // Slow drifting motes on its skin.
      b.moteT += dt * lookNum(L, 'motes') * form;
      while (b.crack < 0 && b.moteT > 1) {
        b.moteT -= 1;
        const d = new THREE.Vector3(rnd(1), rnd(1) * 0.6, rnd(1)).normalize();
        const p = b.c.clone().addScaledVector(d, W).addScaledVector(b.up, rnd(Hh * 0.7));
        this.spawn(p, b.up.clone().multiplyScalar(0.18 + Math.random() * 0.15), 1.4 + Math.random(), 0.035, 0, (Math.random() < 0.3 ? tint : edge).clone().multiplyScalar(1.1), 0.2, 0);
      }
      // The marks: rising from the ground in a ring, one turn, then folding up over it.
      if (b.t < markT && b.crack < 0 && nm + marks <= MARK_CAP) {
        const k = b.t / markT;
        const rise = smooth(0, 0.75, k), fold = smooth(0.62, 1, k);
        const s1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(b.up).normalize(), s2 = b.up.clone().cross(s1);
        const feet = b.c.clone().addScaledVector(b.up, -CENTRE);
        const spin = Math.PI * 2 * smooth(0, 0.85, k) + id;
        const show = smooth(0, 0.12, k) * (1 - smooth(0.82, 1, k));
        for (let i = 0; i < marks; i++) {
          const a = spin + (i / marks) * Math.PI * 2;
          const out = s1.clone().multiplyScalar(Math.cos(a)).addScaledVector(s2, Math.sin(a));
          const tan = s1.clone().multiplyScalar(-Math.sin(a)).addScaledVector(s2, Math.cos(a));
          const rr = mRing * (1 - 0.75 * fold);
          const h = 0.15 + 1.5 * rise + 0.55 * fold;
          const c = feet.clone().addScaledVector(out, rr).addScaledVector(b.up, h);
          const axisUp = b.up.clone().multiplyScalar(1 - fold).addScaledVector(out, -fold).normalize();
          const sz = mSize * (0.6 + 0.4 * rise) * (1 - 0.5 * fold);
          const o = nm * 4;
          MA[o] = c.x; MA[o + 1] = c.y; MA[o + 2] = c.z; MA[o + 3] = sz;
          MB[o] = tan.x; MB[o + 1] = tan.y; MB[o + 2] = tan.z; MB[o + 3] = b.tribe & 3;
          MC[o] = axisUp.x; MC[o + 1] = axisUp.y; MC[o + 2] = axisUp.z; MC[o + 3] = 0;
          MD[o] = tint.r * 0.6 + edge.r * 0.4; MD[o + 1] = tint.g * 0.6 + edge.g * 0.4; MD[o + 2] = tint.b * 0.6 + edge.b * 0.4; MD[o + 3] = show * 1.6;
          nm++;
          if (Math.random() < dt * 30) this.spawn(c, b.up.clone().multiplyScalar(0.4), 0.4, 0.04, 0, tint.clone().multiplyScalar(1.6), 1, 0);
        }
      }
    }
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) for (const a of [this.bA, this.bB, this.bC]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    this.mGeo.instanceCount = nm;
    this.marks.visible = nm > 0;
    if (nm) for (const a of [this.mA, this.mB, this.mC, this.mD]) { a.clearUpdateRanges(); a.addUpdateRange(0, nm * 4); a.needsUpdate = true; }
  }
}
