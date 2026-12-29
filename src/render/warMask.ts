/**
 * War Fever's great war mask of fire: horned, scowling, its jaw full of teeth. Modelled in code (about 1 high, facing +z)
 * as a burning crust with fire in its cracks, eyes and mouth. It rises out of the drum from its brow down, opens its jaw
 * and roars, then breaks into burning pieces that pour down on the fighters. Graphics only.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as tsl from 'three/tsl';
import { WAR_LOOK, lookColour } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, cos, cross, dot, float, fract, length, max, mix, mx_noise_float, normalize, pow, sin, smoothstep, step, uniform, varying, vec3, vec4 } = tsl as any;

/** kind: 0 crust, 1 eye, 2 tooth or horn, 3 the fire in its throat. jaw: 1 on what moves with the lower jaw. */
const KIND = { crust: 0, eye: 1, bone: 2, fire: 3 } as const;
/** The jaw's hinge (y, z). */
export const HINGE = [-0.1, -0.02] as const;

const bump = (x: number, w: number): number => Math.exp(-((x / w) ** 2));
/** Half its width at a height, and how far forward it stands there. */
const halfWide = (y: number): number => 0.335 + 0.05 * bump(y - 0.19, 0.075) + 0.045 * bump(y + 0.03, 0.06) - 0.62 * Math.max(0, -y - 0.03) ** 1.25 - 0.9 * Math.max(0, y - 0.28) ** 1.4;
export function faceDepth(x: number, y: number): number {
  const u = Math.min(1, Math.abs(x) / halfWide(y)), ax = Math.abs(x), brow = 0.13 + ax * 0.42;
  let z = 0.3 * Math.sqrt(Math.max(0, 1 - u * u * 0.96));
  z += 0.1 * 1.35 * bump(y - brow, 0.045) * bump(ax - 0.13, 0.15); // a heavy, angry brow
  z -= 0.17 * bump(ax - 0.145, 0.085) * bump(y - 0.05 - (ax - 0.145) * 0.35, 0.052); // the eyes, deep
  z += 0.13 * bump(x, 0.05 + 0.06 * Math.max(0, 0.12 - y)) * smooth(0.2, -0.06, y) * smooth(-0.17, -0.1, y); // the nose
  z += 0.085 * bump(ax - 0.215, 0.06) * bump(y + 0.045 + (ax - 0.2) * -0.5, 0.045); z -= 0.07 * bump(ax - 0.2, 0.06) * bump(y + 0.16, 0.05); // cheekbones
  z += 0.035 * bump(((y - 0.32) % 0.07) - 0.035, 0.014) * smooth(0.27, 0.33, y) * (1 - u); // creases in the forehead
  z += 0.03 * bump(Math.abs(x) - (0.12 + (0.0 - y) * 0.5), 0.02) * smooth(-0.02, -0.1, y); // the snarl's folds
  return z;
}
function smooth(a: number, b: number, t: number): number { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); }

function part(g: THREE.BufferGeometry, kind: number, jaw: number): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g;
  q.deleteAttribute('uv');
  if (!q.attributes.normal) q.computeVertexNormals();
  const n = q.attributes.position.count;
  q.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n * 2).map((_, i) => (i % 2 ? jaw : kind)), 2));
  return q;
}
/** The face between two heights (rows of points across it), its sides folded back. */
function shell(y0: number, y1: number, rows: number, lip: (x: number, y: number) => number): THREE.BufferGeometry {
  const cols = 44, P: number[] = [], I: number[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const v = y0 + ((y1 - y0) * r) / rows, s = (c / cols) * 2 - 1, u = Math.sin((s * Math.PI) / 2) * (1 - 0.0 * s), w = halfWide(v), x = u * w;
    const y = v + lip(x, r / rows);
    P.push(x, y, faceDepth(x, v) - 0.22 * Math.abs(s) ** 6);
    if (r && c) { const k = r * (cols + 1) + c, b = k - cols - 1; I.push(b - 1, b, k, b - 1, k, k - 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** A curved, tapering horn through these points. */
function horn(pts: THREE.Vector3[], r: number, rings: number): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(pts), n = 26, m = 9, F = path.computeFrenetFrames(n, false), P: number[] = [], I: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, at = path.getPoint(t), w = r * (1 - t) ** 0.72 * (1 + 0.13 * Math.max(0, Math.sin(t * rings * Math.PI * 2)) * (1 - t)) + 0.001;
    for (let k = 0; k <= m; k++) { const a = (k / m) * Math.PI * 2; P.push(...at.clone().addScaledVector(F.normals[i], Math.cos(a) * w).addScaledVector(F.binormals[i], Math.sin(a) * w).toArray()); if (i && k) { const j = i * (m + 1) + k, b = j - m - 1; I.push(b - 1, b, j, b - 1, j, j - 1); } }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

export function maskGeometry(): THREE.BufferGeometry {
  const bits: THREE.BufferGeometry[] = [], v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  // The upper lip curls up at its corners over the fangs; the lower jaw is its own piece.
  bits.push(part(shell(-0.2, 0.52, 46, (x, r) => (1 - r) ** 6 * (0.05 * bump(Math.abs(x) - 0.13, 0.05) - 0.015)), KIND.crust, 0));
  bits.push(part(shell(-0.5, -0.215, 18, (x, r) => r ** 5 * (-0.035 * bump(x, 0.14))), KIND.crust, 1));
  const lid = new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2); lid.scale(0.215, 0.075, 0.31).translate(0, 0.505, 0);
  bits.push(part(lid, KIND.crust, 0));
  // Fire in the throat and behind the eyes.
  const throat = new THREE.CircleGeometry(0.15, 20); throat.scale(1.25, 1.1, 1).translate(0, -0.24, 0.03);
  bits.push(part(throat, KIND.fire, 0));
  for (const s of [-1, 1]) {
    const eye = new THREE.SphereGeometry(1, 14, 10); eye.scale(0.06, 0.021, 0.03).rotateZ(s * 0.42).translate(s * 0.148, 0.055, faceDepth(0.148, 0.055) + 0.012);
    bits.push(part(eye, KIND.eye, 0));
    // Great horns, out, forward and up; small ones on the brow; tusks from the jaw.
    bits.push(part(horn([v(s * 0.27, 0.33, 0.1), v(s * 0.5, 0.42, 0.12), v(s * 0.72, 0.62, 0.2), v(s * 0.7, 0.93, 0.32)], 0.085, 9), KIND.bone, 0));
    bits.push(part(horn([v(s * 0.14, 0.42, 0.2), v(s * 0.19, 0.55, 0.26), v(s * 0.2, 0.68, 0.24)], 0.035, 4), KIND.bone, 0));
    bits.push(part(horn([v(s * 0.2, -0.27, 0.16), v(s * 0.25, -0.17, 0.25), v(s * 0.235, -0.03, 0.29)], 0.034, 0), KIND.bone, 1));
    for (let i = 0; i < 5; i++) {
      const x = s * (0.028 + i * 0.045), len = i === 2 ? 0.125 : 0.062, z = faceDepth(x, -0.19) - 0.03;
      const up = new THREE.ConeGeometry(0.02 + (i === 2 ? 0.01 : 0), len, 6); up.rotateX(Math.PI).translate(x, -0.2 - len * 0.42, z);
      bits.push(part(up, KIND.bone, 0));
      const lo = new THREE.ConeGeometry(0.018, 0.065, 6); lo.translate(x * 0.9, -0.205, faceDepth(x, -0.24) - 0.035);
      bits.push(part(lo, KIND.bone, 1));
    }
  }
  // A crest of blades over the brow, tallest in the middle.
  for (let i = -5; i <= 5; i++) {
    const a = i * 0.17, len = 0.42 - Math.abs(i) * 0.028, b = new THREE.ConeGeometry(0.042, len, 4); b.scale(1, 1, 0.3).translate(0, len / 2, 0).rotateZ(-a).translate(Math.sin(a) * 0.36, 0.16 + Math.cos(a) * 0.32, 0.06);
    bits.push(part(b, KIND.crust, 0));
  }
  const g = mergeGeometries(bits)!, P = g.attributes.position, n = P.count, C = new Float32Array(n * 4);
  // Each triangle knows its own middle: it breaks away on its own (by threes, so that it falls in pieces, not dust).
  for (let t = 0; t < n; t += 3) {
    const x = (P.getX(t) + P.getX(t + 1) + P.getX(t + 2)) / 3, y = (P.getY(t) + P.getY(t + 1) + P.getY(t + 2)) / 3, z = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3, r = Math.sin(t * 12.9898) * 43758.5453;
    for (let k = 0; k < 3; k++) C.set([x, y, z, r - Math.floor(r)], (t + k) * 4);
  }
  g.setAttribute('mid', new THREE.BufferAttribute(C, 4));
  return g;
}

export class WarMask {
  readonly mesh: THREE.Mesh;
  /** How far risen, the jaw, how far apart; seconds. How high it hangs (m, for the fall); light of day. */
  private readonly k: N = uniform(new THREE.Vector4());
  private readonly h: N = uniform(new THREE.Vector4());

  constructor() {
    const c = (n: string): N => { const v = lookColour(WAR_LOOK[n]); return vec3(v.r, v.g, v.b); };
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true });
    const K: N = varying(attribute('kind', 'vec2'), 'vMaskK'), P: N = varying(attribute('position', 'vec3'), 'vMaskP'), vN: N = varying(vec3(0, 0, 1), 'vMaskN'), vX: N = varying(vec3(0, 0, 0), 'vMaskX'), vE: N = varying(float(0), 'vMaskE');
    const k: N = this.k, t: N = k.w;
    m.positionNode = Fn(() => {
      const p: N = attribute('position', 'vec3').toVar(), o: N = attribute('normal', 'vec3').toVar(), M: N = attribute('mid', 'vec4'), jaw: N = attribute('kind', 'vec2').y;
      const turn = (q: N, a: N): N => vec3(q.x, q.y.mul(cos(a)).sub(q.z.mul(sin(a))), q.y.mul(sin(a)).add(q.z.mul(cos(a))));
      const a: N = k.y.mul(0.8).mul(jaw).toVar(), hinge: N = vec3(0, HINGE[0], HINGE[1]);
      p.assign(turn(p.sub(hinge), a).add(hinge).sub(vec3(0, k.y.mul(jaw).mul(0.07), 0))); o.assign(turn(o, a));
      const mid: N = turn(M.xyz.sub(hinge), a).add(hinge).toVar();
      // It shudders with its roar.
      p.addAssign(vec3(sin(t.mul(61)), sin(t.mul(73).add(2)), 0).mul(k.y).mul(0.004));
      // Broken: each piece leaps out, tumbles, and falls to the ground, smaller and smaller.
      const e: N = smoothstep(M.w.mul(0.3), M.w.mul(0.3).add(0.7), k.z).toVar(), spin: N = e.mul(M.w.mul(9).add(3)), axis: N = normalize(vec3(M.w.sub(0.5), fract(M.w.mul(7)).sub(0.5), 0.35));
      const q: N = p.sub(mid).toVar(), rolled: N = q.mul(cos(spin)).add(cross(axis, q).mul(sin(spin))).add(axis.mul(dot(axis, q)).mul(cos(spin).oneMinus()));
      const way: N = normalize(vec3(mid.x, 0.2, mid.z.sub(0.05)).add(axis.mul(0.35))), fly: N = way.mul(e.mul(fract(M.w.mul(13)).mul(0.9).add(0.35))).add(vec3(0, e.mul(0.35).sub(e.mul(e).mul(this.h.x.add(mid.y).add(0.35))), 0));
      vN.assign((tsl as any).modelWorldMatrix.mul(vec4(o, 0)).xyz);
      const at: N = mix(p, mid.add(rolled.mul(e.oneMinus().max(0.12))).add(fly), step(0.0001, k.z)).toVar();
      vX.assign((tsl as any).modelWorldMatrix.mul(vec4(at, 1)).xyz); vE.assign(e);
      return at;
    })();
    const nn: N = normalize(vN), look: N = normalize(cameraPosition.sub(vX)), rim: N = pow(abs(dot(nn, look)).oneMinus(), 1.8);
    const big: N = mx_noise_float(P.mul(5).sub(vec3(0, t.mul(0.9), 0))), fine: N = mx_noise_float(P.mul(17).sub(vec3(0, t.mul(2.6), 0)));
    // Fire shows through the cracks of a charred crust and licks up over it.
    const crack = (s: number, w: number): N => smoothstep(w, w * 0.25, abs(mx_noise_float(P.mul(s).add(mx_noise_float(P.mul(s * 1.7)).mul(0.5)).add(s))));
    const seam: N = crack(6.5, 0.05).mul(big.mul(0.7).add(0.75)).max(crack(15, 0.075).mul(0.55)).toVar(), lick: N = smoothstep(0.15, 0.8, big.add(fine.mul(0.55)));
    const paint: N = smoothstep(0.012, 0.005, abs(P.y.add(0.02).add(abs(P.x).sub(0.2).mul(0.5)))).mul(step(0.17, abs(P.x))).mul(0.8);
    const isEye: N = step(0.5, K.x).mul(step(K.x, 1.5)), isBone: N = step(1.5, K.x).mul(step(K.x, 2.5)), isFire: N = step(2.5, K.x);
    // (Deep places glow from the fire behind; what stands out is black crust with light on it.)
    const deepIn: N = pow(smoothstep(0.13, 0.02, length(vec3(abs(P.x).sub(0.15), P.y.sub(0.045), 0).mul(vec3(0.8, 1.5, 1)))), 1.5).mul(0.6).add(smoothstep(0.1, 0, abs(P.y.add(0.2))).mul(smoothstep(0.24, 0.1, abs(P.x))).mul(0.3)), heat: N = max(max(seam.mul(0.95), lick.mul(0.3)), max(rim.mul(0.5), paint)).max(deepIn).mul(isBone.mul(-0.5).add(1)).mul(k.y.mul(0.3).add(0.85)).add(vE.mul(0.7)).toVar();
    const crust: N = mix(c('charColour'), c('boneColour'), isBone).mul(max(nn.y, 0).mul(1.6).add(pow(max(dot(nn, look), 0), 2).mul(0.7)).add(0.06)).mul(this.h.y);
    const ember = (h: N): N => mix(mix(c('emberLow'), c('emberMid'), smoothstep(0, 0.45, h)), c('emberTop'), smoothstep(0.55, 1.1, h)).mul(smoothstep(0.02, 0.3, h));
    const burning: N = ember(heat);
    const inner: N = mix(c('emberMid'), c('emberTop'), fine.mul(0.8).add(0.4).clamp(0, 1)).mul(k.y.mul(0.45).add(0.9));
    m.colorNode = mix(mix(crust.add(burning), inner, isFire), c('coreColour').mul(1.7), isEye);
    m.opacityNode = smoothstep(0, 0.12, k.x).mul(smoothstep(1, 0.72, vE)).mul(isFire.mul(step(0.02, k.z)).oneMinus());
    m.fog = false;
    m.name = 'war-mask';
    this.mesh = new THREE.Mesh(maskGeometry(), m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 9;
    this.mesh.name = 'war-mask';
  }

  /** at: its middle (world); side, up, fwd: how it stands; size (m); high: how far its middle is over the ground (m). */
  put(at: THREE.Vector3, side: THREE.Vector3, up: THREE.Vector3, fwd: THREE.Vector3, size: number, high: number, risen: number, jaw: number, apart: number, t: number, light: number): void {
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrix.makeBasis(side, up, fwd).scale(new THREE.Vector3(size, size, size)).setPosition(at);
    this.mesh.matrixWorldNeedsUpdate = true;
    this.k.value.set(risen, jaw, apart, t);
    this.h.value.set(high / size, 0.2 + 0.8 * light, 0, 0);
    this.mesh.visible = risen > 0.01 && apart < 1;
  }
}
