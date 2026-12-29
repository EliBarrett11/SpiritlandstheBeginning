/**
 * The ancestors (Call of Kin): tall, faint figures of light in long robes and feather crowns, hand in hand in a ring, who
 * rise out of the light, sway together, bow to those who join and fade. One instanced mesh. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, cos, dot, mix, mx_noise_float, normalize, normalWorld, positionGeometry, positionLocal, positionWorld, sin, smoothstep, uniform, varying, vec3 } = tsl as any;

/** How far apart two stand, hand to hand (m), and how tall they are to the crown (m). */
export const REACH = 3.1, TALL = 3.1;

function figure(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry): void => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); parts.push(q); };
  // The robe, in soft folds.
  const robe = new THREE.LatheGeometry([[0.62, 0], [0.5, 0.45], [0.38, 1], [0.29, 1.42], [0.3, 1.7], [0.36, 1.92], [0.27, 2.06], [0.1, 2.14], [0.09, 2.24]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  const p = robe.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = Math.atan2(z, x), f = 1 + 0.13 * Math.sin(w * 7) * Math.max(0, 1 - y / 1.6);
    p.setXYZ(i, x * f, y, z * f * 0.72);
  }
  robe.computeVertexNormals();
  add(robe);
  const head = new THREE.SphereGeometry(0.17, 16, 12);
  head.scale(0.88, 1.15, 0.95).translate(0, 2.38, 0.02);
  add(head);
  // The crown: long feathers fanned from ear to ear, and shorter ones before them.
  for (const [n, len, back, wide] of [[11, 0.58, -0.09, 0.055], [9, 0.34, -0.02, 0.045]] as const)
    for (let i = 0; i < n; i++) {
      const w = ((i / (n - 1)) * 2 - 1) * 1.65, g = new THREE.SphereGeometry(1, 6, 8);
      g.scale(wide, len / 2, 0.012).translate(0, 0.17 + len / 2, 0).rotateX(-0.22).rotateZ(-w).translate(0, 2.42, back);
      add(g);
    }
  // Arms out and a little down to the next one's hands, sleeves hanging from them.
  for (const s of [-1, 1]) {
    const arm = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.24, 1.92, 0), new THREE.Vector3(s * 0.7, 1.72, 0.05), new THREE.Vector3(s * 1.15, 1.62, 0.07), new THREE.Vector3((s * REACH) / 2, 1.68, 0.05)]), 14, 0.07, 8);
    const q = arm.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < q.count; i++) {
      const u = (Math.abs(q.getX(i)) - 0.24) / (REACH / 2 - 0.24), under = q.getY(i) < 1.92 - 0.3 * Math.min(1, u * 1.4) ? 1 : 0;
      q.setY(i, q.getY(i) - under * 0.34 * Math.sin(Math.min(1, Math.max(0, u) / 0.85) * Math.PI) ** 0.8);
    }
    arm.computeVertexNormals();
    add(arm);
  }
  return mergeGeometries(parts)!;
}

export class Ancestors {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly uT: N = uniform(0);
  private readonly M = new THREE.Matrix4();

  constructor(gold: THREE.Color, warm: THREE.Color, private readonly cap: number) {
    const g = figure();
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aG', this.info);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const A: N = attribute('aG', 'vec4'), I: N = varying(A), P: N = varying(positionGeometry), t = this.uT;
    m.positionNode = Fn(() => {
      // (positionLocal is already placed by the instance; what moves is worked out in its own frame and carried by its axes.)
      const q: N = positionGeometry, y: N = q.y;
      const sway: N = sin(t.mul(1.5).add(A.w)).mul(0.1).mul(y.mul(y)).mul(0.24);
      const bow: N = A.z.mul(smoothstep(1.1, 2.6, y)), ang: N = bow.mul(0.85), h: N = y.sub(1.1).max(0);
      const fold: N = sin(q.x.mul(9).add(t.mul(1.3)).add(A.w)).mul(0.03).mul(smoothstep(1.5, 0, y));
      const dy: N = cos(ang).sub(1).mul(h), dz: N = sin(ang).mul(h).add(fold);
      const up: N = normalize(attribute('aU', 'vec3')), inw: N = attribute('aF', 'vec3'), side: N = up.cross(inw);
      return positionLocal.add(side.mul(sway)).add(up.mul(dy.add(sin(t.mul(3).add(A.w)).mul(0.03)))).add(inw.mul(dz));
    })();
    const v = (c: THREE.Color): N => vec3(c.r, c.g, c.b);
    const look: N = normalize(cameraPosition.sub(positionWorld)), rim: N = abs(dot(normalize(normalWorld), look)).oneMinus();
    const flow: N = mx_noise_float(vec3(P.x.mul(2.6), P.y.mul(1.5).sub(t.mul(0.55)), P.z.mul(2.6).add(I.w)));
    // Drawn out of the light from the feet up; the hem never quite touches the ground.
    const there: N = smoothstep(I.y.mul(3.6), I.y.mul(3.6).sub(0.7), P.y.add(flow.mul(0.3))), hem: N = smoothstep(0.02, 0.85, P.y.add(flow.mul(0.35)));
    const lit: N = rim.pow(1.6).mul(0.95).add(flow.mul(0.16)).add(0.17).add(smoothstep(2.1, 2.4, P.y).mul(0.12)).clamp(0, 1);
    m.colorNode = mix(v(gold), v(warm), rim.pow(2.5).mul(0.75)).mul(I.x);
    m.opacityNode = lit.mul(there).mul(hem);
    m.fog = true;
    m.name = 'ancestors';
    this.up = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.inw = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    g.setAttribute('aU', this.up);
    g.setAttribute('aF', this.inw);
    this.mesh = new THREE.InstancedMesh(g, m, cap);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.name = 'ancestors';
  }
  private readonly up: THREE.InstancedBufferAttribute;
  private readonly inw: THREE.InstancedBufferAttribute;

  begin(t: number): void {
    this.uT.value = t;
    this.n = 0;
  }

  /** One at `feet`, facing `inward`: how bright, how far it has risen and how deep it bows (0..1). */
  put(feet: THREE.Vector3, inward: THREE.Vector3, size: number, bright: number, risen: number, bow: number, phase: number): void {
    if (this.n >= this.cap || bright <= 0.005 || risen <= 0) return;
    const up = feet.clone().normalize(), f = inward.clone().addScaledVector(up, -inward.dot(up)).normalize(), side = new THREE.Vector3().crossVectors(up, f);
    this.up.setXYZ(this.n, up.x, up.y, up.z);
    this.inw.setXYZ(this.n, f.x, f.y, f.z);
    this.M.makeBasis(side, up, f).scale(new THREE.Vector3(size, size, size)).setPosition(feet);
    this.M.toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    this.info.setXYZW(this.n++, bright, risen, bow, phase);
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) for (const a of [this.mesh.instanceMatrix, this.info, this.up, this.inw]) a.needsUpdate = true;
  }
}
