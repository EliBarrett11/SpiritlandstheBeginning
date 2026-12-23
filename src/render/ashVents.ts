import * as THREE from 'three/webgpu';
import { attribute, float, fract, length, max, min, mix, mx_noise_float, smoothstep, sin, uv, vec2, vec3 } from 'three/tsl';
import { R, valueNoise } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, spherifyInt } from '../sim/cube';
import type { AshShapes } from '../sim/ash';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

/** Steam puffs per vent; how long one lives (s); vents further than this from the camera puff nothing (m). */
const PUFFS = 14;
const LIFE = 5;
const NEAR_M = 160;
/** The crusted patch round a vent (m). */
const PATCH_M = 1.8;

/**
 * Step 92: the Ashlands' hot vents drawn (render only; the rules place them and hurt whoever stands on one,
 * src/sim/ash.ts). Each is a crack in the ground ringed by a crust of yellow and white sulphur, glowing dull orange
 * deep inside, breathing a thin column of steam that leans with the wind. One disc mesh for every vent, one set of
 * soft steam billboards placed each frame for the vents near the camera.
 */
export class AshVentsView {
  readonly group = new THREE.Group();
  private readonly vents: { p: THREE.Vector3; up: THREE.Vector3; seed: number }[] = [];
  private readonly puffs: THREE.InstancedMesh | null = null;
  private readonly fade: THREE.InstancedBufferAttribute | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly t1 = new THREE.Vector3();
  private readonly t2 = new THREE.Vector3();

  constructor(ash: AshShapes | null, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'ash-vents';
    if (!ash || !ash.vents.length) return;
    const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
    const RINGS = 8, SEGS = 28;
    const q = new THREE.Vector3();
    for (const [k, vt] of ash.vents.entries()) {
      const s = spherifyInt(cubePos(vt.face, vt.i, vt.j));
      const up = new THREE.Vector3(s[0], s[1], s[2]).normalize();
      this.side(up);
      const e1 = this.t1.clone(), e2 = this.t2.clone();
      const base = pos.length / 3;
      // A disc draped over the ground, a few cm up; uv = position in the patch (0.5, 0.5 the crack).
      for (let r = 0; r <= RINGS; r++)
        for (let a = 0; a < SEGS; a++) {
          const rr = (r / RINGS) * PATCH_M * (1 + 0.25 * valueNoise(Math.cos((a / SEGS) * 6.283) * 2 + k, Math.sin((a / SEGS) * 6.283) * 2, 1.7));
          const ang = (a / SEGS) * Math.PI * 2;
          const x = Math.cos(ang) * rr, y = Math.sin(ang) * rr;
          q.copy(up).multiplyScalar(R).addScaledVector(e1, x).addScaledVector(e2, y).normalize();
          q.multiplyScalar(R + ground(q.x, q.y, q.z) + 0.05);
          pos.push(q.x, q.y, q.z);
          uvs.push(0.5 + x / (2 * PATCH_M * 1.25), 0.5 + y / (2 * PATCH_M * 1.25));
          if (r < RINGS) {
            const n0 = base + r * SEGS + a, n1 = base + r * SEGS + ((a + 1) % SEGS);
            idx.push(n0, n0 + SEGS, n1, n1, n0 + SEGS, n1 + SEGS);
          }
        }
      this.vents.push({ p: up.clone().multiplyScalar(R + ground(up.x, up.y, up.z) + 0.15), up, seed: k * 17.3 + 3.1 });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const c: N = uv().sub(vec2(0.5)).mul(2.5);
    // The crack: a thin, ragged slot across the middle with a side branch; round it scorched dark rock crusted with
    // yellow and white sulphur in ragged blotches, the whole patch fading raggedly into the ground.
    const n0: N = mx_noise_float(vec3(c.x.mul(3.1), c.y.mul(3.1), 0.37));
    const n1: N = mx_noise_float(vec3(c.x.mul(9.3), c.y.mul(9.3), 1.71));
    const cy: N = c.y.add(n0.mul(0.12)).add(n1.mul(0.025)).abs();
    const branch: N = c.y.sub(c.x.mul(0.9)).sub(0.08).add(n1.mul(0.03)).abs().add(smoothstep(0.0, -0.4, c.x.negate()).mul(0.2));
    const slot: N = max(smoothstep(0.035, 0.012, cy).mul(smoothstep(0.8, 0.5, c.x.abs())), smoothstep(0.022, 0.008, branch).mul(smoothstep(0.55, 0.15, c.x).mul(smoothstep(-0.05, 0.1, c.x)))).toVar('ventSlot');
    const d: N = length(c).toVar('ventD');
    const speck: N = fract(sin(c.x.mul(41.3).add(c.y.mul(97.1))).mul(43758.5)).toVar('ventSpeck');
    // Sulphur hugs the crack and thins outwards, in blotches.
    const blot: N = smoothstep(0.05, 0.35, n0.mul(0.5).add(n1.mul(0.35)).add(0.35).sub(cy.mul(1.1)).sub(d.mul(0.25))).toVar('ventBlot');
    const sulphur: N = mix(vec3(0.36, 0.3, 0.05), vec3(0.55, 0.53, 0.42), smoothstep(0.5, 0.95, speck.mul(0.6).add(n1.mul(0.5).add(0.5).mul(0.4))));
    const scorched: N = mix(vec3(0.03, 0.027, 0.025), vec3(0.07, 0.062, 0.055), speck);
    m.colorNode = mix(mix(scorched, sulphur, blot), vec3(0.008, 0.007, 0.006), slot);
    m.opacityNode = float(1).sub(smoothstep(0.5, 1.05, d.add(n0.mul(0.3)).add(speck.mul(0.1))));
    // Deep in the crack, a dull orange glow that breathes.
    const breathe: N = sin(seaTime.mul(1.3)).mul(0.25).add(0.75);
    m.emissiveNode = vec3(0.9, 0.22, 0.03).mul(slot).mul(smoothstep(0.018, 0.0, min(cy, branch))).mul(breathe);
    m.name = 'ash-vent';
    const disc = new THREE.Mesh(g, m);
    disc.receiveShadow = true;
    disc.renderOrder = 1;
    disc.name = 'ash-vent';
    this.group.add(disc);
    // Steam: soft puffs, faded per puff.
    const n = this.vents.length * PUFFS;
    const quad = new THREE.PlaneGeometry(1, 1);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    quad.setAttribute('iFade', fade);
    // (Lit by the sun and moon like the ground, so the steam goes dark at night instead of glowing white.)
    const pm = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
    const dd: N = length(uv().sub(vec2(0.5)));
    const soft: N = smoothstep(0.5, 0.04, dd);
    const wisp: N = fract(sin(uv().x.mul(12.9).add(uv().y.mul(78.2))).mul(43758.5)).mul(0.25).add(0.75);
    pm.colorNode = vec3(0.86, 0.87, 0.86);
    pm.opacityNode = soft.mul(soft).mul(wisp).mul(attribute('iFade', 'float'));
    pm.name = 'ash-steam';
    const mesh = new THREE.InstancedMesh(quad, pm, n);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.name = 'ash-steam';
    this.puffs = mesh;
    this.fade = fade;
    this.group.add(mesh);
  }

  /** Each frame: the near vents' steam, billboarded to the camera. */
  update(now: number, camera: THREE.Camera): void {
    const mesh = this.puffs, fade = this.fade;
    if (!mesh || !fade) return;
    const F = fade.array as Float32Array;
    let n = 0;
    for (const vt of this.vents) {
      const near = vt.p.distanceToSquared(camera.position) < NEAR_M * NEAR_M;
      this.side(vt.up);
      for (let i = 0; i < PUFFS; i++, n++) {
        if (!near) {
          F[n] = 0;
          this.m.makeScale(0, 0, 0);
          mesh.setMatrixAt(n, this.m);
          continue;
        }
        const h1 = hash(vt.seed + i * 7.7), h2 = hash(vt.seed * 1.3 + i * 3.3);
        const a = (now + h1 * LIFE) % LIFE;
        // Out of the crack in a thin column, rising, leaning off downwind and spreading.
        this.v.copy(vt.p).addScaledVector(this.t1, (h2 - 0.5) * 0.8 + a * a * 0.12).addScaledVector(this.t2, (h1 - 0.5) * 0.5 + a * 0.08).addScaledVector(vt.up, 0.1 + a * 1.1);
        const size = 0.5 + a * 0.6;
        F[n] = Math.min(1, a * 2.5) * (1 - a / LIFE) * 0.38;
        this.s.set(size, size, size);
        this.m.compose(this.v, camera.quaternion, this.s);
        mesh.setMatrixAt(n, this.m);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
  }

  private side(up: THREE.Vector3): void {
    this.t1.set(0, 0, 1).cross(up);
    if (this.t1.lengthSq() < 1e-6) this.t1.set(1, 0, 0).cross(up);
    this.t1.normalize();
    this.t2.crossVectors(up, this.t1);
  }
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}
