/**
 * The people in the water (Spirit Step): under everyone who stands on a pool a spirit of themselves stands foot to foot,
 * made of starlight, and moves before they do; in the river only the spirits are seen, running. Each is one of the
 * people's own far figures stood in a few poses of their clips, drawn hanging from the surface: it is seen only where the
 * line of sight goes in through the water, and whatever stands in front of that place hides it. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { PeopleAssets, Sex } from './people';
import { STEP_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dot, float, floor, fract, int, ivec2, length, mix, mx_noise_float, normalize, positionGeometry, sin, smoothstep, textureLoad, uniform, varying, vec3, vec4, vertexIndex } = tsl as any;
const ROW = 1024;
/** Poses: standing, reaching up, then a running stride. */
export const RUN_POSES = 6, POSES = 2 + RUN_POSES;
const CLIPS: Record<Sex, [string, number][]> = {
  man: [['idle', 0], ['hammer', 0.35]], woman: [['idle', 0], ['spirit-step', 0.62]],
};

export interface Shade {
  man: boolean;
  /** Where its feet touch the surface, the way it faces (unit), and the way up. */
  feet: THREE.Vector3;
  fwd: THREE.Vector3;
  up: THREE.Vector3;
  size: number;
  /** How high its owner is over the surface (m; it hangs as far below), how far it reaches (0..1), or where in its stride it is (whole numbers: whole strides; under 0: it stands). */
  y: number;
  reach: number;
  stride: number;
  bright: number;
  seed: number;
  /** The water it is seen through: a pool's middle and reach (m), or a river's side and half its width (`river`). */
  water: THREE.Vector3;
  wide: number;
  river: boolean;
  /** How far the river has wound to the side there (m). */
  sway?: number;
}

/** `g` (person space, at rest) in one frame of a clip: places and normals. */
function posed(a: PeopleAssets, sex: Sex, g: THREE.BufferGeometry, clip: string, at: number, out: Float32Array, o: number): void {
  const S = a.sexes[sex], C = S.file.clips[clip], D = a.boneTex.image.data as Float32Array, stride = a.cols * 8;
  const rest = a.restRow[sex] * stride, row = (a.rowBase[sex] + S.start[clip] + Math.round((C.frames - 1) * at)) * stride;
  const P = g.attributes.position, M = g.attributes.normal, I = g.attributes.pI, W = g.attributes.pW, q = new THREE.Quaternion(), v = new THREE.Vector3(), t = new THREE.Vector3(), p = new THREE.Vector3(), m = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    p.set(0, 0, 0); m.set(0, 0, 0);
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const w = W.getComponent(i, k), c = Math.round(I.getComponent(i, k)) * 8;
      if (w <= 0) continue;
      sum += w;
      q.set(D[row + c], D[row + c + 1], D[row + c + 2], D[row + c + 3]);
      p.addScaledVector(v.set(P.getX(i) - D[rest + c + 4], P.getY(i) - D[rest + c + 5], P.getZ(i) - D[rest + c + 6]).applyQuaternion(q).add(t.set(D[row + c + 4], D[row + c + 5], D[row + c + 6])), w);
      m.addScaledVector(v.set(M.getX(i), M.getY(i), M.getZ(i)).applyQuaternion(q), w);
    }
    p.multiplyScalar(1 / (sum || 1)); m.normalize();
    out.set([p.x, p.y, p.z, 0, m.x, m.y, m.z, 0], o + i * 8);
  }
}

class Kind {
  readonly mesh: THREE.Mesh;
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly geom = new THREE.InstancedBufferGeometry();
  private n = 0;

  constructor(a: PeopleAssets, sex: Sex, private readonly cap: number, t: N) {
    const crowd = a.sexes[sex].crowd as Record<string, THREE.BufferGeometry>, shape = crowd.shield3 ?? crowd.kin ?? Object.values(crowd)[0], count = shape.attributes.position.count;
    const rows = Math.ceil((POSES * count * 2) / ROW), data = new Float32Array(rows * ROW * 4), clips = a.sexes[sex].file.clips;
    for (let k = 0; k < POSES; k++) {
      const [clip, at] = k < 2 ? CLIPS[sex][k] : ['run', (k - 2) / RUN_POSES] as [string, number];
      posed(a, sex, shape, clips[clip] ? clip : 'idle', at, data, k * count * 8);
    }
    const tex = new THREE.DataTexture(data, ROW, rows, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    const g = this.geom;
    g.setAttribute('position', shape.attributes.position);
    g.setIndex(shape.index);
    if (shape.attributes.uv) g.setAttribute('uv', shape.attributes.uv);
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 20), 20, 1);
    this.all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['hA', 0], ['hB', 4], ['hC', 8], ['hD', 12], ['hE', 16]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, at));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, this.material(tex, count, t));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
    this.mesh.name = `step-shades-${sex}`;
  }

  private material(tex: THREE.DataTexture, count: number, t: N): THREE.Material {
    // A: feet, size. B: forward, y. C: up, stride. D: water, wide. E: reach, bright, seed, river.
    const A: N = attribute('hA', 'vec4'), B: N = attribute('hB', 'vec4'), C: N = attribute('hC', 'vec4'), D: N = attribute('hD', 'vec4'), E: N = attribute('hE', 'vec4');
    const vN: N = varying(vec3(0, 1, 0), 'vShadeN'), vW: N = varying(vec3(0), 'vShadeW'), vH: N = varying(float(0), 'vShadeH');
    const read = (pose: N, k: number): N => { const i: N = int(pose).mul(count).add(int(vertexIndex)).mul(2).add(k).toVar(); return textureLoad(tex, ivec2(i.mod(ROW), i.div(ROW))).xyz; };
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    m.positionNode = Fn(() => {
      const f: N = C.w.max(0).fract().mul(RUN_POSES).toVar(), a: N = floor(f), runs: N = C.w.greaterThanEqual(0);
      const p0: N = runs.select(a.add(2), float(0)).toVar(), p1: N = runs.select(a.add(1).mod(RUN_POSES).add(2), float(1)).toVar(), w: N = runs.select(fract(f), E.x).toVar();
      const p: N = mix(read(p0, 0), read(p1, 0), w).toVar(), n: N = mix(read(p0, 1), read(p1, 1), w), side: N = C.xyz.cross(B.xyz).toVar();
      // Hair and cloth of light float upward from it, as they would under water.
      p.addAssign(n.mul(mx_noise_float(p.mul(4).add(vec3(E.z.mul(7), t.mul(1.3), 0))).mul(0.035).mul(smoothstep(0.3, 1.6, p.y).add(0.3))));
      const h: N = p.y.mul(A.w).add(B.w).toVar();
      vH.assign(h);
      vN.assign(side.mul(n.x).sub(C.xyz.mul(n.y)).add(B.xyz.mul(n.z)));
      const x: N = A.xyz.add(side.mul(p.x.mul(A.w))).add(B.xyz.mul(p.z.mul(A.w))).sub(C.xyz.mul(h)).toVar();
      vW.assign(x);
      return x;
    })();
    const Av: N = varying(A), Cv: N = varying(C), Dv: N = varying(D), Ev: N = varying(E);
    // Where the line of sight goes in through the surface.
    const ray: N = vW.sub(cameraPosition).toVar(), down: N = dot(ray, Cv.xyz), into: N = cameraPosition.add(ray.mul(dot(Av.xyz.sub(cameraPosition), Cv.xyz).div(down.min(-0.001)))).toVar();
    const seen: N = Ev.w.greaterThan(0.5).select(smoothstep(Dv.w, Dv.w.sub(0.25), abs(dot(into, Dv.xyz).sub(Ev.w.sub(100)))), smoothstep(Dv.w, Dv.w.sub(0.15), length(into.sub(Dv.xyz)))).mul(smoothstep(0.0, 0.05, vH)).toVar();
    m.maskNode = seen.greaterThan(0.01);
    const near: N = into.sub(normalize(ray).mul(0.35)), clip: N = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(near, 1)));
    m.depthNode = clip.z.div(clip.w).clamp(0, 1);
    const rim: N = abs(dot(normalize(vN), normalize(ray))).clamp(0, 1).oneMinus(), q: N = positionGeometry, P: N = varying(q);
    const flow: N = mx_noise_float(vec3(P.x.mul(5), P.y.mul(4).add(t.mul(0.9)), P.z.mul(5).add(Ev.z.mul(9)))), cell: N = floor(P.mul(34)), h: N = fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))).mul(43758.5)), tw: N = sin(t.mul(h.mul(3).add(1)).add(h.mul(50))).mul(0.5).add(0.5);
    const c = (k: string): N => { const x = lookColour(STEP_LOOK[k]); return vec3(x.r, x.g, x.b); };
    const spark: N = smoothstep(0.965, 1, h).mul(tw), deep: N = smoothstep(2.9, 0.2, vH);
    m.colorNode = mix(c('foldColour'), c('starColour'), rim).mul(rim.pow(1.7).mul(lookNum(STEP_LOOK, 'shadeRim')).add(flow.mul(0.5).add(0.5).mul(lookNum(STEP_LOOK, 'shadeBody')))).add(c('starColour').mul(spark.mul(1.4))).mul(deep.mul(0.65).add(0.35)).mul(seen).mul(Ev.y);
    m.fog = false;
    m.name = 'step-shades';
    return m;
  }

  begin(): void { this.n = 0; }
  put(s: Shade): void {
    if (this.n >= this.cap || s.bright <= 0.01) return;
    (this.all.array as Float32Array).set([s.feet.x, s.feet.y, s.feet.z, s.size, s.fwd.x, s.fwd.y, s.fwd.z, s.y, s.up.x, s.up.y, s.up.z, s.stride, s.water.x, s.water.y, s.water.z, s.wide, s.reach, s.bright, s.seed, s.river ? 100 + (s.sway ?? 0) : 0], this.n++ * 20);
  }
  end(warm: boolean): void {
    this.geom.instanceCount = warm ? Math.max(1, this.n) : this.n;
    this.mesh.visible = warm || this.n > 0;
    if (this.n) this.all.needsUpdate = true;
  }
}

export class StepShades {
  readonly group = new THREE.Group();
  private readonly t: N = uniform(0);
  private readonly kinds: Kind[] = [];

  /** people null: none loaded (the tests, a far look): nothing is drawn. */
  constructor(people: PeopleAssets | null, cap = 72) {
    this.group.name = 'step-shades';
    if (people) for (const s of ['man', 'woman'] as const) { const k = new Kind(people, s, cap, this.t); this.kinds.push(k); this.group.add(k.mesh); }
  }
  begin(t: number): void { this.t.value = t; for (const k of this.kinds) k.begin(); }
  put(s: Shade): void { this.kinds[s.man ? 0 : 1]?.put(s); }
  end(warm: boolean): void { for (const k of this.kinds) k.end(warm); }
}
