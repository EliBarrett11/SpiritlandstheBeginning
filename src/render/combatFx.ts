/**
 * Step 11a: the fight's fire. Fireballs in flight come from the rules (`Units.balls`: thrower, from, to, the tick each
 * leaves the hand and lands); where they landed (`Units.impacts`) shows a blast, then a small ground fire for 5 s.
 *
 * The look is the one Elliott approved on the test page (realistic fire, a fireball with trailing fire): ragged,
 * noise-driven flame puffs, alpha blended so they keep their orange (an additive glow only in the hot core), with a
 * trail of puffs behind each ball that cools from yellow-white to deep red and then to smoke. Everything is in one
 * instanced mesh of camera-facing quads (one draw), each instance carrying its heat, opacity and a noise seed in its
 * colour; the impacts use the 7e particle fire (FireFx: burst, blaze). Fireballs light their surroundings through the
 * shared fire light list.
 */
import * as THREE from 'three/webgpu';
import { farBoost } from './farFx';
import * as tsl from 'three/tsl';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import type { Ball, Impact } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { float, vec3, uv, smoothstep, mix, length, clamp, instanceColor, mx_fractal_noise_float, time } = tsl as any;

/** Puffs behind a ball (the trail), and the most quads drawn. */
const TRAIL = 22;
const MAX = 1400;
/** Seconds between trail puffs. */
const STEP = 0.012;

/** The flame material: heat 0..1 in instance colour r, opacity in g, seed in b. */
function flameMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const ic = instanceColor;
  const heat = ic.x, alpha = ic.y, seed = ic.z.mul(37.0);
  const p = uv().sub(0.5).mul(2);
  const r = length(p);
  const t = time.mul(1.7).add(seed);
  const n = mx_fractal_noise_float(vec3(p.x.mul(1.6).add(seed), p.y.mul(1.6).sub(t), t.mul(0.35)), 3, 2.0, 0.5).mul(0.5).add(0.5);
  // A ragged ball: the edge eaten by the noise, the middle hotter.
  const shape = smoothstep(float(1.0), float(0.35), r.add(n.sub(0.5).mul(0.7)));
  const h = clamp(heat.mul(float(1.15).sub(r.mul(0.55))).add(n.sub(0.5).mul(0.3)), 0, 1);
  const c1 = vec3(0.42, 0.05, 0.01), c2 = vec3(0.95, 0.3, 0.03), c3 = vec3(1.0, 0.62, 0.12), c4 = vec3(1.0, 0.9, 0.55);
  const smoke = vec3(0.09, 0.08, 0.075);
  let col = mix(smoke, c1, smoothstep(0.0, 0.18, h));
  col = mix(col, c2, smoothstep(0.18, 0.45, h));
  col = mix(col, c3, smoothstep(0.45, 0.7, h));
  col = mix(col, c4, smoothstep(0.7, 0.95, h));
  // Bright enough for the bloom where it is hot (the HDR glow); smoke stays dull.
  m.colorNode = col.mul(float(1.0).add(h.mul(h).mul(4.0)));
  m.opacityNode = shape.mul(alpha);
  m.name = 'combat-fire';
  m.fog = true;
  return m;
}

interface Shown {
  head: THREE.Vector3;
  /** Where it has been (the trail): newest first, one every STEP s of flight. */
  path: THREE.Vector3[];
}

export class CombatFx {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly shown = new Map<number, Shown>();
  private lastImpact = -1;
  /** Balls in flight drawn this frame (for the light list and the tools). */
  readonly lit: THREE.Vector3[] = [];
  /** Ms spent last update. */
  ms = 0;

  constructor(private readonly fire: FireFx, private readonly ground: (x: number, y: number, z: number) => number) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), flameMaterial(), MAX);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'combat-fire';
    // Never zero instances (the pipeline would be built when the first one appears: a hitch).
    this.mesh.count = 1;
    this.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.setColorAt(0, new THREE.Color(0, 0, 0));
    this.mesh.renderOrder = 5;
  }

  /** A sphere position (rules) at a height above the drawn ground (m). */
  private at(p: readonly number[], up: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(p[0], p[1], p[2]).divideScalar(SPHERE_UNITS).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + up);
  }

  /** Where a ball is at rules time T (ticks, with the fraction): out of the palm, straight at the target. */
  private ballPos(b: Ball, T: number, out: THREE.Vector3): THREE.Vector3 | null {
    if (T < b.t0) return null;
    const k = Math.min(1, (T - b.t0) / Math.max(1, b.at - b.t0));
    const a = this.at(b.from, 1.3, new THREE.Vector3());
    const z = this.at(b.to, 0.9, new THREE.Vector3());
    // Out of the palm: forward of the body, to its side.
    const fwd = z.clone().sub(a);
    const up = a.clone().normalize();
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    const side = new THREE.Vector3().crossVectors(up, fwd).multiplyScalar(0.17 * b.side);
    a.addScaledVector(fwd, 0.75).add(side);
    return out.copy(a).lerp(z, k);
  }

  update(balls: readonly Ball[], impacts: readonly Impact[], tick: number, alpha: number, camera: THREE.Camera, dt: number): void {
    const t0 = performance.now();
    const T = tick + alpha;
    this.q.copy(camera.quaternion);
    let n = 1;
    const put = (x: THREE.Vector3, size: number, heat: number, a: number, seed: number): void => {
      if (n >= MAX) return;
      const sz = size * farBoost(camera.position, x); // step 17e
      this.m.compose(x, this.q, this.s.set(sz, sz, sz));
      this.mesh.setMatrixAt(n, this.m);
      this.c.setRGB(heat, a, seed);
      this.mesh.setColorAt(n, this.c);
      n++;
    };
    this.lit.length = 0;
    const live = new Set<number>();
    for (const b of balls) {
      const head = this.ballPos(b, T, new THREE.Vector3());
      if (!head) continue;
      live.add(b.id);
      let s = this.shown.get(b.id);
      if (!s) {
        s = { head: head.clone(), path: [] };
        this.shown.set(b.id, s);
      }
      // The trail: the ball's own past places (one every STEP s of flight), so it streams behind it.
      const back = Math.min(TRAIL, Math.floor(((T - b.t0) * 0.1) / STEP));
      const seedB = (b.id * 0.6180339) % 1;
      for (let k = back; k >= 1; k--) {
        const pk = this.ballPos(b, T - (k * STEP) / 0.1, this.s);
        if (!pk) continue;
        const f = k / TRAIL;
        const heat = 0.95 - 0.9 * f;
        const a = Math.pow(1 - f, 1.2) * 0.9;
        // Drifting up and spreading as it cools.
        pk.addScaledVector(pk.clone().normalize(), 0.25 * f * f);
        put(pk.clone(), 0.32 + 0.5 * f, heat, a, (seedB + k * 0.137) % 1);
      }
      put(head, 0.62, 1, 1, seedB);
      put(head, 0.38, 1, 1, (seedB + 0.5) % 1);
      this.lit.push(head);
      s.head.copy(head);
    }
    for (const id of this.shown.keys()) if (!live.has(id)) this.shown.delete(id);
    // New impacts: the blast (flames, sparks, smoke) and a small ground fire for 5 s.
    for (const im of impacts) {
      if (im.at <= this.lastImpact) continue;
      const p = this.at(im.p, 0.15, new THREE.Vector3());
      this.fire.burst(p.clone());
      this.fire.blaze(this.at(im.p, 0, new THREE.Vector3()), 5, 0.55);
    }
    if (impacts.length) this.lastImpact = Math.max(this.lastImpact, impacts[impacts.length - 1].at);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    void dt;
    this.ms = performance.now() - t0;
  }

  /** The fireballs light their surroundings (the shared fire light list). */
  lights(out: FireSource[]): void {
    let k = 0;
    for (const x of this.lit) out.push({ x: x.x, y: x.y, z: x.z, r: 16, g: 6.5, b: 1.6, range: 10, flicker: 0.25, seed: 50 + k++ * 1.3 });
  }
}
