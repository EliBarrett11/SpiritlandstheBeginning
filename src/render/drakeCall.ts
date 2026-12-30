/**
 * The Night Drake is called (step 252): the light round the Spiritcaller runs into her staff, whose stone goes black; night
 * streams from it up into the sky; her shadow stretches out behind her and grows wings; and when the drake bursts through,
 * shreds of the night fly from the wound. (The wound itself: drakeNight.ts.) Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { across } from './callGround';
import { DRAKE_LOOK, lookColour, lookNum } from './spellLooks';
import { Sheet, type Ground } from './swarmGround';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cos, dot, exp, float, length, max, min, mix, mx_noise_float, normalize, cameraPosition, normalWorld, positionLocal, positionWorld, sin, smoothstep, step, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(DRAKE_LOOK[k]); return vec3(c.r, c.g, c.b); };
const HALF = 15, BACK = 8;

/** k: the way it stretches (angle), how far it has grown, how much of it is left, light of day. In metres. */
const shadow = (P: N, k: N, t: N): N => Fn(() => {
  const ca: N = cos(k.x), sa: N = sin(k.x), s: N = P.x.mul(ca).add(P.y.mul(sa)).add(BACK).toVar(), v: N = abs(P.y.mul(ca).sub(P.x.mul(sa))).toVar(), g: N = k.y, H: N = g.mul(13).add(1).toVar(), w: N = g.mul(g).toVar();
  const wob: N = mx_noise_float(vec3(P.mul(0.9), t.mul(1.3))).mul(0.4).add(mx_noise_float(vec3(P.mul(3.1), t.mul(2))).mul(0.16)).toVar();
  // Her own, thin; then a body, a neck and a horned head, and wings with fingers.
  const trunk: N = v.sub(exp(s.div(H).sub(0.5).div(0.17).pow2().negate()).mul(0.9).mul(w).add(0.22)).max(s.negate()).max(s.sub(H)), head: N = length(vec2(s.sub(H), v.mul(1.5))).sub(w.mul(0.65).add(0.15)), horn: N = max(abs(v.sub(0.5).sub(H.sub(s).mul(0.25))).sub(0.12), abs(s.sub(H.sub(0.9))).sub(0.9)).add(w.oneMinus());
  const span: N = w.mul(sin(t.mul(5)).mul(0.05).add(1)).mul(9.5).add(0.3), a: N = v.div(span), front: N = H.mul(0.6).add(sin(a.mul(2.5)).mul(2.6).mul(w)), back: N = front.sub(a.oneMinus().max(0).pow(0.6).mul(4.2).add(0.2).sub(abs(sin(a.mul(10.5))).mul(1.1)).mul(w));
  const wing: N = max(max(s.sub(front), back.sub(s)), v.sub(span)).add(step(g, 0.12).mul(9));
  const d: N = min(min(trunk, wing), min(head, horn)).add(wob).toVar(), cov: N = smoothstep(0.35, -0.3, d).mul(smoothstep(HALF, HALF * 0.86, length(P))).mul(0.86).mul(k.z).toVar();
  const eyes: N = smoothstep(0.24, 0.05, length(vec2(s.sub(H.sub(0.1)), v.sub(0.3)))).mul(smoothstep(0.75, 1, g));
  return vec4(c3('darkColour').mul(0.5).mul(cov).add(c3('emberColour').mul(eyes).mul(k.z).mul(k.w.mul(0.5).add(0.4))).add(c3('lightColour').mul(smoothstep(0.5, 0.05, abs(d.sub(0.1)))).mul(0.03).mul(k.z)), cov);
})();

interface Shred { x: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; age: number; life: number; size: number; seed: number }
const CAP = 64;

export class DrakeCall {
  readonly group = new THREE.Group();
  /** Everything with a shader of its own, to be built ahead. */
  readonly parts: THREE.Object3D[];
  private readonly sheet: Sheet;
  private readonly stone: THREE.Mesh;
  private readonly rags: THREE.InstancedMesh;
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly list: Shred[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  constructor(ground: Ground) {
    this.group.name = 'night-drake-call';
    this.sheet = new Sheet('night-drake-shadow', HALF, 0.07, shadow, ground, 44);
    // The stone of her staff: a hole in the light, with a cold rim.
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const face: N = abs(dot(normalWorld, normalize(cameraPosition.sub(positionWorld)))).toVar(), hole: N = smoothstep(0.62, 0.8, face), rim: N = smoothstep(0.3, 0.66, face).mul(smoothstep(0.86, 0.66, face)), far: N = smoothstep(0, 0.65, face).pow(2);
    m.colorNode = c3('lightColour').mul(rim.mul(0.4).add(far.mul(0.03)).mul(hole.oneMinus()));
    m.opacityNode = max(hole, far.mul(0.45));
    m.fog = false; m.name = 'night-drake-stone';
    this.stone = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), m);
    this.stone.renderOrder = 9; this.stone.name = m.name;
    // Shreds of the night: strips that curl as they fly and thin away.
    const g = new THREE.PlaneGeometry(1, 1, 5, 8), r = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2);
    this.info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('sI', this.info);
    const I: N = varying(attribute('sI', 'vec2')), S: N = attribute('sI', 'vec2'), L: N = attribute('position', 'vec3'), p: N = varying(L.xy);
    r.positionNode = positionLocal.add(vec3(sin(L.y.mul(5).add(S.y.mul(40)).add(S.x.mul(9))).mul(0.12), 0, sin(L.y.mul(7).sub(S.x.mul(14)).add(S.y.mul(60))).mul(0.24)));
    const torn: N = max(abs(p.x).mul(2.3), abs(p.y).mul(2)).add(abs(mx_noise_float(vec3(p.mul(vec2(9, 4)), I.y.mul(70)))).mul(0.75)).add(mx_noise_float(vec3(p.mul(2.4), I.y.mul(31))).mul(0.4)).add(I.x.mul(0.75));
    r.colorNode = c3('darkColour').mul(0.6).add(mix(c3('emberColour'), c3('lightColour').mul(0.25), smoothstep(0, 0.3, I.x)).mul(smoothstep(0.86, 0.98, torn)).mul(smoothstep(0.7, 0.1, I.x)).mul(0.28));
    r.opacityNode = smoothstep(1, 0.95, torn).mul(0.94);
    r.fog = true; r.name = 'night-drake-shreds';
    this.rags = new THREE.InstancedMesh(g, r, CAP);
    this.rags.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rags.frustumCulled = false; this.rags.renderOrder = 5; this.rags.name = r.name; this.rags.count = 0;
    this.stone.visible = this.rags.visible = false;
    this.parts = [this.sheet.mesh, this.stone, this.rags];
    this.group.add(...this.parts);
  }

  /** Before the frame's calls. */
  begin(): void { this.sheet.mesh.visible = this.stone.visible = false; }

  /** Her shadow reaches out along `way` from her feet: grown 0..1, left 1..0. */
  shade(feet: THREE.Vector3, way: THREE.Vector3, grown: number, left: number, t: number, day: number): void {
    if (grown <= 0.01 || left <= 0.01) return;
    const [e1, e2] = across(feet.clone().normalize()), at = feet.clone().addScaledVector(way, BACK).setLength(feet.length());
    this.sheet.k.value.set(Math.atan2(way.dot(e2), way.dot(e1)), grown, left, day);
    this.sheet.t.value = t;
    this.sheet.lay(at);
  }
  /** The black stone at x, k 0..1. */
  black(x: THREE.Vector3, k: number): void {
    if (k <= 0.01) return;
    this.stone.visible = true;
    this.stone.position.copy(x);
    this.stone.scale.setScalar(0.27 * k * lookNum(DRAKE_LOOK, 'stone'));
  }
  /** Shreds fly from a wound at x, n its facing, r how wide. */
  burst(x: THREE.Vector3, n: THREE.Vector3, r: number, many: number): void {
    const up = x.clone().normalize(), side = up.clone().cross(n).normalize();
    for (let i = 0; i < many; i++) {
      if (this.list.length >= CAP) this.list.shift();
      const a = Math.random() * 6.28, out = side.clone().multiplyScalar(Math.cos(a) * 0.75).addScaledVector(up, Math.sin(a)), far = 0.45 + Math.random() * 0.6;
      this.list.push({ x: x.clone().addScaledVector(out, r * far), v: out.clone().multiplyScalar(3 + Math.random() * 7).addScaledVector(n, 7 + Math.random() * 13).addScaledVector(up, 1 + Math.random() * 3), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)), w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(7), age: 0, life: 1.3 + Math.random() * 1.5, size: 0.5 + Math.random() ** 2 * 1.9, seed: Math.random() });
    }
  }
  update(dt: number): void {
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) if ((this.list[i].age += dt) >= this.list[i].life) this.list.splice(i, 1);
    for (const o of this.list) {
      const up = this.s.copy(o.x).normalize();
      o.v.multiplyScalar(Math.max(0, 1 - 1.5 * dt)).addScaledVector(up, -2.6 * dt);
      o.x.addScaledVector(o.v, dt);
      const w = o.w.length();
      o.q.premultiply(this.q.setFromAxisAngle(this.s.copy(o.w).divideScalar(w || 1), w * dt * Math.max(0.15, 1 - o.age / o.life)));
      this.rags.setMatrixAt(n, this.m.compose(o.x, o.q, this.s.set(o.size * 0.55, o.size, o.size)));
      this.info.setXY(n++, o.age / o.life, o.seed);
    }
    this.rags.count = n;
    this.rags.visible = n > 0;
    if (n) this.rags.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }
}
void float; void dot;
