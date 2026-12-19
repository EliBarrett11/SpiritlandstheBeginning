/**
 * Step 49 (Elliott): a unit that is nearly dead (at or under COMBAT.reelPct of its health) has little dizzy stars
 * circling over its head. Three small golden stars per unit, ringing round just above the head on a tilted, wobbling
 * orbit, twinkling as they go, the ones behind the head a little dimmer. One instanced mesh of camera-facing quads
 * (one draw); the star is drawn in the shader (a soft five-pointed shape with a hot centre, bright enough to bloom).
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { COMBAT } from '../sim/economy';
import type { Unit } from '../sim/units';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { float, vec3, uv, smoothstep, length, atan, cos, instanceColor, mix, max } = tsl as any;

export const DIZZY_LOOK = {
  /** Stars per unit, ring radius and height over the head point (m), star size (m). */
  stars: 3,
  ring: 0.3,
  lift: -0.12,
  size: 0.15,
  /** Turns a second, tilt of the ring (rad) and how far it bobs (m). */
  spin: 0.9,
  tilt: 0.28,
  bob: 0.035,
  /** Drawn only this close to the camera (m). */
  far: 140,
  max: 900,
};

function starMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const p = uv().sub(0.5).mul(2);
  const r = length(p);
  const a = atan(p.y, p.x);
  // Five points: the edge reaches out on the points, in between them.
  const edge = float(0.42).add(cos(a.mul(5).add(1.5708)).mul(0.5).add(0.5).pow(3).mul(0.5));
  const body = smoothstep(edge, edge.mul(0.7), r);
  const core = smoothstep(float(0.35), float(0.0), r);
  const halo = smoothstep(float(1.0), float(0.2), r).mul(0.18);
  const twinkle = instanceColor.y;
  const gold = mix(vec3(1.0, 0.72, 0.18), vec3(1.0, 0.97, 0.8), core);
  m.colorNode = gold.mul(max(body, halo).add(core.mul(0.8))).mul(instanceColor.x).mul(float(1.2).add(twinkle.mul(1.6)));
  m.opacityNode = max(body, halo);
  m.name = 'dizzy-stars';
  return m;
}

export class DizzyFx {
  readonly mesh: THREE.InstancedMesh;
  /** Units with stars last frame (for the tools). */
  shown = 0;
  ms = 0;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly head = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();
  private readonly x = new THREE.Vector3();
  private readonly toCam = new THREE.Vector3();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), starMaterial(), DIZZY_LOOK.max);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'dizzy-stars';
    this.mesh.renderOrder = 6;
    this.mesh.count = 1;
    this.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.setColorAt(0, new THREE.Color(0, 0, 0));
  }

  update(units: readonly Unit[], hpMax: (u: Unit) => number, headOf: (id: number, out: THREE.Vector3) => THREE.Vector3 | null, camera: THREE.Camera, now: number): void {
    const t0 = performance.now();
    const L = DIZZY_LOOK;
    const cam = camera.position;
    let n = 1, shown = 0;
    for (const u of units) {
      if (n + L.stars > L.max) break;
      if (u.state !== 0 && u.state !== 2) continue;
      if (u.hp <= 0 || u.hp * 100 > hpMax(u) * COMBAT.reelPct) continue;
      if (!headOf(u.id, this.head)) continue;
      if (this.head.distanceTo(cam) > L.far) continue;
      shown++;
      const up = this.up.copy(this.head).normalize();
      // A frame round the head: e1/e2 on the ground plane, the ring tilted and wobbling.
      this.e1.set(0, 0, 1).cross(up);
      if (this.e1.lengthSq() < 1e-6) this.e1.set(1, 0, 0).cross(up);
      this.e1.normalize();
      this.e2.crossVectors(up, this.e1);
      const seed = (u.id * 0.6180339) % 1;
      const spin = now * L.spin * Math.PI * 2 + seed * 6.283;
      const tilt = Math.sin(now * 1.3 + seed * 9) * L.tilt;
      this.toCam.copy(cam).sub(this.head).normalize();
      for (let k = 0; k < L.stars; k++) {
        const a = spin + (k * Math.PI * 2) / L.stars;
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = this.x.copy(this.head).addScaledVector(up, L.lift + L.bob * Math.sin(now * 3.1 + k * 2.1 + seed * 5));
        x.addScaledVector(this.e1, ca * L.ring).addScaledVector(this.e2, sa * L.ring * Math.cos(tilt)).addScaledVector(up, sa * L.ring * Math.sin(tilt));
        // Behind the head (away from the camera): a little dimmer and smaller.
        const front = 0.5 + 0.5 * (ca * this.e1.dot(this.toCam) + sa * this.e2.dot(this.toCam));
        const sz = L.size * (0.75 + 0.25 * front) * (0.9 + 0.1 * Math.sin(now * 7 + k));
        this.m.compose(x, (camera as THREE.Camera).quaternion, this.s.set(sz, sz, sz));
        this.mesh.setMatrixAt(n, this.m);
        const tw = 0.5 + 0.5 * Math.sin(now * 9 + k * 2.4 + seed * 13);
        this.c.setRGB(0.55 + 0.45 * front, tw, 0);
        this.mesh.setColorAt(n, this.c);
        n++;
      }
    }
    this.shown = shown;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.ms = performance.now() - t0;
  }
}
