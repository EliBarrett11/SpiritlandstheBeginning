/** The small things of an Earthshake: the birds that burst out of the trees, and the roots that snap across a rift. Graphics only. */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, float, mix, positionGeometry, sin, uniform, uv, varying, vec3 } = tsl as any;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

/** Dark small birds: up out of the trees all at once, round together, and away. */
export class Birds {
  readonly mesh: THREE.InstancedMesh;
  readonly day: N = uniform(1);
  private readonly list: { from: THREE.Vector3; up: THREE.Vector3; way: THREE.Vector3; side: THREE.Vector3; age: number; own: number }[] = [];
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  constructor(private readonly cap = 90) {
    // A body and two wings of two joints each (x across, z along it, forward +z).
    const v: number[] = [];
    const tri = (...p: number[]): void => { v.push(...p); };
    tri(0, 0.02, 0.2, -0.035, 0, 0, 0.035, 0, 0, -0.035, 0, 0, 0, -0.01, -0.2, 0.035, 0, 0, 0, 0, -0.12, -0.06, 0, -0.3, 0.06, 0, -0.3);
    for (const s of [-1, 1]) tri(0.02 * s, 0, 0.08, 0.02 * s, 0, -0.07, 0.2 * s, 0, 0.07, 0.2 * s, 0, 0.07, 0.02 * s, 0, -0.07, 0.2 * s, 0, -0.05, 0.2 * s, 0, 0.07, 0.2 * s, 0, -0.05, 0.42 * s, 0, -0.08);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('flap', this.info);
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.name = 'quake-birds';
    const F: N = attribute('flap', 'vec2'), P: N = positionGeometry, w: N = abs(P.x), beat: N = sin(F.x), outer: N = w.sub(0.2).max(0);
    mat.positionNode = vec3(P.x.mul(float(1).sub(abs(beat).mul(0.25))), P.y.add(w.mul(beat).mul(0.9)).add(outer.mul(sin(F.x.sub(0.8))).mul(0.8)), P.z);
    const u: N = varying(w);
    mat.colorNode = mix(vec3(0.03, 0.027, 0.025), vec3(0.11, 0.1, 0.09), u.mul(2.2).clamp(0, 1)).mul(this.day);
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.name = 'quake-birds';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0));
    this.mesh.count = 1;
    this.mesh.visible = false;
  }
  /** n birds out of a tree's crown, `high` m up, away from `scare`. */
  burst(tree: THREE.Vector3, high: number, n: number, scare: THREE.Vector3): void {
    const up = tree.clone().normalize(), way = tree.clone().sub(scare);
    way.addScaledVector(up, -way.dot(up)).normalize();
    for (let i = 0; i < n && this.list.length < this.cap; i++) {
      const w = way.clone().add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5)));
      w.addScaledVector(up, -w.dot(up)).normalize();
      this.list.push({ from: tree.clone().addScaledVector(up, high + rnd(1)).add(new THREE.Vector3(rnd(1), rnd(1), rnd(1))), up, way: w, side: up.clone().cross(w), age: -Math.random() * 0.35, own: Math.random() });
    }
  }
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private where(b: { from: THREE.Vector3; up: THREE.Vector3; way: THREE.Vector3; side: THREE.Vector3; own: number }, a: number, out: THREE.Vector3): THREE.Vector3 {
    const s = 5 * a + 0.9 * a * a, h = 5.5 * (1 - Math.exp(-a * 0.8)) + 1.1 * a;
    return out.copy(b.from).addScaledVector(b.way, s).addScaledVector(b.up, h * (0.8 + 0.4 * b.own)).addScaledVector(b.side, Math.sin(a * 1.3 + b.own * 2) * 2.2 * (b.own - 0.5) * 2 + Math.sin(a * 4 + b.own * 9) * 0.25);
  }
  update(dt: number, day: number, warm: boolean): void {
    this.day.value = day;
    if (!this.list.length && !this.mesh.visible && !warm) return;
    const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) { this.list[i].age += dt; if (this.list[i].age > 6.5) this.list.splice(i, 1); }
    for (const b of this.list) {
      if (b.age <= 0) continue;
      this.where(b, b.age, this.p); this.where(b, b.age + 0.05, this.q);
      z.subVectors(this.q, this.p).normalize(); x.crossVectors(b.up, z).normalize(); y.crossVectors(z, x);
      const s = (0.85 + 0.4 * b.own) * Math.min(1, b.age * 6) * Math.min(1, (6.5 - b.age) / 1.2);
      this.m.makeBasis(x.multiplyScalar(s), y.multiplyScalar(s), z.multiplyScalar(s)).setPosition(this.p);
      this.mesh.setMatrixAt(n, this.m);
      this.info.setXY(n++, b.age * (24 + 6 * b.own) + b.own * 9, 0);
    }
    this.mesh.count = Math.max(1, n);
    this.mesh.visible = warm || n > 0;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }
}

export interface Root { a: THREE.Vector3; b: THREE.Vector3; up: THREE.Vector3; snap: number; own: number; w: number }
const SEG = 12, MAXR = 48;
/** Roots: flat dark strips from lip to lip; each goes taut, snaps, and its two ends whip down and hang. */
export class Roots {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(MAXR * SEG * 18);
  private n = 0;
  constructor() {
    const g = new THREE.BufferGeometry(), uvs = new Float32Array(MAXR * SEG * 12);
    for (let i = 0; i < MAXR * SEG; i++) uvs.set([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], i * 12);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(MAXR * SEG * 18), 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 6);
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    mat.name = 'quake-roots';
    mat.colorNode = mix(vec3(0.09, 0.06, 0.036), vec3(0.24, 0.17, 0.1), sin(uv().y.mul(3.14)).max(0));
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'quake-roots';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.visible = false;
  }
  begin(): void { this.n = 0; }
  private readonly side = new THREE.Vector3();
  private readonly pts = Array.from({ length: SEG + 1 }, () => new THREE.Vector3());
  add(r: Root, t: number, gone: number): void {
    const nrm = this.mesh.geometry.attributes.normal.array as Float32Array, since = t - r.snap, L = r.a.distanceTo(r.b);
    this.side.subVectors(r.b, r.a).cross(r.up).normalize();
    const draw = (from: THREE.Vector3, to: THREE.Vector3, half: boolean, k: number): void => {
      const segs = half ? SEG / 2 : SEG;
      if (this.n + segs > MAXR * SEG) return;
      const whip = half ? 1 - Math.exp(-since * 6) : 0;
      for (let i = 0; i <= segs; i++) {
        const f = i / segs, p = this.pts[i];
        if (!half) p.lerpVectors(from, to, f).addScaledVector(r.up, -Math.sin(Math.PI * f) * L * 0.22 * Math.max(0.05, Math.min(1, since * -1.1))).addScaledVector(this.side, Math.sin(f * 9 + r.own * 20) * 0.05);
        else {
          // It swings down off its lip like a cut rope, and sways to rest.
          const a = whip * 1.45 + Math.sin(since * 7 + r.own * 5) * 0.4 * Math.exp(-since * 1.6), l = L * 0.5 * f;
          p.copy(from).addScaledVector(to, Math.cos(a) * l * (1 - 0.3 * f * whip)).addScaledVector(r.up, -Math.sin(a) * l - gone * 1.2).addScaledVector(this.side, Math.sin(f * 7 + r.own * 20 + since * 5 * Math.exp(-since)) * 0.09 * f);
        }
      }
      for (let i = 0; i < segs; i++) {
        const w0 = r.w * (half ? 1 - (0.8 * i) / segs : 0.6 + 0.4 * Math.abs((2 * i) / segs - 1)) * k, w1 = r.w * (half ? 1 - (0.8 * (i + 1)) / segs : 0.6 + 0.4 * Math.abs((2 * (i + 1)) / segs - 1)) * k;
        const a = this.pts[i], b = this.pts[i + 1], s = this.side, o = this.n * 18;
        const set = (j: number, p: THREE.Vector3, w: number): void => { this.pos[o + j * 3] = p.x + s.x * w; this.pos[o + j * 3 + 1] = p.y + s.y * w; this.pos[o + j * 3 + 2] = p.z + s.z * w; nrm[o + j * 3] = r.up.x; nrm[o + j * 3 + 1] = r.up.y; nrm[o + j * 3 + 2] = r.up.z; };
        set(0, a, -w0); set(1, a, w0); set(2, b, -w1); set(3, b, -w1); set(4, a, w0); set(5, b, w1);
        this.n++;
      }
    };
    if (since < 0) draw(r.a, r.b, false, 1);
    else {
      const d = r.b.clone().sub(r.a).normalize();
      draw(r.a, d, true, 1); draw(r.b, d.clone().negate(), true, 1);
    }
  }
  finish(warm: boolean): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, Math.max(1, this.n) * 6);
    this.mesh.visible = warm || this.n > 0;
    if (this.n) (g.attributes.position as THREE.BufferAttribute).needsUpdate = (g.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
  }
}
void varying;
