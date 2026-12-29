/**
 * Standing water for Sea's Hunger: sheets of it lofted anew each frame (the jaws that rise round the rim and close, the
 * column where they meet, the coil about her staff), glassy and lit through where thin, streaked with foam that runs along
 * it; and drops, thrown once and then left to fall by the graphics card alone. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { uniform } from './sharedUniforms';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, cameraPosition, cross, dot, float, length, max, mix, mx_noise_float, normalize, normalWorld, positionGeometry, positionWorld, pow, smoothstep, uv, varying, vec3 } = tsl as any;

const VERTS = 15000;
export class SeaSheets {
  readonly mesh: THREE.Mesh;
  /** How light the land is; how strongly the deep light glows in it; which way the light comes from. */
  readonly day = uniform(1);
  readonly glow = uniform(new THREE.Color(0, 0, 0));
  readonly sun = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uT = uniform(0);
  private readonly P = new THREE.BufferAttribute(new Float32Array(VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly Q = new THREE.BufferAttribute(new Float32Array(VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  /** Where round it (two numbers, so that its sides meet) and up it (m), how white it is; how much of it there is (0..1). */
  private readonly A = new THREE.BufferAttribute(new Float32Array(VERTS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly W = new THREE.BufferAttribute(new Float32Array(VERTS), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly X = new THREE.BufferAttribute(new Uint32Array(VERTS * 6), 1).setUsage(THREE.DynamicDrawUsage);
  private n = 0;
  private ni = 0;

  constructor(water: THREE.Color, deep: THREE.Color, white: THREE.Color) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.P); g.setAttribute('normal', this.Q); g.setAttribute('sA', this.A); g.setAttribute('sW', this.W); g.setIndex(this.X); g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: THREE.DoubleSide });
    mat.name = 'hunger-water';
    const I: N = varying(attribute('sA', 'vec4')), t: N = this.uT, up: N = normalize(positionWorld), view: N = normalize(cameraPosition.sub(positionWorld));
    // Long threads run up it, with smaller ripples across.
    const y: N = I.z, much: N = varying(attribute('sW', 'float')), at = (round: number, high: number, fast: number): N => vec3(I.x.mul(round), y.mul(high).sub(t.mul(fast)), I.y.mul(round));
    const n1: N = mx_noise_float(at(0.8, 0.28, 1.5).add(t.mul(0.12))).toVar(), n2: N = mx_noise_float(at(2.5, 0.67, 3.4).add(n1.mul(0.6)).add(t.mul(0.2))).toVar();
    const n3: N = mx_noise_float(at(4.2, 1.1, 4.5).add(n1).add(t.mul(0.4))).toVar(), n4: N = mx_noise_float(at(8.5, 4.2, 6).add(n2)).toVar();
    const lean: N = vec3(n4.mul(0.5), n4.mul(-0.4), n4.mul(0.45)).add(vec3(n1.add(n3.mul(0.4)), n2, n1.sub(n2))).mul(0.75);
    let nn: N = normalize(normalWorld.add(lean));
    nn = nn.mul(dot(nn, view).lessThan(0).select(-1, 1)).toVar();
    const c = (k: THREE.Color): N => vec3(k.r, k.g, k.b);
    const edge: N = pow(dot(nn, view).clamp(0, 1).oneMinus(), 3).toVar(), sun: N = this.sun as N, lit: N = dot(nn, sun).mul(0.5).add(0.5);
    // Light comes through it from behind: bright green where it is thin (near its lip), dark where it is thick.
    const thin: N = I.w.mul(0.6).add(edge.mul(0.15)).add(n1.mul(0.4)).add(n2.mul(0.2)).sub(0.08).clamp(0, 1), through: N = pow(dot(view.negate(), sun).mul(0.5).add(0.5), 2).mul(0.9).add(0.4);
    const body: N = mix(c(deep).mul(lit.mul(0.7).add(0.35)), c(water).mul(through.mul(1.2)), thin);
    const sky: N = mix(vec3(0.16, 0.23, 0.32), vec3(0.42, 0.56, 0.72), dot(nn, up).mul(0.5).add(0.5)), shine: N = pow(dot(normalize(view.add(sun)), nn).clamp(0, 1), 90).mul(1.6);
    const foam: N = smoothstep(0.32, 0.72, I.w.mul(0.95).add(n2.mul(0.42)).add(n3.mul(0.3)).add(smoothstep(0.12, 0, abs(n1.add(n2.mul(0.4)))).mul(0.26)).add(n4.mul(0.34)).add(smoothstep(0.09, 0, abs(n2.add(n4.mul(0.3)))).mul(0.2)));
    const col: N = mix(body.add(sky.mul(edge.mul(0.5).add(0.05))).add(shine), c(white).mul(lit.mul(0.42).add(0.62)), foam);
    const night: N = (this.day as N).oneMinus();
    mat.colorNode = col.mul(this.day as N).add((this.glow as N).mul(thin.mul(0.75).add(foam.mul(0.5)).add(0.08).add(n2.mul(0.1)).max(0)).mul(night.mul(0.8).add(0.2)));
    // Torn at its lip into fingers and holes.
    const rag: N = smoothstep(0, 0.22, much.mul(1.5).sub(n2.mul(0.38)).sub(n3.mul(0.34)).sub(0.36));
    mat.opacityNode = rag.mul(mix(float(0.955), float(0.99), foam));
    mat.alphaTest = 0.04;
    mat.fog = true;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'hunger-water';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }

  begin(time: number): void { this.n = this.ni = 0; this.uT.value = time % 1000; }

  /** One sheet of nu by nv points; at(i, j, p, a) gives each point (from the planet's middle) and [where round it x, y, up it, white, how much]. round: its sides meet. */
  sheet(nu: number, nv: number, round: boolean, at: (i: number, j: number, p: THREE.Vector3, a: number[]) => void): void {
    const o = this.n;
    if (o + nu * nv > VERTS) return;
    const P = this.P.array as Float32Array, Q = this.Q.array as Float32Array, A = this.A.array as Float32Array, X = this.X.array as Uint32Array;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const k = o + i * nv + j;
      at(i, j, v0, a0);
      P[k * 3] = v0.x; P[k * 3 + 1] = v0.y; P[k * 3 + 2] = v0.z;
      A[k * 4] = a0[0]; A[k * 4 + 1] = a0[1]; A[k * 4 + 2] = a0[2]; A[k * 4 + 3] = a0[3]; this.W.array[k] = a0[4];
    }
    const g = (i: number, j: number): number => (o + i * nv + j) * 3;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const l = g(round ? (i + nu - 1) % nu : Math.max(0, i - 1), j), r = g(round ? (i + 1) % nu : Math.min(nu - 1, i + 1), j), d = g(i, Math.max(0, j - 1)), u = g(i, Math.min(nv - 1, j + 1));
      const ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2], bx = P[u] - P[d], by = P[u + 1] - P[d + 1], bz = P[u + 2] - P[d + 2];
      let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
      const s = 1 / (Math.hypot(x, y, z) || 1), k = g(i, j);
      x *= s; y *= s; z *= s;
      Q[k] = x; Q[k + 1] = y; Q[k + 2] = z;
      if (j + 1 >= nv || (!round && i + 1 >= nu)) continue;
      const a = o + i * nv + j, b = o + ((i + 1) % nu) * nv + j;
      X[this.ni++] = a; X[this.ni++] = b; X[this.ni++] = a + 1; X[this.ni++] = a + 1; X[this.ni++] = b; X[this.ni++] = b + 1;
    }
    this.n += nu * nv;
  }

  end(warm: boolean): void {
    this.mesh.geometry.setDrawRange(0, this.ni);
    this.mesh.visible = this.ni > 0 || warm;
    if (!this.ni) return;
    for (const [a, k] of [[this.P, this.n * 3], [this.Q, this.n * 3], [this.A, this.n * 4], [this.W, this.n], [this.X, this.ni]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, k); a.needsUpdate = true; }
  }
}
const v0 = new THREE.Vector3(), a0 = [0, 0, 0, 0, 0];

const DROPS = 3600, FALL = 11;
/** Drops and torn rags of water: each is thrown once; where it is after that the graphics card works out. */
export class Drops {
  readonly mesh: THREE.Mesh;
  readonly day = uniform(1);
  readonly glow = uniform(new THREE.Color(0, 0, 0));
  private readonly uT = uniform(0);
  /** Where from and when (s); how fast and how big (m, below 0: a rag of spray). */
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly way: THREE.InstancedBufferAttribute;
  private readonly geo: THREE.InstancedBufferGeometry;
  private next = 0;
  private first = -1;
  private count = 0;
  private t = 0;
  private last = -99;

  constructor(white: THREE.Color) {
    const g = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute('position', plane.attributes.position); g.setAttribute('uv', plane.attributes.uv);
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.way = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    (this.from.array as Float32Array).fill(-1e4);
    g.setAttribute('dF', this.from); g.setAttribute('dV', this.way);
    g.instanceCount = DROPS;
    this.geo = g;
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    mat.name = 'hunger-drops';
    const F: N = attribute('dF', 'vec4'), V: N = attribute('dV', 'vec4'), age: N = (this.uT as N).sub(F.w), rag: N = V.w.lessThan(0).select(1, 0), size: N = abs(V.w);
    const up: N = normalize(F.xyz), g0: N = mix(float(FALL), float(5.5), rag), slow: N = mix(float(1), age.mul(0.45).add(1).reciprocal(), rag);
    const at: N = F.xyz.add(V.xyz.mul(age).mul(slow)).sub(up.mul(age.mul(age).mul(g0).mul(0.5))), vel: N = V.xyz.mul(slow).sub(up.mul(age.mul(g0)));
    const toEye: N = normalize(cameraPosition.sub(at)), flat: N = vel.sub(toEye.mul(dot(vel, toEye))), speed: N = length(flat), al: N = flat.div(max(speed, 0.001)), side: N = cross(al, toEye);
    // (Gone under the sea, or too old.)
    const alive: N = age.greaterThan(0).and(age.lessThan(4)).and(length(at).greaterThan(R)).select(1, 0);
    const grow: N = mix(float(1), age.mul(1.5).add(1), rag), long: N = mix(speed.mul(0.028).add(1).min(1.6 * 3), float(1.3), rag);
    mat.positionNode = at.add(side.mul(positionGeometry.x.mul(size).mul(grow))).add(al.mul(positionGeometry.y.mul(size).mul(grow).mul(long))).mul(alive);
    const p: N = uv().mul(2).sub(1), r: N = length(p), seed: N = varying(F.w.mul(17.3).add(V.x)), A: N = varying(age), G: N = varying(rag);
    const torn: N = mx_noise_float(vec3(p.mul(1.7).add(seed), A.mul(1.3))).mul(0.8).add(mx_noise_float(vec3(p.mul(4.6).add(seed), A.mul(2))).mul(0.5));
    const drop: N = smoothstep(1, 0.35, r), mist: N = smoothstep(0, 0.7, float(0.75).sub(r).add(torn.mul(0.75)).sub(A.mul(0.45)).sub(0.12)).mul(smoothstep(1, 0.6, r));
    mat.opacityNode = mix(drop.mul(0.75), mist.mul(0.34), G).mul(smoothstep(0, 0.06, A)).mul(smoothstep(mix(float(4), float(2), G), mix(float(3), float(0.7), G), A));
    mat.colorNode = vec3(white.r, white.g, white.b).mul(torn.mul(0.16).mul(G).add(0.92)).mul(this.day as N).add(this.glow as N);
    mat.fog = true;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'hunger-drops';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** Thrown from x at v (m/s), `size` m; mist: a rag of spray that spreads; late: s until it sets out. */
  add(x: THREE.Vector3, v: THREE.Vector3, size: number, mist = false, late = 0): void {
    const i = this.next;
    this.next = (i + 1) % DROPS;
    this.from.setXYZW(i, x.x, x.y, x.z, this.t + late);
    this.way.setXYZW(i, v.x, v.y, v.z, mist ? -size : size);
    if (this.first < 0) this.first = i;
    this.count++;
    this.last = this.t + late;
  }

  update(dt: number, warm: boolean): void {
    // (Its clock starts again when nothing is in the air: small numbers stay exact.)
    if (this.t > 500 && this.t - this.last > 5) { this.t = 0; this.last = -99; (this.from.array as Float32Array).fill(-1e4); this.from.clearUpdateRanges(); this.from.needsUpdate = true; }
    this.t += dt;
    this.uT.value = this.t;
    this.mesh.visible = warm || this.t - this.last < 4.2;
    if (this.count) {
      for (const a of [this.from, this.way]) {
        a.clearUpdateRanges();
        if (this.count < DROPS && this.first + this.count <= DROPS) a.addUpdateRange(this.first * 4, this.count * 4);
        a.needsUpdate = true;
      }
    }
    this.first = -1; this.count = 0;
    void this.geo;
  }
}
