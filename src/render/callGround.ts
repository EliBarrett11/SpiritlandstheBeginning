/**
 * What Call of Kin leaves on the ground: a sheet of light laid over it, on which the wave runs out and a ring of tribal
 * signs is drawn; small golden flowers that open behind the wave; and the glowing footprints of those who joined.
 * Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cos, float, fract, floor, length, max, mix, mx_noise_float, positionGeometry, sin, smoothstep, uniform, varying, vec2, vec3 } = tsl as any;
type Ground = (x: number, y: number, z: number) => number;
const v3 = (c: THREE.Color): N => vec3(c.r, c.g, c.b);

/** Two directions along the ground at `up`. */
export function across(up: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
  const a = new THREE.Vector3(0, 1, 0).cross(up);
  if (a.lengthSq() < 0.1) a.set(1, 0, 0).cross(up);
  a.normalize();
  return [a, new THREE.Vector3().crossVectors(up, a)];
}

const RINGS = 26, SPOKES = 72, SHEETS = 3;
interface Sheet { mesh: THREE.Mesh; pos: THREE.BufferAttribute; front: N; wave: N; mark: N; key: number }

/** The light on the ground, one sheet for each call. */
export class CallLight {
  readonly group = new THREE.Group();
  private readonly sheets: Sheet[] = [];
  private readonly uT: N = uniform(0);

  constructor(private readonly gold: THREE.Color, private readonly warm: THREE.Color, private readonly radius: number, private readonly ground: Ground) {
    const index: number[] = [];
    for (let r = 0; r < RINGS; r++) for (let s = 0; s < SPOKES; s++) { const a = r * (SPOKES + 1) + s, b = a + SPOKES + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
    for (let k = 0; k < SHEETS; k++) {
      const g = new THREE.BufferGeometry(), n = (RINGS + 1) * (SPOKES + 1), flat = new Float32Array(n * 2);
      const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
      for (let r = 0, i = 0; r <= RINGS; r++) for (let s = 0; s <= SPOKES; s++, i++) { const w = (s / SPOKES) * Math.PI * 2, d = (r / RINGS) * radius * 1.06; flat[i * 2] = Math.cos(w) * d; flat[i * 2 + 1] = Math.sin(w) * d; }
      g.setAttribute('position', pos);
      g.setAttribute('aP', new THREE.BufferAttribute(flat, 2));
      g.setIndex(index);
      const front = uniform(0), wave = uniform(0), mark = uniform(0), mesh = new THREE.Mesh(g, this.material(front, wave, mark));
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 4;
      mesh.name = 'call-light';
      this.group.add(mesh);
      this.sheets.push({ mesh, pos, front, wave, mark, key: -1 });
    }
  }

  private material(front: N, wave: N, mark: N): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const P: N = varying(attribute('aP', 'vec2')), t = this.uT;
    m.colorNode = Fn(() => {
      const d: N = length(P).toVar(), a: N = atan(P.y, P.x).div(Math.PI * 2).add(0.5), big: N = mx_noise_float(vec3(P.mul(0.55), t.mul(0.35))).toVar(), fine: N = mx_noise_float(vec3(P.mul(2.3), t.mul(0.7))).toVar();
      // The wave: a bright lip, and streams of light drawn out behind it like the vanes of a feather.
      const back: N = front.sub(d).add(big.mul(0.35)).toVar();
      const lip: N = smoothstep(0.5, 0, abs(back)).pow(2.2).mul(fine.mul(0.9).add(0.75).clamp(0.25, 1.2));
      // (Barbs: many fine lines within each broad one, all swept the same way.)
      const w34: N = a.mul(Math.PI * 2 * 21).add(d.mul(1.5)).add(big.mul(2.6)), vane: N = smoothstep(0.1, 1, sin(w34).mul(0.5).add(0.5)).mul(sin(w34.mul(9).add(d.mul(9))).mul(0.3).add(0.6)).mul(fine.mul(0.8).add(0.9).clamp(0.2, 1.3));
      const tail: N = smoothstep(4.8, 0, back).pow(1.4).mul(smoothstep(-0.05, 0.3, back)).mul(vane.mul(0.6).add(0.12));
      // Signs in a ring under the ancestors' feet, between two lines: suns, peaks and paws in turn.
      const n = 24, sec: N = a.mul(n), kind: N = floor(sec).mod(3), q: N = vec2(fract(sec).sub(0.5).mul(d.mul((Math.PI * 2) / n)), d.sub(this.radius * 0.6)).add(fine.mul(0.025)).mul(0.72).toVar();
      const ring = (c: N, r: N, w: number): N => smoothstep(w, w * 0.35, abs(length(c).sub(r)));
      const sun: N = max(ring(q, float(0.17), 0.05), smoothstep(0.05, 0.02, abs(sin(atan(q.y, q.x).mul(4))).mul(length(q))).mul(smoothstep(0.24, 0.27, length(q))).mul(smoothstep(0.42, 0.38, length(q))));
      const peak: N = smoothstep(0.06, 0.025, abs(q.y.add(abs(q.x).mul(1.3)).sub(0.2))).mul(smoothstep(0.36, 0.32, abs(q.x)));
      const paw: N = max(smoothstep(0.17, 0.14, length(q.add(vec2(0, 0.08)))), max(smoothstep(0.08, 0.055, length(vec2(abs(q.x).sub(0.09), q.y.sub(0.2)))), smoothstep(0.08, 0.055, length(vec2(abs(q.x).sub(0.24), q.y.sub(0.08))))));
      const sign: N = kind.lessThan(0.5).select(sun, kind.lessThan(1.5).select(peak, paw));
      // (Drawn as if with a finger in ochre: the inner line in strokes, the outer one a row of teeth.)
      const tooth: N = abs(fract(sec.mul(5)).sub(0.5)).mul(2), stroke: N = smoothstep(0.06, 0.16, abs(fract(sec.mul(2)).sub(0.5)));
      const lines: N = max(smoothstep(0.055, 0.02, abs(q.y.add(0.52))).mul(stroke), max(smoothstep(0.045, 0.015, abs(q.y.sub(0.52))), smoothstep(0.03, 0, q.y.sub(0.58).sub(tooth.mul(0.2))).mul(smoothstep(0.56, 0.58, q.y))));
      const daub: N = smoothstep(-0.75, 0.1, mx_noise_float(vec3(P.mul(7), 3)));
      const drawn: N = smoothstep(0, 0.6, back), walk: N = sin(a.mul(Math.PI * 4).sub(t.mul(1.7))).mul(0.25).add(0.8);
      const marks: N = max(sign, lines).mul(daub.mul(0.6).add(0.4)).mul(drawn).mul(walk).mul(fine.mul(0.35).add(0.85)).mul(mark);
      // A warm glow lies inside it all while the call lasts.
      const pool: N = smoothstep(this.radius, 0, d).mul(big.mul(0.4).add(0.6)).mul(0.13).mul(mark).mul(drawn);
      const rim: N = smoothstep(this.radius * 1.05, this.radius * 0.97, d);
      return mix(v3(this.gold), v3(this.warm), lip.mul(0.7)).mul(lip.mul(1.3).add(tail).mul(wave).add(marks).add(pool)).mul(rim);
    })();
    m.fog = true;
    m.name = 'call-light';
    return m;
  }

  begin(t: number): void {
    this.uT.value = t;
    for (const s of this.sheets) s.mesh.visible = false;
  }

  /** front: how far the wave is out (m); wave, mark: how bright it and the signs are. */
  put(slot: number, key: number, at: THREE.Vector3, front: number, wave: number, mark: number): void {
    const s = this.sheets[slot];
    if (!s || wave + mark <= 0.003) return;
    if (s.key !== key) {
      s.key = key;
      const up = at.clone().normalize(), [e1, e2] = across(up), q = new THREE.Vector3(), f = s.mesh.geometry.attributes.aP as THREE.BufferAttribute;
      // (The mesh sits at the spot: far from the planet's middle single numbers are too coarse.)
      s.mesh.position.copy(at);
      for (let i = 0; i < f.count; i++) {
        q.copy(at).addScaledVector(e1, f.getX(i)).addScaledVector(e2, f.getY(i));
        q.setLength(R + Math.max(0, this.ground(q.x, q.y, q.z)) + 0.07).sub(at);
        s.pos.setXYZ(i, q.x, q.y, q.z);
      }
      s.pos.needsUpdate = true;
    }
    s.front.value = front;
    s.wave.value = wave;
    s.mark.value = mark;
    s.mesh.visible = true;
  }
}

function flower(): THREE.BufferGeometry {
  // One set of numbers beside each point: 0 the stem, 1 a petal, 2 the heart; and which way its petal points.
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, kind: number, w: number): void => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); q.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 2).map((_, i) => (i % 2 ? w : kind)), 2)); parts.push(q); };
  add(new THREE.CylinderGeometry(0.02, 0.03, 1, 4, 1, true).translate(0, 0.5, 0), 0, 0);
  for (const [n, len, off] of [[8, 0.46, 0], [8, 0.33, 0.5]] as const)
    for (let i = 0; i < n; i++) {
      const g = new THREE.PlaneGeometry(1, 1, 2, 3), p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k) + 0.5, x = p.getX(k); p.setXYZ(k, x * 0.24 * Math.sin(Math.PI * (0.12 + 0.8 * y)) * (len / 0.5), 0.07 * Math.abs(x) + 0.1 * y * y, y * len); }
      g.computeVertexNormals();
      add(g, 1, ((i + off) / n) * Math.PI * 2);
    }
  add(new THREE.IcosahedronGeometry(0.085, 1).translate(0, 0.03, 0), 2, 0);
  return mergeGeometries(parts)!;
}

/** The flowers: each opens at its own time and closes at the end; `uT` runs, nothing else is written. */
export class CallFlowers {
  readonly mesh: THREE.InstancedMesh;
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly uT: N = uniform(0);
  private next = 0;
  private until = 0;
  private t = 0;

  constructor(private readonly cap: number, readonly glow: N, private readonly ground: Ground) {
    const g = flower();
    // (One buffer for all its numbers: a mesh may read 8 at most.)
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 16).fill(-1e4), 16, 1);
    for (const [k, n, at] of [['aB', 4, 0], ['aX', 3, 4], ['aY', 3, 7], ['aZ', 3, 10], ['aO', 3, 13]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, n, at));
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6 });
    const B: N = attribute('aB', 'vec4'), K: N = attribute('aK', 'vec2'), kv: N = varying(K), open: N = smoothstep(0, B.y, this.uT.sub(B.x)).mul(smoothstep(B.z, B.z.sub(1.1), this.uT.sub(B.x)));
    m.positionNode = Fn(() => {
      const p: N = positionGeometry, k: N = K.x, petal: N = k.greaterThan(0.5).and(k.lessThan(1.5)).select(1, 0);
      // A petal swings from closed (up) to open (out), round its foot, then turns to its place; all of it sways on the stem.
      const ang: N = open.oneMinus().mul(1.45).add(0.22), c: N = cos(ang), s: N = sin(ang), r: N = p.z.mul(c).sub(p.y.mul(s)), h: N = p.z.mul(s).add(p.y.mul(c));
      const cw: N = cos(K.y.add(B.w)), sw: N = sin(K.y.add(B.w)), turned: N = vec3(r.mul(sw).add(p.x.mul(cw)), h, r.mul(cw).sub(p.x.mul(sw)));
      const at: N = mix(p, turned, petal), head: N = k.greaterThan(0.5).select(1, 0);
      const size: N = open.mul(0.92).add(0.08).mul(smoothstep(0, 0.02, open)), sway: N = sin(this.uT.mul(1.9).add(B.w.mul(9))).mul(0.07);
      const local: N = at.mul(size).add(vec3(sway, size, 0).mul(head)).toVar();
      return attribute('aX', 'vec3').mul(local.x).add(attribute('aY', 'vec3').mul(local.y)).add(attribute('aZ', 'vec3').mul(local.z)).add(attribute('aO', 'vec3'));
    })();
    const P: N = varying(positionGeometry), out: N = smoothstep(0, 0.5, P.z), isP: N = smoothstep(0.5, 0.9, kv.x), heart: N = smoothstep(1.5, 1.9, kv.x);
    const col: N = mix(vec3(0.09, 0.16, 0.04), mix(vec3(0.75, 0.16, 0.005), vec3(0.95, 0.5, 0.02), out), isP);
    m.colorNode = mix(col, vec3(0.32, 0.07, 0.01), heart);
    m.emissiveNode = vec3(1, 0.42, 0.02).mul(isP).mul(out.oneMinus().mul(0.4).add(heart.mul(0.5)).add(0.05)).mul(this.glow);
    m.name = 'call-flowers';
    this.mesh = new THREE.InstancedMesh(g, m, cap);
    const I = new THREE.Matrix4();
    for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, I);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'call-flowers';
  }

  update(dt: number): void {
    this.t += dt;
    this.uT.value = this.t;
    this.mesh.visible = this.t < this.until;
  }

  /** `n` of them within r of a spot, each opening `delay(d)` s from now and gone after `stay` s. */
  sow(at: THREE.Vector3, r: number, n: number, delay: (d: number) => number, stay: number, size: number): void {
    const [e1, e2] = across(at.clone().normalize()), q = new THREE.Vector3(), D = this.all.array as Float32Array;
    for (let i = 0; i < n; i++) {
      // (In loose clumps of seven, a clump every golden angle.)
      const c = Math.floor(i / 7), of = Math.ceil(n / 7), d = r * Math.sqrt((c + 0.5) / of) * 0.96, w = c * 2.39996 + 0.4 * Math.sin(c * 7.3), b = Math.random() * 6.28, o = 0.12 + 0.62 * Math.random() ** 1.3;
      q.copy(at).addScaledVector(e1, Math.cos(w) * d + Math.cos(b) * o).addScaledVector(e2, Math.sin(w) * d + Math.sin(b) * o);
      const h = this.ground(q.x, q.y, q.z);
      if (h < 0.25) continue;
      q.setLength(R + h);
      const up = q.clone().normalize().addScaledVector(e1, (Math.random() - 0.5) * 0.4).addScaledVector(e2, (Math.random() - 0.5) * 0.4).normalize(), [x, z] = across(up), k = this.next, s = size * (0.65 + Math.random() * 0.7);
      this.next = (this.next + 1) % this.cap;
      x.multiplyScalar(s).toArray(D, k * 16 + 4);
      up.multiplyScalar(s * (1 + Math.random() * 0.5)).toArray(D, k * 16 + 7);
      z.multiplyScalar(s).toArray(D, k * 16 + 10);
      q.toArray(D, k * 16 + 13);
      D.set([this.t + delay(d) + Math.random() * 0.35, 0.55 + Math.random() * 0.4, stay * (0.8 + Math.random() * 0.2), Math.random() * 6.28], k * 16);
    }
    this.until = Math.max(this.until, this.t + stay + 4);
    this.all.needsUpdate = true;
  }
}

/** Glowing footprints: flat marks that light as the foot lifts and fade. */
export class Footprints {
  readonly mesh: THREE.InstancedMesh;
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly uT: N = uniform(0);
  private next = 0;
  private until = 0;
  private t = 0;

  constructor(gold: THREE.Color, warm: THREE.Color, private readonly cap: number, readonly life: number, glow: N, private readonly ground: Ground) {
    const g = new THREE.PlaneGeometry(1, 1);
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2).fill(-1e4), 2);
    g.setAttribute('aB', this.info);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const B: N = varying(attribute('aB', 'vec2')), P: N = varying(positionGeometry), q: N = vec2(P.x.mul(B.y), P.y).mul(2).toVar(), age: N = this.uT.sub(B.x).div(life);
    const spot = (x: number, y: number, rx: number, ry: number): N => smoothstep(1.15, 0.75, length(q.sub(vec2(x, y)).div(vec2(rx, ry))));
    // A bare foot: heel, the outer edge, the ball and five toes.
    let f: N = max(max(spot(0, -0.55, 0.2, 0.24), spot(0.1, -0.15, 0.13, 0.36)), spot(0, 0.24, 0.27, 0.22));
    for (const [x, y, r] of [[-0.22, 0.6, 0.105], [-0.06, 0.68, 0.075], [0.07, 0.65, 0.066], [0.18, 0.58, 0.06], [0.28, 0.48, 0.055]]) f = max(f, spot(x, y, r, r * 1.2));
    const halo: N = smoothstep(1, 0.1, length(q)).pow(2).mul(0.3);
    m.colorNode = mix(v3(gold), v3(warm), f.mul(smoothstep(0.25, 0, age))).mul(f.add(halo)).mul(smoothstep(0, 0.04, age)).mul(smoothstep(1, 0.35, age)).mul(glow);
    m.fog = true;
    m.name = 'call-prints';
    this.mesh = new THREE.InstancedMesh(g, m, cap);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    this.mesh.name = 'call-prints';
  }

  update(dt: number): void {
    this.t += dt;
    this.uT.value = this.t;
    this.mesh.visible = this.t < this.until;
  }

  /** One at x, pointing along `fwd`, the left (-1) or right (1) foot, `size` m long. */
  press(x: THREE.Vector3, fwd: THREE.Vector3, foot: number, size: number): void {
    const up = x.clone().normalize(), f = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize(), side = new THREE.Vector3().crossVectors(f, up), at = x.clone().addScaledVector(side, foot * 0.11);
    const h = this.ground(at.x, at.y, at.z);
    if (h < 0.02) return;
    at.setLength(R + h + 0.05);
    this.mesh.setMatrixAt(this.next, new THREE.Matrix4().makeBasis(side.multiplyScalar(size), f.multiplyScalar(size), up).setPosition(at));
    this.info.setXY(this.next, this.t, foot);
    this.next = (this.next + 1) % this.cap;
    this.until = this.t + this.life;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }
}
