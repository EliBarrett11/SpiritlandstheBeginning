/**
 * Shadow Host on the ground: the pool of dark, still as black glass with cold stars deep inside it, the ink of stolen
 * shadows running into it, her own shadow reaching out with raised arms, and the dark footprints and blots her warriors
 * leave. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { across } from './callGround';
import { HOST_LOOK, lookColour, lookNum } from './spellLooks';
import { Sheet, type Ground } from './swarmGround';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cameraPosition, dot, float, floor, fract, length, max, min, mix, mx_noise_float, normalize, positionGeometry, positionWorld, pow, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const col = (k: string): N => { const v = lookColour(HOST_LOOK[k]); return vec3(v.r, v.g, v.b); };
export const POOL_HALF = 13;
const PREMUL = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

/** Sparse stars: a point in some cells of a grid. */
const stars = (q: N, t: N, size: number): N => {
  const id: N = floor(q), h: N = fract(sin(dot(id, vec2(127.1, 311.7))).mul(43758.5)), h2: N = fract(h.mul(91.7)), h3: N = fract(h.mul(517.3));
  return smoothstep(size, 0, length(fract(q).sub(vec2(h2, h3).mul(0.7).add(0.15)))).mul(smoothstep(0.6, 0.95, h)).mul(sin(t.mul(h2.mul(2).add(0.8)).add(h3.mul(6))).mul(0.3).add(0.7));
};

/** The pool and the ink running to it. k: how far the ink has run, the pool's radius (m), how bright its light, day. */
class Pool {
  readonly sheet: Sheet;
  private readonly e1: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly e2: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly up: N = uniform(new THREE.Vector3(0, 0, 1));
  private readonly moonK: N = uniform(0);
  constructor(ground: Ground) {
    const paint = (P: N, k: N, t: N): N => Fn(() => {
      const r: N = length(P).toVar(), a: N = atan(P.y, P.x).toVar(), rad: N = k.y;
      const n1: N = mx_noise_float(vec3(P.mul(0.55), t.mul(0.22))).toVar(), n2: N = mx_noise_float(vec3(P.mul(1.9), t.mul(0.4))).toVar();
      // The pool's edge creeps; nothing of it where it has not opened yet.
      const edge: N = r.sub(rad.mul(n1.mul(0.16).add(n2.mul(0.05)).add(1))).toVar(), open: N = smoothstep(0.05, 0.6, rad);
      const inside: N = smoothstep(0.03, -0.12, edge).mul(open).toVar();
      // Ink: streams that wind inward, each from its own distance, gathered to a head and drawn out thin behind.
      const n = 13, wind: N = a.add(mx_noise_float(vec3(P.mul(0.22), 3)).mul(0.9)).add(mx_noise_float(vec3(P.mul(0.8), 8)).mul(0.16)).div(Math.PI * 2).mul(n), id: N = floor(wind).toVar(), h: N = fract(sin(id.add(select(id.lessThan(0), n, 0)).mul(71.3).add(2.1)).mul(43758.5)).toVar();
      const from: N = h.mul(5.5).add(6.8), head: N = mix(from, rad.mul(0.7), smoothstep(0, 0.8, k.x.sub(h.mul(0.22)))), tail: N = mix(from, rad.mul(0.7), smoothstep(0.25, 1, k.x.sub(h.mul(0.12))));
      const span: N = max(tail.sub(head), 0.001), f: N = r.sub(head).div(span), side: N = abs(fract(wind).sub(0.5)).mul(r).mul((Math.PI * 2) / n);
      const wide: N = mix(float(0.42), float(0.05), f.clamp(0, 1)).mul(n2.mul(0.5).add(1)).mul(smoothstep(0, 0.12, k.x));
      const ink: N = smoothstep(wide, wide.mul(0.45), side).mul(smoothstep(-0.05, 0.04, f)).mul(smoothstep(1, 0.8, f)).mul(smoothstep(0.1, 0.5, span)).mul(step2(k.x)).toVar();
      // Down into the glass: two depths of stars and a cold cloud among them, moving against each other as one looks round.
      const look: N = normalize(cameraPosition.sub(positionWorld)).toVar(), high: N = max(dot(look, this.up), 0.22), lean: N = vec2(dot(look, this.e1), dot(look, this.e2)).div(high).negate().toVar();
      const drift: N = vec2(sin(t.mul(0.11)), t.mul(0.05));
      // The black moon stands in the glass too.
      const mr: N = length(P.sub(lean.mul(0.5)).add(vec2(n2.mul(0.05), n1.mul(0.05)))).toVar(), mirrored: N = smoothstep(0.09, 0, abs(mr.sub(1.05))).mul(1.1).add(smoothstep(2.6, 1.05, mr).pow(3).mul(smoothstep(1, 1.1, mr)).mul(0.13)).mul(this.moonK), eaten: N = smoothstep(1.08, 1, mr).mul(this.moonK).oneMinus();
      const q1: N = P.add(lean.mul(1.6)).add(drift), q2: N = P.add(lean.mul(4.5)).add(drift.mul(0.4));
      const cloud: N = smoothstep(-0.1, 0.75, mx_noise_float(vec3(q2.mul(0.3), 5)).add(mx_noise_float(vec3(q2.mul(0.9), 6)).mul(0.45)));
      const deep: N = col('lightColour').mul(stars(q1.mul(1.1), t, 0.085).mul(4).add(stars(q2.mul(2.3), t, 0.12).mul(1.5))).add(col('rimColour').mul(cloud.mul(cloud).mul(0.05))).mul(smoothstep(-0.05, -1.4, edge)).mul(eaten).add(col('coreColour').mul(mirrored));
      // Its skin: the sky at a low angle, rings that run out from the middle, a line of cold fire round the brim.
      const rings: N = pow(sin(r.mul(5.2).sub(t.mul(4.2)).add(n1.mul(3))).mul(0.5).add(0.5), 7).mul(smoothstep(0, 1.5, r)).mul(0.008), glance: N = pow(high.oneMinus(), 3).mul(0.12);
      const brim: N = smoothstep(0.13, 0.0, abs(edge.add(0.05))).mul(n2.mul(0.9).add(0.75).clamp(0.12, 1.4)).mul(open);
      const halo: N = smoothstep(1.7, 0, edge).mul(smoothstep(-0.02, 0.1, edge)).mul(open);
      const light: N = deep.add(col('lightColour').mul(rings.add(glance.mul(mix(float(0.25), float(1), k.w))))).mul(inside).add(col('lightColour').mul(brim.mul(lookNum(HOST_LOOK, 'brim')))).add(col('rimColour').mul(halo.mul(halo).mul(0.16)));
      const cover: N = max(inside.mul(0.985), max(ink.mul(0.9), halo.mul(0.42)));
      const far: N = smoothstep(POOL_HALF, POOL_HALF - 1, r);
      return vec4(light.mul(k.z).add(col('darkColour').mul(cover)).mul(far), cover.mul(far));
    })();
    this.sheet = new Sheet('host-pool', POOL_HALF, 0.09, paint, ground, 44);
    this.sheet.mesh.renderOrder = 3;
  }
  put(at: THREE.Vector3, ink: number, rad: number, bright: number, day: number, moon: number, t: number): void {
    this.moonK.value = moon;
    const up = at.clone().normalize(), [e1, e2] = across(up);
    this.e1.value.copy(e1); this.e2.value.copy(e2); this.up.value.copy(up);
    this.sheet.k.value.set(ink, rad, bright, day);
    this.sheet.t.value = t % 1000;
    this.sheet.lay(at);
  }
}
const step2 = (x: N): N => smoothstep(0, 0.02, x).mul(smoothstep(1, 0.97, x));

/** Her own shadow, lying along the ground from her feet: a woman in her crown of feathers, her arms rising as it grows. */
class Reach {
  readonly mesh: THREE.Mesh;
  /** out (0..1), arms (0..1), gone (0..1), how long it can grow (m). */
  readonly k: N = uniform(new THREE.Vector4());
  readonly t: N = uniform(0);
  private readonly pos: THREE.BufferAttribute;
  private static readonly W = 14;
  private static readonly L = 48;
  constructor(private readonly ground: Ground) {
    const { W, L } = Reach, g = new THREE.BufferGeometry(), n = (W + 1) * (L + 1), uv = new Float32Array(n * 2), idx: number[] = [];
    for (let y = 0, i = 0; y <= L; y++) for (let x = 0; x <= W; x++, i++) { uv[i * 2] = (x / W) * 2 - 1; uv[i * 2 + 1] = y / L; if (x && y) idx.push(i - W - 2, i - W - 1, i, i - W - 2, i, i - 1); }
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('aP', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...PREMUL });
    const U: N = varying(attribute('aP', 'vec2'));
    const all: N = Fn(() => {
      const k: N = this.k, long: N = k.w.mul(max(k.x, 0.02));
      // As a figure 1 wide each way and 2 high: x across, y from her feet to the crown's top. Its edge swims.
      const m0: N = U.y.mul(k.w), swim: N = mx_noise_float(vec3(U.x.mul(3), m0.mul(0.8), this.t.mul(0.9))).mul(0.045).mul(U.y.add(0.3));
      const y: N = m0.div(long).mul(2).toVar(), x: N = U.x.add(swim).toVar(), ax: N = abs(x).toVar();
      const soft: N = U.y.mul(0.028).add(0.012).toVar(), solid = (d: N): N => smoothstep(soft, soft.negate(), d);
      const seg = (px: N, py: N, qx: N, qy: N, w: number): N => { const ba: N = vec2(qx.sub(px), qy.sub(py)), pa: N = vec2(ax.sub(px), y.sub(py)), h: N = dot(pa, ba).div(max(dot(ba, ba), 1e-4)).clamp(0, 1); return length(pa.sub(ba.mul(h))).sub(w); };
      const robe: N = ax.sub(mix(float(0.36), float(0.13), smoothstep(0, 1.05, y)).mul(smoothstep(-0.25, 0.4, y))), body: N = max(robe, max(y.sub(1.42), y.negate()));
      const chest: N = length(vec2(ax.mul(1.0), y.sub(1.22).mul(0.8))).sub(0.21), head: N = length(vec2(ax, y.sub(1.56).mul(0.85))).sub(0.105);
      const fan: N = max(length(vec2(ax, y.sub(1.6))).sub(sin(atan(ax, y.sub(1.6)).mul(15)).mul(0.03).add(0.31)), float(1.6).sub(y).sub(ax.mul(0.4)));
      const up: N = k.y, ex: N = mix(float(0.33), float(0.44), up), ey: N = mix(float(0.98), float(1.34), up), hx: N = mix(float(0.3), float(0.62), up), hy: N = mix(float(0.72), float(1.92), up);
      const arm: N = min(seg(float(0.17), float(1.33), ex, ey, 0.085), seg(ex, ey, hx, hy, 0.062));
      let fingers: N = float(9);
      for (const [dx, dy] of [[-0.17, 0.14], [-0.05, 0.24], [0.08, 0.22], [0.19, 0.1]]) fingers = min(fingers, seg(hx, hy, hx.add(mix(float(dx * 0.4), float(dx), up)), hy.add(mix(float(-dy * 0.6), float(dy), up)), 0.03));
      const shape: N = solid(min(min(min(body, chest), min(head, fan)), min(arm, fingers))).mul(smoothstep(2.2, 2.1, y));
      // It pours away from her feet on, along itself, into the pool.
      const run: N = smoothstep(k.z.mul(1.25).sub(0.18), k.z.mul(1.25).add(0.02), U.y.add(swim)).mul(k.z.lessThan(0.99).select(float(1), float(0)));
      const s: N = shape.mul(run).mul(smoothstep(0, 0.12, k.x)).toVar(), lip: N = s.mul(s.oneMinus()).mul(4);
      return vec4(col('darkColour').mul(s).add(col('rimColour').mul(lip.mul(0.07).mul(k.x))), s.mul(0.9));
    })();
    m.colorNode = all.xyz; m.opacityNode = all.w; m.fog = false; m.name = 'host-reach';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 2.9; this.mesh.name = 'host-reach';
  }
  /** From her feet to the pool. (She may turn, so it is laid anew each frame: a few hundred points.) */
  put(feet: THREE.Vector3, to: THREE.Vector3, h: { out: number; arms: number; gone: number }, t: number): void {
    const { W, L } = Reach, up = feet.clone().normalize(), f = to.clone().sub(feet);
    f.addScaledVector(up, -f.dot(up));
    const long = Math.min(20, Math.max(4, f.length()));
    f.normalize();
    const s = up.clone().cross(f), q = new THREE.Vector3(), half = 1.1 + long * 0.14;
    this.k.value.set(h.out, h.arms, h.gone, long * 1.05); this.t.value = t % 1000;
    this.mesh.visible = true;
    this.mesh.position.copy(feet);
    for (let y = 0, i = 0; y <= L; y++) for (let x = 0; x <= W; x++, i++) {
      q.copy(feet).addScaledVector(f, (y / L) * long * 1.05 - 0.15).addScaledVector(s, ((x / W) * 2 - 1) * half * (0.35 + 0.65 * (y / L)));
      q.setLength(R + Math.max(0, this.ground(q.x, q.y, q.z)) + 0.1).sub(feet);
      this.pos.setXYZ(i, q.x, q.y, q.z);
    }
    this.pos.needsUpdate = true;
  }
}

/** Dark marks that fade: footprints (foot -1 left, 1 right) and blots (0) that draw in on themselves. */
export class DarkMarks {
  readonly mesh: THREE.InstancedMesh;
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly uT: N = uniform(0);
  private next = 0;
  private until = 0;
  private t = 0;
  constructor(private readonly cap: number, private readonly ground: Ground) {
    const g = new THREE.PlaneGeometry(1, 1);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(-1e4), 3);
    g.setAttribute('aB', this.info);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...PREMUL });
    const B: N = varying(attribute('aB', 'vec3')), P: N = varying(positionGeometry), q: N = vec2(P.x.mul(B.y), P.y).mul(2), b: N = P.xy.mul(2), age: N = this.uT.sub(B.x).div(B.z);
    const spot = (x: number, y: number, rx: number, ry: number): N => smoothstep(1.2, 0.7, length(q.sub(vec2(x, y)).div(vec2(rx, ry))));
    const foot: N = max(max(spot(0.02, -0.52, 0.24, 0.28), spot(0.09, -0.12, 0.17, 0.4)), spot(0, 0.34, 0.31, 0.36)).mul(0.78);
    const n: N = mx_noise_float(vec3(b.mul(1.7), B.x)).mul(0.3).add(mx_noise_float(vec3(b.mul(4.3), age.mul(2))).mul(0.12)), wide: N = smoothstep(0, 0.1, age).mul(smoothstep(1, 0.3, age).mul(0.8).add(0.05)), d: N = length(b).mul(1.5).add(n).sub(wide);
    const blot: N = smoothstep(0.04, -0.12, d).mul(0.93), lip: N = smoothstep(0.07, 0, abs(d)).mul(smoothstep(0, 0.2, age)).mul(0.2);
    const is: N = abs(B.y).lessThan(0.5), k: N = smoothstep(0, 0.03, age).mul(smoothstep(1, is.select(float(0.85), float(0.25)), age)), s: N = is.select(blot, foot).mul(k);
    m.colorNode = col('darkColour').mul(s).add(col('rimColour').mul(is.select(lip, float(0)).mul(k))); m.opacityNode = s;
    m.fog = false; m.name = 'host-marks';
    this.mesh = new THREE.InstancedMesh(g, m, cap);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5; this.mesh.name = 'host-marks';
  }
  update(dt: number, warm: boolean): void { this.t += dt; this.uT.value = this.t; this.mesh.visible = warm || this.t < this.until; }
  put(x: THREE.Vector3, fwd: THREE.Vector3, foot: number, size: number, life: number): void {
    const up = x.clone().normalize(), f = fwd.clone().addScaledVector(up, -fwd.dot(up));
    if (f.lengthSq() < 1e-6) f.copy(across(up)[0]);
    f.normalize();
    const side = new THREE.Vector3().crossVectors(f, up), at = x.clone().addScaledVector(side, foot * 0.11), h = this.ground(at.x, at.y, at.z);
    if (h < 0.02) return;
    at.setLength(R + h + 0.09);
    this.mesh.setMatrixAt(this.next, new THREE.Matrix4().makeBasis(side.multiplyScalar(size), f.multiplyScalar(size), up).setPosition(at));
    this.info.setXYZ(this.next, this.t, foot, life);
    this.next = (this.next + 1) % this.cap;
    this.until = Math.max(this.until, this.t + life);
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }
}

export class HostGround {
  readonly group = new THREE.Group();
  readonly marks: DarkMarks;
  private readonly pools: Pool[];
  private readonly reaches: Reach[];
  constructor(ground: Ground, count: number) {
    this.group.name = 'host-ground';
    this.pools = Array.from({ length: count }, () => new Pool(ground));
    this.reaches = Array.from({ length: count }, () => new Reach(ground));
    this.marks = new DarkMarks(240, ground);
    this.group.add(...this.pools.map((p) => p.sheet.mesh), ...this.reaches.map((r) => r.mesh), this.marks.mesh);
  }
  begin(warm: boolean): void { for (const p of this.pools) p.sheet.mesh.visible = warm; for (const r of this.reaches) r.mesh.visible = warm; }
  pool(i: number, at: THREE.Vector3, ink: number, rad: number, bright: number, day: number, moon: number, t: number): void { if (rad > 0.02 || (ink > 0 && ink < 1)) this.pools[i]?.put(at, ink, rad, bright, day, moon, t); }
  reach(i: number, feet: THREE.Vector3, to: THREE.Vector3, h: { out: number; arms: number; gone: number }, t: number): void { if (h.out > 0.01 && h.gone < 0.99) this.reaches[i]?.put(feet, to, h, t); }
}
