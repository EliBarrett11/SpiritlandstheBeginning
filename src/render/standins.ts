import * as THREE from 'three/webgpu';
import { PLANET_RADIUS } from './planet';
import { villageCount, villageDir } from './villages';
import { MATCH_SCALE } from '../sim/planetConstants';
import { TICKS_PER_SECOND } from '../sim/world';
import { VILLAGE_DIAMETER_M } from '../sim/terrain';

/**
 * 400 graphics-only stand-in people, standing on the terrain (groundHeight) and keeping out of the sea and off steep slopes (NOT game rules: they use Math.random and frame time).
 * One InstancedMesh = one draw call. Capsules 1.75 m tall, 0.5 m wide.
 */
export const TRIBE_COLOURS = [0x9e2f24, 0x2f4a7a, 0x2e7a4f, 0xd9a21b] as const; // madder, indigo, malachite, saffron
export const PERSON_HEIGHT = 1.75;
const PERSON_RADIUS = 0.25;
/** The Kin walk speed from the rules' match scale (2.5 m/s). */
const WALK_SPEED = (MATCH_SCALE.kinWalkCmPerTick * TICKS_PER_SECOND) / 100;
/** People wander back if they stray further than this from the centre (metres): 3/4 of the site's radius. */
const VILLAGE_RADIUS = (VILLAGE_DIAMETER_M / 2) * 0.75;
/** People look this far ahead for water and steep ground, metres. */
const LOOK_AHEAD = 1.5;
/** Never walk into ground lower than this (the sea), metres above sea level. */
const MIN_GROUND = 0.3;
/** Never walk up or down a slope steeper than about 35 degrees (tan 35 = 0.70). */
const MAX_SLOPE = 0.7;
/** Each person checks the way ahead every CHECK_EVERY frames (staggered). */
const CHECK_EVERY = 4;

/** Ground height at a unit direction (x, y, z), metres above sea level. */
export type GroundFn = (x: number, y: number, z: number) => number;

export class StandIns {
  readonly mesh: THREE.InstancedMesh;
  readonly count: number;
  // Structure-of-arrays state: unit position on sphere, unit heading tangent, turn rate.
  private readonly pos: Float32Array;
  private readonly head: Float32Array;
  private readonly turn: Float32Array;
  private readonly turnTarget: Float32Array;
  private readonly village: Uint8Array;
  private readonly blocked: Uint8Array;
  private readonly height: Float32Array;
  private readonly centres: THREE.Vector3[];
  private readonly ground: GroundFn;
  private frameNo = 0;
  /** Optional obstacles (tree trunks): a unit direction that is blocked. */
  obstacle: ((x: number, y: number, z: number) => boolean) | null = null;

  constructor(count: number, ground: GroundFn) {
    this.ground = ground;
    this.count = count;
    const geo = new THREE.CapsuleGeometry(PERSON_RADIUS, PERSON_HEIGHT - 2 * PERSON_RADIUS, 4, 10, 1);
    geo.translate(0, PERSON_HEIGHT / 2, 0); // feet at local origin
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
    this.mesh.count = count;
    // Not DynamicDrawUsage: in three r187 WebGPU that re-uploads the whole buffer on every draw of every pass (Attributes.js), ~20 MB a frame (step 7b2). needsUpdate uploads it once when it changes.
    this.mesh.frustumCulled = false; // spread over the planet; bounds would be stale anyway
    this.mesh.name = 'standins';

    this.pos = new Float32Array(count * 3);
    this.head = new Float32Array(count * 3);
    this.turn = new Float32Array(count);
    this.turnTarget = new Float32Array(count);
    this.village = new Uint8Array(count);
    this.blocked = new Uint8Array(count);
    this.height = new Float32Array(count);
    this.centres = Array.from({ length: villageCount() }, (_, i) => villageDir(i));

    const c = new THREE.Color();
    const p = new THREE.Vector3();
    const h = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const tribe = i % this.centres.length;
      this.village[i] = tribe;
      // Random point within the village disc: offset the centre along a random tangent.
      const centre = this.centres[tribe];
      tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(centre).normalize();
      const ang = (Math.sqrt(Math.random()) * VILLAGE_RADIUS) / PLANET_RADIUS;
      p.copy(centre).multiplyScalar(Math.cos(ang)).addScaledVector(tmp, Math.sin(ang)).normalize();
      h.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(p).normalize();
      p.toArray(this.pos, i * 3);
      h.toArray(this.head, i * 3);
      this.turn[i] = 0;
      this.turnTarget[i] = (Math.random() - 0.5) * 1.2;
      this.mesh.setColorAt(i, c.setHex(TRIBE_COLOURS[tribe]));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    for (let i = 0; i < count; i++) this.height[i] = ground(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    this.update(0);
  }

  /** Unit surface direction of stand-in i (for tools). */
  dirOf(i: number): [number, number, number] {
    const o = i * 3;
    return [this.pos[o], this.pos[o + 1], this.pos[o + 2]];
  }

  update(dt: number): void {
    const { pos, head, turn, turnTarget, village, centres, count, blocked, height, ground } = this;
    this.frameNo++;
    const step = (WALK_SPEED * dt) / PLANET_RADIUS; // radians along great circle
    const cosS = Math.cos(step);
    const sinS = Math.sin(step);
    const arr = this.mesh.instanceMatrix.array as Float32Array;
    const k = 1 - Math.exp(-dt * 1.5);
    const limit = Math.cos(VILLAGE_RADIUS / PLANET_RADIUS);
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      let px = pos[o], py = pos[o + 1], pz = pos[o + 2];
      let hx = head[o], hy = head[o + 1], hz = head[o + 2];

      // Smooth wandering: turn rate eases towards a target that changes now and then.
      if (!blocked[i] && Math.random() < dt * 0.4) turnTarget[i] = (Math.random() - 0.5) * 1.2;
      const c = centres[village[i]];
      const dotC = px * c.x + py * c.y + pz * c.z;
      if (dotC < limit && !blocked[i]) {
        // Outside the village: steer back towards the centre (sign of side = up . (h x toCentre)).
        const sx = hy * c.z - hz * c.y, sy = hz * c.x - hx * c.z, sz = hx * c.y - hy * c.x;
        const side = px * sx + py * sy + pz * sz;
        turnTarget[i] = side > 0 ? 0.9 : -0.9;
      }
      turn[i] += (turnTarget[i] - turn[i]) * k;

      // Rotate heading about local up (p) by turn*dt.
      const a = turn[i] * dt;
      const ca = Math.cos(a), sa = Math.sin(a);
      const bx = py * hz - pz * hy, by = pz * hx - px * hz, bz = px * hy - py * hx; // p x h
      hx = hx * ca + bx * sa; hy = hy * ca + by * sa; hz = hz * ca + bz * sa;

      // Look ahead now and then: turn away from the sea and from slopes over ~35 degrees, and wait until clear.
      if ((i + this.frameNo) % CHECK_EVERY === 0 || dt === 0) {
        const la = LOOK_AHEAD / PLANET_RADIUS;
        const ax = px + hx * la, ay = py + hy * la, az = pz + hz * la;
        const al = Math.hypot(ax, ay, az);
        const hAhead = ground(ax / al, ay / al, az / al);
        const was = blocked[i];
        blocked[i] = hAhead < MIN_GROUND || Math.abs(hAhead - height[i]) > MAX_SLOPE * LOOK_AHEAD || (this.obstacle !== null && this.obstacle(ax / al, ay / al, az / al)) ? 1 : 0;
        if (blocked[i] && !was) turnTarget[i] = turn[i] >= 0 ? 2.5 : -2.5;
        if (!blocked[i] && was) turnTarget[i] = (Math.random() - 0.5) * 1.2;
      }
      if (blocked[i]) {
        turn[i] = turnTarget[i];
      } else {
        // Walk along the great circle.
        const npx = px * cosS + hx * sinS, npy = py * cosS + hy * sinS, npz = pz * cosS + hz * sinS;
        hx = hx * cosS - px * sinS; hy = hy * cosS - py * sinS; hz = hz * cosS - pz * sinS;
        px = npx; py = npy; pz = npz;
      }
      // Re-orthonormalise to stop drift.
      let inv = 1 / Math.hypot(px, py, pz);
      px *= inv; py *= inv; pz *= inv;
      const d = hx * px + hy * py + hz * pz;
      hx -= d * px; hy -= d * py; hz -= d * pz;
      inv = 1 / Math.hypot(hx, hy, hz);
      hx *= inv; hy *= inv; hz *= inv;

      pos[o] = px; pos[o + 1] = py; pos[o + 2] = pz;
      const hg = ground(px, py, pz);
      height[i] = hg;
      const rr = PLANET_RADIUS + hg;
      head[o] = hx; head[o + 1] = hy; head[o + 2] = hz;

      // Matrix columns: X = right = h x p ... we want Y = up (p), Z = forward (h), X = Y x Z.
      const rx = py * hz - pz * hy, ry = pz * hx - px * hz, rz = px * hy - py * hx;
      const m = i * 16;
      arr[m] = rx; arr[m + 1] = ry; arr[m + 2] = rz; arr[m + 3] = 0;
      arr[m + 4] = px; arr[m + 5] = py; arr[m + 6] = pz; arr[m + 7] = 0;
      arr[m + 8] = hx; arr[m + 9] = hy; arr[m + 10] = hz; arr[m + 11] = 0;
      arr[m + 12] = px * rr; arr[m + 13] = py * rr; arr[m + 14] = pz * rr; arr[m + 15] = 1;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
