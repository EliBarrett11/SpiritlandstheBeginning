/**
 * The Spiritcaller's presence (Elliott 2026-12-28: more magical, mystical, standing out from the rest): eyes alight behind
 * her mask, shards of spirit stone circling her shoulders, wisps that trail light, a ring of signs turning on the ground
 * under her and a glow left where each foot falls, all in her tribe's own light, and all stronger while she casts.
 * Three draws for every Spiritcaller together. Only for the eye: nothing here touches the rules.
 */
import * as THREE from 'three/webgpu';
import { float, fract, instanceColor, length, abs, atan, sin, smoothstep, step, uv, vec3 } from 'three/tsl';

/** Each tribe's spirit light (linear): Bison ember, Lion azure, Serpent green, Owl gold. */
export const AURA_LIGHT: readonly THREE.Color[] = [new THREE.Color(1, 0.3, 0.1), new THREE.Color(0.16, 0.5, 1), new THREE.Color(0.12, 1, 0.42), new THREE.Color(1, 0.68, 0.16)];
export const SHARDS = 7, WISPS = 3, TRAIL = 14;
const MAX = 8, STEPS = 6, GLOWS = MAX * (2 + SHARDS + WISPS * TRAIL + 1), GROUND = MAX * (1 + STEPS);
/** The eyes of each tribe's mask (m, from the head bone, in the person's frame at rest: out to a side, up, ahead). */
export const EYES: readonly (readonly [number, number, number])[] = [[0.055, 0.065, 0.108], [0.05, 0.065, 0.109], [0.055, 0.065, 0.108], [0.043, 0.065, 0.112]];

export interface AuraFrame {
  id: number; feet: THREE.Vector3; q: THREE.Quaternion; scale: number; tribe: number; slope: { x: number; z: number };
  /** Her head bone in the pose drawn, and at rest (person space). */
  head: THREE.Matrix4 | null; rest: THREE.Matrix4;
  /** Her feet in the pose drawn (person space, m). */
  footL: THREE.Vector3; footR: THREE.Vector3;
  speed: number; fade: number; power: number; dist: number;
}
interface Mark { at: THREE.Vector3; q: THREE.Quaternion; age: number }
interface Own { seen: number; spin: number; trail: THREE.Vector3[][]; marks: Mark[]; down: [boolean, boolean]; power: number; lag: THREE.Vector3; t: number }

export class SpiritAura {
  readonly group = new THREE.Group();
  private readonly glow: THREE.InstancedMesh;
  private readonly shard: THREE.InstancedMesh;
  private readonly ground: THREE.InstancedMesh;
  private readonly own = new Map<number, Own>();
  private readonly n = { glow: 0, shard: 0, ground: 0 };
  private dt = 0; private frame = 0;
  private readonly camQ = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4(); private readonly m2 = new THREE.Matrix4();
  private readonly v = new THREE.Vector3(); private readonly w = new THREE.Vector3(); private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion(); private readonly q2 = new THREE.Quaternion(); private readonly e = new THREE.Euler();
  private readonly c = new THREE.Color();

  constructor() {
    this.group.name = 'spirit-aura';
    const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, max: number, order: number): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(geo, mat, max);
      im.name = mat.name = name; im.frustumCulled = false; im.castShadow = im.receiveShadow = false; im.renderOrder = order;
      // Never zero copies: a draw that drops out has its shader built again when it comes back.
      im.setMatrixAt(0, this.m.makeScale(0, 0, 0)); im.setColorAt(0, this.c.setRGB(0, 0, 0)); im.count = 1;
      this.group.add(im);
      return im;
    };
    const light = (): THREE.MeshBasicNodeMaterial => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const g = light(), d = length(uv().sub(0.5)).mul(2);
    g.colorNode = instanceColor;
    g.opacityNode = smoothstep(1, 0, d).pow(2.2).add(smoothstep(0.32, 0, d).mul(0.6)).min(1);
    this.glow = add('spirit-aura-glow', new THREE.PlaneGeometry(1, 1), g, GLOWS, 3);
    const s = new THREE.MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0, flatShading: true });
    s.colorNode = vec3(0.05, 0.06, 0.07); s.emissiveNode = (instanceColor as any).mul(1.5);
    this.shard = add('spirit-aura-shards', new THREE.OctahedronGeometry(1, 0).scale(0.42, 1, 0.3), s, MAX * SHARDS, 0);
    // The ring of signs: two fine lines, a band of broken strokes between them, small moons outside.
    const r = light(), p = uv().sub(0.5).mul(2), a = length(p), turn = atan(p.y, p.x).div(Math.PI * 2).add(0.5);
    const line = (at: number, w: number): any => smoothstep(w, 0, abs(a.sub(at)));
    const cell = fract(turn.mul(24)), k = turn.mul(24).floor(), h = fract(sin(k.mul(12.9898)).mul(43758.5453));
    const stroke = smoothstep(0.1, 0.04, abs(cell.sub(0.5).add(a.sub(0.76).mul(h.sub(0.5).mul(5))))).mul(step(0.69, a)).mul(step(a, h.mul(0.06).add(0.77)));
    const moon = smoothstep(0.035, 0.015, length((vec3 as any)(fract(turn.mul(8)).sub(0.5).mul(a).mul(Math.PI / 4), a.sub(0.93), 0)));
    g.name = 'spirit-aura-glow';
    r.colorNode = instanceColor;
    r.opacityNode = line(0.66, 0.018).add(line(0.86, 0.014)).add(stroke.mul(0.9)).add(moon).add(smoothstep(0.9, 0, a).pow(2).mul(0.22)).min(float(1));
    this.ground = add('spirit-aura-ground', new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), r, GROUND, 2);
  }

  begin(dt: number, camera: THREE.Camera | null): void {
    this.dt = Math.min(0.1, dt); this.frame++;
    this.n.glow = this.n.shard = this.n.ground = 0;
    if (camera) camera.getWorldQuaternion(this.camQ);
  }

  private put(im: THREE.InstancedMesh, key: 'glow' | 'shard' | 'ground', at: THREE.Vector3, q: THREE.Quaternion, size: number, col: THREE.Color, k: number): void {
    const i = this.n[key];
    if (i >= im.instanceMatrix.count || size <= 0) return;
    im.setMatrixAt(i, this.m2.compose(at, q, this.s.setScalar(size)));
    im.setColorAt(i, this.c.copy(col).multiplyScalar(k));
    this.n[key]++;
  }

  add(f: AuraFrame): void {
    let o = this.own.get(f.id);
    if (!o || this.frame - o.seen > 30) this.own.set(f.id, (o = { seen: 0, spin: f.id * 1.7, trail: Array.from({ length: WISPS }, () => []), marks: [], down: [true, true], power: 0, lag: f.feet.clone(), t: f.id * 3.1 }));
    o.seen = this.frame;
    const dt = this.dt, col = AURA_LIGHT[f.tribe & 3], S = f.scale, far = Math.max(0, Math.min(1, (130 - f.dist) / 40));
    o.power += (f.power - o.power) * (1 - Math.exp(-dt * (f.power > o.power ? 7 : 2.2)));
    const P = o.power, vis = f.fade * far;
    o.t += dt * (1 + P * 1.2); o.spin += dt * (0.55 + 2.4 * P);
    // What circles her follows a little late, so it streams behind as she walks.
    if (o.lag.distanceToSquared(f.feet) > 25) o.lag.copy(f.feet); else o.lag.lerp(f.feet, 1 - Math.exp(-dt * 7));
    const world = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => out.set(x * S, y * S, z * S).applyQuaternion(f.q);
    if (vis > 0.01) {
      // Her eyes: carried by the head as it is drawn; brighter seen from ahead, gone from behind.
      if (f.head) {
        this.m.copy(f.rest).invert().premultiply(f.head);
        const E = EYES[f.tribe & 3], h0 = this.w.setFromMatrixPosition(f.rest).clone();
        const ahead = this.v.set(0, 0, 1).transformDirection(this.m).applyQuaternion(f.q).dot(this.w.set(0, 0, 1).applyQuaternion(this.camQ));
        const front = Math.max(0, Math.min(1, ahead * 2.2 + 0.35)), beat = 1 + 0.12 * Math.sin(o.t * 2.3);
        for (const sd of [-1, 1]) {
          this.v.set(h0.x + sd * E[0], h0.y + E[1], h0.z + E[2]).applyMatrix4(this.m);
          world(this.v.x, this.v.y, this.v.z, this.w).add(f.feet);
          this.put(this.glow, 'glow', this.w, this.camQ, (0.052 + 0.03 * P) * S * beat, col, (1.5 + 1.8 * P) * front * vis);
        }
      }
      // Shards of spirit stone, circling behind and over her shoulders.
      for (let i = 0; i < SHARDS; i++) {
        const a = o.spin + (i / SHARDS) * Math.PI * 2, bob = Math.sin(o.t * 0.9 + i * 2.4), r = 0.66 + 0.05 * Math.sin(o.t * 0.7 + i * 1.3) + 0.12 * P;
        world(Math.cos(a) * r, 1.34 + 0.09 * bob + 0.13 * Math.sin(a * 2 + 1) + 0.18 * P, Math.sin(a) * r - 0.06, this.w).add(o.lag);
        this.q.setFromEuler(this.e.set(0.25 * bob, -a + o.t * 0.6 + i, 0.3 * Math.sin(o.t * 0.8 + i))).premultiply(f.q);
        const size = (0.036 + 0.014 * ((i * 7) % 3)) * S * vis;
        this.put(this.shard, 'shard', this.w, this.q, size, col, 0.22 + 0.08 * bob + 1.1 * P);
        this.put(this.glow, 'glow', this.w, this.camQ, size * 5.5, col, (0.2 + 0.05 * bob + 0.5 * P) * vis);
      }
      // Wisps wandering round her, each drawing a thread of light after it.
      for (let i = 0; i < WISPS; i++) {
        const t = o.t * (0.75 + 0.13 * i) + i * 2.1, T = o.trail[i], r = 0.5 + 0.16 * Math.sin(t * 0.63 + i);
        const at = world(Math.cos(t) * r, 0.85 + 0.55 * Math.sin(t * 0.47 + i * 1.9), Math.sin(t) * r, new THREE.Vector3()).add(o.lag);
        if (T.length && T[0].distanceToSquared(at) > 16) T.length = 0;
        if (!T.length || T[0].distanceTo(at) > 0.055 * S) { T.unshift(at); if (T.length > TRAIL) T.length = TRAIL; } else T[0].copy(at);
        T.forEach((x, k) => { const w = 1 - k / TRAIL; this.put(this.glow, 'glow', x, this.camQ, (k ? 0.035 + 0.035 * w : 0.1) * S, col, (k ? 0.34 * w * w : 1.1) * (1 + 1.6 * P) * vis); });
      }
      // A soft light about her heart, only while she casts.
      if (P > 0.02) this.put(this.glow, 'glow', world(0, 1.1, 0, this.w).add(f.feet), this.camQ, 2.2 * S, col, 0.045 * P * vis);
      // The ring of signs on the ground, lying with the slope.
      this.q2.set(-f.slope.z / 2, 0, f.slope.x / 2, 1);
      this.q.copy(f.q).multiply(this.q2.normalize()).multiply(this.q2.setFromAxisAngle(this.v.set(0, 1, 0), o.spin * 0.35));
      world(0, 0.05, 0, this.w).add(f.feet);
      this.put(this.ground, 'ground', this.w, this.q, (0.8 + 0.35 * P) * S, col, (0.3 + 0.05 * Math.sin(o.t * 1.4) + 1.1 * P) * vis);
    }
    // A glow where each foot comes down.
    [f.footL, f.footR].forEach((p, i) => {
      const down = p.y < 0.1;
      if (down && !o!.down[i] && f.speed > 0.6 && f.fade > 0.5) { o!.marks.unshift({ at: world(p.x, 0.035, p.z + 0.06, new THREE.Vector3()).add(f.feet), q: f.q.clone(), age: 0 }); if (o!.marks.length > STEPS) o!.marks.length = STEPS; }
      o!.down[i] = down;
    });
    for (const k of o.marks) { k.age += dt; const w = 1 - k.age / 2.4; if (w > 0) this.put(this.ground, 'ground', k.at, k.q, (0.15 + 0.09 * Math.sqrt(k.age)) * S, col, 0.8 * w * w * far); }
  }

  end(): void {
    for (const [key, im] of [['glow', this.glow], ['shard', this.shard], ['ground', this.ground]] as const) {
      if (!this.n[key]) { im.setMatrixAt(0, this.m2.makeScale(0, 0, 0)); }
      im.count = Math.max(1, this.n[key]);
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    if (this.frame % 600 === 0) for (const [id, o] of this.own) if (this.frame - o.seen > 600) this.own.delete(id);
  }
}
