/**
 * The mist wolves (Mist Veil): a pack made of mist, solid at the head and shoulders and streaming away to nothing behind.
 * Each is one shape of wolfShape.ts whose poses lie ready in a texture; it is drawn twice, first how far off it is, then
 * its light, so its far side never shows through. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { GALLOP, POSES, wolfPoses } from './wolfShape';
import { VEIL_LOOK, lookColour, lookNum } from './spellLooks';
import { gradeSun, mistTint } from './mistLight';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, dot, float, floor, int, ivec2, mix, mx_noise_float, normalize, positionGeometry, positionWorld, sin, smoothstep, textureLoad, uniform, varying, vec3, vertexIndex } = tsl as any;

/** Points to a row of the texture. */
const ROW = 2048;

export interface WolfPose {
  feet: THREE.Vector3;
  fwd: THREE.Vector3;
  up: THREE.Vector3;
  size: number;
  /** Where in its gallop (whole numbers: whole strides), and how far it is in its leap instead (0..1). */
  stride: number;
  leap: number;
  /** How much of it there is (0 nothing .. 1), how thick it is, how light it is there, and its own number. */
  there: number;
  bright: number;
  light: number;
  seed: number;
}

export class MistWolves {
  readonly group = new THREE.Group();
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly geom = new THREE.InstancedBufferGeometry();
  private readonly uT: N = uniform(0);
  private n = 0;

  constructor(shape: THREE.BufferGeometry, private readonly cap = 24) {
    const count = shape.attributes.position.count, rows = Math.ceil((POSES * count * 2) / ROW), data = new Float32Array(rows * ROW * 4);
    data.set(wolfPoses(shape));
    const tex = new THREE.DataTexture(data, ROW, rows, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    const g = this.geom;
    g.setAttribute('position', shape.attributes.position);
    g.setAttribute('normal', shape.attributes.normal);
    g.setAttribute('color', shape.attributes.color);
    g.setIndex(shape.index);
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 16), 16, 1);
    this.all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['wA', 0], ['wB', 4], ['wC', 8], ['wD', 12]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, at));
    g.instanceCount = 0;
    this.materials(tex, count).forEach((m, i) => {
      const x = new THREE.Mesh(g, m);
      x.frustumCulled = false;
      // (After the outlines of people behind cover, seeThrough.ts: a wolf is none.)
      x.renderOrder = 8 + i;
      x.name = `mist-wolves-${i}`;
      this.group.add(x);
    });
    this.group.name = 'mist-wolves';
    this.group.visible = false;
  }

  private materials(tex: THREE.DataTexture, count: number): THREE.Material[] {
    // A: feet, size. B: forward, stride. C: up, leap. D: there, bright, light, seed.
    const A: N = attribute('wA', 'vec4'), B: N = attribute('wB', 'vec4'), C: N = attribute('wC', 'vec4'), D: N = attribute('wD', 'vec4');
    const vN: N = varying(vec3(0, 1, 0), 'vWolfN'), P: N = varying(positionGeometry), D1: N = varying(D), K: N = varying(attribute('color', 'vec3')), t = this.uT;
    const read = (pose: N, k: number): N => { const i: N = int(pose).mul(count).add(int(vertexIndex)).mul(2).add(k).toVar(); return textureLoad(tex, ivec2(i.mod(ROW), i.div(ROW))).xyz; };
    const place = Fn(() => {
      const f: N = B.w.fract().mul(GALLOP).toVar(), a: N = floor(f).toVar(), b: N = a.add(1).mod(GALLOP).toVar(), w: N = f.sub(a), l: N = C.w;
      const p: N = mix(mix(read(a, 0), read(b, 0), w), read(float(GALLOP), 0), l).toVar(), n: N = mix(mix(read(a, 1), read(b, 1), w), read(float(GALLOP), 1), l).toVar();
      // The ruff ripples; behind the shoulders it is drawn out backwards in streaks.
      const q: N = positionGeometry, back: N = smoothstep(0.25, -0.75, q.z), low: N = attribute('color', 'vec3').z;
      const fray: N = mx_noise_float(vec3(q.x.mul(9), q.y.mul(9), q.z.mul(3).add(t.mul(3.2)).add(D.w.mul(17)))).toVar();
      p.addAssign(n.mul(attribute('color', 'vec3').y.mul(0.028).add(0.004)).mul(fray.add(0.5)));
      p.z.subAssign(back.mul(back).add(low.mul(0.35)).mul(fray.mul(0.5).add(0.5)).mul(0.24).mul(D.x.oneMinus().mul(2.5).add(1)));
      const side: N = C.xyz.cross(B.xyz);
      vN.assign(side.mul(n.x).add(C.xyz.mul(n.y)).add(B.xyz.mul(n.z)));
      return A.xyz.add(side.mul(p.x).add(C.xyz.mul(p.y)).add(B.xyz.mul(p.z)).mul(A.w));
    });
    // Mist flows back through it; it frays from the tail and the feet forward, and comes and goes that way too.
    const flow: N = mx_noise_float(vec3(P.x.mul(5), P.y.mul(5).sub(t.mul(0.5)), P.z.mul(2.6).add(t.mul(2.6)).add(D1.w.mul(31)))).toVar();
    const eye: N = K.x, solid: N = smoothstep(-0.85, 0.2, P.z).mul(K.z.mul(-0.55).add(1));
    const there: N = smoothstep(0, 0.42, solid.mul(0.9).add(flow.mul(0.4)).add(D1.x.mul(1.55)).sub(1.42)).mul(D1.x.min(1)).max(eye.mul(smoothstep(0.5, 0.9, D1.x)));
    const first = new THREE.MeshBasicNodeMaterial({ transparent: true, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    first.positionNode = place();
    first.maskNode = there.greaterThan(0.1);
    first.name = 'mist-wolves-first';
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    m.positionNode = place();
    const n: N = normalize(vN), look: N = normalize(cameraPosition.sub(positionWorld)), rim: N = abs(dot(n, look)).clamp(0, 1).oneMinus();
    const v = (k: string): N => { const c = lookColour(VEIL_LOOK[k]); return vec3(c.r, c.g, c.b); };
    // Fur: fine hairs lying back along it, thickest over the ruff.
    const hair: N = mx_noise_float(vec3(P.x.mul(75), P.y.mul(75), P.z.mul(11).add(P.y.mul(14)))).mul(K.y.mul(0.5).add(0.5)).toVar();
    const sun: N = dot(n, gradeSun).mul(0.5).add(0.5), streak: N = sin(P.y.mul(34).add(P.x.mul(21)).add(flow.mul(7))).mul(0.5).add(0.5);
    const lit: N = sun.pow(1.5).mul(0.55).add(rim.pow(1.8).mul(0.7)).add(flow.mul(0.3)).add(streak.mul(K.y).mul(0.12)).add(hair.mul(0.34)).sub(0.1).clamp(0, 1);
    m.colorNode = mix(mix(v('shadeColour').mul(0.75), v('mistColour'), lit).mul(mistTint(D1.z)).mul(rim.pow(2.5).mul(0.9).add(1)), v('eyeColour').mul(lookNum(VEIL_LOOK, 'eye')).mul(D1.z.mul(0.7).add(0.3)), eye);
    m.opacityNode = there.mul(rim.mul(0.1).add(0.88).add(flow.mul(0.32)).add(hair.mul(rim).mul(0.9)).clamp(0, 1)).max(eye.mul(there)).mul(D1.y);
    m.fog = true;
    m.name = 'mist-wolves';
    return [first, m];
  }

  begin(t: number): void {
    this.uT.value = t;
    this.n = 0;
  }

  put(w: WolfPose): void {
    if (this.n >= this.cap || w.there <= 0.01 || w.bright <= 0.01) return;
    const f = w.fwd, u = w.up, x = w.feet;
    (this.all.array as Float32Array).set([x.x, x.y, x.z, w.size, f.x, f.y, f.z, w.stride, u.x, u.y, u.z, w.leap, w.there, w.bright, w.light, w.seed], this.n++ * 16);
  }

  get count(): number { return this.n; }

  end(): void {
    this.geom.instanceCount = this.n;
    this.group.visible = this.n > 0;
    if (this.n) this.all.needsUpdate = true;
  }
}
