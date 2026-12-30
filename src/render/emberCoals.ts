/**
 * Ember Rain's burning coals: black lumps with heat in their cracks. The great ones fall trailing a flag of fire; they
 * burst into pieces that fly, bounce, roll and lie glowing, cool to black and sink away. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { stepPiece, type Piece } from './debris';
import { emberColour } from './emberGround';
import { EMBER_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, cross, float, mix, mx_noise_float, normalize, positionGeometry, positionLocal, smoothstep, uniform, varying, vec3, vec4 } = tsl as any;
const CAP = 260, FLAGS = 10;
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export interface Coal extends Piece { heat: number; big: boolean; told: boolean }

function lump(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 2), a = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i), y = a.getY(i), z = a.getZ(i), k = 1 + 0.16 * Math.sin(x * 13 + z * 9) + 0.13 * Math.sin(y * 17 - x * 11) - 0.16 * Math.abs(Math.sin(z * 14 + y * 5));
    a.setXYZ(i, x * k, y * k * 0.86, z * k);
  }
  g.computeVertexNormals();
  return g;
}

export class EmberCoals {
  readonly group = new THREE.Group();
  readonly list: Coal[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly heat: THREE.InstancedBufferAttribute;
  private readonly flags: THREE.InstancedBufferGeometry;
  private readonly flagMesh: THREE.Mesh;
  private readonly fA = new THREE.InstancedBufferAttribute(new Float32Array(FLAGS * 4), 4);
  private readonly fB = new THREE.InstancedBufferAttribute(new Float32Array(FLAGS * 4), 4);
  private readonly t: N = uniform(0);
  private n = 0;
  private f = 0;
  private readonly m = new THREE.Matrix4();
  private readonly s = V();
  private readonly p = V();

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    const g = lump(), m = new THREE.MeshStandardNodeMaterial({ roughness: 0.93, metalness: 0 });
    this.heat = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aHeat', this.heat);
    const h: N = varying(attribute('aHeat', 'vec2')), q: N = positionLocal.add(h.y.mul(9)), n1: N = mx_noise_float(q.mul(3.1)), n2: N = mx_noise_float(q.mul(7.7));
    m.colorNode = mix(vec3(0.012, 0.011, 0.011), vec3(0.075, 0.07, 0.066), smoothstep(-0.2, 0.6, n2));
    const crack: N = smoothstep(0.17, 0.0, abs(n1.add(n2.mul(0.3)))), all: N = crack.mul(0.95).add(0.24).add(n2.mul(0.18)).mul(h.x).clamp(0, 1.15);
    m.emissiveNode = emberColour(all).mul(all).mul(lookNum(EMBER_LOOK, 'coalGlow'));
    m.name = 'ember-coals';
    this.mesh = new THREE.InstancedMesh(g, m, CAP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.name = 'ember-coals';
    this.mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0)); this.mesh.count = 1; this.mesh.visible = false;
    // The flags of fire: a card along the way it came, its flames in the shader.
    const quad = new THREE.PlaneGeometry(1, 1, 1, 8);
    this.flags = new THREE.InstancedBufferGeometry();
    this.flags.setAttribute('position', quad.attributes.position); this.flags.setIndex(quad.index);
    this.flags.setAttribute('fA', this.fA.setUsage(THREE.DynamicDrawUsage)); this.flags.setAttribute('fB', this.fB.setUsage(THREE.DynamicDrawUsage));
    this.flags.instanceCount = 0;
    const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const A: N = attribute('fA', 'vec4'), B: N = attribute('fB', 'vec4');
    fm.positionNode = Fn(() => {
      const c: N = A.xyz.add(B.xyz.mul(positionGeometry.y.add(0.42).mul(B.w))), side: N = normalize(cross(B.xyz, cameraPosition.sub(c)).add(vec3(1e-5, 0, 0)));
      return c.add(side.mul(positionGeometry.x.mul(A.w)));
    })();
    const v: N = varying(positionGeometry), seed: N = varying(A.w.add(B.x.mul(7)));
    const made: N = Fn(() => {
      const y: N = v.y.add(0.5).toVar(), x: N = v.x.mul(2).toVar();
      const n: N = mx_noise_float(vec3(x.mul(1.7), y.mul(5).sub(this.t.mul(9)), seed)).toVar(), fine: N = mx_noise_float(vec3(x.mul(4.5), y.mul(12).sub(this.t.mul(17)), seed.add(5))).toVar();
      const wide: N = smoothstep(0, 0.1, y).mul(mix(float(0.62), float(0.12), y.pow(0.7))).add(0.03);
      const body: N = wide.sub(x.add(n.mul(y).mul(0.55)).abs()).add(n.mul(0.22).add(fine.mul(0.16)).mul(y.add(0.35))).toVar();
      const k: N = smoothstep(0, 0.2, body).mul(smoothstep(1, 0.55, y.add(fine.mul(0.2)))).toVar();
      const h: N = smoothstep(0.05, 0.5, body).mul(y.oneMinus()).add(y.oneMinus().mul(0.4)).add(0.12);
      return vec4(emberColour(h).mul(h.mul(0.6).add(0.5)).mul(k).mul(lookNum(EMBER_LOOK, 'flagGlow')), k.mul(0.8));
    })();
    fm.colorNode = made.rgb; fm.opacityNode = made.a; fm.fog = false; fm.name = 'ember-flags';
    this.flagMesh = new THREE.Mesh(this.flags, fm);
    this.flagMesh.frustumCulled = false; this.flagMesh.renderOrder = 9; this.flagMesh.name = 'ember-flags'; this.flagMesh.visible = false;
    this.group.add(this.mesh, this.flagMesh);
    this.group.name = 'ember-coals';
  }

  begin(t: number): void { this.n = 0; this.f = 0; this.t.value = t % 500; }
  /** A great coal in the air: where, how big, how turned; the way it came (away from where it goes) and its flag's length. */
  falling(x: THREE.Vector3, size: number, q: THREE.Quaternion, back: THREE.Vector3, long: number, seed: number): void {
    this.put(x, q, this.s.setScalar(size), 1.1, seed);
    if (this.f >= FLAGS) return;
    this.fA.setXYZW(this.f, x.x, x.y, x.z, size * 2.5);
    this.fB.setXYZW(this.f++, back.x, back.y, back.z, long);
  }
  private put(x: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3, heat: number, seed: number): void {
    if (this.n >= CAP) return;
    this.mesh.setMatrixAt(this.n, this.m.compose(x, q, s));
    this.heat.setXY(this.n++, heat, seed);
  }
  /** One breaks at `at`: big pieces and crumbs, thrown up and out, onward the way it came. */
  burst(at: THREE.Vector3, on: THREE.Vector3, v: number, big: number, small: number, life: number): void {
    const u = at.clone().normalize();
    for (let k = 0; k < big + small; k++) {
      const large = k < big, size = large ? 0.17 + Math.random() * 0.24 : 0.04 + Math.random() * 0.07, d = V(rnd(1), rnd(1), rnd(1)).normalize();
      if (this.list.length >= CAP - 14) this.list.shift();
      this.list.push({
        x: at.clone().addScaledVector(d, 0.25).addScaledVector(u, 0.3), v: d.multiplyScalar(v * (0.3 + 0.7 * Math.random())).addScaledVector(u, v * (0.35 + 0.7 * Math.random())).addScaledVector(on, v * 0.3).multiplyScalar(large ? 0.8 : 1.15),
        q: new THREE.Quaternion().setFromAxisAngle(V(rnd(1), rnd(1), rnd(1)).normalize(), Math.random() * 6), axis: V(rnd(1), rnd(1), rnd(1)).normalize(), spin: 6 + Math.random() * 12,
        size: V(size * (0.8 + Math.random() * 0.5), size * (0.75 + Math.random() * 0.4), size), age: 0, life: life * (0.6 + 0.4 * Math.random()), rest: false, bounce: 0.42, drag: 0.1,
        heat: 1.05, big: large, told: false,
      });
    }
  }
  /** Moves them; `rest` hears once of each big one that has come to lie. */
  update(dt: number, warm: boolean, rest: (x: THREE.Vector3) => void): void {
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].age >= this.list[i].life) this.list.splice(i, 1);
    for (const c of this.list) {
      stepPiece(c, dt, this.ground);
      c.heat = Math.exp(-c.age / (c.big ? 5.5 : 2.2)) * (0.94 + 0.12 * Math.sin(c.age * 7 + c.spin * 9));
      if (c.big && c.rest && !c.told) { c.told = true; rest(c.x); }
      const going = Math.max(0, 1 - (c.life - c.age) / 1.5), up = this.p.copy(c.x).normalize();
      this.put(up.multiplyScalar(c.x.length() - going * c.size.y), c.q, c.size, c.heat, c.spin);
    }
    this.mesh.count = Math.max(1, this.n);
    this.mesh.visible = warm || this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = this.heat.needsUpdate = true;
    this.flags.instanceCount = this.f;
    this.flagMesh.visible = warm || this.f > 0;
    if (this.f) this.fA.needsUpdate = this.fB.needsUpdate = true;
  }
}
void lookColour;
