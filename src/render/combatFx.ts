/**
 * Step 11a: the fight's fire. Fireballs in flight come from the rules (`Units.balls`: thrower, from, to, the tick each
 * leaves the hand and lands); where they landed (`Units.impacts`) shows a blast, then a small ground fire for 5 s.
 *
 * Step 49 look (BALL_LOOK): a small white-hot core with a soft additive glow, wrapped in a few ragged noise flame puffs
 * (alpha blended so they keep their orange), a camera-facing fire ribbon behind that tapers and cools to deep red,
 * embers shed along the way and a thin smoke wisp; the ball flies a low arc. Two instanced meshes of camera-facing
 * quads (flame, glow) and one ribbon: three draws. The impacts flash, then use the 7e particle fire (FireFx: burst,
 * blaze). Fireballs light their surroundings through the shared fire light list.
 */
import * as THREE from 'three/webgpu';
import { farBoost } from './farFx';
import * as tsl from 'three/tsl';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import { Ribbon } from './quakeFx';
import type { Ball, Impact } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { float, vec3, uv, smoothstep, mix, length, clamp, instanceColor, mx_fractal_noise_float, time } = tsl as any;

/** Soft additive glow: colour (HDR) from the instance colour, a radial falloff with a hot spike in the middle. */
function glowMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const r = length(uv().sub(0.5).mul(2));
  const fall = clamp(float(1).sub(r), 0, 1);
  m.colorNode = instanceColor.mul(fall.mul(fall).mul(0.6).add(fall.pow(8).mul(1.4)));
  m.name = 'combat-fire-glow';
  return m;
}

const pathA = new THREE.Vector3(), pathUp = new THREE.Vector3(), pathSide = new THREE.Vector3();

/** A ball's way from the thrower (a, at the height of the palms) to its end (z), at flight fraction k: a low arc. Step 265:
 *  off a Watch Tower it flies out flat over the railing first and then falls. */
export function ballPath(a: THREE.Vector3, z: THREE.Vector3, side: number, k: number, offTower: boolean, out: THREE.Vector3): THREE.Vector3 {
  const from = pathA.copy(a), up = pathUp.copy(a).normalize();
  const fwd = out.copy(z).sub(from);
  const dist = fwd.length(), rise = fwd.dot(up);
  fwd.addScaledVector(up, -rise).normalize();
  // Out of the palm: forward of the body, to its side.
  pathSide.crossVectors(up, fwd).multiplyScalar(0.17 * side);
  from.addScaledVector(fwd, 0.75).add(pathSide);
  const peak = Math.min(BALL_LOOK.arcMax, dist * BALL_LOOK.arcPerM), fall = offTower ? Math.max(0, -rise) : 0;
  return out.copy(from).lerp(z, k).addScaledVector(up, (4 * peak + fall) * k * (1 - k));
}

/** The most quads drawn in each of the two instanced meshes. */
const MAX = 2400;

/** Step 49 (Elliott: fireballs too large, unrealistic and basic; bring them to the spells' quality). A small,
 *  white-hot core in a tight flickering flame, a tapering ribbon of fire behind it, embers shed as it goes and a thin
 *  wisp of smoke, flying a low arc; the landing flashes and leaves a short, small fire. */
export const BALL_LOOK = {
  /** Arc: the peak over the straight line (m) per m flown, at most. */
  arcPerM: 0.05,
  arcMax: 1.3,
  /** The white core and the glow round it (m), and the flame puffs wrapped round the core. */
  core: 0.12,
  halo: 0.6,
  haloA: 0.32,
  puffs: 5,
  puffSize: [0.13, 0.22] as const,
  /** The fire ribbon behind (m long, widest m), in segments. */
  trailM: 1.5,
  trailW: 0.17,
  trailSeg: 12,
  /** Smoke wisps after the ribbon (from trailM to smokeM back). */
  smokeN: 7,
  smokeM: 3.4,
  /** Embers shed behind (count, size m, how far they stray m). */
  embers: 9,
  emberSize: 0.035,
  emberStray: 0.35,
  /** The landing: a flash (m, s) and the small ground fire after (s, size). */
  flash: 1.5,
  flashS: 0.18,
  groundFireS: 3,
  groundFireSize: 0.4,
  /** Light from a ball in flight. */
  light: { r: 11, g: 4.6, b: 1.2, range: 7 },
};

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

interface Flash {
  at: THREE.Vector3;
  t: number;
}

/** A small seeded random in [0, 1) (render only: the same ember offsets every frame for one ball). */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export class CombatFx {
  /** Everything (scene.add this). */
  readonly mesh = new THREE.Group();
  private readonly flame: THREE.InstancedMesh;
  private readonly glow: THREE.InstancedMesh;
  private readonly ribbon = new Ribbon(true, 'combat-fire-trail');
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly v1 = new THREE.Vector3();
  private readonly toCam = new THREE.Vector3();
  /** The ball whose two ends are worked out, and them. */
  private endsOf: Ball | null = null;
  private readonly endA = new THREE.Vector3();
  private readonly endZ = new THREE.Vector3();
  private readonly flashes: Flash[] = [];
  private lastImpact = -1;
  private clock = 0;
  /** Balls in flight drawn this frame (for the light list and the tools). */
  readonly lit: THREE.Vector3[] = [];
  /** Ms spent last update. */
  ms = 0;

  constructor(private readonly fire: FireFx, private readonly ground: (x: number, y: number, z: number) => number) {
    const mk = (mat: THREE.MeshBasicNodeMaterial, name: string, order: number): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MAX);
      im.frustumCulled = false;
      im.name = name;
      // Never zero instances (the pipeline would be built when the first one appears: a hitch).
      im.count = 1;
      im.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
      im.setColorAt(0, new THREE.Color(0, 0, 0));
      im.renderOrder = order;
      return im;
    };
    this.flame = mk(flameMaterial(), 'combat-fire', 5);
    this.glow = mk(glowMaterial(), 'combat-fire-glow', 6);
    this.mesh.add(this.flame, this.glow, this.ribbon.mesh);
    this.mesh.name = 'combat-fire';
  }

  /** A sphere position (rules) at a height above the drawn ground (m), or over a canoe's or balloon's floor (step 212; cm over the sea). */
  private at(p: readonly number[], up: number, out: THREE.Vector3, floor?: number): THREE.Vector3 {
    out.set(p[0], p[1], p[2]).divideScalar(SPHERE_UNITS).normalize();
    return out.multiplyScalar(R + (floor === undefined ? this.ground(out.x, out.y, out.z) : floor / 100) + up);
  }

  /**
   * Step 207: who a ball is about to strike, so that it bursts on their shield or chest and not through them (kin.ts):
   * the place on them (out) and how surely (0..1); told as it is about to land, and when it has.
   */
  body: { at(z: THREE.Vector3, from: THREE.Vector3, tribe: number, out: THREE.Vector3): { id: number; sure: number }; coming(id: number, from: THREE.Vector3): void; hit(id: number, from: THREE.Vector3): void } | null = null;
  /** Where each ball in the air now ends as drawn, and on whom; by its landing place in the rules. */
  private readonly ends = new Map<readonly number[], { at: THREE.Vector3; from: THREE.Vector3; id: number; told: boolean; seen: number }>();
  private readonly on = new THREE.Vector3();
  private nowT = 0;

  /** Where a ball is at flight fraction k (0 in the palm, 1 landed): out of the palm on a low arc to the target. */
  private ballAt(b: Ball, k: number, out: THREE.Vector3): THREE.Vector3 {
    // (Asked for some 30 times a frame for one ball: the ground at both ends is looked up once.)
    if (this.endsOf !== b) {
      this.endsOf = b;
      this.at(b.fromTop ?? b.from, 1.3, this.endA, b.fromFloor);
      // (A Night Drake is as high over the ground as the rules say.)
      this.at(b.to, 0.9 + (b.drake ? b.toCm / 100 : 0), this.endZ, b.toFloor);
      const k = Math.max(0, Math.min(1, (this.nowT - b.t0) / Math.max(1, b.at - b.t0)));
      if (this.body && k > 0.35 && !b.drake) {
        const who = this.body.at(this.endZ, this.endA, b.tribe, this.on), near = Math.max(0, Math.min(1, (k - 0.35) / 0.5));
        const w = who.sure * near * near * (3 - 2 * near);
        if (w > 0) this.endZ.lerp(this.on, w);
        let e = this.ends.get(b.to);
        if (!e) this.ends.set(b.to, (e = { at: new THREE.Vector3(), from: this.endA.clone(), id: 0, told: false, seen: 0 }));
        e.at.copy(this.endZ);
        e.id = who.sure > 0.6 ? who.id : 0;
        e.seen = this.clock;
        if (!e.told && e.id && (b.at - this.nowT) * 0.1 < 0.22) {
          e.told = true;
          this.body.coming(e.id, e.from);
        }
      }
    }
    return ballPath(this.endA, this.endZ, b.side, k, !!b.fromTop, out);
  }

  update(balls: readonly Ball[], impacts: readonly Impact[], tick: number, alpha: number, camera: THREE.Camera, dt: number): void {
    const t0 = performance.now();
    const L = BALL_LOOK;
    const T = tick + alpha;
    this.clock += dt;
    this.nowT = T;
    this.q.copy(camera.quaternion);
    const cam = camera.position;
    let nf = 1, ng = 1;
    const putF = (x: THREE.Vector3, size: number, heat: number, a: number, seed: number): void => {
      if (nf >= MAX) return;
      const sz = size * farBoost(cam, x); // step 17e
      this.m.compose(x, this.q, this.s.set(sz, sz, sz));
      this.flame.setMatrixAt(nf, this.m);
      this.c.setRGB(heat, a, seed);
      this.flame.setColorAt(nf, this.c);
      nf++;
    };
    const putG = (x: THREE.Vector3, size: number, r: number, g: number, b: number): void => {
      if (ng >= MAX) return;
      const sz = size * farBoost(cam, x);
      this.m.compose(x, this.q, this.s.set(sz, sz, sz));
      this.glow.setMatrixAt(ng, this.m);
      this.c.setRGB(r, g, b);
      this.glow.setColorAt(ng, this.c);
      ng++;
    };
    this.endsOf = null;
    this.ribbon.n = 0;
    this.lit.length = 0;
    const hot = new THREE.Color(1, 0.82, 0.45), mid = new THREE.Color(1, 0.42, 0.08), cool = new THREE.Color(0.55, 0.1, 0.02);
    const col = new THREE.Color();
    const a = new THREE.Vector3(), b2 = new THREE.Vector3(), p = new THREE.Vector3();
    for (const b of balls) {
      if (T < b.t0) continue;
      const span = Math.max(1, b.at - b.t0);
      const k = Math.min(1, (T - b.t0) / span);
      const head = this.ballAt(b, k, new THREE.Vector3());
      // Metres flown per unit of k (for trail lengths in metres).
      const flown = Math.max(1, this.ballAt(b, 0, a).distanceTo(this.ballAt(b, 1, b2)));
      const seedB = (b.id * 0.6180339) % 1;
      const up = a.copy(head).normalize();
      this.toCam.copy(cam).sub(head).normalize();
      // The fire ribbon: widest just behind the core, tapering and cooling to deep red.
      const kTrail = Math.min(k, L.trailM / flown);
      let prev = this.ballAt(b, k, b2).clone();
      for (let i = 1; i <= L.trailSeg; i++) {
        const f = i / L.trailSeg;
        const kk = k - kTrail * f;
        if (kk < 0) break;
        const cur = this.ballAt(b, kk, p).clone();
        // A little flicker side to side, more further back.
        cur.addScaledVector(up, Math.sin(this.clock * 31 + i * 1.7 + seedB * 9) * 0.03 * f);
        const w = L.trailW * (1 - f) * (0.85 + 0.15 * Math.sin(this.clock * 40 + i));
        if (f < 0.35) col.copy(hot).lerp(mid, f / 0.35);
        else col.copy(mid).lerp(cool, (f - 0.35) / 0.65);
        this.ribbon.quad(prev, cur, this.toCam, w, col, 2.6 * (1 - f * 0.7), 1);
        prev = cur;
      }
      // Smoke: a thin wisp after the fire, rising and spreading as it fades.
      for (let i = 0; i < L.smokeN; i++) {
        const mBack = L.trailM * 0.7 + ((L.smokeM - L.trailM * 0.7) * i) / L.smokeN;
        const kk = k - mBack / flown;
        if (kk < 0) break;
        const f = i / L.smokeN;
        const sp = this.ballAt(b, kk, p).addScaledVector(up, 0.12 * f + 0.05);
        putF(sp, 0.12 + 0.3 * f, 0.0, 0.3 * (1 - f), (seedB + i * 0.21) % 1);
      }
      // Embers shed along the way: they stray out and fall behind the ball.
      for (let i = 0; i < L.embers; i++) {
        const h1 = hash(b.id * 17 + i), h2 = hash(b.id * 31 + i * 7), h3 = hash(b.id * 13 + i * 3);
        const mBack = 0.2 + h1 * (L.trailM + 0.6);
        const kk = k - mBack / flown;
        if (kk < 0) continue;
        const f = mBack / (L.trailM + 0.8);
        const ep = this.ballAt(b, kk, p).clone();
        ep.addScaledVector(up, (h2 - 0.5) * L.emberStray * f - 0.25 * f * f);
        ep.addScaledVector(this.v1.crossVectors(up, this.toCam).normalize(), (h3 - 0.5) * L.emberStray * f * 1.4);
        const e = (1 - f) * (0.6 + 0.4 * Math.sin(this.clock * 25 + i * 3));
        putG(ep, L.emberSize * (1 - 0.5 * f), 6 * e, 2.4 * e, 0.4 * e);
      }
      // The flame wrapped round the core: a few small ragged puffs that dance, slightly behind.
      for (let i = 0; i < L.puffs; i++) {
        const j = new THREE.Vector3(Math.sin(this.clock * 23 + i * 2.1 + seedB * 7), Math.sin(this.clock * 19 + i * 1.3), Math.cos(this.clock * 21 + i * 2.7)).multiplyScalar(0.045);
        const kk = Math.max(0, k - (0.06 * i) / flown);
        const pp = this.ballAt(b, kk, p).clone().add(j);
        const sz = L.puffSize[0] + (L.puffSize[1] - L.puffSize[0]) * hash(b.id * 7 + i + Math.floor(this.clock * 12));
        putF(pp, sz, 0.97 - i * 0.04, 0.95, (seedB + i * 0.37) % 1);
      }
      // The white-hot core and the glow round it.
      putG(head, L.halo, 1.4 * L.haloA * 3, 0.55 * L.haloA * 3, 0.12 * L.haloA * 3);
      putG(head, L.core, 9, 7.5, 4.5);
      this.lit.push(head);
    }
    // New impacts: a quick flash, the blast (flames, sparks, smoke) and a short, small ground fire.
    for (const im of impacts) {
      if (im.at <= this.lastImpact) continue;
      // (Step 212: one that burst at a balloon or a canoe leaves no fire on the ground.)
      if (im.floor === undefined) this.fire.blaze(this.at(im.p, 0, new THREE.Vector3()), L.groundFireS, L.groundFireSize);
      if (im.breath) continue;
      const on = this.ends.get(im.p);
      if (on?.id) {
        this.fire.burst(on.at, false);
        this.flashes.push({ at: on.at.clone(), t: this.clock });
        this.body?.hit(on.id, on.from);
        continue;
      }
      const high = im.floor === undefined ? 0 : 0.6;
      this.fire.burst(this.at(im.p, 0.15 + high, new THREE.Vector3(), im.floor), !high);
      this.flashes.push({ at: this.at(im.p, 0.4 + high, new THREE.Vector3(), im.floor), t: this.clock });
    }
    if (impacts.length) this.lastImpact = Math.max(this.lastImpact, impacts[impacts.length - 1].at);
    for (const [k, e] of this.ends) if (this.clock - e.seen > 2) this.ends.delete(k);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const fl = this.flashes[i];
      const age = (this.clock - fl.t) / L.flashS;
      if (age >= 1) {
        this.flashes.splice(i, 1);
        continue;
      }
      const e = (1 - age) * (1 - age);
      putG(fl.at, L.flash * (0.6 + 0.4 * age), 5 * e, 2.6 * e, 0.8 * e);
    }
    this.ribbon.finish();
    this.flame.count = nf;
    this.glow.count = ng;
    for (const im of [this.flame, this.glow]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    this.ms = performance.now() - t0;
  }

  /** The fireballs light their surroundings (the shared fire light list). */
  lights(out: FireSource[]): void {
    let k = 0;
    const L = BALL_LOOK.light;
    for (const x of this.lit) out.push({ x: x.x, y: x.y, z: x.z, r: L.r, g: L.g, b: L.b, range: L.range, flicker: 0.25, seed: 50 + k++ * 1.3 });
  }
}
