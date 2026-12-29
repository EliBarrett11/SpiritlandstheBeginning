/**
 * Rising Path's slabs of rock and the water that pours off them. The slabs lie where pathGround.ts lays the stone in the
 * ground (the same rows, seams and signs): each bursts up through the turf or the sea, tilting, hangs over its place and
 * drops into it, then sinks into the ground once the ground shows the same stone. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { PLANET_RADIUS_M as R } from '../sim/planetConstants';
import { uniform } from './sharedUniforms';
import { ACROSS, EACH, halfAt, heat, pathGlow, pointOn, rock, rowsOf, seamAt, sideOf, signLight, signs, SPLITS } from './pathGround';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, exp, float, mix, mx_noise_float, normalGeometry, normalView, positionGeometry, smoothstep, varying, vec2, vec3 } = tsl as any;

export interface Slab { row: number; col: number; /** Middle and size along and across (m). */ s: number; w: number; len: number; wid: number; thick: number; half: number; late: number; high: number; lean: number; roll: number; last: boolean }

/** A path's slabs, for a path L m long. */
export function layout(L: number, high: number, thick: number, rand: () => number = Math.random): Slab[] {
  const out: Slab[] = [], rows = rowsOf(L), len = L / rows, cut = [-1, ...SPLITS, 1];
  for (let c = 0; c < ACROSS; c++) {
    // The seams across this lane, from her end to the far one (no sliver at either).
    const at = [0];
    for (let i = 0; i <= rows; i++) { const s = seamAt(i, c, len); if (s > 0.9 && s < L - 0.9) at.push(s); }
    at.push(L);
    for (let i = 0; i + 1 < at.length; i++) {
      const s = (at[i] + at[i + 1]) / 2, half = halfAt(s, L), last = i === at.length - 2 && i > 0;
      // (Low at her feet: they would throw her over.)
      const room = Math.min(1, 0.12 + s / 9);
      out.push({ row: i, col: c, s, w: ((cut[c] + cut[c + 1]) / 2) * half, len: at[i + 1] - at[i] - 0.06, wid: (cut[c + 1] - cut[c]) * half - 0.06, thick: thick * (0.8 + 0.4 * rand()), half, late: last ? 0 : (rand() - 0.5) * 0.22, high: high * room * (last ? 1.5 : 0.65 + 0.7 * rand()), lean: last ? 0.75 : (rand() * 0.5 + 0.12) * room * (rand() < 0.75 ? 1 : -1), roll: last ? 0 : ((c - 1) * 0.24 + (rand() - 0.5) * 0.3) * room, last });
    }
  }
  return out;
}

const ease = (x: number): number => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
/** The rules' ground at a spot, 0..1 of its way, x s after it began to move there. */
export const risen = (x: number): number => ease(x / EACH);

/** A slab x s after the ground began to move at it: how far its top is over its place (m) and how far it leans (0..1). Under the ground: null. */
export function slabPose(q: Slab, x: number, stay: number): { up: number; tilt: number } | null {
  const k = (x - q.late) / EACH, deep = q.thick + 0.4;
  if (k < 0.12 || x > EACH + stay + 1.6) return null;
  if (k < 0.5) { const e = (k - 0.12) / 0.38, o = 1 - (1 - e) ** 3; return { up: -deep + (deep + q.high) * o, tilt: 1 - 0.3 * e }; }
  const drop = q.last ? 0.8 : 0.68, down = q.last ? 1.02 : 0.95;
  if (k < drop) return { up: q.high * (1 + 0.05 * Math.sin(k * 60 + q.w)), tilt: 0.7 };
  if (k < down) { const e = ((k - drop) / (down - drop)) ** 2; return { up: q.high * (1 - e), tilt: 0.7 * (1 - e) }; }
  const after = x - q.late - down * EACH;
  // It sinks away slowly once the ground looks the same.
  return { up: 0.03 + 0.07 * q.high * Math.exp(-after * 9) * Math.abs(Math.sin(after * 22)) - q.thick * 0.6 * ease((x - EACH - stay) / 1.6), tilt: 0 };
}
/** When it lands, s after the ground began to move there. */
export const landsAt = (q: Slab): number => q.late + (q.last ? 1.02 : 0.95) * EACH;

/** One block with worn, uneven edges, a unit across, its top at y 0. */
function block(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, 8, 4, 8), a = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    let x = a.getX(i), y = a.getY(i), z = a.getZ(i);
    const ex = Math.max(0, Math.abs(x) - 0.4) / 0.1, ez = Math.max(0, Math.abs(z) - 0.4) / 0.1, top = y > 0.49;
    // Rounded off along the top's rim, broken and tapering below.
    if (top) y -= 0.035 * Math.max(ex, ez) ** 2;
    else {
      const b = Math.sin(x * 23 + y * 9) * Math.cos(z * 19 - y * 13), k = 1 - 0.3 * (0.5 - y) ** 1.5 + 0.045 * b;
      x *= k; z *= k;
      if (y < -0.4) y += 0.22 * Math.sin(x * 11 + 2) * Math.cos(z * 9);
    }
    a.setXYZ(i, x, y - 0.5, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Its foot is black where it glows. */
const hotIn = (age: N, y: N, top: N): N => heat(age).mul(top.oneMinus()).mul(smoothstep(0, -1.2, y)).mul(0.7).clamp(0, 0.8);

const CAP = 260;
export interface SlabDraw { a: THREE.Vector3; b: THREE.Vector3; ha: number; hb: number }

export class Slabs {
  readonly mesh: THREE.InstancedMesh;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly how: THREE.InstancedBufferAttribute;
  private n = 0;
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly e = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly along = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly t = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();

  constructor() {
    const g = block();
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.how = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('sA', this.at);
    g.setAttribute('sH', this.how);
    const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    mat.name = 'path-slabs';
    // Where on the path each point of it lies: middle along, middle across, half the path's width, its length.
    const A: N = varying(attribute('sA', 'vec4')), H: N = varying(attribute('sH', 'vec4')), size: N = varying(attribute('sS', 'vec3')), l: N = varying(positionGeometry);
    const s: N = A.x.add(l.x.mul(size.x)), w: N = A.y.add(l.z.mul(size.z)), y: N = l.y.mul(size.y);
    const top: N = smoothstep(0.55, 0.85, varying(normalGeometry).y), cut: N = signs(s, A.z.sub(abs(w))).mul(top);
    const q: N = vec3(s, y, w), grain: N = mx_noise_float(q.mul(3.1)), wet: N = H.z;
    const rim: N = smoothstep(0.41, 0.5, abs(l.x).max(abs(l.z)));
    mat.colorNode = rock(q).mul(cut.mul(0.5).oneMinus()).mul(rim.mul(top).mul(0.35).oneMinus()).mul(mix(float(1), float(0.45), wet));
    mat.colorNode = (mat.colorNode as N).mul(hotIn(H.x, y, top).oneMinus());
    // Chipped and pitted.
    mat.normalNode = normalView.add(vec3(grain, mx_noise_float(q.mul(6.3)), mx_noise_float(q.mul(2.2).add(9))).mul(0.42)).normalize();
    mat.roughnessNode = mix(float(0.88), float(0.24), wet);
    // Hot from below while it is young; the signs as in the ground.
    const vein: N = smoothstep(0.13, 0, abs(mx_noise_float(vec3(q.x.mul(0.9), q.y.mul(1.6), q.z.mul(0.9)).add(grain.mul(0.22))))).pow(1.6);
    const hot: N = heat(H.x).mul(top.oneMinus()).mul(vein.mul(0.9).mul(smoothstep(0.1, -0.7, y)).add(smoothstep(-0.75, -1.5, y.add(grain.mul(0.35))).mul(0.8)));
    mat.emissiveNode = pathGlow.mul(hot.mul(H.y).add(cut.mul(signLight(s, A.w, H.w)).mul(attribute('sG', 'float'))));
    g.setAttribute('sS', new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('sG', new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(g, mat, CAP);
    this.mesh.name = 'path-slabs';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0));
    this.mesh.count = 1;
    this.mesh.visible = false;
  }

  begin(): void { this.n = 0; }

  /** Slab q with its top `h` m up (the sphere of the planet's radius is 0), leaning by `tilt`. */
  add(path: SlabDraw, q: Slab, h: number, tilt: number, slope: number, age: number, wet: number, embers: number, drawn: number, bright: number): void {
    if (this.n >= CAP) return;
    const i = this.n++, L = path.a.distanceTo(path.b);
    pointOn(path, q.s, q.w, this.p);
    pointOn(path, q.s + 0.5, q.w, this.e);
    this.up.copy(this.p).normalize();
    this.along.copy(this.e).sub(this.p).normalize().addScaledVector(this.up, slope).normalize();
    this.across.copy(sideOf(path, this.across));
    this.up.crossVectors(this.across, this.along).normalize();
    if (this.up.dot(this.p) < 0) this.up.negate();
    // (x along, y up, z across: right-handed or its faces turn inside out.)
    const z = this.e.crossVectors(this.along, this.up);
    this.q.setFromRotationMatrix(this.m.makeBasis(this.along, this.up, z));
    const flip = z.dot(this.across) < 0 ? -1 : 1;
    if (tilt) this.q.multiply(this.t.setFromEuler(EU.set(q.roll * tilt * flip, 0, q.lean * tilt)));
    this.p.multiplyScalar((R + h) / R);
    this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.set(q.len, q.thick, q.wid)));
    this.at.setXYZW(i, q.s, q.w, q.half, L);
    this.how.setXYZW(i, age, embers, wet, drawn);
    const g = this.mesh.geometry;
    // (Its own z runs against the path's when the frame is turned round.)
    (g.attributes.sS as THREE.InstancedBufferAttribute).setXYZ(i, q.len, q.thick, q.wid * flip);
    (g.attributes.sG as THREE.InstancedBufferAttribute).setX(i, bright);
  }

  end(): void {
    this.mesh.count = Math.max(1, this.n);
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    const g = this.mesh.geometry;
    for (const k of [this.mesh.instanceMatrix, this.at, this.how, g.attributes.sS, g.attributes.sG]) k.needsUpdate = true;
  }
}
const EU = new THREE.Euler();

const DOWN = 6, FALLS = 1100;
/** Sheets of water off the edges: columns of points, each from the lip down to the sea. */
export class Falls {
  readonly mesh: THREE.Mesh;
  readonly day = uniform(1);
  private readonly pos = new THREE.BufferAttribute(new Float32Array(FALLS * (DOWN + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage);
  /** Metres along, 0..1 down it, how high it falls (m), how much of it there is (0..1). */
  private readonly inf = new THREE.BufferAttribute(new Float32Array(FALLS * (DOWN + 1) * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly idx = new THREE.BufferAttribute(new Uint32Array(FALLS * DOWN * 6), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly uT = uniform(0);
  private n = 0;
  private ni = 0;
  constructor(water: THREE.Color, foam: THREE.Color) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    g.setAttribute('fA', this.inf);
    g.setIndex(this.idx);
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    mat.name = 'path-falls';
    const I: N = varying(attribute('fA', 'vec4')), t: N = this.uT, y: N = I.y.mul(I.z);
    // Long threads that fall faster the lower they are, torn into drops at the foot.
    const run: N = I.y.pow(0.6).mul(I.z).mul(1.1).sub(t.mul(4.2));
    const big: N = mx_noise_float(vec2(I.x.mul(1.1), run.mul(0.45))), fine: N = mx_noise_float(vec3(I.x.mul(6.5).add(big), run.mul(0.8), t.mul(0.6))), drops: N = mx_noise_float(vec3(I.x.mul(13), run.mul(3.2), 5));
    const body: N = fine.mul(0.55).add(big.mul(0.45)).add(drops.mul(I.y).mul(0.6)).add(I.w.mul(1.25)).sub(0.5).sub(I.y.mul(0.22));
    const thick: N = smoothstep(0, 0.45, body);
    const v = (c: THREE.Color): N => vec3(c.r, c.g, c.b);
    const white: N = smoothstep(0.2, 0.75, body.add(I.y.mul(0.3)).add(drops.mul(0.35)));
    mat.colorNode = mix(v(water), v(foam), white).mul(this.day as N);
    mat.opacityNode = thick.mul(white.mul(0.45).add(0.45)).mul(smoothstep(0, 0.06, I.y)).mul(exp(y.mul(-0.05)));
    mat.fog = true;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'path-falls';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }
  begin(time: number): void { this.n = this.ni = 0; this.uT.value = time; }
  /** One column: from the lip (over the sphere's point `foot`, `high` m up) out along `way`; joined to the one before it if `join`. */
  column(foot: THREE.Vector3, way: THREE.Vector3, high: number, reach: number, s: number, flow: number, join: boolean): void {
    if (this.n >= FALLS) return;
    const P = this.pos.array as Float32Array, I = this.inf.array as Float32Array, X = this.idx.array as Uint32Array, c = this.n++;
    for (let k = 0; k <= DOWN; k++) {
      const v = k / DOWN, o = c * (DOWN + 1) + k, h = 1 + (high * (1 - v * v) - 0.05) / R, out = reach * (0.15 + 0.85 * v);
      P[o * 3] = foot.x * h + way.x * out; P[o * 3 + 1] = foot.y * h + way.y * out; P[o * 3 + 2] = foot.z * h + way.z * out;
      I[o * 4] = s; I[o * 4 + 1] = v; I[o * 4 + 2] = high; I[o * 4 + 3] = flow;
      if (join && c > 0 && k < DOWN) {
        const b = o - DOWN - 1;
        X[this.ni++] = b; X[this.ni++] = o; X[this.ni++] = b + 1; X[this.ni++] = b + 1; X[this.ni++] = o; X[this.ni++] = o + 1;
      }
    }
  }
  end(): void {
    this.mesh.geometry.setDrawRange(0, this.ni);
    this.mesh.visible = this.ni > 0;
    if (!this.ni) return;
    for (const [a, k] of [[this.pos, this.n * (DOWN + 1) * 3], [this.inf, this.n * (DOWN + 1) * 4], [this.idx, this.ni]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, k); a.needsUpdate = true; }
  }
}
