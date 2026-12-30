/**
 * Fire Mountain on the ground: the land split into slabs with light between them, a crack that runs to it from her palm,
 * and the pale shell of air the blast pushes out. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { emberColour } from './emberGround';
import { MOUNTAIN_LOOK, lookNum } from './spellLooks';
import { Sheet, type Ground } from './swarmGround';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cameraPosition, cos, dot, float, length, max, min, mix, mx_noise_float, mx_worley_noise_vec2, normalWorld, normalize, positionWorld, sin, smoothstep, uniform, uv, varying, vec2, vec3, vec4 } = tsl as any;
export const SPLIT_HALF = 23;

/** k: how far out it has split (0..1.1), heat, light of day, its own number. */
const paint = (P: N, k: N, t: N): N => Fn(() => {
  const r: N = length(P).toVar(), n1: N = mx_noise_float(vec3(P.mul(0.42), k.w)).toVar(), n2: N = mx_noise_float(vec3(P.mul(1.7), k.w.add(4))).toVar(), n3: N = mx_noise_float(vec3(P.mul(6), k.w.add(9))).toVar();
  // Between the slabs, and seven long splits out from the middle.
  const Q: N = P.add(vec2(n1, n2).mul(0.8)).div(4.4).add(k.w), cell: N = mx_worley_noise_vec2(Q), net: N = cell.y.sub(cell.x).mul(2.1);
  const ang: N = atan(P.y, P.x).add(n1.mul(0.35)).add(k.w), arm: N = abs(sin(ang.mul(3.5))).mul(r).mul(0.29).add(smoothstep(4, 0, r).mul(0.4));
  const open: N = smoothstep(0, 5, k.x.mul(SPLIT_HALF - 1.5).sub(r).add(n1.mul(3))).toVar(), wide: N = open.mul(0.34).mul(n2.mul(0.5).add(0.85)).mul(smoothstep(SPLIT_HALF - 1, 8, r).mul(0.8).add(0.2)).toVar();
  const d: N = min(net.add(0.06), arm).add(n3.mul(0.05)).toVar();
  const in_: N = smoothstep(wide, wide.mul(0.15), d).mul(open).toVar(), lip: N = smoothstep(wide.mul(3).add(0.12), wide.mul(0.8), d).mul(open).toVar();
  const beat: N = mx_noise_float(vec3(P.mul(0.5), t.mul(0.5))).mul(0.5).add(0.85), hot: N = in_.mul(k.y).mul(beat).mul(n3.mul(0.35).add(0.95)).toVar();
  const edge: N = smoothstep(SPLIT_HALF, SPLIT_HALF - 3, r), cov: N = max(lip.mul(0.88), in_).mul(edge).mul(smoothstep(0, 0.14, k.y)).toVar();
  const glow: N = emberColour(hot).mul(hot).mul(lookNum(MOUNTAIN_LOOK, 'splitGlow')).add(vec3(0.24, 0.03, 0.006).mul(lip.mul(k.y).mul(0.4)));
  return vec4(vec3(0.013, 0.011, 0.01).mul(k.z.mul(0.9).add(0.1)).mul(cov).add(glow.mul(edge)), cov);
})();

export class Splits {
  readonly sheet: Sheet;
  constructor(ground: Ground) { this.sheet = new Sheet('mountain-splits', SPLIT_HALF, 0.17, paint, ground, 72); }
  put(at: THREE.Vector3, split: number, heat: number, day: number, seed: number, t: number): void {
    if (heat < 0.02) return;
    this.sheet.k.value.set(split, heat, day, seed); this.sheet.t.value = t; this.sheet.lay(at);
  }
}

const MAX_SEG = 900;
/** A crack in the turf: a black torn line with fire deep in it, rebuilt each frame. */
export class Crack {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(MAX_SEG * 12);
  private readonly info = new Float32Array(MAX_SEG * 8);
  private n = 0;
  private readonly s = new THREE.Vector3();
  constructor() {
    const g = new THREE.BufferGeometry(), idx: number[] = [], u = new Float32Array(MAX_SEG * 8);
    for (let i = 0; i < MAX_SEG; i++) { idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3); u.set([0, -1, 0, 1, 1, -1, 1, 1], i * 8); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('cI', new THREE.BufferAttribute(this.info, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setIndex(idx); g.setDrawRange(0, 0);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const I: N = varying(attribute('cI', 'vec2')), y: N = abs(uv().y), n: N = mx_noise_float(positionWorld.mul(5)), f: N = mx_noise_float(positionWorld.mul(17));
    const d: N = y.add(n.mul(0.32)).add(f.mul(0.14)).toVar(), hot: N = smoothstep(0.34, 0.02, d).mul(I.x).toVar(), dark: N = smoothstep(0.78, 0.5, d).mul(I.y);
    m.colorNode = emberColour(hot).mul(hot).mul(lookNum(MOUNTAIN_LOOK, 'crackGlow')).add(vec3(0.22, 0.026, 0.004).mul(smoothstep(1, 0.2, y).mul(I.x).mul(0.35)));
    m.opacityNode = dark; m.fog = false; m.name = 'mountain-crack';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false; this.mesh.name = 'mountain-crack';
  }
  begin(): void { this.n = 0; }
  /** From a to b, w0 to w1 m wide; how hot (0..1) and how dark. */
  add(a: THREE.Vector3, b: THREE.Vector3, up: THREE.Vector3, w0: number, w1: number, h0: number, h1: number, dark: number): void {
    if (this.n >= MAX_SEG) return;
    const s = this.s.subVectors(b, a).cross(up);
    if (s.lengthSq() < 1e-9) return;
    s.normalize();
    const o = this.n * 12, i = this.n++ * 8, P = this.pos;
    const set = (k: number, p: THREE.Vector3, w: number): void => { P[o + k * 3] = p.x + s.x * w; P[o + k * 3 + 1] = p.y + s.y * w; P[o + k * 3 + 2] = p.z + s.z * w; };
    set(0, a, -w0); set(1, a, w0); set(2, b, -w1); set(3, b, w1);
    this.info.set([h0, dark, h0, dark, h1, dark, h1, dark], i);
  }
  finish(warm: boolean): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, Math.max(1, this.n) * 6);
    if (this.n) (g.attributes.position as THREE.BufferAttribute).needsUpdate = (g.attributes.cI as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = warm || this.n > 0;
  }
  get count(): number { return this.n; }
}

/** The blast's shell: thin mist where the air is squeezed, brightest at its rim. */
export class Shell {
  readonly mesh: THREE.Mesh;
  private readonly k: N = uniform(0);
  constructor() {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const rim: N = abs(dot(normalize(normalWorld), normalize(positionWorld.sub(cameraPosition)))).oneMinus(), n: N = mx_noise_float(positionWorld.mul(0.35));
    m.colorNode = vec3(0.9, 0.86, 0.8); m.opacityNode = rim.max(0.001).pow(7).mul(n.mul(0.7).add(0.6).max(0)).mul(this.k);
    m.fog = false; m.name = 'mountain-shell';
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11; this.mesh.visible = false; this.mesh.name = 'mountain-shell';
  }
  put(at: THREE.Vector3, r: number, k: number): void { this.mesh.visible = k > 0.004; this.mesh.position.copy(at); this.mesh.scale.setScalar(r); this.k.value = k; }
}

const ARC = 26, ARCS = 4;
/** Lightning in the column: thin forked strokes that face whoever looks. */
export class Strokes {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(ARC * ARCS * 12);
  private readonly k = new Float32Array(ARC * ARCS * 4);
  private n = 0;
  private readonly s = new THREE.Vector3();
  private readonly e = new THREE.Vector3();
  constructor() {
    const g = new THREE.BufferGeometry(), idx: number[] = [], u = new Float32Array(ARC * ARCS * 8);
    for (let i = 0; i < ARC * ARCS; i++) { idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3); u.set([0, -1, 0, 1, 1, -1, 1, 1], i * 8); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('sK', new THREE.BufferAttribute(this.k, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setIndex(idx); g.setDrawRange(0, 0);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const y: N = abs(uv().y).oneMinus().max(0.001), K: N = varying(attribute('sK', 'float'));
    m.colorNode = vec3(0.55, 0.5, 1).mul(y.pow(2).mul(0.7)).add(vec3(1, 0.96, 1).mul(smoothstep(0.72, 0.9, y).mul(3))).mul(K);
    m.fog = false; m.name = 'mountain-strokes';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 12; this.mesh.visible = false; this.mesh.name = 'mountain-strokes';
  }
  begin(): void { this.n = 0; }
  line(pts: readonly THREE.Vector3[], w: number, k: number, eye: THREE.Vector3): void {
    for (let i = 0; i + 1 < pts.length && this.n < ARC * ARCS; i++) {
      const a = pts[i], b = pts[i + 1], thin = 1 - 0.6 * (i / pts.length), s = this.s.subVectors(b, a).cross(this.e.subVectors(eye, a)).normalize().multiplyScalar(w * thin), o = this.n * 12;
      [[a, -1], [a, 1], [b, -1], [b, 1]].forEach(([p, g], j) => { const q = p as THREE.Vector3, h = g as number; this.pos[o + j * 3] = q.x + s.x * h; this.pos[o + j * 3 + 1] = q.y + s.y * h; this.pos[o + j * 3 + 2] = q.z + s.z * h; this.k[this.n * 4 + j] = k * thin; });
      this.n++;
    }
  }
  finish(warm: boolean): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, Math.max(1, this.n) * 6);
    if (this.n) (g.attributes.position as THREE.BufferAttribute).needsUpdate = (g.attributes.sK as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = warm || this.n > 0;
  }
}
void cos; void float; void mix;
