/**
 * Feathers of light (Call of Kin): one mesh for them all. A spirit bird made of them (its wings beat, fold and dive), those
 * it sheds, the burst as it lands, and those that wrap round someone as they join. Built afresh each frame: the owner
 * calls put() for a feather it places itself, or throw() for one that then flutters down by itself. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, float, mix, mx_noise_float, positionGeometry, sin, smoothstep, uniform, varying, vec3 } = tsl as any;

type V3 = THREE.Vector3;
export interface FeatherColours { warm: THREE.Color; gold: THREE.Color; deep: THREE.Color }
/** One feather: its quill's foot, the way it points, the way its face looks, length and width (m). */
export type Put = (at: V3, along: V3, face: V3, len: number, wide: number, bright: number, gone: number, pale: number, seed: number) => void;

interface Loose { x: V3; v: V3; along: V3; face: V3; len: number; t: number; life: number; seed: number; fall: number }

/** A blade 1 long and 1 wide along +y, curved a little; the shader cuts its outline. */
function blade(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 2, 6), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + 0.5, x = p.getX(i);
    p.setXYZ(i, x, y, -0.16 * y * y - 0.12 * Math.abs(x));
  }
  return g;
}

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), M = new THREE.Matrix4();

export class Feathers {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly uT: N = uniform(0);
  private readonly loose: Loose[] = [];

  constructor(name: string, col: FeatherColours, private readonly cap: number, private readonly ground: (x: number, y: number, z: number) => number) {
    const g = blade();
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('fA', this.info);
    this.mesh = new THREE.InstancedMesh(g, this.material(name, col), cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
    this.mesh.name = name;
  }

  get flying(): number { return this.loose.length; }

  private material(name: string, k: FeatherColours): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const A: N = varying(attribute('fA', 'vec4')), P: N = varying(positionGeometry);
    const v = (q: THREE.Color): N => vec3(q.r, q.g, q.b);
    const x: N = P.x.mul(2), y: N = P.y, off: N = abs(x);
    // Its outline: a bare quill, widest past the middle, a round tip; barbs part here and there.
    const half: N = smoothstep(0.02, 0.3, y).mul(smoothstep(1.005, 0.74, y).pow(0.6)).mul(0.92).add(0.05);
    const slant: N = y.sub(off.mul(0.24));
    const barb: N = sin(slant.mul(150).add(A.w.mul(40))).mul(0.5).add(0.5);
    const part: N = smoothstep(0.36, 0.62, mx_noise_float(vec3(slant.mul(9), x.sign().mul(3), A.w.mul(57)))).mul(0.4);
    const edge: N = half.sub(part.mul(off)).sub(barb.mul(0.07));
    const body: N = smoothstep(edge, edge.sub(0.16), off);
    const shaft: N = smoothstep(0.1, 0.02, off).mul(smoothstep(1, 0.8, y));
    // As it goes it burns away from the tip, a bright line running down it.
    const burn: N = A.y.mul(1.5).sub(y.oneMinus().mul(0.45)).sub(mx_noise_float(vec3(x.mul(3), y.mul(6), A.w.mul(31))).mul(0.25)).toVar();
    const left: N = smoothstep(0.55, 0.4, burn), line: N = smoothstep(0.28, 0.46, burn).mul(left);
    const shimmer: N = sin(y.mul(7).sub(this.uT.mul(5)).add(A.w.mul(20))).mul(0.18).add(0.92);
    // (Darker at its edges and in bands toward the tip, each a little its own: many feathers never run into one shape.)
    const bands: N = smoothstep(0.35, 0.75, sin(y.mul(17).add(off.mul(3)).add(A.w.mul(9))).mul(0.5).add(0.5)).mul(smoothstep(0.35, 0.6, y));
    const own: N = sin(A.w.mul(91)).mul(0.16).add(0.88);
    const deepen: N = mix(v(k.gold), v(k.deep), smoothstep(0.3, 0.95, off.div(half)).mul(0.9).max(bands.mul(0.6))).mul(own);
    const col: N = mix(deepen, v(k.warm), shaft.mul(0.85).add(A.z).add(smoothstep(0.35, 0, y).mul(0.35)).clamp(0, 1));
    m.colorNode = col.mul(barb.mul(0.22).add(0.84)).mul(shimmer).mul(A.x).mul(line.mul(2.4).add(1));
    m.opacityNode = body.mul(left).mul(smoothstep(0, 0.06, y).mul(0.5).add(0.5)).mul(float(0.94));
    m.fog = true;
    m.name = name;
    return m;
  }

  begin(t: number): void {
    this.uT.value = t;
    this.n = 0;
  }

  readonly put: Put = (at, along, face, len, wide, bright, gone, pale, seed) => {
    if (this.n >= this.cap || gone >= 1 || len < 0.005) return;
    b.copy(along).normalize();
    a.crossVectors(b, face);
    if (a.lengthSq() < 1e-8) a.set(b.y, b.z, b.x).cross(b);
    a.normalize();
    c.crossVectors(a, b);
    M.makeBasis(a.multiplyScalar(wide), b.multiplyScalar(len), c.multiplyScalar(len)).setPosition(at);
    M.toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    this.info.setXYZW(this.n, bright, gone, pale, seed);
    this.n++;
  };

  /** Lets one go: it slows, turns flat and rocks down to the ground, and burns away. */
  throw(x: V3, v: V3, len: number, life: number, along?: V3): void {
    if (this.loose.length >= this.cap * 0.5) return;
    const r = (): number => Math.random() * 2 - 1, d = along?.clone() ?? new THREE.Vector3(r(), r(), r());
    this.loose.push({ x: x.clone(), v: v.clone(), along: d.normalize(), face: new THREE.Vector3(r(), r(), r()).normalize(), len, t: 0, life, seed: Math.random(), fall: 0.45 + Math.random() * 0.4 });
  }

  /** The loose ones, one step on. */
  step(dt: number, bright: number): void {
    const up = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const q = this.loose[i];
      q.t += dt;
      if (q.t >= q.life) { this.loose[i] = this.loose[this.loose.length - 1]; this.loose.pop(); continue; }
      up.copy(q.x).normalize();
      q.v.multiplyScalar(Math.exp(-dt * 2.6)).addScaledVector(up, -q.fall * 2.6 * dt);
      e.copy(q.along).addScaledVector(up, -q.along.dot(up)).normalize();
      const ph = q.t * (2.6 + q.seed) + q.seed * 40, rock = Math.sin(ph);
      // Rocking: it slides the way it leans.
      q.x.addScaledVector(q.v, dt).addScaledVector(e, Math.cos(ph) * 0.55 * dt * Math.min(1, q.t));
      const low = R + this.ground(q.x.x, q.x.y, q.x.z) + 0.14, l = q.x.length();
      if (l < low) { q.x.multiplyScalar(low / l); q.v.addScaledVector(up, 0.25 - q.v.dot(up)).multiplyScalar(Math.exp(-dt * 4)); }
      const flat = Math.min(1, dt * 2.2), rest = l < low + 0.02 ? 0.12 : 0.55;
      q.along.lerp(f.copy(e).addScaledVector(up, rock * rest), flat).normalize();
      q.face.lerp(f.copy(up).addScaledVector(e, -rock * rest), flat).normalize();
      const k = q.t / q.life;
      this.put(q.x, q.along, q.face, q.len * Math.min(1, q.t * 8), q.len * 0.19, bright * (1 - 0.35 * k), Math.max(0, (k - 0.6) / 0.4), 0.05, q.seed);
    }
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const [at, k] of [[this.mesh.instanceMatrix, 16], [this.info, 4]] as const) {
      at.clearUpdateRanges();
      at.addUpdateRange(0, this.n * k);
      at.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------- the bird

export interface BirdPose {
  at: V3;
  /** The way it flies and its back's up (unit, square to each other). */
  fwd: V3;
  up: V3;
  /** Wing beat (radians), how far the wings are folded (0 spread .. 1 tucked for a dive), from tip to tip (m). */
  beat: number;
  fold: number;
  span: number;
  bright: number;
  gone: number;
}

const PRIMARIES = 10, SECONDARIES = 13, TAIL = 9;
const mixN = (x: number, y: number, k: number): number => x + (y - x) * k;
/** The three parts of a wing: how long (of half the span), how far each is swept forward, spread and folded (radians). */
const BONES = [0.27, 0.35, 0.16], SPREAD = [0.42, -0.2, -0.5], TUCKED = [-0.15, -1.15, -1.4];

/** A wing's joints (shoulder, elbow, wrist, tip) for side -1 or 1; and the back of the wing's own face at each part. */
export function wing(q: BirdPose, side: number, joints: V3[], faces: V3[]): void {
  const right = a.crossVectors(q.fwd, q.up).multiplyScalar(side).clone(), h = q.span / 2;
  joints[0].copy(q.at).addScaledVector(right, h * 0.06).addScaledVector(q.up, h * 0.03).addScaledVector(q.fwd, h * 0.1);
  for (let k = 0; k < 3; k++) {
    // (The hand follows the arm: the beat runs out along the wing.)
    const lift = (0.14 + Math.sin(q.beat - k * 0.75) * (0.42 + 0.17 * k)) * (1 - q.fold) + 0.12 * q.fold;
    const sweep = mixN(SPREAD[k], TUCKED[k], q.fold) - 0.18 * Math.cos(q.beat - k * 0.75) * (1 - q.fold);
    const cs = Math.cos(sweep);
    joints[k + 1].copy(joints[k]).addScaledVector(right, h * BONES[k] * cs * Math.cos(lift)).addScaledVector(q.up, h * BONES[k] * cs * Math.sin(lift)).addScaledVector(q.fwd, h * BONES[k] * Math.sin(sweep));
    faces[k].copy(q.up).multiplyScalar(Math.cos(lift)).addScaledVector(right, -Math.sin(lift));
  }
}

const J = Array.from({ length: 4 }, () => new THREE.Vector3()), F = Array.from({ length: 3 }, () => new THREE.Vector3());
/** Every feather of the bird, handed to `put`. */
export function putBird(q: BirdPose, put: Put): void {
  const h = q.span / 2, at = new THREE.Vector3(), dir = new THREE.Vector3(), out = new THREE.Vector3(), face = new THREE.Vector3();
  const back = q.fwd.clone().negate(), right = new THREE.Vector3().crossVectors(q.fwd, q.up);
  for (const side of [-1, 1]) {
    wing(q, side, J, F);
    // The arm's feathers: long ones along the back, two rows of short ones over their feet.
    for (const [row, n, len, wide, lift, pale] of [[0, SECONDARIES, 0.36, 0.105, 0, 0], [1, 12, 0.21, 0.09, 0.012, 0.1], [2, 10, 0.12, 0.075, 0.024, 0.3]] as const)
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n, k = u < 0.42 ? 0 : row && u > 0.86 ? 2 : 1, s = k === 0 ? u / 0.42 : k === 2 ? (u - 0.86) / 0.14 : Math.min(1, (u - 0.42) / (row ? 0.44 : 0.58));
        at.copy(J[k]).lerp(J[k + 1], s).addScaledVector(F[k], h * lift);
        out.copy(J[k + 1]).sub(J[k]).normalize();
        dir.copy(back).addScaledVector(out, 0.12 + 0.35 * u * (1 - q.fold)).addScaledVector(F[k], 0.05 * Math.sin(q.beat - 1.4 - u * 2));
        put(at, dir, F[k], h * len * (0.82 + 0.3 * Math.sin(u * Math.PI)), h * wide, q.bright * (1 - 0.12 * row), q.gone, pale, i * 0.137 + row * 0.31 + side);
      }
    // The hand's: fanned from straight back to straight out, their tips bending up as the wing comes down.
    out.copy(J[3]).sub(J[2]).normalize();
    for (let i = 0; i < PRIMARIES; i++) {
      const u = i / (PRIMARIES - 1), fan = mixN(0.3 + 1.12 * u, 0.12 + 0.2 * u, q.fold);
      at.copy(J[2]).lerp(J[3], 0.1 + 0.9 * u);
      dir.copy(back).multiplyScalar(Math.cos(fan)).addScaledVector(out, Math.sin(fan)).addScaledVector(F[2], -0.22 * Math.cos(q.beat - 1.9) * u * (1 - q.fold));
      put(at, dir, F[2], h * (0.42 + 0.17 * Math.sin((0.25 + 0.6 * u) * Math.PI)), h * 0.085, q.bright, q.gone, 0, i * 0.173 + side * 3);
    }
  }
  // The tail: a fan, closed in a dive.
  for (let i = 0; i < TAIL; i++) {
    const u = (i / (TAIL - 1)) * 2 - 1, fan = u * mixN(0.55, 0.14, q.fold);
    at.copy(q.at).addScaledVector(back, h * 0.2).addScaledVector(right, u * h * 0.035);
    dir.copy(back).multiplyScalar(Math.cos(fan)).addScaledVector(right, Math.sin(fan)).addScaledVector(q.up, 0.07 * Math.sin(q.beat - 2.2));
    put(at, dir, q.up, h * (0.5 - 0.1 * Math.abs(u)), h * 0.095, q.bright, q.gone, 0, i * 0.211 + 7);
  }
  // Body, neck and head: rings of small feathers lying back over each other; the beak one narrow one forward.
  for (let r = 0; r < 7; r++) {
    const u = r / 6, along = mixN(-0.2, 0.36, u), wide = h * 0.085 * Math.sin(Math.PI * (0.2 + 0.66 * u)) * (u > 0.8 ? 0.78 : 1);
    for (let i = 0; i < 6; i++) {
      const w = ((i + (r % 2) / 2) / 6) * Math.PI * 2;
      face.copy(q.up).multiplyScalar(Math.cos(w)).addScaledVector(right, Math.sin(w));
      at.copy(q.at).addScaledVector(q.fwd, h * along).addScaledVector(face, wide).addScaledVector(q.up, h * 0.05 * smooth01((u - 0.6) / 0.4));
      put(at, dir.copy(back).addScaledVector(face, 0.12), face, h * 0.2, h * 0.1, q.bright * 1.05, q.gone, 0.25 + 0.5 * u, r * 0.71 + i * 0.13);
    }
  }
  at.copy(q.at).addScaledVector(q.fwd, h * 0.36).addScaledVector(q.up, h * 0.05);
  put(at, dir.copy(q.fwd).addScaledVector(q.up, -0.25), q.up, h * 0.13, h * 0.05, q.bright, q.gone, 1, 0.5);
}
const smooth01 = (x: number): number => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/** Feathers a bird is made of. */
export const BIRD_FEATHERS = 2 * (SECONDARIES + 12 + 10 + PRIMARIES) + TAIL + 42 + 1;

/**
 * Where the bird is at k (0..1) of its flight from `from` (her hand) to `to` (on the ground). It flies over in a gentle
 * arc, comes round once over the place in a narrowing circle, and dives into its middle. The rules' time is kept.
 */
export function birdAt(from: V3, to: V3, k: number, out: V3): { circling: number } {
  const T = to.clone().normalize(), d = from.distanceTo(to), r0 = Math.min(4.2, d * 0.24), high = Math.min(5.5, 1.6 + d * 0.11);
  const dir = to.clone().sub(from).addScaledVector(T, -to.clone().sub(from).dot(T));
  if (dir.lengthSq() < 1e-6) dir.set(T.y, T.z, T.x).cross(T);
  dir.normalize();
  const side = new THREE.Vector3().crossVectors(T, dir), round = r0 * 5.2 + high, turn = d / (d + round);
  if (k < turn) {
    const u = k / turn, e = u * (0.75 + 0.25 * u);
    const end = to.clone().addScaledVector(side, r0).addScaledVector(T, high), len = from.length() + (end.length() - from.length()) * e;
    out.copy(from).lerp(end, e).setLength(len);
    out.addScaledVector(out.clone().normalize(), Math.min(5, d * 0.09) * Math.sin(Math.PI * u) ** 2);
    return { circling: 0 };
  }
  const w = Math.min(1, (k - turn) / (1 - turn)), g = w * Math.PI * 2.1, r = r0 * (1 - w ** 2.2);
  out.copy(to).addScaledVector(side, Math.cos(g) * r).addScaledVector(dir, Math.sin(g) * r).addScaledVector(T, 0.35 + (high - 0.35) * (1 - w ** 2.6));
  return { circling: w };
}
