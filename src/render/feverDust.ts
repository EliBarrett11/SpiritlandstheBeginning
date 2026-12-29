/**
 * Wasting Fever's dust and spores: motes and soft wisps that fly along bent paths (from her palm, out of the spirit's
 * mouth, from one of the sick to the next), lit by the sun like dust in the air, faintly glowing by night. Each one's
 * whole flight is worked out on the card from where it starts, bends and ends. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { FEVER_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, cameraPosition, float, floor, length, mix, mx_noise_float, positionGeometry, sin, smoothstep, uniform, varying, vec2, vec3 } = tsl as any;

/** What a grain is: a spore, a soft wisp of dust, a fly. */
export const SPORE = 0, WISP = 1, FLY = 2;
export interface Grain { from: THREE.Vector3; bend: THREE.Vector3; to: THREE.Vector3; life: number; size: number; kind: number; wander: number; strength: number; wait?: number }

export class FeverDust {
  readonly mesh: THREE.Mesh;
  readonly day: N = uniform(1);
  private readonly t: N = uniform(0);
  private readonly right: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly up: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly geom = new THREE.InstancedBufferGeometry();
  private now = 0;
  private next = 0;
  private top = 0;
  private until = -1;
  /** For the tests: how many were sent off. */
  sent = 0;

  constructor(private readonly cap = 3600) {
    const q = new THREE.PlaneGeometry(1, 1), g = this.geom;
    g.setAttribute('position', q.attributes.position);
    g.setIndex(q.index);
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 16).fill(-1e4), 16, 1);
    this.all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['dA', 0], ['dB', 4], ['dC', 8], ['dD', 12]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, at));
    g.instanceCount = 0;
    // A: from, born. B: bend, life. C: to, size. D: kind, own number, wander, strength.
    const A: N = attribute('dA', 'vec4'), B: N = attribute('dB', 'vec4'), C: N = attribute('dC', 'vec4'), D: N = attribute('dD', 'vec4'), t = this.t;
    const age: N = t.sub(A.w).div(B.w), e: N = age.clamp(0, 1), fly: N = smoothstep(1.5, 1.6, D.x), wisp: N = smoothstep(0.5, 0.6, D.x).mul(fly.oneMinus());
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const path: N = mix(mix(A.xyz, B.xyz, e), mix(B.xyz, C.xyz, e), e);
    // It curls as it goes, neighbours along nearly the same curl, so that a stream hangs together in threads.
    const w: N = floor(D.y.mul(7)).mul(1.7), u: N = age.mul(6).add(w);
    const curl: N = vec3(sin(u.add(t.mul(1.3))), sin(u.mul(1.27).add(w.mul(2.1)).sub(t.mul(0.9))), sin(u.mul(0.83).add(w.mul(3.3)).add(t.mul(1.1)))).add(vec3(sin(D.y.mul(91)), sin(D.y.mul(57)), sin(D.y.mul(33))).mul(0.35));
    const buzz: N = vec3(sin(t.mul(7.1).add(D.y.mul(40))).add(sin(t.mul(17.3).add(D.y.mul(21))).mul(0.4)), sin(t.mul(5.7).add(D.y.mul(77))).add(sin(t.mul(13.9).add(D.y.mul(9))).mul(0.5)), sin(t.mul(6.3).add(D.y.mul(63))).add(sin(t.mul(19.1).add(D.y.mul(5))).mul(0.4)));
    const at: N = path.add(mix(curl.mul(sin(e.mul(3.1416)).mul(0.75).add(e.mul(0.4))), buzz, fly).mul(D.z));
    const grow: N = mix(float(1), e.mul(2.3).add(0.7), wisp), there: N = age.greaterThan(0).and(age.lessThan(1)).select(1, 0);
    const size: N = C.w.mul(grow).mul(there), P: N = positionGeometry;
    m.positionNode = at.add(this.right.mul(P.x.mul(size))).add(this.up.mul(P.y.mul(size).mul(mix(float(1), float(0.7), fly))));
    const Q: N = varying(P.xy.mul(2)), K: N = varying(vec3(fly, wisp, D.y)), F: N = varying(vec2(e, D.w)), far: N = varying(length(at.sub(cameraPosition)));
    const v = (k: string): N => { const c = lookColour(FEVER_LOOK[k]); return vec3(c.r, c.g, c.b); };
    const r: N = length(Q), life: N = smoothstep(0, 0.12, F.x).mul(smoothstep(1, 0.6, F.x));
    // A spore: a tiny lit ball that turns, so it glints now and then.
    const ball: N = smoothstep(1, 0.55, r), glint: N = sin(t.mul(K.z.mul(5).add(3)).add(K.z.mul(80))).mul(0.5).add(0.5).max(0.001).pow(6), lit: N = Q.y.mul(0.35).add(Q.x.mul(-0.2)).add(0.62).clamp(0, 1);
    const spore: N = mix(v('sporeDark'), v('sporeColour'), lit).mul(this.day.mul(0.95).add(0.05)).add(v('sporeColour').mul(glint.mul(lookNum(FEVER_LOOK, 'glint')))).add(v('nightColour').mul(this.day.oneMinus().mul(lookNum(FEVER_LOOK, 'sporeNight'))));
    // A wisp: torn, thicker below, lighter where the sun comes at it.
    const n: N = mx_noise_float(vec3(Q.mul(1.5).add(K.z.mul(31)), F.x.mul(1.6).add(K.z.mul(9)))), n2: N = mx_noise_float(vec3(Q.mul(3.7).sub(K.z.mul(17)), F.x.mul(2)));
    const soft: N = smoothstep(1, 0.1, r.add(n.mul(0.45))).mul(smoothstep(-0.55, 0.45, n.add(n2.mul(0.5)))), haze: N = mix(v('murkShade'), v('dustColour'), Q.y.mul(0.35).add(n.mul(0.5)).add(0.5).clamp(0, 1)).mul(this.day.mul(0.93).add(0.07));
    const body: N = smoothstep(0.95, 0.6, r);
    const col: N = mix(mix(spore, haze, K.y), v('flyColour'), K.x), a: N = mix(mix(ball, soft.mul(0.42), K.y), body, K.x).mul(life).mul(F.y).mul(smoothstep(170, 90, far)).toVar();
    m.colorNode = col.mul(a);
    m.opacityNode = a;
    m.fog = false;
    m.name = 'fever-dust';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;
    this.mesh.name = 'fever-dust';
  }

  add(g: Grain): void {
    const i = this.next, born = this.now + (g.wait ?? 0);
    this.next = (i + 1) % this.cap;
    this.top = Math.max(this.top, i + 1);
    (this.all.array as Float32Array).set([g.from.x, g.from.y, g.from.z, born, g.bend.x, g.bend.y, g.bend.z, g.life, g.to.x, g.to.y, g.to.z, g.size, g.kind, Math.random(), g.wander, g.strength], i * 16);
    this.until = Math.max(this.until, born + g.life);
    this.all.needsUpdate = true;
    this.sent++;
  }

  update(dt: number, camera: THREE.Object3D, day: number, warm: boolean): void {
    this.now += dt;
    this.t.value = this.now;
    this.day.value = day;
    const e = camera.matrixWorld.elements;
    this.right.value.set(e[0], e[1], e[2]).normalize();
    this.up.value.set(e[4], e[5], e[6]).normalize();
    this.geom.instanceCount = warm ? Math.max(1, this.top) : this.top;
    this.mesh.visible = warm || this.now < this.until;
    if (this.now >= this.until) { this.next = 0; this.top = 0; }
  }
}
