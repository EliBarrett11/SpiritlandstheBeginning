/**
 * Last Gathering's look (steps 167 and 262). She calls with her staff held up in both hands: a sign burns itself into
 * the ground round her, earth and stones lose their weight, and threads of ember light twist into a rope that goes up
 * into an eye that opens in the sky. Then the staff comes down and everyone in the world is torn away as a comet
 * (stepFx.ts), up and out through another eye between the villages. Under it great standing stones break out of the
 * ground one after another, their broken tops hanging over them; fire climbs in their carved channels, the floor's
 * signs draw in from the stones to the middle, and a wall of fire closes the ring: nobody leaves. When the fight has
 * gone on too long all of it burns red and high and lightning jumps from stone to stone. When one tribe is left the
 * light runs in to the middle and goes up in one last pillar that tears the eye open; the stones sink back.
 *
 * The stones are cut from noise with the ground's own rock textures (watcherHeads.ts); numbers and colours are in
 * GATHER_LOOK (spellLooks.ts), its times in gatherRun.ts, the sky in gatherSky.ts, the ground in gatherGround.ts.
 * Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { Blast } from './blast';
import { Debris } from './debris';
import { Shell, Strokes } from './fireGround';
import type { FireSource } from './fireLight';
import { Sign, wallMaterial, wallShape } from './gatherGround';
import { BURST, CALL_S, FLY, HIGH, RISE, SINK, WIDE, beam, curtain, eyeCall, eyeOver, fill, floor, inrush, left, pillar, reach, risen, rope, sigil, smooth, starts, sunk, torn } from './gatherRun';
import { EYES, GatherSky } from './gatherSky';
import { landUnder } from './landUnder';
import { shakeGate } from './shakeGate';
import { GATHER_LOOK, lookColour, lookNum } from './spellLooks';
import { spellSight } from './spellSight';
import { Strands } from './strands';
import { R, valueNoise } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import { noise3, stoneMaterial } from './watcherHeads';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, dot, float, mix, normalLocal, positionGeometry, positionLocal, smoothstep, uniform, vec3 } = tsl as any;

/** Her call: key, her feet, seconds into it, and how far along 0..1. */
export interface GatherCast { key: number; feet: THREE.Vector3; t: number; k: number }
/** The ring: its middle, radius (m), seconds since it rose, seconds since it was decided (-1: still on), and how hard it wears them down 0..1. */
export interface GatherRing { id: number; at: THREE.Vector3; r: number; t: number; ended: number; wear: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const SHAPES = 5, STONES = 26, CAPS = 180, CALM = new THREE.Vector4();
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/**
 * One standing stone (metres; its foot at the origin, +z the face toward the ring's middle): a tall, tapering, slightly
 * leaning slab, chipped at its edges and broken unevenly across the top, with a channel winding up its inner face.
 */
export function gatherStone(seed: number): THREE.BufferGeometry {
  const H = 4.1 + ((seed * 37) % 11) * 0.12, W = 0.84 + ((seed * 13) % 7) * 0.035, D = 0.44 + ((seed * 7) % 5) * 0.03;
  const g = new THREE.BoxGeometry(2, 1, 2, 22, 64, 10), p = g.attributes.position as THREE.BufferAttribute;
  const carve = new Float32Array(p.count), glow = new Float32Array(p.count);
  const vn = (x: number, y: number, z: number): number => valueNoise(x + seed * 9.7, y + seed * 3.1, z + 5.3) - 0.5;
  const lean = ((seed * 29) % 9 - 4) * 0.012;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), z = p.getZ(i);
    const f = p.getY(i) + 0.5;
    // Corners worn round: from the square toward a superellipse, more at the top.
    const pw = 5 - 2.2 * f, l = (Math.abs(x) ** pw + Math.abs(z) ** pw) ** (1 / pw), top = f > 0.999, box = Math.max(Math.abs(x), Math.abs(z), 1e-4);
    if (l > 1e-4) { x *= box / l; z *= box / l; }
    const taper = (1.12 - 0.38 * f ** 1.7) * (1 + 0.1 * Math.sin(f * 5 + seed));
    // The break across the top: higher at one side.
    const cut = 1 - 0.09 * (0.5 + 0.5 * Math.sin(x * 1.6 + seed * 2.1)) - 0.07 * (vn(x * 2, z * 2, 1) + 0.5);
    const y = -0.8 + (H + 0.8) * Math.min(f, 1) * (f > 0.5 ? 1 - (1 - cut) * ((f - 0.5) * 2) : 1);
    let px = x * W * taper, pz = z * D * taper;
    const big = vn(px * 1.3, y * 1.1, pz * 1.3) * 0.26 + vn(px * 4.1, y * 3.4, pz * 4.1) * 0.09 + vn(px * 11, y * 9, pz * 11) * 0.03;
    const n = Math.hypot(px, pz) || 1;
    // (The broken top is the same outline drawn in to its middle, or it would stand out like a cap.)
    const e = top ? Math.min(1, box) : 1;
    px += (px / n) * big * e; pz += (pz / n) * big * e;
    // The channel: a line that winds up the inner face, branching at three heights into short arms.
    if (z > 0.5 && y > 0.35 && y < H * 0.86) {
      const c = 0.17 * Math.sin(y * 2.3 + seed) + 0.06 * Math.sin(y * 6.1);
      let d = Math.abs(px - c);
      for (let b = 0; b < 3; b++) {
        const yb = H * (0.24 + 0.2 * b), side = (b + seed) % 2 ? 1 : -1, along = (px - c) * side;
        if (along > 0 && along < 0.34) d = Math.min(d, Math.abs(y - yb - along * 0.9) * 0.75);
      }
      const w = 1 - Math.min(1, d / 0.055);
      const s = Math.max(0, w);
      pz -= 0.05 * Math.min(1, s * 1.6);
      carve[i] = Math.min(1, Math.max(0, 1 - d / 0.1)) * 0.8;
      glow[i] = s;
    }
    p.setXYZ(i, px + lean * y * y * 0.6, y, pz);
  }
  g.setAttribute('carve', new THREE.BufferAttribute(carve, 1));
  g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  g.computeVertexNormals();
  return g;
}

/** A piece broken off a stone's top: a lump with flat faces (half a metre about its middle). */
function shard(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 2), p = g.attributes.position as THREE.BufferAttribute, q = V();
  const cuts = [V(0.3, 1, 0.1), V(-0.4, -1, 0.2), V(1, 0.15, 0.2), V(-0.9, 0.3, -0.3), V(0.1, 0.2, 1), V(0.2, -0.3, -1), V(0.7, -0.6, 0.6)].map((n) => n.normalize());
  for (let i = 0; i < p.count; i++) {
    q.fromBufferAttribute(p, i);
    // (Cut by seven planes at different depths: chipped, not round.)
    cuts.forEach((n, k) => { const d = q.dot(n) - (0.3 + 0.045 * (k % 3)); if (d > 0) q.addScaledVector(n, -d); });
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
}

interface Stone { m: THREE.Mesh; foot: THREE.Vector3; up: THREE.Vector3; t0: number; h: number; s: number; own: number; out: boolean; still: boolean; gone: boolean }

export class GatherFx {
  readonly group = new THREE.Group();
  /** How much the day darkens (0..1) while she calls and while it is on. */
  gloom = 0;
  /** How hard the picture shakes now (m). */
  shake = 0;
  /** The fronts that press the grass down and bend the picture (blast.ts). */
  readonly blasts: Blast[] = [];
  readonly counts = { stones: 0, eyes: 0 };
  private readonly S: Strands;
  private readonly sky = new GatherSky();
  private readonly signs: Sign[];
  private readonly debris: Debris;
  private readonly shell = new Shell();
  private readonly strokes = new Strokes();
  private readonly caps: THREE.InstancedMesh;
  private readonly uGlow = uniform(0);
  private readonly uFill = uniform(0);
  private readonly uT = uniform(0);
  private readonly uWall = uniform(new THREE.Vector4());
  private readonly uWear = uniform(0);
  private ring: THREE.Group | null = null;
  private stones: Stone[] = [];
  private shapes: THREE.BufferGeometry[] | null = null;
  private ringId = -1;
  private burst = false;
  private fell = false;
  private t = 0;
  private warm = false;
  private readonly cam = V();
  /** Her last call: where, how long ago it ended (s; below 0: still at it). */
  private called: { feet: THREE.Vector3; c: number; after: number; hung: number; key: number } | null = null;
  private flash = 0;
  private readonly flashAt = V();
  private next = 1;
  private arcs: { pts: THREE.Vector3[]; k: number }[] = [];
  private owed = 0;

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly tex: TerrainTextures | null,
    private readonly dayAt: (p: THREE.Vector3) => number = () => 1,
  ) {
    this.group.name = 'last-gathering';
    this.S = new Strands('last-gathering', { core: lookColour(GATHER_LOOK.coreColour), glow: lookColour(GATHER_LOOK.lightColour), deep: lookColour(GATHER_LOOK.deepColour), coreK: this.num('core'), glowK: this.num('glow'), pace: 1.9 }, 4000);
    this.signs = [new Sign('gather-sigil', 9, ground, 40), new Sign('gather-floor', 38, ground, 76)];
    this.debris = new Debris('gather', new THREE.Color(0.075, 0.056, 0.04), new THREE.Color(0.3, 0.25, 0.19), new THREE.Color(0.12, 0.17, 0.05), lookColour(GATHER_LOOK.lightColour).clone().multiplyScalar(0.7), ground);
    // The broken tops: grey stone with fire in their undersides.
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 }), g: N = noise3(positionGeometry.mul(5)), f: N = noise3(positionGeometry.mul(17));
    mat.colorNode = mix(vec3(0.12, 0.11, 0.1), vec3(0.34, 0.31, 0.27), g.mul(0.65).add(f.mul(0.35)));
    mat.emissiveNode = mix(this.c3('lightColour'), this.c3('wearColour'), this.uWear).mul(smoothstep(-0.1, -0.42, positionGeometry.y.add(g.sub(0.5).mul(0.35)))).mul(this.uGlow).mul(0.7);
    mat.name = 'gathering-caps';
    this.caps = new THREE.InstancedMesh(shard(), mat, CAPS);
    this.caps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.caps.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.caps.count = 1; this.caps.visible = false; this.caps.frustumCulled = false; this.caps.castShadow = true; this.caps.name = 'gathering-caps';
    this.group.add(this.S.mesh, this.sky.group, ...this.signs.map((x) => x.sheet.mesh), this.debris.group, this.shell.mesh, this.strokes.mesh, this.caps);
  }

  /**
   * Builds one stone and the curtain while the game loads and keeps them, so the warm-up can build their pipelines (a
   * ring's own materials go with it, and the pipelines with the last of them). Returned to be hidden after the first frames.
   */
  prepare(): THREE.Object3D[] {
    this.ready(true);
    if (this.ring || this.group.getObjectByName('gathering-kept')) return [];
    this.build(new THREE.Vector3(0, R, 0), 10);
    const kept = this.ring! as THREE.Group;
    kept.remove(...this.stones.slice(1).map((s) => s.m));
    kept.name = 'gathering-kept';
    this.ring = null;
    this.stones = [];
    return [kept];
  }

  /** The rest of it is drawn unseen in the first frames too (on), and then not (off). */
  ready(on: boolean): void {
    this.warm = on;
    this.sky.prepare(on);
    this.caps.visible = this.shell.mesh.visible = on;
    for (const x of this.signs) x.sheet.mesh.visible = on;
    for (const m of this.debris.group.children) m.visible = on;
  }

  private num(k: string): number { return lookNum(GATHER_LOOK, k); }
  private c3(k: string): N { const c = lookColour(GATHER_LOOK[k]); return vec3(c.r, c.g, c.b); }

  private lift(x: THREE.Vector3, h: number): THREE.Vector3 {
    const l = x.length() || 1;
    return x.setLength(R + this.ground(x.x / l, x.y / l, x.z / l) + h);
  }
  private frame(at: THREE.Vector3): [THREE.Vector3, THREE.Vector3, THREE.Vector3] {
    const up = at.clone().normalize(), e1 = V(0.31, 0.87, 0.38).cross(up).normalize();
    return [up, e1, up.clone().cross(e1)];
  }
  private felt(p: THREE.Vector3): number { return Math.max(0, Math.min(1, (200 - this.cam.distanceTo(p)) / 120)) * shakeGate.felt(p); }
  private jolt(p: THREE.Vector3, k: number): void { this.shake = Math.max(this.shake, k * this.felt(p)); }
  private lamp(src: FireSource[], p: THREE.Vector3, k: number, range: number, seed: number, red: number): void {
    if (k > 0.5) src.push({ x: p.x, y: p.y, z: p.z, r: k, g: k * (0.4 - 0.26 * red), b: k * (0.1 - 0.05 * red), range, flicker: 0.16, seed });
  }

  /** The stones and the wall of fire between them, for a ring of radius r round `at`. */
  private build(at: THREE.Vector3, r: number): void {
    const G = new THREE.Group(), [, e1, e2] = this.frame(at);
    this.shapes ??= Array.from({ length: SHAPES }, (_, i) => gatherStone(i + 1));
    const mat = this.tex ? stoneMaterial(this.tex, this.uGlow) : new THREE.MeshStandardNodeMaterial({ color: 0x6b655a, roughness: 0.95 });
    // Fire climbs in the channels from the ground up, white where it is newest, and flickers as it stands.
    const y: N = positionLocal.y, front: N = float(-0.4).add(this.uFill.mul(6.4)), wet: N = smoothstep(front, front.sub(0.5), y), young: N = smoothstep(0.8, 0, front.sub(y)).mul(wet);
    const flick: N = noise3(vec3(y.mul(1.6).sub(this.uT.mul(1.7)), positionLocal.x.mul(2), this.uT.mul(0.4))).mul(0.7).add(0.6);
    // (Their feet are lit by the wall and the floor beside them.)
    const foot: N = smoothstep(2.4, 0, y).mul(dot(normalLocal, vec3(0, 0, 1)).mul(0.35).add(0.65)).mul(this.uWall.x).mul(0.05);
    mat.emissiveNode = mix(mix(this.c3('lightColour'), this.c3('wearColour'), this.uWear), this.c3('coreColour'), young.mul(0.8)).mul(attribute('glow', 'float').mul(wet).mul(flick.add(young.mul(1.6))).mul(this.uGlow).add(foot));
    mat.name = 'gathering-stone';
    const n = Math.max(STONES, Math.round((Math.PI * 2 * r) / 4.6));
    this.stones = [];
    for (let k = 0; k < n; k++) {
      const j = (k * 7919) % 101 / 101 - 0.5, a = ((k + j * 0.25) / n) * Math.PI * 2, rr = r + 0.6 + j * 0.5;
      const foot = this.lift(at.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0), u = foot.clone().normalize();
      const m = new THREE.Mesh(this.shapes[(k * 3) % SHAPES], mat), z = at.clone().sub(foot);
      z.addScaledVector(u, -z.dot(u)).normalize();
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u.clone().cross(z), u, z));
      m.rotateY(j * 0.35);
      // (Every fifth or so stands much taller than its neighbours.)
      const s = this.num('stoneSize') * (0.86 + 0.24 * (((k * 31) % 17) / 17) + (k % 5 === 2 ? 0.26 : 0)), sy = s * (0.94 + ((k * 13) % 7) * 0.03);
      m.scale.set(s, sy, s);
      m.castShadow = m.receiveShadow = true;
      G.add(m);
      // They come up one after another, both ways round from the far side.
      this.stones.push({ m, foot, up: u, t0: starts(k, n), h: 4.7 * sy, s, own: ((k * 41) % 23) / 23, out: false, still: false, gone: false });
    }
    const wall = new THREE.Mesh(wallShape(r + 0.2, (a, out) => this.lift(at.clone().addScaledVector(e1, Math.cos(a) * (r + 0.2 + out)).addScaledVector(e2, Math.sin(a) * (r + 0.2 + out)), -0.15)), wallMaterial(this.uWall, this.uT));
    wall.frustumCulled = false;
    wall.renderOrder = 4;
    G.add(wall);
    this.group.add(G);
    this.ring = G;
  }

  private clear(): void {
    if (!this.ring) return;
    this.group.remove(this.ring);
    this.ring.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      (m.material as THREE.Material).dispose();
      if (!this.shapes!.includes(m.geometry)) m.geometry.dispose();
    });
    this.ring = null;
    this.stones = [];
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: GatherCast[], ring: GatherRing | null, src: FireSource[] = []): void {
    this.t += dt;
    this.uT.value = this.t;
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    this.shake = 0;
    this.blasts.length = 0;
    this.shell.mesh.visible = this.warm;
    for (const x of this.signs) x.sheet.mesh.visible = this.warm;
    this.sky.begin(this.t);
    this.strokes.begin();
    this.counts.eyes = 0;
    let gloom = 0;
    this.flash *= Math.exp(-dt * 7);
    this.S.begin(camera, this.t);
    for (const c of casts) gloom = Math.max(gloom, this.call(c, dt, src));
    this.S.end();
    this.afterCall(casts, dt, src);
    if (ring && ring.id !== this.ringId) {
      this.clear();
      this.ringId = ring.id;
      this.burst = ring.ended > BURST + 0.5;
      this.fell = ring.t > FLY + 0.5;
      if (ring.ended < SINK) {
        this.build(ring.at, ring.r);
        for (const s of this.stones) { s.out = ring.t > s.t0 + 0.3; s.still = ring.t > s.t0 + RISE + 0.3; }
      }
    }
    if (!ring && this.ring) this.clear();
    if (ring && this.ring) {
      gloom = Math.max(gloom, this.stand(ring, dt, src));
      if (ring.ended > SINK) this.clear();
    } else this.caps.visible = this.warm;
    for (const a of this.arcs) { this.strokes.line(a.pts, 0.16, a.k, this.cam); a.k *= Math.exp(-dt * 11); }
    this.arcs = this.arcs.filter((a) => a.k > 0.03);
    this.strokes.finish(this.warm);
    this.debris.day = 0.07 + 0.93 * this.dayAt(ring?.at ?? this.called?.feet ?? this.cam) * (1 - 0.4 * this.gloom);
    this.debris.update(dt, camera);
    this.gloom += (gloom - this.gloom) * (1 - Math.exp(-dt * 1.6));
    this.counts.stones = this.stones.length;
  }

  /** The eye in the sky over a spot. */
  private eye(i: number, at: THREE.Vector3, up: THREE.Vector3, e1: THREE.Vector3, wide: number, hole: number, whole: number, light: number, red: number, top: number): void {
    if (i >= EYES || whole <= 0.02) return;
    this.counts.eyes++;
    const mid = at.clone().addScaledVector(up, HIGH), f = this.flashAt.clone().sub(mid), deep = V().crossVectors(e1, up);
    const own = this.flash > 0.02 && f.length() < 40 ? new THREE.Vector4(f.dot(e1), f.dot(up), f.dot(deep), this.flash) : CALM;
    this.sky.put(i, { at: mid, up, e1, wide, hole, whole, light, red, day: this.dayAt(at) * (1 - 0.35 * this.gloom), seed: i * 0.37, top, flash: own }, this.cam);
  }

  /** Fire flickers inside the cloud now and then. */
  private flicker(at: THREE.Vector3, up: THREE.Vector3, e1: THREE.Vector3, e2: THREE.Vector3, dt: number, often: number): void {
    this.next -= dt * often;
    if (this.next > 0) return;
    this.next = 0.3 + Math.random() * 1.6;
    const a = Math.random() * 6.283, r = 6 + Math.random() * 15;
    this.flash = 0.6 + Math.random() * 0.9;
    this.flashAt.copy(at).addScaledVector(up, HIGH - 1).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
  }

  /** She calls: the sign, what floats, the threads and the rope, the eye that opens over her. Returns how dark it gets. */
  private call(c: GatherCast, dt: number, src: FireSource[]): number {
    const [up, e1, e2] = this.frame(c.feet), seen = spellSight.sees(c.feet), S = this.S, light = lookColour(GATHER_LOOK.lightColour);
    if (this.called?.key !== c.key) this.called = { feet: c.feet.clone(), c: c.t, after: -1, hung: 0, key: c.key };
    const own = this.called;
    own.feet.copy(c.feet); own.c = c.t; own.after = -1;
    if (!seen) return smooth(0.5, 3.5, c.t);
    const near = c.t > CALL_S - 0.7 ? smooth(CALL_S - 0.7, CALL_S, c.t) : 0;
    this.signs[0].put(c.feet, 7.6, sigil(c.t), 0, 0.85 + 0.9 * near, this.t);
    this.eye(0, c.feet, up, e1, 6 + 19 * eyeCall(c.t), 0.6 + 2.6 * eyeCall(c.t), eyeCall(c.t), 0.25 + 0.95 * reach(c.t) + 0.8 * near, 0, 0.3);
    this.sky.shaft(0, this.lift(c.feet.clone(), 0), up, 2.7, HIGH, 0.5 * reach(c.t) + 0.7 * near, 0, near, this.dayAt(this.cam));
    if (c.t > 2) this.flicker(c.feet, up, e1, e2, dt, 1.2);
    // Earth and stones lose their weight, more and more of them; all of it drops as the staff comes down.
    const want = Math.floor(46 * smooth(0.7, 4, c.t));
    if (want > own.hung) { this.debris.hang(c.feet, 6.5, want - own.hung, 2.6, Math.max(0.2, CALL_S - c.t), 5); own.hung = want; }
    if (Math.random() < dt * 9 * c.k) this.debris.skirt(c.feet, 6.8, 1, -2.2, 0.8, 0.35);
    this.jolt(c.feet, this.num('callShake') * smooth(1, CALL_S, c.t));
    const lamp = c.feet.clone().addScaledVector(up, 3);
    this.lamp(src, lamp, 26 * sigil(c.t) + 60 * near, 20, 3.1, 0);
    // Threads from the ground round her, up and together into one rope, on into the eye.
    const k = rope(c.t), top = 2.6 + (HIGH - 1) * reach(c.t);
    for (let s = 0; s < 18; s++) {
      // (Each creeps in along the ground, winding, then climbs close about her and joins the rope over her head.)
      const n = 84, h1 = (s * 0.618) % 1, h2 = (s * 0.7549 + 0.3) % 1, r0 = 5.5 + 4.5 * h1, inn = 1.15 + 0.35 * h2, G = 0.42;
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), a0 = (s / 18) * 6.2832 + h2 * 0.3 + this.t * 0.35;
        if (f < G) {
          const q = f / G, from = 1 - smooth(0, 1.9, c.t), rr = inn + (r0 - inn) * (1 - q) ** 1.5, a = a0 + 2.4 * q * q + 0.16 * Math.sin(q * 9 + s * 2.1 + this.t * 1.3);
          this.lift(S.pts[i].copy(c.feet).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr), 0.07 + 0.1 * q * q);
          S.wid[i] = 0.05 + 0.07 * q;
          // (They start far out and run in.)
          S.str[i] = Math.min(1, q * 3) * (1 - smooth(1 - from, 1 - from + 0.12, q));
        } else {
          // (In the end the rope opens like a flower into the eye.)
          const q = (f - G) / (1 - G), h = q * q * top * k + 0.17, close = smooth(1.2, 5, h), wide = smooth(HIGH - 13, HIGH, h);
          const a = a0 + 2.4 + 0.16 * Math.sin(9 + s * 2.1 + this.t * 1.3) + h * 0.75 * (1 - 0.55 * close), rr = inn * (1 - close) + (0.2 + 0.13 * Math.sin(h * 0.7 + s * 2 - this.t * 3)) * close + 3 * wide * wide;
          S.pts[i].copy(c.feet).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr).addScaledVector(up, h);
          S.wid[i] = 0.1 + 0.05 * close + h * 0.004;
          S.str[i] = k * (1 - smooth(0.82, 1, q));
        }
      }
      S.ribbon(n, s * 0.137);
    }
    if (Math.random() < dt * 70 * k) {
      const x = c.feet.clone().addScaledVector(e1, rnd(5)).addScaledVector(e2, rnd(5));
      this.spawn(this.lift(x, 0.1), up.clone().multiplyScalar(2.5 + Math.random() * 4).addScaledVector(c.feet.clone().sub(x), 0.4), 1.4, 0.045, 0, light.clone().multiplyScalar(2), 0.3, 0);
    }
    return smooth(0.5, 3.5, c.t);
  }

  /** The staff comes down: a front runs out over the land, the sign blazes and dies, the eye over her draws shut. */
  private afterCall(casts: GatherCast[], dt: number, src: FireSource[]): void {
    const o = this.called;
    if (!o || casts.some((c) => c.key === o.key)) return;
    if (o.after < 0) {
      // (Only a call that was finished; one broken off just fades.)
      if (o.c < CALL_S - 0.25) { this.called = null; return; }
      o.after = 0;
    }
    o.after += dt;
    if (o.after > 2.6) { this.called = null; return; }
    if (!spellSight.sees(o.feet)) return;
    const [up, e1] = this.frame(o.feet), t = o.after, out = 1 - smooth(0.2, 1.9, t);
    if (t - dt <= 0) { this.debris.skirt(o.feet, 2.4, 30, 15, 1.5, 0.9); this.debris.burst(o.feet, 2, 16, 10, 7, 5, 4, 1.4); this.jolt(o.feet, this.num('slamShake')); }
    this.jolt(o.feet, this.num('slamShake') * Math.exp(-t * 4));
    this.signs[0].put(o.feet, 7.6, 1, 0, 2.6 * Math.exp(-t * 2.2) * out + 0.02, this.t);
    this.eye(0, o.feet, up, e1, 25, 3.2 + 9 * smooth(0, 0.8, t), out, 1.9 * Math.exp(-t * 1.2), 0, 0.3);
    this.sky.shaft(0, this.lift(o.feet.clone(), 0), up, 2.7 + 2 * t, HIGH, 2.4 * Math.exp(-t * 2.4), 0, 1, this.dayAt(this.cam));
    this.lamp(src, o.feet.clone().addScaledVector(up, 3), 130 * Math.exp(-t * 3), 30, 3.1, 0);
    this.blasts.push({ at: o.feet.clone(), crater: 0, burn: 0, front: 26 * t, push: Math.max(0, 1 - t / 1.5), bend: 0.9 * Math.max(0, 1 - t / 0.9) });
    this.shell.put(o.feet, 1 + 24 * t, 0.45 * Math.max(0, 1 - t / 0.7));
  }

  /** The ring while it stands and as it ends. Returns how dark it is. */
  private stand(ring: GatherRing, dt: number, src: FireSource[]): number {
    const over = ring.ended >= 0, d = over ? ring.ended : -1, t = ring.t, [up, e1, e2] = this.frame(ring.at), seen = spellSight.sees(ring.at);
    const wear = over ? (this.uWear.value as number) : ring.wear, on = curtain(t), rest = left(d), rush = over ? inrush(d) : 0;
    this.uWear.value = wear;
    this.uFill.value = fill(t);
    this.uGlow.value = this.num('stoneGlow') * (0.86 + 0.14 * Math.sin(this.t * 2.4)) * (1 + 0.5 * wear) * (over ? (1 + 1.2 * rush) * (1 - smooth(BURST, BURST + 1.6, d)) : 1);
    this.uWall.value.set(on * rest * this.num('curtain') * (1 + 0.35 * wear), 1.7 + 0.5 * Math.sin(this.t * 0.7) * 0.4 + 3.4 * wear + 5 * smooth(1.5, 2.1, t) * (1 - smooth(2.1, 3.4, t)), wear, this.dayAt(ring.at));
    // The stones and what hangs over them.
    let n = 0;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), X = V();
    const land = landUnder(this.ground, up);
    this.debris.colour(new THREE.Color(land.dust[0], land.dust[1], land.dust[2]));
    for (const s of this.stones) {
      const out = risen(t, s.t0), down = over ? sunk(d, s.own) : 0;
      s.m.position.copy(s.foot).addScaledVector(s.up, -(s.h + 0.7) * (1 - out) - (s.h + 0.7) * down);
      s.m.visible = out > 0 && down < 1;
      if (seen && !s.out && t >= s.t0) {
        s.out = true;
        this.debris.burst(s.foot, 1.5, 6, 3, 7, 7, 3, 1.5);
        this.jolt(s.foot, this.num('stoneShake'));
        for (let i = 0; i < 7; i++) this.spawn(this.lift(s.foot.clone().add(V(rnd(0.8), rnd(0.8), rnd(0.8))), 0.2), s.up.clone().multiplyScalar(4 + Math.random() * 5).add(V(rnd(2.4), rnd(2.4), rnd(2.4))), 1, 0.06, 0, lookColour(GATHER_LOOK.lightColour).clone().multiplyScalar(2), 0.1, -9);
      }
      if (seen && !s.still && t >= s.t0 + RISE) { s.still = true; this.debris.skirt(s.foot, 1.2, 5, 5, 1.1, 0.7); }
      if (seen && down > 0.02 && down < 0.9 && Math.random() < dt * 7) this.debris.skirt(s.foot, 1, 1, 2.4, 1, 0.6);
      // Its broken top: two or three pieces that hang over it, turn and breathe; at the end they drop.
      const age = t - s.t0 - RISE * 0.7, drop = over ? Math.max(0, d - BURST - 0.5 * s.own) : 0;
      if (age > 0 && down < 1) for (let j = 0; j < (s.own > 0.45 ? 3 : 2) && n < CAPS; j++) {
        const h = ((s.own * 17 + j * 5.3) % 1), up0 = [0.5, 1.28, 1.86][j] * (0.85 + 0.3 * h) * s.s, y = s.h * 0.93 + up0 * smooth(0, 0.9 + 0.3 * j, age) * (1 + 0.45 * Math.exp(-age * 3)) + 0.11 * Math.sin(this.t * (0.8 + 0.3 * h) + s.own * 20 + j * 2) - 4.9 * drop * drop;
        if (y < -0.4) continue;
        X.copy(s.foot).addScaledVector(s.up, y).addScaledVector(e1, (h - 0.5) * 0.7).addScaledVector(e2, (((h * 7) % 1) - 0.5) * 0.7);
        Q.copy(s.m.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35 * Math.sin(this.t * 0.4 + j + s.own * 9), h * 6 + this.t * (j % 2 ? 0.16 : -0.12), 0.3 * Math.cos(this.t * 0.33 + s.own * 5) + drop * 2)));
        const z = [1.05, 0.62, 0.36][j] * (0.85 + 0.35 * h) * s.s;
        this.caps.setMatrixAt(n++, M.compose(X, Q, V(z * 1.15, z * 0.85, z)));
      }
    }
    this.caps.count = Math.max(1, n);
    this.caps.visible = this.warm || n > 0;
    this.caps.instanceMatrix.needsUpdate = true;
    if (!seen) return over ? 1 - smooth(BURST, BURST + 2, d) : 1;
    // The floor, the sky and the light between them.
    const calm = 1 - 0.55 * smooth(4, 8, t), bright = (0.95 * calm + 0.55 * wear) * (1 + 1.6 * rush) * (over ? 1 - smooth(BURST, BURST + 0.9, d) : 1);
    this.signs[1].put(ring.at, ring.r, floor(t) + (over ? Math.min(1, rush) : 0), wear, bright, this.t);
    // (Red while it wore them down; gold once it is decided.)
    const red = wear * (over ? 1 - smooth(0, BURST, d) : 1), open = eyeOver(t), rip = over ? torn(d) : 0, P = over ? pillar(d) : 0, base = this.lift(ring.at.clone(), 0);
    this.eye(1, ring.at, up, e1, WIDE * (0.35 + 0.65 * open) + 3 * rip, 2 + 3.4 * open + 26 * rip, open * (1 - rip), 0.75 + 0.85 * (1 - smooth(FLY, FLY + 3, t)) + 0.5 * wear + 1.2 * rush + 1.2 * P, red, 0.55 * (1 - smooth(FLY - 0.1, FLY + 1.1, t)) + (over ? 0.7 * smooth(0.1, BURST, d) : 0));
    this.flicker(ring.at, up, e1, e2, dt, 0.5 + 1.4 * wear);
    this.sky.shaft(1, base, up, 5.4 - 2 * rush + 3 * P, HIGH + (P > 0 ? 34 : 0), (over ? 0 : beam(t)) + 0.8 * rush * (d < BURST ? 1 : 0) + 3.2 * P, red, over ? 1 : 0.4 * (1 - smooth(FLY, FLY + 1.5, t)), this.dayAt(this.cam));
    const roof = base.clone().addScaledVector(up, 5);
    this.lamp(src, roof, 34 * open * calm + 30 * beam(t) + 120 * rush * (d < BURST ? 1 : 0) + 260 * P, 44, 1.7, red);
    if (rest > 0.05) for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283 + 0.4; this.lamp(src, this.lift(ring.at.clone().addScaledVector(e1, Math.cos(a) * ring.r * 0.93).addScaledVector(e2, Math.sin(a) * ring.r * 0.93), 1.8), 24 * on * rest * (1 + wear), 13, i * 1.9, wear); }
    // They come down out of the eye.
    if (!this.fell && t >= FLY) { this.fell = true; this.debris.skirt(ring.at, ring.r * 0.55, 34, 6, 1.7, 0.75); this.jolt(ring.at, this.num('slamShake') * 0.8); }
    if (t > FLY && t < FLY + 1.2) this.blasts.push({ at: base.clone(), crater: 0, burn: 0, front: 24 * (t - FLY), push: Math.max(0, 1 - (t - FLY) / 1.1), bend: 0 });
    // Lightning from stone to stone once it wears them down.
    if (wear > 0.05 && !over && this.arcs.length < 3 && Math.random() < dt * 2.6 * wear) {
      const i = Math.floor(Math.random() * this.stones.length), a = this.stones[i], b = this.stones[(i + 1 + Math.floor(Math.random() * 3)) % this.stones.length];
      this.arc(a.foot.clone().addScaledVector(a.up, a.h * 1.02), b.foot.clone().addScaledVector(b.up, b.h * 1.02));
    }
    if (over && !this.burst && d >= BURST) {
      this.burst = true;
      this.jolt(ring.at, this.num('slamShake') * 1.2);
      this.debris.skirt(ring.at, 3, 40, 17, 2, 0.8);
      const gold = lookColour(GATHER_LOOK.coreColour);
      // Gold comes down slowly over all of it.
      for (let i = 0; i < 420; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * ring.r * 1.25; this.spawn(base.clone().addScaledVector(up, 5 + Math.random() * 24).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r), up.clone().multiplyScalar(-(0.6 + Math.random() * 1.6)).add(V(rnd(0.5), rnd(0.5), rnd(0.5))), 3 + Math.random() * 3.5, 0.035 + Math.random() * 0.045, 0, gold.clone().multiplyScalar(1.2 + Math.random() * 1.6), 0.1, 0); }
    }
    if (over && d > BURST && d < BURST + 1.6) {
      const b = d - BURST;
      this.jolt(ring.at, this.num('slamShake') * Math.exp(-b * 3));
      this.blasts.push({ at: base.clone(), crater: 0, burn: 0, front: 30 * b, push: Math.max(0, 1 - b / 1.5), bend: 1.1 * Math.max(0, 1 - b / 0.9) });
      this.shell.put(base, 1 + 32 * b, 0.45 * Math.max(0, 1 - b / 0.8));
    }
    // Embers off the wall and slow ones off the floor.
    if (this.cam.distanceTo(ring.at) < 220) {
      this.owed += dt * (this.num('embers') * on * rest * (1 + wear) + 26 * floor(t) * rest);
      for (; this.owed >= 1; this.owed--) {
        const wall = Math.random() < 0.6, a = Math.random() * 6.2832, r = wall ? ring.r + 0.6 : Math.sqrt(Math.random()) * ring.r;
        this.spawn(this.lift(ring.at.clone().addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r), 0.2), up.clone().multiplyScalar((wall ? 2 : 1) + Math.random() * 2.4).add(V(rnd(0.5), rnd(0.5), rnd(0.5))), 1.8, 0.04, 0, lookColour(wear > 0.5 ? GATHER_LOOK.wearColour : Math.random() < 0.7 ? GATHER_LOOK.lightColour : GATHER_LOOK.coreColour).clone().multiplyScalar(1.7), 0.3, 0);
      }
    }
    return over ? 1 - smooth(BURST, BURST + 2, d) : 1;
  }

  private arc(a: THREE.Vector3, b: THREE.Vector3): void {
    const pts: THREE.Vector3[] = [], n = 14, up = a.clone().normalize(), far = a.distanceTo(b);
    for (let i = 0; i <= n; i++) { const f = i / n, w = Math.sin(f * Math.PI); pts.push(a.clone().lerp(b, f).addScaledVector(up, w * far * 0.12 + rnd(0.5) * w).add(V(rnd(0.45), rnd(0.45), rnd(0.45)).multiplyScalar(w))); }
    this.arcs.push({ pts, k: 1.3 });
    this.arcs.push({ pts: pts.map((p) => p.clone().add(V(rnd(0.12), rnd(0.12), rnd(0.12)))), k: 0.7 });
  }
}
