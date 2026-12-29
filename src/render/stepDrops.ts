/**
 * What the starry water does when someone goes through it (Spirit Step): a crown of it stands up round them, its drops
 * hang in the air a moment too long, starlight runs off those who come out, and the last drop of a pool falls upward.
 * Drops: one mesh, worked out by the graphics card from what they were sent off with. Crowns: one mesh too.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { STEP_LOOK, lookColour, lookNum } from './spellLooks';
import { across } from './callGround';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, cos, dot, exp, float, fract, length, max, mix, mx_noise_float, normalize, positionGeometry, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(STEP_LOOK[k]); return vec3(c.r, c.g, c.b); };

/** HANG: thrown up, waits at the top of its way, then falls. RUN: falls off someone. LAST: falls upward. */
export const HANG = 0, RUN = 1, LAST = 2;

export class StepDrops {
  readonly mesh: THREE.Mesh;
  readonly crowns: THREE.Mesh;
  sent = 0;
  private readonly t: N = uniform(0);
  private readonly day: N = uniform(1);
  private readonly right: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly upS: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly geom = new THREE.InstancedBufferGeometry();
  private readonly crownAll: THREE.InstancedInterleavedBuffer;
  private readonly crownGeom = new THREE.InstancedBufferGeometry();
  private now = 0;
  private next = 0; private top = 0; private until = -1;
  private cNext = 0; private cTop = 0; private cUntil = -1;

  constructor(private readonly cap = 2600, private readonly crownCap = 96) {
    const q = new THREE.PlaneGeometry(1, 1), g = this.geom;
    g.setAttribute('position', q.attributes.position);
    g.setIndex(q.index);
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 16).fill(-1e4), 16, 1);
    this.all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['oA', 0], ['oB', 4], ['oC', 8], ['oD', 12]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, at));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, this.dropMaterial());
    const c = this.crownGeom, A = 156, V = 9, pos: number[] = [], index: number[] = [];
    for (let v = 0; v <= V; v++) for (let a = 0; a <= A; a++) { pos.push(a / A, v / V, 0); if (v && a) { const i = v * (A + 1) + a; index.push(i - A - 2, i - A - 1, i, i - A - 2, i, i - 1); } }
    c.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    c.setIndex(index);
    this.crownAll = new THREE.InstancedInterleavedBuffer(new Float32Array(crownCap * 12).fill(-1e4), 12, 1);
    this.crownAll.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['uA', 0], ['uB', 4], ['uC', 8]] as const) c.setAttribute(k, new THREE.InterleavedBufferAttribute(this.crownAll, 4, at));
    c.instanceCount = 0;
    this.crowns = new THREE.Mesh(c, this.crownMaterial());
    for (const [m, o, name] of [[this.mesh, 13, 'step-drops'], [this.crowns, 12, 'step-crowns']] as const) { m.frustumCulled = false; m.visible = false; m.renderOrder = o; m.name = name; }
  }

  private dropMaterial(): THREE.Material {
    // A: from, born. B: which way it is thrown (m, sideways), life. C: up, how high (m). D: kind, own number, size, strength.
    const A: N = attribute('oA', 'vec4'), B: N = attribute('oB', 'vec4'), C: N = attribute('oC', 'vec4'), D: N = attribute('oD', 'vec4');
    const u: N = this.t.sub(A.w).div(B.w).toVar(), e: N = u.clamp(0, 1), there: N = u.greaterThan(0).and(u.lessThan(1)).select(1, 0);
    // (Time nearly stands still for it at the top.)
    const slow: N = e.add(sin(e.mul(6.2832)).mul(0.135)), runs: N = D.x.equal(RUN), last: N = D.x.equal(LAST);
    const high: N = last.select(e.mul(e).mul(e), runs.select(e.mul(e).negate(), slow.mul(slow.oneMinus()).mul(4))).mul(C.w), side: N = last.select(float(0), slow);
    const at: N = A.xyz.add(B.xyz.mul(side)).add(C.xyz.mul(high));
    const size: N = D.z.mul(there).mul(last.select(float(1), smoothstep(1, 0.8, e))), P: N = positionGeometry, long: N = last.select(e.mul(3).add(1), runs.select(e.mul(1.4).add(1), float(1)));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.positionNode = at.add(this.right.mul(P.x.mul(size))).add(this.upS.mul(P.y.mul(size).mul(long)));
    const Q: N = varying(P.xy.mul(2)), K: N = varying(vec4(D.y, D.w, e, D.x)), r: N = length(Q), z: N = r.mul(r).oneMinus().max(0.001).sqrt();
    // A dark drop with a bright edge, a star caught in it, and the light of the sky on its shoulder.
    const ball: N = smoothstep(1, 0.82, r), rim: N = z.oneMinus().pow(1.6), star: N = exp(length(Q.sub(vec2(sin(K.x.mul(50)), cos(K.x.mul(37))).mul(0.35))).mul(-7)), shine: N = exp(length(Q.sub(vec2(-0.32, 0.42))).mul(-9));
    const glow: N = this.day.mul(0.45).add(0.55), bright: N = K.w.greaterThan(1.5).select(float(4), float(1));
    const col: N = c3('deepColour2').add(mix(c3('edgeColour'), c3('starColour'), fract(K.x.mul(7))).mul(rim.mul(1.1).add(star.mul(1.8)))).mul(glow).mul(bright).add(c3('skyColour').mul(shine.mul(this.day).mul(1.2)));
    const halo: N = K.w.greaterThan(1.5).select(smoothstep(1, 0, r).pow(2), float(0)), a: N = max(ball, halo.mul(0.4)).mul(K.y);
    m.colorNode = col.mul(ball.max(halo.mul(0.7))).mul(K.y);
    m.opacityNode = a.mul(0.94);
    m.fog = false;
    m.name = 'step-drops';
    return m;
  }

  private crownMaterial(): THREE.Material {
    // A: feet, born. B: up, life. C: one side, size. (its own number is in the side's place in the list)
    const A: N = attribute('uA', 'vec4'), B: N = attribute('uB', 'vec4'), C: N = attribute('uC', 'vec4'), G: N = positionGeometry, vN: N = varying(vec3(0, 1, 0), 'vCrownN'), vP: N = varying(vec3(0), 'vCrownP'), vW: N = varying(vec3(0), 'vCrownW');
    const age: N = this.t.sub(A.w), u: N = age.div(B.w), e: N = u.clamp(0, 1), own: N = fract(A.w.mul(7.31).add(A.x));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const fingers = (a: N): N => { const c: N = vec2(cos(a), sin(a)); return mx_noise_float(vec3(c.mul(1.3), own.mul(40))).mul(0.3).add(cos(a.mul(13).add(mx_noise_float(vec3(c.mul(1.7), own.mul(40).add(9))).mul(5))).mul(0.5).add(0.5).pow(2.5).mul(mx_noise_float(vec3(c.mul(2.3), own.mul(40).add(5))).mul(0.4).add(0.34))).add(0.5).clamp(0.12, 1.5); };
    m.positionNode = Fn(() => {
      const a: N = G.x.mul(6.2832), v: N = G.y, c: N = vec2(cos(a), sin(a)), other: N = B.xyz.cross(C.xyz);
      // Up fast, stands, sinks back; it leans out as it rises and its lip curls over.
      const high: N = smoothstep(0, 0.2, u).mul(smoothstep(1, 0.42, u)), f: N = fingers(a);
      const h: N = v.mul(f).mul(high).mul(1.1), r: N = e.oneMinus().mul(e.oneMinus()).oneMinus().mul(0.5).add(0.34).add(v.pow(3).mul(0.4).add(v.mul(0.1)).mul(high.mul(0.6).add(0.4)));
      const out: N = C.xyz.mul(c.x).add(other.mul(c.y)), here: N = u.greaterThan(0).and(u.lessThan(1)).select(1, 0);
      vN.assign(out.add(B.xyz.mul(v.mul(-0.7))));
      vP.assign(vec3(G.x, v, f));
      const x: N = A.xyz.add(out.mul(r.mul(C.w).mul(here))).add(B.xyz.mul(h.mul(C.w).mul(here).sub(0.04))).toVar();
      vW.assign(x);
      return x;
    })();
    const eV: N = varying(e), ownV: N = varying(own), look: N = normalize(cameraPosition.sub(vW)), rim: N = abs(dot(normalize(vN), look)).clamp(0, 1).oneMinus();
    const a: N = vP.x.mul(6.2832), c: N = vec2(cos(a), sin(a)), n: N = mx_noise_float(vec3(c.mul(6), vP.y.mul(3).sub(eV.mul(2)).add(ownV.mul(9)))), lip: N = smoothstep(0.9, 0.985, vP.y), run: N = smoothstep(0.25, 0.75, mx_noise_float(vec3(c.mul(9), vP.y.mul(1.2).sub(eV.mul(2.5)).add(ownV.mul(9)))));
    // It tears from the lip down as it sinks.
    const whole: N = smoothstep(-0.1, 0.12, n.add(0.95).sub(vP.y.mul(0.55)).sub(eV.mul(1.25))), foot: N = smoothstep(0, 0.12, vP.y);
    const col: N = mix(c3('deepColour2').mul(1.4), c3('cloudColour'), n.mul(0.5).add(0.25).clamp(0, 1)).add(c3('edgeColour').mul(rim.pow(4).mul(0.14).add(lip.mul(0.36)).add(run.mul(0.12)))).mul(this.day.mul(0.5).add(0.5)).add(c3('skyColour').mul(rim.pow(5).mul(this.day).mul(0.07)));
    const alpha: N = whole.mul(rim.mul(0.4).add(0.24).add(lip.mul(0.4)).add(run.mul(0.14))).mul(foot.mul(0.4).add(0.6)).mul(smoothstep(1, 0.75, eV)).min(1);
    m.colorNode = col.mul(alpha).mul(lookNum(STEP_LOOK, 'crown'));
    m.opacityNode = alpha;
    m.fog = false;
    m.name = 'step-crowns';
    return m;
  }

  drop(kind: number, from: THREE.Vector3, out: THREE.Vector3, up: THREE.Vector3, high: number, life: number, size: number, strength = 1, wait = 0): void {
    const i = this.next, born = this.now + wait;
    this.next = (i + 1) % this.cap;
    this.top = Math.max(this.top, i + 1);
    (this.all.array as Float32Array).set([from.x, from.y, from.z, born, out.x, out.y, out.z, life, up.x, up.y, up.z, high, kind, Math.random(), size, strength], i * 16);
    this.until = Math.max(this.until, born + life);
    this.all.needsUpdate = true;
    this.sent++;
  }

  /** Someone goes through the surface at `at`: a crown, and drops thrown from it. */
  splash(at: THREE.Vector3, size: number, drops: number): void {
    const up = at.clone().normalize(), [e1, e2] = across(up), i = this.cNext;
    this.cNext = (i + 1) % this.crownCap;
    this.cTop = Math.max(this.cTop, i + 1);
    (this.crownAll.array as Float32Array).set([at.x, at.y, at.z, this.now, up.x, up.y, up.z, 0.95, e1.x, e1.y, e1.z, size], i * 12);
    this.crownAll.needsUpdate = true;
    this.cUntil = this.now + 1;
    for (let k = 0; k < drops; k++) {
      const a = Math.random() * 6.283, d = Math.cos(a), s = Math.sin(a), way = e1.clone().multiplyScalar(d).addScaledVector(e2, s), r = (0.35 + 0.25 * Math.random()) * size;
      this.drop(HANG, at.clone().addScaledVector(way, r).addScaledVector(up, 0.05), way.clone().multiplyScalar((0.5 + Math.random() * 1.1) * size), up, (0.5 + 1.5 * Math.random() ** 1.6) * size, 0.95 + Math.random() * 0.6, 0.035 + 0.075 * Math.random() ** 2.2, 1, Math.random() * 0.08);
    }
  }

  update(dt: number, camera: THREE.Object3D, day: number, warm: boolean): void {
    this.now += dt;
    this.t.value = this.now;
    this.day.value = day;
    const e = camera.matrixWorld.elements;
    this.right.value.set(e[0], e[1], e[2]).normalize();
    this.upS.value.set(e[4], e[5], e[6]).normalize();
    this.geom.instanceCount = warm ? Math.max(1, this.top) : this.top;
    this.crownGeom.instanceCount = warm ? Math.max(1, this.cTop) : this.cTop;
    this.mesh.visible = warm || this.now < this.until;
    this.crowns.visible = warm || this.now < this.cUntil;
    if (this.now >= this.until) this.next = this.top = 0;
    if (this.now >= this.cUntil) this.cNext = this.cTop = 0;
  }
}
