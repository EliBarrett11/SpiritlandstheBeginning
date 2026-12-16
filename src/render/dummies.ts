import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPHERE_UNITS } from '../sim/cube';
import { DUMMY_KIN, HIT_FIRE, HIT_MELEE, type Dummy } from '../sim/units';
import { WAR } from '../sim/economy';
import type { FireFx } from './fire';
import type { KinFx } from './kinFx';
import { R } from './terrainMath';

/**
 * Step 10b: straw practice dummies (debug), drawn from the rules' dummies (src/sim/units.ts). A sharpened stake with a
 * cross-arm, a bound straw body and a hide-covered head. A melee blow shakes it (a damped sway round its foot) and
 * knocks straw loose; a fireball chars it (darker with each fire hit, up to the rules' cap) and leaves it smoking for
 * a while. No health, never falls. One instanced mesh for all of them. Kin-dummies are drawn by the Kin view.
 */
const MAX = WAR.dummiesMax;
const STRAW = new THREE.Color(0xb59a5a);
const STRAW_DARK = new THREE.Color(0x8c7442);
const WOOD = new THREE.Color(0x5d4630);
const HIDE = new THREE.Color(0x7a5a3e);
const CORD = new THREE.Color(0x3b2e22);

function coloured(g: THREE.BufferGeometry, c: THREE.Color, jitter = 0): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = jitter ? 1 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * jitter : 1;
    a[i * 3] = c.r * k;
    a[i * 3 + 1] = c.g * k;
    a[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}

/** The dummy (metres, y up, foot at 0). */
function dummyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stake = new THREE.CylinderGeometry(0.045, 0.055, 1.95, 7);
  stake.translate(0, 0.975, 0);
  parts.push(coloured(stake, WOOD));
  const arm = new THREE.CylinderGeometry(0.035, 0.035, 1.15, 6);
  arm.rotateZ(Math.PI / 2);
  arm.translate(0, 1.32, 0);
  parts.push(coloured(arm, WOOD));
  // The straw body: a bound sheaf, fuller at the chest, with a ragged lower edge.
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const y = 0.62 + i * 0.085;
    const r = 0.19 + 0.07 * Math.sin((i / 10) * Math.PI) - (i === 0 ? 0.03 : 0);
    prof.push(new THREE.Vector2(r, y));
  }
  const body = new THREE.LatheGeometry(prof, 11);
  const bp = body.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const y = bp.getY(i);
    const ang = Math.atan2(bp.getZ(i), bp.getX(i));
    const s = 1 + 0.06 * Math.sin(ang * 7 + y * 31);
    bp.setX(i, bp.getX(i) * s);
    bp.setZ(i, bp.getZ(i) * s);
    if (y < 0.63) bp.setY(i, y - 0.05 * (0.5 + 0.5 * Math.sin(ang * 9)));
  }
  body.computeVertexNormals();
  parts.push(coloured(body, STRAW, 0.18));
  // Cords binding the sheaf.
  for (const y of [0.78, 1.12, 1.38]) {
    const t = new THREE.TorusGeometry(0.235 + (y === 1.12 ? 0.03 : 0), 0.014, 4, 14);
    t.rotateX(Math.PI / 2);
    t.translate(0, y, 0);
    parts.push(coloured(t, CORD));
  }
  // Straw tufts out of the arm ends.
  for (const s of [-1, 1]) {
    const tuft = new THREE.ConeGeometry(0.07, 0.22, 6);
    tuft.rotateZ((-s * Math.PI) / 2);
    tuft.translate(s * 0.64, 1.32, 0);
    parts.push(coloured(tuft, STRAW_DARK, 0.2));
  }
  // The hide head: a stuffed bag tied at the neck.
  const head = new THREE.SphereGeometry(0.15, 10, 8);
  head.scale(1, 1.15, 0.95);
  head.translate(0, 1.66, 0);
  parts.push(coloured(head, HIDE, 0.12));
  const neck = new THREE.TorusGeometry(0.07, 0.015, 4, 10);
  neck.rotateX(Math.PI / 2);
  neck.translate(0, 1.5, 0);
  parts.push(coloured(neck, CORD));
  const g = mergeGeometries(parts, false) as THREE.BufferGeometry;
  g.computeBoundingSphere();
  return g;
}

interface Rec {
  hit: number;
  /** Sway (rad) and its rate; the sway axis (local, horizontal); smoke left (s). */
  sway: number;
  swayV: number;
  axis: THREE.Vector3;
  smoke: number;
  char: number;
}

export class DummyView {
  readonly mesh: THREE.InstancedMesh;
  private readonly recs = new Map<number, Rec>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly qs = new THREE.Quaternion();
  private readonly col = new THREE.Color();
  constructor(
    private readonly fire: FireFx,
    private readonly fx: KinFx,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, vertexColors: true });
    this.mesh = new THREE.InstancedMesh(dummyGeometry(), mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'practice-dummies';
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3).fill(1), 3);
  }

  get count(): number { return this.mesh.count; }

  update(list: readonly Dummy[], dt: number): void {
    const S = SPHERE_UNITS;
    let n = 0;
    const seen = new Set<number>();
    for (const d of list) {
      if (d.kind === DUMMY_KIN || n >= MAX) continue;
      seen.add(d.id);
      const dir = new THREE.Vector3(d.p[0] / S, d.p[1] / S, d.p[2] / S).normalize();
      const feet = dir.clone().multiplyScalar(R + this.ground(dir.x, dir.y, dir.z) - 0.12);
      let r = this.recs.get(d.id);
      if (!r) {
        r = { hit: d.hit, sway: 0, swayV: 0, axis: new THREE.Vector3(1, 0, 0), smoke: 0, char: d.char };
        this.recs.set(d.id, r);
      }
      // Each dummy faces its own way (by id); the local frame's y is up.
      this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.qs.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (d.id * 2.4) % 6.28);
      this.q.multiply(this.qs);
      if (d.hit !== r.hit) {
        r.hit = d.hit;
        const a = Math.random() * Math.PI * 2;
        r.axis.set(Math.cos(a), 0, Math.sin(a));
        const chest = feet.clone().addScaledVector(dir, 1.15);
        if (d.hitKind === HIT_MELEE) {
          r.swayV += 2.4 + Math.random() * 0.8;
          this.fx.burst('needle', chest, 10, null, 1.6);
        } else if (d.hitKind === HIT_FIRE) {
          r.swayV += 1.2;
          r.smoke = 7;
          this.fire.smoulder(chest, 8);
        }
      }
      // A damped sway round the foot of the stake.
      r.swayV += (-60 * r.sway - 5 * r.swayV) * dt;
      r.sway += r.swayV * dt;
      if (r.smoke > 0) {
        r.smoke -= dt;
        if (Math.random() < dt * 3) this.fire.smoulder(feet.clone().addScaledVector(dir, 1.0 + Math.random() * 0.6), 1);
      }
      r.char += (d.char - r.char) * Math.min(1, dt * 1.5);
      this.qs.setFromAxisAngle(r.axis, r.sway * 0.35);
      this.q.multiply(this.qs);
      this.m.compose(feet, this.q, new THREE.Vector3(1, 1, 1));
      this.mesh.setMatrixAt(n, this.m);
      const k = 1 - 0.17 * r.char;
      this.mesh.setColorAt(n, this.col.setRGB(k, k * 0.96, k * 0.92));
      n++;
    }
    for (const id of [...this.recs.keys()]) if (!seen.has(id)) this.recs.delete(id);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
