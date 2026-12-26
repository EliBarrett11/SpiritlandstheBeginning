/**
 * War Fever's look (step 164). She beats her chest twice and each beat runs out over the ground from her as a ring of
 * red heat; then her war cry drives a front of it across the grass to the target. There it rolls out in rings, and
 * every one of hers it reaches catches: two strands of fire run up them from foot to crown and sink in. For as long as
 * it lasts their skin and weapons glow like coals at the edges, beating with their blood (people.ts), sparks rise off
 * them, and every blow they strike leaves a red-hot arc in the air.
 *
 * Drawn with the shared strands (strands.ts); numbers and colours are in WAR_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { WAR_LOOK, lookColour, lookNum } from './spellLooks';
import { Strands } from './strands';
import { R } from './terrainMath';
import type { FireFx } from './fire';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, mix, mx_noise_float, pow, smoothstep, uv, varying, vec3 } = tsl as any;

/** A cast under way: key, her feet, the target, seconds into it, and the cry's flight 0..1. */
export interface WarCast { key: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; k: number }
/** Where it lands: id, centre, radius (m), seconds since. */
export interface WarLand { id: number; at: THREE.Vector3; r: number; t: number }
/** Someone fevered: feet, the way they face, seconds since it took them, seconds left, seconds since their last blow (-1: none lately). */
export interface WarOne { id: number; feet: THREE.Vector3; fwd: THREE.Vector3; t: number; left: number; swing: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

/** When each beat on her chest lands (s into the cast): the clip in the people repo, tools/spells/war.mjs. */
export const WAR_BEATS = [0.38, 0.68] as const;
const FAR_M = 240, LICKS = 520;
const DUST0 = new THREE.Color(0.3, 0.2, 0.13), DUST1 = new THREE.Color(0.2, 0.15, 0.11);
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
/** Seeded 0..1 for one person. */
const seedOf = (id: number): number => { const v = Math.sin(id * 78.233 + 3.1) * 43758.5453; return v - Math.floor(v); };

export class WarFx {
  readonly group = new THREE.Group();
  private readonly licks: { x: THREE.Vector3; v: THREE.Vector3; h: number; age: number; life: number; seed: number }[] = [];
  readonly counts = { points: 0, fevered: 0 };
  private readonly S: Strands;
  private readonly flames: THREE.InstancedMesh;
  private t = 0;

  constructor(private readonly fire: Pick<FireFx, 'puffs'>, private readonly spawn: Spawn, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'war-fever';
    this.S = new Strands('war-fever', { core: lookColour(WAR_LOOK.coreColour), glow: lookColour(WAR_LOOK.glowColour), deep: lookColour(WAR_LOOK.deepColour), coreK: this.num('core'), glowK: this.num('glow'), pace: 1.6 }, 9000);
    this.flames = this.makeFlames();
    this.group.add(this.S.mesh, this.flames);
  }

  private num(k: string): number {
    return lookNum(WAR_LOOK, k);
  }

  private onGround(x: THREE.Vector3, lift: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + this.ground(x.x / l, x.y / l, x.z / l) + lift);
  }

  /** A ring of heat on the ground, g 0..1 through its life; part of a turn when `from`..`to` say so. */
  private ring(at: THREE.Vector3, e1: THREE.Vector3, e2: THREE.Vector3, r: number, wide: number, k: number, seed: number, from = 0, to = 6.283): void {
    const n = r > 3 ? 81 : 49, whole = to - from > 6.2;
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), a = from + (to - from) * f;
      const along = a * Math.max(1, r * 0.55), rr = r + Math.min(0.3, r * 0.08) * (Math.sin(along * 2.1 + seed * 20) * 0.6 + Math.sin(along * 4.7 - this.t * 6) * 0.4);
      this.onGround(this.S.pts[i].copy(at).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0.15);
      this.S.wid[i] = wide * (0.75 + 0.25 * Math.sin(a * 5 + seed * 9));
      this.S.str[i] = k * (whole ? 1 : Math.sin(f * 3.1416)) * (0.7 + 0.3 * Math.sin(a * 4 + seed * 13));
    }
    if (whole) {
      this.S.wid[n - 1] = this.S.wid[0];
      this.S.str[n - 1] = this.S.str[0];
    }
    this.S.ribbon(n, seed, true);
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: WarCast[], lands: WarLand[], people: WarOne[]): void {
    this.t += dt;
    const S = this.S, cam = camera.position, hot = lookColour(WAR_LOOK.glowColour);
    S.begin(camera, this.t);
    for (const c of casts) {
      if (cam.distanceTo(c.feet) > FAR_M) continue;
      const up = c.feet.clone().normalize(), e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1);
      WAR_BEATS.forEach((b, i) => {
        const g = (c.t - b) / 0.55;
        if (g <= 0 || g >= 1) return;
        this.ring(c.feet, e1, e2, 0.4 + 3.4 * (1 - (1 - g) ** 2), 0.3 + 0.4 * g, 0.9 * (1 - g), i * 0.37 + 0.1);
        if (Math.random() < dt * 60) this.spark(c.feet.clone().addScaledVector(e1, rnd(1.4)).addScaledVector(e2, rnd(1.4)), up, 2.2, hot);
      });
      if (c.k <= 0) continue;
      // The cry: a front of arcs, one behind another, running over the grass.
      const far = c.feet.distanceTo(c.to);
      for (let w = 0; w < 4; w++) {
        const k = c.k - w * 0.1;
        if (k <= 0) continue;
        const spread = 0.62 - 0.22 * k;
        this.ring(c.feet, e1, e2, Math.max(0.6, far * k), 0.8 + 1.1 * k, (1 - 0.17 * w) * smooth(0, 0.1, k), w * 0.23 + 0.3, -spread, spread);
      }
      // Low flames and dust along its edge.
      for (let i = 0; i < 9; i++) if (Math.random() < dt * 48) {
        const a = rnd(0.46), x = this.onGround(c.feet.clone().addScaledVector(e1, Math.cos(a) * far * c.k).addScaledVector(e2, Math.sin(a) * far * c.k), 0.15);
        const on = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
        this.flame(x, on.multiplyScalar(5).addScaledVector(up, 1.2 + Math.random()), 0.4 + Math.random() * 0.45);
        if (i < 3) this.spark(x, up, 3, hot);
        if (i === 4) this.fire.puffs(x, 1, 0.3, 0.7, 0.9, DUST0, DUST1, 0.3, 0.3);
      }
    }
    for (const z of lands) {
      if (cam.distanceTo(z.at) > FAR_M) continue;
      const up = z.at.clone().normalize(), e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1);
      for (let w = 0; w < 3; w++) {
        const g = (z.t - w * 0.16) / 0.8;
        if (g > 0 && g < 1) this.ring(z.at, e1, e2, z.r * (0.12 + 0.88 * (1 - (1 - g) ** 2.4)), 0.7 + 1.3 * g, this.num('ring') * (1 - g) ** 1.2 * (1 - 0.25 * w), w * 0.31 + 0.2);
      }
      if (z.t < 0.8) for (let i = 0; i < 10; i++) if (Math.random() < dt * 55) {
        const g = z.t / 0.8, a = Math.random() * 6.283, r = z.r * (0.12 + 0.88 * (1 - (1 - g) ** 2.4)), out = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
        const x = this.onGround(z.at.clone().addScaledVector(out, r), 0.15);
        this.flame(x, out.multiplyScalar(4 * (1 - g)).addScaledVector(up, 1 + Math.random()), (0.34 + Math.random() * 0.42) * (1 - 0.5 * g));
        if (i < 4) this.spark(x, up, 3.2, hot);
      }
    }
    let n = 0;
    for (const p of people) {
      n++;
      const d = cam.distanceTo(p.feet);
      if (d > 160) continue;
      const up = p.feet.clone().normalize(), e1 = p.fwd.clone().addScaledVector(up, -p.fwd.dot(up)).normalize(), e2 = up.clone().cross(e1), seed = seedOf(p.id);
      // It catches: two strands of fire wind up them and sink in.
      const g = (p.t - seed * 0.15) / 0.85;
      if (g > 0 && g < 1) for (let s = 0; s < 2; s++) {
        const m = 26, head = 1 - (1 - g) ** 1.7, tail = Math.max(0, head * 1.5 - 0.72);
        for (let i = 0; i < m; i++) {
          const f = tail + (head - tail) * (i / (m - 1)), a = f * 8 + s * 3.14 + seed * 6.28, r = 0.5 - 0.2 * f;
          S.pts[i].copy(p.feet).addScaledVector(up, 0.08 + f * 1.95).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
          S.wid[i] = 0.15 * Math.max(1, d / 45) * (0.5 + 0.5 * Math.sin((i / (m - 1)) * 3.14));
          S.str[i] = Math.sin((i / (m - 1)) * 3.1416) * (1 - smooth(0.75, 1, g));
        }
        S.ribbon(m, seed + s * 0.5);
      }
      // A blow: a red-hot arc before them, fading at its tail.
      if (p.swing >= 0.05 && p.swing < 0.45 && d < 110) {
        const q = (p.swing - 0.05) / 0.4, m = 20, flip = seed > 0.5 ? 1 : -1, head = smooth(0, 0.45, q), tail = Math.max(0, q * 1.5 - 0.5);
        for (let i = 0; i < m; i++) {
          const f = tail + (head - tail) * (i / (m - 1)), a = (1.15 - 2.3 * f) * flip;
          S.pts[i].copy(p.feet).addScaledVector(up, 1.75 - 0.95 * f + 0.15 * Math.sin(f * 3.14)).addScaledVector(e1, Math.cos(a) * 1.05).addScaledVector(e2, Math.sin(a) * 1.05);
          S.wid[i] = 0.17 * (0.35 + 0.65 * (i / (m - 1)));
          S.str[i] = (i / (m - 1)) ** 1.4 * (1 - q) ** 0.7;
        }
        S.ribbon(m, seed + 0.3);
      }
      // Small flames run up off their backs and shoulders.
      if (d < 120 && Math.random() < dt * this.num('burns') * (0.35 + 0.65 * smooth(0, 4, p.left)))
        this.flame(p.feet.clone().addScaledVector(up, 0.75 + Math.random() * 0.85).addScaledVector(e1, -0.12 + rnd(0.14)).addScaledVector(e2, rnd(0.24)), up.clone().multiplyScalar(0.7).addScaledVector(e1, -0.5), 0.14 + Math.random() * 0.14);
      if (d < 100 && Math.random() < dt * this.num('sparks') * (0.35 + 0.65 * smooth(0, 4, p.left)))
        this.spark(p.feet.clone().addScaledVector(up, 0.7 + Math.random() * 0.9).addScaledVector(e1, rnd(0.25)).addScaledVector(e2, rnd(0.25)), up, 1.1, hot);
    }
    this.lick(dt, camera);
    this.counts.points = S.n;
    this.counts.fevered = n;
    S.end();
  }

  /** A tongue of flame starts at x: h metres tall, moving with v. */
  private flame(x: THREE.Vector3, v: THREE.Vector3, h: number): void {
    if (this.licks.length < LICKS) this.licks.push({ x: x.clone(), v: v.clone(), h: h * 2.6, age: 0, life: 0.35 + Math.random() * 0.3, seed: Math.random() });
  }

  /** The tongues lick upward, waver and tear off: upright squares turned to the camera, their shape made by noise. */
  private lick(dt: number, camera: THREE.Camera): void {
    const M = this.flames, info = M.geometry.getAttribute('fL') as THREE.InstancedBufferAttribute, up = new THREE.Vector3(), side = new THREE.Vector3(), to = new THREE.Vector3(), at = new THREE.Vector3(), m = new THREE.Matrix4();
    let n = 0;
    for (let k = this.licks.length - 1; k >= 0; k--) {
      const f = this.licks[k];
      f.age += dt;
      if (f.age >= f.life) {
        this.licks.splice(k, 1);
        continue;
      }
      f.v.multiplyScalar(Math.max(0, 1 - 3 * dt));
      f.x.addScaledVector(f.v, dt);
      up.copy(f.x).normalize();
      to.copy(camera.position).sub(f.x);
      side.copy(up).cross(to).normalize();
      to.copy(side).cross(up);
      const w = f.h * 0.75;
      m.makeBasis(side.multiplyScalar(w), at.copy(up).multiplyScalar(f.h), to);
      m.setPosition(at.copy(f.x).addScaledVector(up, f.h * 0.42 - 0.15));
      M.setMatrixAt(n, m);
      info.setXY(n++, f.age / f.life, f.seed);
    }
    M.count = n;
    M.visible = n > 0;
    M.instanceMatrix.needsUpdate = info.needsUpdate = true;
  }

  private makeFlames(): THREE.InstancedMesh {
    const g = new THREE.PlaneGeometry(1, 1), mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const info = new THREE.InstancedBufferAttribute(new Float32Array(LICKS * 2), 2);
    info.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('fL', info);
    const I: N = varying(attribute('fL', 'vec2')), p: N = uv(), y: N = p.y, age: N = I.x, seed: N = I.y;
    const run: N = age.mul(1.9), n1: N = mx_noise_float(vec3(p.x.mul(2.2).add(seed.mul(37)), y.mul(2.4).sub(run), seed.mul(19)));
    const n2: N = mx_noise_float(vec3(p.x.mul(6).add(seed.mul(71)), y.mul(5).sub(run.mul(2.2)), seed.mul(53)));
    // A tongue: round at its foot, drawn to a point, bent about more the higher it goes.
    const x: N = p.x.sub(0.5).mul(2).add(n1.mul(y).mul(1.15)).abs();
    const half: N = pow(y.oneMinus().max(0), float(0.75)).mul(smoothstep(-0.05, 0.22, y)).mul(0.72);
    const body: N = half.sub(x).add(n2.mul(0.2)).sub(age.mul(age).mul(0.55).mul(y.add(0.35)));
    const thick: N = smoothstep(0, 0.3, body).mul(smoothstep(0, 0.08, y));
    const c = lookColour(WAR_LOOK.flameCore), f = lookColour(WAR_LOOK.flameColour), d = lookColour(WAR_LOOK.deepColour);
    const hot: N = smoothstep(0.12, 0.5, body).mul(y.oneMinus().max(0));
    mat.colorNode = mix(mix(vec3(d.r, d.g, d.b), vec3(f.r, f.g, f.b), smoothstep(0.02, 0.32, body)), vec3(c.r, c.g, c.b), hot).mul(hot.mul(hot).mul(1.8).add(1)).mul(lookNum(WAR_LOOK, 'flame'));
    mat.opacityNode = thick.mul(0.92).mul(smoothstep(1, 0.75, age));
    mat.name = 'war-fever-flames';
    const M = new THREE.InstancedMesh(g, mat, LICKS);
    M.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    M.name = mat.name;
    M.frustumCulled = false;
    M.renderOrder = 5;
    M.count = 0;
    M.visible = false;
    return M;
  }

  private spark(x: THREE.Vector3, up: THREE.Vector3, rise: number, col: THREE.Color): void {
    this.spawn(x.addScaledVector(up, 0.1), up.clone().multiplyScalar(rise * (0.6 + 0.6 * Math.random())).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))), 0.5 + Math.random() * 0.5, 0.028 + Math.random() * 0.015, 0, col.clone().multiplyScalar(2.2), 1, 0.4);
  }
}
