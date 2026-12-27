import * as THREE from 'three/webgpu';
import { userData } from 'three/tsl';
import { outlineMask } from './post';
import { R } from './terrainMath';
import { antelopeGeometry, caribouGeometry, deerBones, deerGeometry, goatGeometry, poseDeer, zebraGeometry } from './wildlife';
import { HERD_KINDS, type Beast, type Herds } from '../sim/herds';

type Look = 'hind' | 'stag' | 'antelope' | 'zebra' | 'caribou' | 'goat';
interface Body { mesh: THREE.SkinnedMesh; bones: THREE.Bone[]; look: Look }
interface Drawn {
  body: Body;
  /** Where it is drawn (a unit direction), eased after the rules' 10 Hz steps, and the way it faces. */
  p: THREE.Vector3;
  fwd: THREE.Vector3;
  speed: number;
  gait: number;
  /** 1 grazing .. -1 looking up. */
  head: number;
  pitch: number;
  /** 0 standing .. 1 lying on its side. */
  fall: number;
  seen: boolean;
}

/** Further from the camera than this (m) they are not drawn. */
const REACH = 200;
/** Metres a step cycle covers, walking and running. */
const STRIDE = [1.5, 3.6] as const;

/**
 * Step 146: the herds the rules move (src/sim/herds.ts), drawn with the wildlife's bodies: they walk, run, graze, look up
 * when hunters come, and fall on their side. Look only.
 */
export class HerdView {
  readonly group = new THREE.Group();
  private readonly drawn = new Map<number, Drawn>();
  private readonly free: Body[] = [];
  private readonly geo = new Map<Look, THREE.BufferGeometry>();
  private readonly mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  private time = 0;
  /** Step 182: the herd under the cursor (its id, -1 none). */
  hoverId = -1;
  private warmed = 0;
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly f2 = new THREE.Vector3();
  private readonly u2 = new THREE.Vector3();
  private readonly roll = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();

  constructor(private readonly herds: Herds, private readonly ground: (x: number, y: number, z: number) => number, private readonly sees: (point: number) => boolean) {
    this.group.name = 'herds';
    this.mat.name = 'herds';
    // Step 182: the herd under the cursor gets a line round each animal.
    this.mat.mrtNode = outlineMask((userData as any)('hl', 'float')); // eslint-disable-line @typescript-eslint/no-explicit-any
  }

  private shape(look: Look): THREE.BufferGeometry {
    let g = this.geo.get(look);
    if (!g) {
      if (look === 'hind' || look === 'stag') {
        const d = deerGeometry();
        this.geo.set('hind', d.hind);
        this.geo.set('stag', d.stag);
        return look === 'hind' ? d.hind : d.stag;
      }
      g = look === 'zebra' ? zebraGeometry() : look === 'caribou' ? caribouGeometry() : look === 'goat' ? goatGeometry() : antelopeGeometry();
      this.geo.set(look, g);
    }
    return g;
  }

  private body(look: Look): Body {
    const k = this.free.findIndex((b) => b.look === look);
    if (k >= 0) return this.free.splice(k, 1)[0];
    const bones = deerBones(), mesh = new THREE.SkinnedMesh(this.shape(look), this.mat);
    mesh.name = `herd-${look}`;
    mesh.userData.hl = 0;
    mesh.add(bones[0]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return { mesh, bones, look };
  }

  /** The bodies of the herds in this match are made as it starts, not when the camera first finds them. */
  private warm(): void {
    if (this.warmed === this.herds.list.length) return;
    this.warmed = this.herds.list.length;
    for (const h of this.herds.list) this.shape(HERD_KINDS[h.terrain] === 'deer' ? 'hind' : (HERD_KINDS[h.terrain] as Look));
  }

  update(dt: number, camera: THREE.Vector3): void {
    this.time += dt;
    this.warm();
    for (const d of this.drawn.values()) d.seen = false;
    for (const h of this.herds.list) {
      this.v.set(h.p[0], h.p[1], h.p[2]).normalize().multiplyScalar(R);
      if (this.v.distanceTo(camera) > REACH) continue;
      const kind = HERD_KINDS[h.terrain];
      for (const b of h.beasts) {
        if (!this.sees(b.point)) continue;
        let d = this.drawn.get(b.id);
        this.v.set(b.p[0], b.p[1], b.p[2]).normalize();
        if (!d) {
          const look: Look = kind === 'deer' ? (b.id % 5 === 0 ? 'stag' : 'hind') : kind;
          this.w.set(b.goal[0], b.goal[1], b.goal[2]).normalize().sub(this.v);
          if (this.w.lengthSq() < 1e-12) this.w.set(Math.sin(b.id), 0.3, Math.cos(b.id));
          d = { body: this.body(look), p: this.v.clone(), fwd: this.w.normalize().clone(), speed: 0, gait: b.id * 0.37, head: 1, pitch: 0, fall: b.meat >= 0 ? 1 : 0, seen: true };
          this.drawn.set(b.id, d);
        }
        d.seen = true;
        d.body.mesh.userData.hl = h.id === this.hoverId ? 1 : 0;
        this.pose(d, b, h.prey === b.id && h.hurt > 0, dt);
      }
    }
    for (const [id, d] of this.drawn) {
      d.body.mesh.visible = d.seen;
      if (d.seen) continue;
      this.drawn.delete(id);
      this.free.push(d.body);
    }
  }

  /** v: where the rules have it. */
  private pose(d: Drawn, b: Beast, cornered: boolean, dt: number): void {
    const v = this.v, w = this.w, up = this.up;
    // Follow the rules' steps smoothly (a jump, e.g. after hiding, at once).
    w.copy(v).sub(d.p);
    const gap = w.length() * R;
    if (gap > 6) d.p.copy(v);
    else {
      const k = Math.min(1, dt * 7);
      d.p.addScaledVector(w, k).normalize();
      const now = dt > 0 ? (gap * k) / dt : 0;
      d.speed += (now - d.speed) * Math.min(1, dt * 6);
    }
    up.copy(d.p);
    if (b.meat >= 0) d.speed = 0;
    if (d.speed > 0.15 && gap > 0.02) {
      w.addScaledVector(up, -w.dot(up)).normalize();
      d.fwd.lerp(w, Math.min(1, dt * (d.speed > 2.5 ? 7 : 3)));
    }
    d.fwd.addScaledVector(up, -d.fwd.dot(up));
    if (d.fwd.lengthSq() < 1e-8) d.fwd.set(up.y, up.z, up.x).addScaledVector(up, -(up.x * up.y + up.y * up.z + up.z * up.x));
    d.fwd.normalize();
    const run = Math.min(1, Math.max(0, (d.speed - 2.5) / 3));
    d.gait += (d.speed * dt) / (STRIDE[0] + (STRIDE[1] - STRIDE[0]) * run);
    // Head: at the grass when it stands (up for a look now and then), level on the move, up when hunters are at it.
    const look = Math.sin(this.time * 0.23 + b.id * 2.1) > 0.62;
    const head = cornered ? -1 : d.speed > 0.3 ? 0.1 * (1 - run) : look ? -0.5 : 1;
    d.head += (head - d.head) * Math.min(1, dt * (cornered ? 6 : 1.8));
    if (b.meat >= 0) d.fall = Math.min(1, d.fall + dt / 0.7);
    else d.fall = 0;
    const g = this.ground(up.x, up.y, up.z), s = 0.6 / R;
    const hf = this.ground(up.x + d.fwd.x * s, up.y + d.fwd.y * s, up.z + d.fwd.z * s), hb = this.ground(up.x - d.fwd.x * s, up.y - d.fwd.y * s, up.z - d.fwd.z * s);
    d.pitch += (Math.max(-0.5, Math.min(0.5, Math.atan2(hf - hb, 1.2))) - d.pitch) * Math.min(1, dt * 8);
    const cp = Math.cos(d.pitch), sp = Math.sin(d.pitch);
    this.f2.copy(d.fwd).multiplyScalar(cp).addScaledVector(up, sp);
    this.u2.copy(up).multiplyScalar(cp).addScaledVector(d.fwd, -sp);
    this.side.crossVectors(this.u2, this.f2).normalize();
    const size = 0.94 + 0.12 * ((b.id * 0.618) % 1);
    // Fallen: over on its side, its flank on the ground.
    const lie = d.fall * d.fall * (3 - 2 * d.fall);
    this.w.copy(up).multiplyScalar(R + g + lie * 0.2);
    this.m.makeBasis(this.side, this.u2, this.f2);
    if (lie > 0) this.m.multiply(this.roll.makeRotationZ((b.id & 1 ? 1 : -1) * lie * 1.5));
    this.m.scale(this.up.setScalar(size)).setPosition(this.w);
    d.body.mesh.matrix.copy(this.m);
    d.body.mesh.matrixWorldNeedsUpdate = true;
    poseDeer({ id: b.id, speed: b.meat >= 0 ? 0 : d.speed, gait: d.gait, head: b.meat >= 0 ? 0.25 : d.head }, d.body.bones, this.time);
  }
}
