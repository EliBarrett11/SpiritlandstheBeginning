/**
 * A child is born (Elliott: "a nice visual effect for when new Kin are born from huts"): the hearth inside flares up and its
 * light spills out of the door, a breath of embers streams out with it, winds round the newborn and climbs away over the
 * roof, a few of them in the tribe's colour. About four seconds. Each ember's whole flight is worked out on the card.
 * Graphics only. One draw; it is in the scene from the start (never made on the first birth).
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { FireSource } from './fireLight';
import { TRIBE_COLOURS } from './standins';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, cameraPosition, cos, float, length, max, mix, positionGeometry, sin, smoothstep, uniform, varying, vec3 } = tsl as any;

export const BIRTH_LOOK = {
  /** Embers of one birth, one in how many bears the tribe's colour, and how many births at once. */
  embers: 64,
  tribeEvery: 4,
  births: 12,
  /** The light in the doorway: how long (s), how far it reaches (m), how strong. */
  light: 3.6,
  range: 11,
  strength: 13,
  /** Not shown from farther off than this (m). */
  far: 260,
};

export interface Birth { id: number; hut: number; tick: number }
/** The births not shown yet: none twice, and none long past (a saved match played forward, a page that was hidden). */
export function newBirths(births: readonly Birth[], seen: number, tick: number): Birth[] {
  return births.filter((b) => b.tick > seen && tick - b.tick <= 20);
}

/** How bright the doorway is, 0..1, t seconds after the birth: it swells, holds a moment and sinks back. */
export function hearthFlare(t: number): number {
  if (t <= 0 || t >= BIRTH_LOOK.light) return 0;
  const up = Math.min(1, t / 0.45), down = 1 - Math.max(0, t - 0.9) / (BIRTH_LOOK.light - 0.9);
  return up * up * (3 - 2 * up) * Math.min(1, down) ** 2;
}

/** Quads of one birth: its embers and two soft glows. */
const EACH = BIRTH_LOOK.embers + 2;
const CAP = EACH * BIRTH_LOOK.births + 1;
const GOLD = new THREE.Color(1, 0.5, 0.13);
interface Lit { at: THREE.Vector3; t: number; seed: number }

export class BirthFx {
  readonly mesh: THREE.Mesh;
  /** For the tests and tools: births shown so far. */
  shown = 0;
  private readonly t: N = uniform(0);
  private readonly right: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly up: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly all = new THREE.InstancedInterleavedBuffer(new Float32Array(CAP * 16), 16, 1);
  private readonly geom = new THREE.InstancedBufferGeometry();
  private readonly lit: Lit[] = [];
  private now = 0;
  private slot = 0;
  private until = -1;

  constructor() {
    const q = new THREE.PlaneGeometry(1, 1), g = this.geom;
    g.setAttribute('position', q.attributes.position);
    g.setIndex(q.index);
    this.all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['bA', 0], ['bB', 4], ['bC', 8], ['bD', 12]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, at));
    // (Never no quads, or the shader would be built at the first birth: the first one is always there and never lit.)
    g.instanceCount = 1;
    // A: where the newborn stands, its start. B: from the doorway to there, life. C: colour, size. D: own number, kind (0 ember, 1 glow), height, turns.
    const A: N = attribute('bA', 'vec4'), B: N = attribute('bB', 'vec4'), C: N = attribute('bC', 'vec4'), D: N = attribute('bD', 'vec4'), t = this.t;
    const age: N = t.sub(A.w).div(max(B.w, 0.001)), e: N = age.clamp(0, 1), glow: N = D.y;
    const there: N = B.w.greaterThan(0).and(age.greaterThan(0)).and(age.lessThan(1)).select(1, 0);
    const N0: N = A.xyz.normalize(), way: N = B.xyz, out: N = way.div(max(length(way), 0.01)), side: N = N0.cross(out);
    // Out of the doorway low down, then round the one who stands before it, wider and wider, and up; the wind of the fire sways it.
    const own: N = D.x, leave: N = smoothstep(0, 0.34, e), rise: N = e.pow(1.35).mul(D.z), turn: N = own.mul(6.2832).add(e.mul(D.w).mul(6.2832));
    const wide: N = leave.mul(own.mul(7.3).fract().mul(0.45).add(0.4)).add(e.mul(e).mul(0.7));
    const sway: N = sin(e.mul(9).add(own.mul(40))).mul(0.12).mul(e);
    const ember: N = A.xyz.sub(way.mul(leave.oneMinus())).add(out.mul(cos(turn).mul(wide))).add(side.mul(sin(turn).mul(wide).add(sway).add(own.mul(3.7).fract().sub(0.5).mul(0.7).mul(leave.oneMinus())))).add(N0.mul(rise.add(own.mul(5.1).fract().mul(1.1).add(0.25))));
    const at: N = mix(ember, A.xyz.sub(way.mul(0.85)).add(N0.mul(1)), glow), dist: N = length(at.sub(cameraPosition));
    // (From high up an ember never gets smaller than about three pixels; the glow stands a little toward the eye, clear of the wall.)
    const size: N = mix(max(C.w, dist.mul(0.003)), C.w.mul(smoothstep(0, 0.25, e).mul(0.4).add(0.6)), glow).mul(there), P: N = positionGeometry;
    const eye: N = cameraPosition.sub(at).normalize().mul(glow.mul(1.4));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.name = 'birth-embers';
    m.fog = false;
    m.positionNode = at.add(eye).add(this.right.mul(P.x.mul(size))).add(this.up.mul(P.y.mul(size)));
    const Q: N = varying(P.xy.mul(2)), K: N = varying(C.xyz), F: N = varying(vec3(e, own, glow)), far: N = varying(dist);
    const r: N = length(Q), core: N = smoothstep(0.42, 0.12, r), halo: N = smoothstep(1, 0, r).pow(2.2);
    const life: N = smoothstep(0, 0.08, F.x).mul(smoothstep(1, 0.55, F.x)), flick: N = sin(t.mul(F.y.mul(9).add(7)).add(F.y.mul(60))).mul(0.25).add(0.75);
    // An ember cools as it climbs, from near white to its own colour; a glow swells and sinks with the hearth.
    const hot: N = mix(vec3(1, 0.86, 0.58), K, smoothstep(0, 0.35, F.x));
    const spark: N = hot.mul(core.mul(3.2).add(halo.mul(0.7))).mul(life).mul(flick);
    const soft: N = K.mul(halo).mul(smoothstep(0, 0.14, F.x)).mul(smoothstep(1, 0.25, F.x).pow(1.6)).mul(0.55);
    const seen: N = smoothstep(BIRTH_LOOK.far, BIRTH_LOOK.far * 0.7, far);
    m.colorNode = mix(spark, soft, F.z).mul(seen);
    // (An ember also covers a little of what is behind it, so that it is seen by day against bright grass.)
    m.opacityNode = core.mul(life).mul(0.75).mul(float(1).sub(F.z)).mul(seen);
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.name = 'birth-embers';
  }

  /** A child steps out: from the doorway (`door`) to where it stands (`at`), both on the ground; `top` the roof's height (m). */
  born(door: THREE.Vector3, at: THREE.Vector3, tribe: number, top: number): void {
    const L = BIRTH_LOOK, all = this.all.array as Float32Array, now = this.now, k0 = 1 + this.slot * EACH, out = at.clone().sub(door);
    const own = new THREE.Color(TRIBE_COLOURS[tribe & 3]), most = Math.max(own.r, own.g, own.b);
    own.multiplyScalar(1 / most);
    this.slot = (this.slot + 1) % L.births;
    for (let i = 0; i < L.embers; i++) {
      const c = i % L.tribeEvery === 0 ? own : GOLD, late = 0.1 + 1.1 * (i / L.embers) + Math.random() * 0.15, life = 2 + Math.random() * 0.9;
      all.set([at.x, at.y, at.z, now + late, out.x, out.y, out.z, life, c.r, c.g, c.b, 0.09 + Math.random() * 0.08, Math.random(), 0, top * (0.7 + Math.random() * 0.75), 0.7 + Math.random() * 0.7], (k0 + i) * 16);
    }
    for (const [i, size, s] of [[0, 5, 0.28], [1, 2, 0.5]]) all.set([at.x, at.y, at.z, now, out.x, out.y, out.z, L.light, GOLD.r * s, GOLD.g * s, GOLD.b * s, size, Math.random(), 1, 0, 0], (k0 + L.embers + i) * 16);
    this.all.needsUpdate = true;
    this.until = now + 4.3;
    this.lit.push({ at: door.clone().addScaledVector(out, 0.3).addScaledVector(door.clone().normalize(), 1.2), t: 0, seed: Math.random() * 50 });
    this.shown++;
  }

  /** Each frame; adds the doorways' light to the fires' list. */
  update(dt: number, camera: THREE.Object3D, lights: FireSource[]): void {
    this.now += dt;
    this.t.value = this.now;
    const e = camera.matrixWorld.elements, L = BIRTH_LOOK;
    this.right.value.set(e[0], e[1], e[2]).normalize();
    this.up.value.set(e[4], e[5], e[6]).normalize();
    this.geom.instanceCount = this.now < this.until ? CAP : 1;
    for (let k = this.lit.length - 1; k >= 0; k--) {
      const b = this.lit[k];
      b.t += dt;
      if (b.t >= L.light) { this.lit.splice(k, 1); continue; }
      const s = hearthFlare(b.t) * L.strength;
      if (s > 0) lights.push({ x: b.at.x, y: b.at.y, z: b.at.z, r: s, g: s * 0.46, b: s * 0.14, range: L.range, flicker: 0.22, seed: b.seed });
    }
  }
}
