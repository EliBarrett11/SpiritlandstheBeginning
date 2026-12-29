/**
 * The bank of mist (Mist Veil): a real body of mist, drawn as slices through it that face the camera, back to front, so
 * people, trees and rocks stand in it at their own depth. It turns slowly, swells and sinks; the sun (or the moon) lights
 * it through its own thickness and falls into it in rays; tribal signs drift in it like shapes in smoke. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { across } from './callGround';
import { billows } from './clouds';
import { gradeSun, mistTint } from './mistLight';
import { R } from './terrainMath';
import { VEIL_LOOK, lookColour, lookNum, type LookValues } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cos, dot, exp, float, floor, fract, interleavedGradientNoise, length, max, min, mix, positionGeometry, positionWorld, screenCoordinate, select, sin, smoothstep, texture, texture3D, uniform, uv, varying, vec2, vec3 } = tsl as any;
type Ground = (x: number, y: number, z: number) => number;

/** Slices through a bank; side of its height picture; banks at once; signs in each. */
const SLICES = 26, SIDE = 40, BANKS = 3, SIGNS = 7;
/** How far past its circle the mist reaches (of the radius), and how high it stands (m). */
const OVER = 1.22, HIGH = 3.4;

/** Another body of mist than Mist Veil's: its colours and numbers, how high it stands (m), how many at once, signs in it. */
export interface BankKind { look: LookValues; high: number; banks: number; signs: boolean; order: number }
const VEIL_KIND: BankKind = { look: VEIL_LOOK, high: HIGH, banks: BANKS, signs: true, order: 10 };

interface Bank {
  mesh: THREE.Mesh; signs: THREE.Mesh; key: number; grow: N; thick: N; light: N; turn: N; radius: N; seed: N;
  at: N; e1: N; e2: N; up: N; heights: THREE.DataTexture;
}

export class MistBank {
  readonly group = new THREE.Group();
  private readonly banks: Bank[] = [];
  private readonly uT: N = uniform(0);
  private readonly uRight: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uUp: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uBack: N = uniform(new THREE.Vector3(0, 0, 1));

  constructor(private readonly ground: Ground, private readonly kind: BankKind = VEIL_KIND) {
    const n = 32, tex = new THREE.Data3DTexture(billows(n) as unknown as BufferSource as never, n, n, n);
    tex.format = THREE.RedFormat;
    tex.type = THREE.UnsignedByteType;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    for (let k = 0; k < kind.banks; k++) {
      const heights = new THREE.DataTexture(new Uint16Array(SIDE * SIDE), SIDE, SIDE, THREE.RedFormat, THREE.HalfFloatType);
      heights.minFilter = heights.magFilter = THREE.LinearFilter;
      const b = { key: -1, heights } as unknown as Bank;
      for (const u of ['grow', 'thick', 'light', 'turn', 'radius', 'seed'] as const) b[u] = uniform(0);
      for (const u of ['at', 'e1', 'e2', 'up'] as const) b[u] = uniform(new THREE.Vector3());
      b.mesh = this.slices(b, tex);
      b.signs = this.drawSigns(b, tex);
      this.banks.push(b);
      this.group.add(b.mesh, b.signs);
    }
    this.group.name = 'mist-bank';
  }

  private slices(b: Bank, tex: THREE.Data3DTexture): THREE.Mesh {
    const HIGH = this.kind.high, LOOK = this.kind.look;
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2);
    g.setAttribute('position', q.attributes.position);
    g.setIndex(q.index);
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(SLICES).map((_, i) => (i + 0.5) / SLICES * 2 - 1), 1));
    g.instanceCount = SLICES;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const p: N = positionGeometry, S: N = attribute('aS', 'float'), size: N = b.radius.mul(OVER);
    m.positionNode = b.at.add(b.up.mul(HIGH * 0.4)).add(this.uRight.mul(p.x.mul(size))).add(this.uUp.mul(p.y.mul(size))).add(this.uBack.mul(S.mul(size)));
    const c = (k: string): N => { const v = lookColour(LOOK[k]); return vec3(v.r, v.g, v.b); };
    const t = this.uT, noise = (x: N): N => texture3D(tex, x, 0).r;
    // How thick the mist is at a place in the bank (x, y along the ground, z up from it), all of it turning.
    const dense = (l: N, fine: boolean): N => {
      const d: N = length(l.xy), a: N = b.turn.mul(d.div(b.radius).mul(0.55).oneMinus().add(0.25)), cs: N = cos(a), sn: N = sin(a);
      const w: N = vec3(l.x.mul(cs).add(l.y.mul(sn)), l.y.mul(cs).sub(l.x.mul(sn)), l.z.mul(1.5).sub(t.mul(0.16)));
      const big: N = noise(w.div(8.5).add(b.seed)), out: N = d.div(b.radius);
      // It stands highest a little in from its edge, and rolls outwards as it grows.
      const top: N = mix(float(HIGH * 0.265), float(HIGH), smoothstep(1.12, 0.55, out).mul(big.mul(0.9).add(0.35))).mul(b.grow);
      const inside: N = smoothstep(b.grow.mul(0.95).add(0.18), b.grow.mul(0.95).sub(0.14), out).mul(smoothstep(top, top.mul(0.3), l.z)).mul(smoothstep(-0.15, 0.12, l.z));
      let x: N = big.mul(1.45).add(inside.mul(0.6)).sub(0.92);
      if (fine) x = x.sub(noise(w.div(2.6).add(vec3(0.3, 0.1, t.mul(0.03)))).oneMinus().mul(0.4)).add(0.12);
      return x.mul(2.6).clamp(0, 1).mul(inside);
    };
    const made: N = Fn(() => {
      // (Each point of the picture looks a little nearer or further than its slice, so no edges of slices show.)
      const W: N = positionWorld.sub(b.at).toVar();
      const flat: N = vec2(dot(W, b.e1), dot(W, b.e2)).toVar();
      const g0: N = texture(b.heights, flat.div(b.radius.mul(OVER * 2)).add(0.5)).r;
      const l: N = vec3(flat, dot(W, b.up).sub(g0)).toVar();
      const D: N = dense(l, true).toVar();
      const sun: N = vec3(dot(gradeSun, b.e1), dot(gradeSun, b.e2), dot(gradeSun, b.up).max(0.25)).toVar();
      const shade: N = dense(l.add(sun.mul(0.9)), false).mul(0.9).add(dense(l.add(sun.mul(2.3)), false).mul(0.7));
      const through: N = exp(shade.mul(-2.4)).toVar();
      // Rays: the same pattern all along the way the light falls.
      const s1: N = vec3(sun.z, 0, sun.x.negate()).normalize(), s2: N = sun.cross(s1).normalize();
      const ray: N = noise(vec3(dot(l, s1).div(4.4), dot(l, s2).div(4.4), t.mul(0.018).add(b.seed)));
      const beam: N = smoothstep(0.42, 0.75, ray).mul(lookNum(LOOK, 'ray')).mul(smoothstep(0, 1.5, l.z).mul(0.7).add(0.3));
      const lit: N = through.mul(0.8).add(l.z.div(HIGH).mul(0.2)).add(D.oneMinus().mul(0.1)).add(0.02).clamp(0, 1);
      const col: N = mix(c('shadeColour'), c('mistColour'), lit).mul(beam.add(0.86)).add(c('rayColour').mul(beam).mul(through).mul(0.5));
      const step: N = b.radius.mul((OVER * 2) / SLICES), alpha: N = exp(D.mul(step).mul(b.thick).mul(-lookNum(LOOK, 'bank'))).oneMinus();
      return tsl.vec4(col.mul(mistTint(b.light)), alpha.mul(interleavedGradientNoise(screenCoordinate.xy.add(S.mul(97))).mul(0.3).add(0.85)));
    })();
    m.colorNode = made.rgb;
    m.opacityNode = made.a;
    m.fog = true;
    m.name = 'mist-bank';
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.visible = false;
    // (After the wolves, which keep out what lies behind them.)
    mesh.renderOrder = this.kind.order;
    mesh.name = 'mist-bank';
    return mesh;
  }

  /** Suns, winds, peaks and paws, bent and torn by the mist they are drawn in. */
  private drawSigns(b: Bank, tex: THREE.Data3DTexture): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2);
    g.setAttribute('position', q.attributes.position);
    g.setAttribute('uv', q.attributes.uv);
    g.setIndex(q.index);
    // Where round the bank, how far out, how high, which sign.
    const own = new Float32Array(SIGNS * 4);
    for (let i = 0; i < SIGNS; i++) own.set([(i / SIGNS) * Math.PI * 2, 0.45 + 0.35 * ((i * 0.618) % 1), 1.5 + 0.9 * ((i * 0.37) % 1), i % 4], i * 4);
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(own, 4));
    g.instanceCount = SIGNS;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const S: N = attribute('aS', 'vec4'), p: N = positionGeometry, a: N = S.x.sub(b.turn.mul(0.55)), d: N = S.y.mul(b.radius), t = this.uT;
    m.positionNode = b.at.add(b.e1.mul(cos(a).mul(d))).add(b.e2.mul(sin(a).mul(d))).add(b.up.mul(S.z.add(sin(t.mul(0.7).add(S.x.mul(3))).mul(0.25)).mul(b.grow))).add(this.uRight.mul(p.x.mul(1.25))).add(this.uUp.mul(p.y.mul(1.25)));
    const V: N = varying(S);
    m.colorNode = Fn(() => {
      const u: N = uv().sub(0.5).mul(2.5), n1: N = texture3D(tex, vec3(u.mul(0.17), t.mul(0.05).add(V.x)), 0).r.toVar(), n2: N = texture3D(tex, vec3(u.yx.mul(0.21).add(0.4), t.mul(0.06).add(V.x)), 0).r;
      const s: N = u.add(vec2(n1, n2).sub(0.4).mul(0.5)).toVar(), r: N = length(s), w: N = atan(s.y, s.x);
      const ring = (x: N, at: number, wide: number): N => smoothstep(wide, 0, abs(x.sub(at)));
      const sun: N = max(ring(r, 0.36, 0.09), smoothstep(0.11, 0.02, abs(fract(w.div(Math.PI * 2).mul(8)).sub(0.5)).mul(r)).mul(smoothstep(0.48, 0.54, r)).mul(smoothstep(0.9, 0.8, r)));
      const peak: N = max(ring(s.y.add(abs(s.x).mul(1.15)), 0.42, 0.1), ring(s.y.add(abs(s.x).mul(1.15)), 0.02, 0.09)).mul(smoothstep(0.8, 0.7, abs(s.x)));
      const paw: N = max(smoothstep(0.36, 0.26, length(vec2(s.x, s.y.add(0.25).mul(1.15)))), max(smoothstep(0.17, 0.1, length(vec2(abs(s.x).sub(0.17), s.y.sub(0.36).mul(0.8)))), smoothstep(0.16, 0.09, length(vec2(abs(s.x).sub(0.47), s.y.sub(0.1).mul(0.8))))));
      // The wind: a line that winds in on itself.
      const wind: N = smoothstep(0.17, 0.03, abs(fract(w.div(Math.PI * 2).add(r.mul(2.6))).sub(0.5))).mul(smoothstep(0.92, 0.84, r)).mul(smoothstep(0.05, 0.14, r));
      const sign: N = select(V.w.lessThan(0.5), sun, select(V.w.lessThan(1.5), wind, select(V.w.lessThan(2.5), peak, paw)));
      const k = lookColour(VEIL_LOOK.signColour), torn: N = smoothstep(0.22, 0.75, n1.mul(0.6).add(n2.mul(0.5)));
      const glow: N = smoothstep(1.2, 0.2, length(u)).mul(0.05);
      return vec3(k.r, k.g, k.b).mul(sign.mul(torn).add(glow)).mul(smoothstep(0.45, 0.95, b.grow)).mul(b.thick.min(1)).mul(b.light.mul(0.85).add(0.03)).mul(sin(t.mul(0.9).add(V.x.mul(5))).mul(0.3).add(0.7)).mul(lookNum(VEIL_LOOK, 'sign'));
    })();
    m.fog = true;
    m.name = 'mist-signs';
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 11;
    mesh.name = 'mist-signs';
    return mesh;
  }

  begin(t: number, camera: THREE.Camera): void {
    this.uT.value = t;
    const e = camera.matrixWorld.elements;
    this.uRight.value.set(e[0], e[1], e[2]).normalize();
    this.uUp.value.set(e[4], e[5], e[6]).normalize();
    this.uBack.value.set(e[8], e[9], e[10]).normalize();
    for (const b of this.banks) b.mesh.visible = b.signs.visible = false;
  }

  /** grow: how far it has risen (0..1); thick: how much of it there is; turn: how far it has turned; light: how light it is there. */
  put(slot: number, key: number, at: THREE.Vector3, r: number, grow: number, thick: number, turn: number, light: number): void {
    const b = this.banks[slot];
    if (!b || grow <= 0.01 || thick <= 0.01) return;
    if (b.key !== key) {
      b.key = key;
      const up = at.clone().normalize(), [e1, e2] = across(up), base = R + Math.max(0, this.ground(up.x, up.y, up.z)), q = new THREE.Vector3(), D = b.heights.image.data as unknown as Uint16Array;
      b.at.value.copy(up).multiplyScalar(base);
      b.e1.value.copy(e1);
      b.e2.value.copy(e2);
      b.up.value.copy(up);
      b.radius.value = r;
      b.seed.value = (key * 0.618) % 1;
      for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
        const half = r * OVER;
        q.copy(b.at.value).addScaledVector(e1, ((x + 0.5) / SIDE * 2 - 1) * half).addScaledVector(e2, ((y + 0.5) / SIDE * 2 - 1) * half);
        const l = q.length(), h = R + Math.max(0, this.ground(q.x / l, q.y / l, q.z / l));
        D[y * SIDE + x] = THREE.DataUtils.toHalfFloat(q.multiplyScalar(h / l).sub(b.at.value).dot(up));
      }
      b.heights.needsUpdate = true;
    }
    b.grow.value = grow;
    b.thick.value = thick;
    b.turn.value = turn;
    b.light.value = light;
    b.mesh.visible = true;
    b.signs.visible = this.kind.signs;
  }
}

/** Dew: grass that has gone silver where the mist has run, sparkling as one moves; patches laid on the ground that fade. */
export class Dew {
  readonly mesh: THREE.Mesh;
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly uT: N = uniform(0);
  private readonly geom = new THREE.InstancedBufferGeometry();
  private next = 0;
  private t = 0;
  private until = 0;

  constructor(private readonly cap: number, readonly light: N, private readonly ground: Ground) {
    const q = new THREE.PlaneGeometry(1, 1), g = this.geom;
    g.setAttribute('position', q.attributes.position);
    g.setIndex(q.index);
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 12).fill(-1e4), 12, 1);
    this.all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['dA', 0], ['dX', 4], ['dY', 8]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, at));
    g.instanceCount = 0;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    // A: where; when. X, Y: its sides; w: how long it stays, its own number.
    const A: N = attribute('dA', 'vec4'), X: N = attribute('dX', 'vec4'), Y: N = attribute('dY', 'vec4'), p: N = positionGeometry;
    m.positionNode = A.xyz.add(X.xyz.mul(p.x)).add(Y.xyz.mul(p.y));
    const P: N = varying(p), when: N = varying(vec2(A.w, X.w)), seed: N = varying(Y.w), size: N = varying(length(X.xyz)), t = this.uT;
    m.colorNode = Fn(() => {
      const age: N = t.sub(when.x).div(when.y), q2: N = P.xy.mul(size).toVar(), c = lookColour(VEIL_LOOK.dewColour);
      const there: N = smoothstep(0, 0.05, age).mul(smoothstep(1, 0.45, age)).mul(smoothstep(0.5, 0.12, length(P.xy)));
      const drops = (cell: number, off: number): N => {
        const g0: N = q2.div(cell).add(seed.mul(13).add(off)), id: N = floor(g0), h: N = fract(sin(dot(id, vec2(127.1, 311.7))).mul(43758.5)), h2: N = fract(h.mul(91.7));
        const near: N = length(fract(g0).sub(vec2(h.mul(0.6).add(0.2), h2.mul(0.6).add(0.2))));
        const spark: N = sin(t.mul(h2.mul(3).add(1.5)).add(h.mul(40))).mul(0.5).add(0.5).pow(5);
        return smoothstep(0.2, 0.02, near).mul(spark.mul(0.95).add(0.05)).mul(h.greaterThan(0.35).select(1, 0));
      };
      return vec3(c.r, c.g, c.b).mul(drops(0.09, 0).mul(2.6).add(drops(0.2, 5).mul(3.4)).add(0.045)).mul(there).mul(this.light).mul(min(size, 1));
    })();
    m.fog = true;
    m.name = 'dew';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'dew';
  }

  update(dt: number): void {
    this.t += dt;
    this.uT.value = this.t;
    this.mesh.visible = this.t < this.until;
  }

  /** A patch `size` m across at x that stays `life` s. */
  lay(x: THREE.Vector3, size: number, life: number): void {
    const up = x.clone().normalize(), [e1, e2] = across(up), h = (p: THREE.Vector3): number => this.ground(p.x, p.y, p.z), g = h(x);
    if (g < 0.1) return;
    // (It lies along the slope.)
    const s = size * 0.5, a = x.clone().addScaledVector(e1, s), b = x.clone().addScaledVector(e2, s);
    const ax = a.setLength(R + h(a)).sub(x.clone().setLength(R + g)).multiplyScalar(2), bx = b.setLength(R + h(b)).sub(x.clone().setLength(R + g)).multiplyScalar(2);
    const at = up.multiplyScalar(R + g + 0.09), k = this.next, turn = Math.random();
    this.next = (k + 1) % this.cap;
    (this.all.array as Float32Array).set([at.x, at.y, at.z, this.t, ax.x, ax.y, ax.z, life, bx.x, bx.y, bx.z, turn], k * 12);
    this.geom.instanceCount = Math.max(this.geom.instanceCount === Infinity ? 0 : this.geom.instanceCount, k + 1);
    this.until = Math.max(this.until, this.t + life);
    this.all.needsUpdate = true;
  }
}
