/**
 * Night Raptor's look (step 163). As she calls, the air high above and behind her darkens and turns; a huge bird of
 * shadow comes together in it, feather by feather, and passes low over her head toward the target. There it circles
 * on long beats and glides; when it picks someone it folds its wings and stoops, talons forward, throws its wings open
 * at the last moment, strikes in a burst of dark feathers and cold light, and climbs away. When its time is up it comes
 * apart into smoke as it flies.
 *
 * The body is raptorModel.ts: night-dark feathers whose edges and shafts carry a cold light, with ember eyes. Every
 * number and colour is in RAPTOR_LOOK (src/render/spellLooks.ts). Graphics only: where it hunts and whom is the rules'.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { RAPTOR_LOOK, lookColour, lookNum } from './spellLooks';
import { RAPTOR_JOINTS, raptorShapes, type RaptorShapes } from './raptorModel';
import { R } from './terrainMath';
import { Strands } from './strands';
import type { FireFx } from './fire';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, cameraPosition, dot, float, fract, max, mix, cos, length, log, mx_noise_float, normalWorld, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, step, uniform, uv, varying, vec2, vec3 } = tsl as any;

/** Her call under way: key, whose, her feet, the target, seconds into it, and the flight to the target 0..1 (0: still gathering). */
export interface RaptorCast { key: number; village: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; k: number }
/** One hunting: id, whose, the ground under it, its prey's feet (or null), seconds since it came, seconds left, seconds since it last struck (-1: never). */
export interface RaptorNow { id: number; village: number; at: THREE.Vector3; foe: THREE.Vector3 | null; t: number; left: number; struck: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const SMOKE0 = new THREE.Color(0.055, 0.05, 0.09), SMOKE1 = new THREE.Color(0.02, 0.018, 0.035);
const FEATHERS = 64;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

interface Bird {
  root: THREE.Group; inL: THREE.Group; inR: THREE.Group; outL: THREE.Group; outR: THREE.Group; legL: THREE.Group; legR: THREE.Group;
  /** How much of it is there (0 none .. 1 whole). */
  whole: N;
  mat: THREE.Material;
  key: number; village: number; seen: number;
  pos: THREE.Vector3; vel: THREE.Vector3; fwd: THREE.Vector3;
  ph: number; bank: number; pitch: number; fold: number; flare: number; beat: number; flash: number; struckT: number; free: boolean; going: boolean;
  /** Where its wingtips were (left, right), newest first, and when. */
  tips: [Tip[], Tip[]];
}
interface Tip { x: THREE.Vector3; t: number }
interface Sky { mesh: THREE.Mesh; on: N; t: N; key: number; age: number; seen: number; gone: number; size: number; of: Bird | null }
interface Loose { x: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; ax: THREE.Vector3; a: number; w: number; ph: number }

export class RaptorFx {
  readonly group = new THREE.Group();
  /** For the tools. */
  readonly counts = { birds: 0 };
  private shapes: RaptorShapes | null = null;
  private readonly birds: Bird[] = [];
  private readonly skies: Sky[] = [];
  private readonly loose: Loose[] = [];
  private feathers: THREE.InstancedMesh | null = null;
  private frame = 0;
  private t = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();

  constructor(
    private readonly fire: Pick<FireFx, 'puffs' | 'glow'>,
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'night-raptor';
  }

  private num(k: string): number {
    return lookNum(RAPTOR_LOOK, k);
  }

  private material(whole: N): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
    const I: N = varying(attribute('fI', 'vec4')), P: N = varying(positionGeometry);
    const hard: N = step(0.5, I.w).mul(step(I.w, 1.5)), eye: N = step(1.5, I.w), soft: N = step(I.w, 0.5);
    const dark = lookColour(RAPTOR_LOOK.darkColour), pale = lookColour(RAPTOR_LOOK.featherColour), light = lookColour(RAPTOR_LOOK.lightColour), ember = lookColour(RAPTOR_LOOK.eyeColour), claw = lookColour(RAPTOR_LOOK.clawColour);
    const c3 = (c: THREE.Color): N => vec3(c.r, c.g, c.b);
    const across: N = abs(I.x), along: N = I.y;
    // Barbs: fine slanting lines off the shaft; a few faint bars across the long feathers.
    const barb: N = fract(along.mul(46).sub(across.mul(7))).sub(0.5).abs().mul(2);
    const bars: N = smoothstep(0.35, 0.65, sin(along.mul(24).add(I.z.mul(30))).mul(0.5).add(0.5)).mul(0.35);
    const base: N = mix(c3(dark), c3(pale), I.z.mul(0.75).add(barb.mul(0.14)).add(bars.mul(I.z)).clamp(0, 1));
    m.colorNode = mix(base, c3(claw), hard);
    m.roughnessNode = mix(float(0.85), float(0.28), hard);
    // Its cold light: on every feather's edge and shaft, most toward the tips, flowing outward; and round its outline.
    const V: N = normalize(cameraPosition.sub(positionWorld));
    const rim: N = pow(float(1).sub(abs(dot(normalWorld, V))), float(2.6));
    const edge: N = smoothstep(0.72, 1, across).add(smoothstep(0.16, 0, across).mul(0.8)).mul(smoothstep(0.25, 1, along)).mul(soft);
    const flow: N = sin(along.mul(5).sub(this.uT.mul(3.2)).add(P.x.mul(1.3))).mul(0.5).add(0.5);
    const glow: N = edge.mul(flow.mul(0.75).add(0.25)).mul(lookNum(RAPTOR_LOOK, 'edgeGlow')).add(rim.mul(soft).mul(lookNum(RAPTOR_LOOK, 'rimGlow')));
    // Coming together or apart: eaten away by drifting noise whose brink burns with the same light.
    const n: N = mx_noise_float(P.mul(2.1).add(vec3(0, this.uT.mul(0.4), 0))).mul(0.62).add(mx_noise_float(P.mul(7.3)).mul(0.38)).mul(0.5).add(0.5);
    const cut: N = whole.mul(1.25).sub(n.add(0.12));
    const brink: N = smoothstep(0.07, 0, cut).mul(step(whole, 0.995));
    m.emissiveNode = c3(light).mul(glow.add(brink.mul(0.9))).add(c3(ember).mul(eye).mul(lookNum(RAPTOR_LOOK, 'eyeGlow')));
    m.maskNode = max(cut, step(0.995, whole).sub(0.5)).greaterThan(0);
    m.name = 'night-raptor';
    return m;
  }
  private readonly uT = uniform(0);

  /** The dark air it comes out of: one torn whirl of shadow facing the camera, drawn into its middle, a cold light on its brink. */
  private makeSky(): Sky {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), on = uniform(0), t = uniform(0);
    const dark = lookColour(RAPTOR_LOOK.darkColour), light = lookColour(RAPTOR_LOOK.lightColour);
    const p: N = uv().mul(2).sub(1), r: N = length(p);
    // Turned further the nearer the middle, so the noise is drawn out into arms.
    const a: N = t.mul(-1.3).sub(log(r.add(0.12)).mul(1.9)), c: N = cos(a), s: N = sin(a);
    const w: N = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
    const n: N = mx_noise_float(vec3(w.mul(2.1), t.mul(0.35))).mul(0.6).add(mx_noise_float(vec3(w.mul(5.2), t.mul(0.6).add(7))).mul(0.3)).add(mx_noise_float(vec3(w.mul(12.5), t.add(3))).mul(0.13));
    const reach: N = smoothstep(0.98, 0.1, r), cut: N = n.mul(0.8).add(reach.mul(1.25)).sub(float(1.12).sub(on.mul(0.62)));
    const thick: N = smoothstep(0, 0.55, cut).mul(smoothstep(1, 0.82, r));
    const brink: N = smoothstep(0, 0.1, cut).mul(smoothstep(0.32, 0.08, cut)).mul(smoothstep(1, 0.7, r));
    m.colorNode = vec3(dark.r, dark.g, dark.b).mul(float(0.7).add(n.mul(0.5))).add(vec3(light.r, light.g, light.b).mul(brink.mul(0.2).add(smoothstep(0.12, 0.5, n).mul(0.07)).add(smoothstep(0.5, 0, r).mul(smoothstep(-0.1, 0.35, n)).mul(0.1))));
    m.opacityNode = thick.mul(0.93).mul(smoothstep(0, 0.25, on));
    m.name = 'night-raptor-sky';
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    mesh.name = m.name;
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, on, t, key: 0, age: 0, seen: 0, gone: 0, size: 1, of: null };
  }

  private make(key: number, village: number, at: THREE.Vector3, fwd: THREE.Vector3): Bird {
    // One that has gone is used again.
    let b = this.birds.find((x) => x.free);
    if (!b) {
      const S = (this.shapes ??= raptorShapes());
      const whole = uniform(0), mat = this.material(whole);
      const part = (g: THREE.BufferGeometry, at: readonly number[], side: number): THREE.Group => {
        const G = new THREE.Group(), mesh = new THREE.Mesh(g, mat);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        G.position.set(at[0] * side, at[1], at[2]);
        G.add(mesh);
        return G;
      };
      const J = RAPTOR_JOINTS, root = new THREE.Group();
      root.name = 'night-raptor-bird';
      const inL = part(S.innerL, J.shoulder, -1), inR = part(S.innerR, J.shoulder, 1), outL = part(S.outerL, J.wrist, -1), outR = part(S.outerR, J.wrist, 1);
      const legL = part(S.legL, J.hip, -1), legR = part(S.legR, J.hip, 1);
      inL.add(outL);
      inR.add(outR);
      root.add(part(S.body, [0, 0, 0], 1), inL, inR, legL, legR);
      this.group.add(root);
      b = { root, inL, inR, outL, outR, legL, legR, whole, mat, key, village, seen: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(), ph: 0, bank: 0, pitch: 0, fold: 0, flare: 0, beat: 1, flash: 0, struckT: -1, free: false, going: false, tips: [[], []] };
      this.birds.push(b);
    }
    Object.assign(b, { key, village, ph: 0, bank: 0, pitch: 0, fold: 0, flare: 0, beat: 1, flash: 0, struckT: -1, free: false, going: false, tips: [[], []] });
    b.pos.copy(at);
    b.fwd.copy(fwd);
    b.vel.copy(fwd).multiplyScalar(6);
    b.whole.value = 0;
    b.root.visible = true;
    return b;
  }

  private lift(p: THREE.Vector3, h: number): THREE.Vector3 {
    const l = p.length() || 1;
    return p.clone().multiplyScalar((R + this.ground(p.x / l, p.y / l, p.z / l) + h) / l);
  }

  /** Starts a whirl of dark air at x, or round a bird that is going. */
  private darken(key: number, x: THREE.Vector3, size: number, of: Bird | null): Sky {
    let y = this.skies.find((k) => !k.mesh.visible);
    if (!y) this.skies.push((y = this.makeSky()));
    Object.assign(y, { key, age: 0, gone: 0, seen: this.frame, size, of });
    y.mesh.visible = true;
    y.mesh.position.copy(x);
    return y;
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, casts: RaptorCast[], hunting: RaptorNow[]): void {
    this.frame++;
    this.t += dt;
    this.uT.value = this.t;
    if (dt <= 0) return;
    const light = lookColour(RAPTOR_LOOK.lightColour);

    // ---- her call: it gathers in the air behind her, then passes over her to the target
    for (const c of casts) {
      const up = c.feet.clone().normalize(), e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1);
      const start = this.lift(c.feet.clone().addScaledVector(e1, -7), 9.5);
      let b = this.birds.find((x) => !x.free && x.key === c.key);
      // The air darkens and turns where it will be.
      let sky = this.skies.find((x) => x.key === c.key);
      sky ??= this.darken(c.key, start.clone().addScaledVector(e1, -2.5), 1, null);
      if (c.k <= 0) sky.seen = this.frame;
      if (c.k <= 0 && c.t > 0.3) {
        if (Math.random() < dt * 60) {
          const g = Math.random() * 6.28, out = e2.clone().multiplyScalar(Math.cos(g)).addScaledVector(e1, Math.sin(g));
          this.spawn(start.clone().addScaledVector(out, 4.2).addScaledVector(up, rnd(1.5)), out.clone().multiplyScalar(-3.4).addScaledVector(up.clone().cross(out), 2.5), 0.9, 0.05, 0, light.clone().multiplyScalar(1.4), 0.2, 0);
        }
      }
      if (c.t < 0.7) continue;
      if (!b) b = this.make(c.key, c.village, start, e1);
      b.seen = this.frame;
      b.whole.value = Math.min(1, b.whole.value + dt / 1.1);
      const k = smooth(0, 1, c.k) * 0.55 + c.k * 0.45;
      // Hanging on slow beats till she sends it; then down over her head and on, climbing at the end.
      const goal = this.lift(start.clone().lerp(c.to, k), 9.5 - 4.2 * Math.sin(Math.min(1, k * 2.2) * 3.14) + 0.35 * Math.sin(this.t * 4) * (1 - k));
      this.fly(b, dt, goal, c.k > 0 ? 14 : 5, 0, 0, c.k > 0 && c.k < 0.6 ? 0.35 : 1, e1);
    }

    // (Once it has flown, its dark tears open and thins away.)
    for (const y of this.skies) {
      if (!y.mesh.visible) continue;
      y.age += dt;
      if (y.of) {
        y.mesh.position.copy(y.of.pos);
        if (!y.of.free && y.of.whole.value > 0.35) y.seen = this.frame;
      }
      if (y.seen !== this.frame) y.gone += dt / 1.3;
      y.on.value = (y.of ? smooth(0, 0.6, y.age) * 0.75 : smooth(0.1, 1.3, y.age)) * (1 - smooth(0, 1, y.gone));
      y.t.value = y.age;
      y.mesh.quaternion.copy(camera.quaternion);
      y.mesh.scale.setScalar(this.num('sky') * y.size * (0.8 + 0.2 * smooth(0, 1.4, y.age) + 0.25 * y.gone));
      if (y.gone >= 1) y.mesh.visible = false;
    }

    // ---- hunting
    for (const h of hunting) {
      let b = this.birds.find((x) => !x.free && x.key === -h.id);
      if (!b) {
        // The one her call brought takes over.
        b = this.birds.find((x) => !x.free && x.key > 0 && x.village === h.village && x.seen !== this.frame);
        if (b) b.key = -h.id;
        else {
          const up = h.at.clone().normalize();
          b = this.make(-h.id, h.village, this.lift(h.at, 12), new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize());
        }
      }
      b.seen = this.frame;
      b.whole.value = Math.min(1, b.whole.value + dt / 1.1);
      const up = h.at.clone().normalize();
      const struck = h.struck >= 0 && (b.struckT < 0 || h.struck < b.struckT - 0.001);
      b.struckT = h.struck;
      const cruise = this.num('height');
      let goal: THREE.Vector3, fold = 0, flare = 0, beat = 1, speed = 14;
      if (h.struck >= 0 && h.struck < 0.35) {
        // The blow: wings thrown open over the prey, then up.
        goal = this.lift(h.at, 1.7);
        flare = 1 - smooth(0.2, 0.35, h.struck);
      } else if (h.foe) {
        const d = b.pos.distanceTo(h.foe);
        // Folded in the stoop, open again just before.
        goal = this.lift(h.at, Math.min(cruise, 1.5 + Math.max(0, h.at.distanceTo(h.foe) - 1) * 0.6));
        fold = smooth(13, 9, d) * (1 - smooth(5, 2.8, d));
        flare = smooth(5, 2.8, d);
        beat = 1 - smooth(16, 11, d);
        speed = 17;
      } else {
        // None to hunt: wide slow circles over the place.
        const e1 = new THREE.Vector3(0.31, 0.87, 0.38).cross(up).normalize(), e2 = up.clone().cross(e1), a = this.t * 0.95 + h.id;
        goal = this.lift(h.at.clone().addScaledVector(e1, Math.cos(a) * 7).addScaledVector(e2, Math.sin(a) * 7), cruise + 0.6 * Math.sin(a * 0.7));
        beat = Math.sin(this.t * 0.9 + h.id) > 0.1 ? 1 : 0;
        speed = 10;
      }
      // (Close on where the rules have it once it has picked someone, so the blow and the bird come together.)
      this.fly(b, dt, goal, speed, fold, flare, beat, null, h.foe || (h.struck >= 0 && h.struck < 0.35) ? 9 : 3.2);
      if (struck) {
        const x = this.lift(h.at, 1.1);
        b.flash = 1;
        this.fire.puffs(x, 9, 0.6, 0.7, 1.0, SMOKE0, SMOKE1, 0.4, 0.7);
        for (let i = 0; i < 26; i++) this.spawn(x.clone(), new THREE.Vector3(rnd(5), rnd(5), rnd(5)).addScaledVector(up, 2), 0.5 + Math.random() * 0.4, 0.05, 0, light.clone().multiplyScalar(1.8), 2, -3);
        this.shed(x, 14, 3.4);
      }
      if (Math.random() < dt * 1.2) this.shed(b.pos, 1, 0.8);
    }

    // ---- gone: it comes apart as it flies on
    let live = 0;
    for (const b of this.birds) {
      if (b.free) continue;
      if (b.seen !== this.frame) {
        if (!b.going) {
          b.going = true;
          this.darken(b.key - 1e6, b.pos, 0.6, b);
        }
        b.whole.value = Math.max(0, b.whole.value - dt / 1.2);
        const up = b.pos.clone().normalize();
        this.fly(b, dt, b.pos.clone().addScaledVector(b.fwd, 6).addScaledVector(up, 1.6), 9, 0, 0, 0.6, null);
        if (Math.random() < dt * 12) this.shed(b.pos, 1, 1);
        if (b.whole.value <= 0) {
          b.free = true;
          b.root.visible = false;
          continue;
        }
      }
      live++;
    }
    this.counts.birds = live;
    this.drift(dt, camera);
    this.trails(camera);
  }

  /** Dark air drawn off the wingtips, with a thread of cold light in it. */
  private trails(camera: THREE.Camera): void {
    if (!this.birds.length) return;
    if (!this.strands) {
      const light = lookColour(RAPTOR_LOOK.lightColour), dark = lookColour(RAPTOR_LOOK.darkColour);
      this.strands = new Strands('night-raptor-trails', { core: light, glow: dark.clone().lerp(light, 0.04), deep: dark, coreK: 0.6, glowK: 1, pace: 0.5 }, 1600);
      this.group.add(this.strands.mesh);
    }
    const S = this.strands, life = this.num('trail');
    S.begin(camera, this.t);
    for (const b of this.birds) {
      if (b.free) continue;
      for (const side of [0, 1]) {
        const T = b.tips[side];
        while (T.length && this.t - T[T.length - 1].t > life) T.pop();
        for (let i = 0; i < T.length; i++) {
          const a = (this.t - T[i].t) / life;
          S.pts[i].copy(T[i].x);
          S.wid[i] = 0.08 + 0.42 * Math.sqrt(a);
          S.str[i] = Math.min(1, i / 2) * (1 - a) * 1.5 * b.whole.value;
        }
        S.ribbon(T.length, b.key * 0.37 + side * 0.5);
      }
    }
    S.end();
  }
  private strands: Strands | null = null;

  /** Flies a bird toward goal at up to `speed` m/s and sets its wings: fold and flare 0..1, beat 0 (gliding) .. 1. */
  private fly(b: Bird, dt: number, goal: THREE.Vector3, speed: number, fold: number, flare: number, beat: number, face: THREE.Vector3 | null, keen = 3.2): void {
    const up = b.pos.clone().normalize(), ease = (r: number): number => 1 - Math.exp(-dt * r);
    const want = goal.clone().sub(b.pos).multiplyScalar(keen);
    if (want.length() > speed * 1.35) want.setLength(speed * 1.35);
    b.vel.lerp(want, ease(keen * 1.6));
    b.pos.addScaledVector(b.vel, dt);
    const flat = b.vel.clone().addScaledVector(up, -b.vel.dot(up)), v = flat.length();
    const before = b.fwd.clone();
    if (face && v < 3) b.fwd.lerp(face, ease(4));
    else if (v > 0.8) b.fwd.lerp(flat.multiplyScalar(1 / v), ease(6));
    b.fwd.addScaledVector(up, -b.fwd.dot(up)).normalize();
    // It leans into its turns, noses down in the stoop and rears back to strike.
    const turn = up.clone().dot(before.cross(b.fwd)) / Math.max(1e-3, dt);
    b.bank += (Math.max(-0.9, Math.min(0.9, -turn * 0.55)) - b.bank) * ease(5);
    b.fold += (fold - b.fold) * ease(9);
    b.flare += (flare - b.flare) * ease(12);
    b.beat += (beat - b.beat) * ease(4);
    b.pitch += (Math.max(-0.95, Math.min(0.7, Math.atan2(-b.vel.dot(up), Math.max(4, v)))) * (1 - b.flare) - 0.75 * b.flare - b.pitch) * ease(8);
    const root = b.root, right = up.clone().cross(b.fwd).normalize();
    root.position.copy(b.pos);
    root.quaternion.setFromRotationMatrix(this.m.makeBasis(right, up, b.fwd));
    root.quaternion.multiply(this.q.setFromAxisAngle(X, b.pitch)).multiply(this.q.setFromAxisAngle(Z, b.bank));
    const S = this.num('size');
    root.scale.setScalar(S);
    // The beat: a strong quick downstroke, the hand of the wing trailing a little behind the arm; folding in as it rises.
    b.ph += dt * (6.2 + 3 * Math.max(0, b.vel.dot(up)) * 0.12);
    const s = Math.sin(b.ph + 0.35 * Math.sin(b.ph)), lag = Math.sin(b.ph - 0.95), A = b.beat * (1 - b.fold) * (1 - b.flare);
    const arm = 0.1 + 0.62 * s * A + 0.55 * b.flare - 0.12 * b.fold, hand = -0.08 + 0.5 * lag * A + 0.25 * b.flare + 0.05 * Math.sin(this.t * 1.7);
    const back = 0.75 * b.fold + 0.16 * Math.max(0, Math.cos(b.ph)) * A - 0.12 * b.flare, tuck = 1.25 * b.fold + 0.3 * Math.max(0, Math.cos(b.ph)) * A;
    b.inR.rotation.set(-0.25 * b.flare, back, arm, 'YZX');
    b.inL.rotation.set(-0.25 * b.flare, -back, -arm, 'YZX');
    b.outR.rotation.set(0, tuck, hand, 'YZX');
    b.outL.rotation.set(0, -tuck, -hand, 'YZX');
    // Legs trail back under the tail in flight, and swing forward for the blow.
    const leg = 1.35 - 2.2 * b.flare;
    b.legL.rotation.x = b.legR.rotation.x = leg;
    b.flash = Math.max(0, b.flash - dt / 0.35);
    root.position.addScaledVector(up, -0.14 * s * A);
    // The dark drawn off its wingtips (trails), and sparks of cold light.
    root.updateMatrixWorld(true);
    if (b.whole.value > 0.3) for (const side of [0, 1]) {
      const T = b.tips[side], tip = new THREE.Vector3((side ? 1 : -1) * 2.1, 0, -0.9).applyMatrix4((side ? b.outR : b.outL).matrixWorld);
      T.unshift({ x: tip, t: this.t });
      if (T.length > 100) T.pop();
      if (Math.random() < dt * this.num('sparks')) this.spawn(tip.clone(), b.vel.clone().multiplyScalar(0.15), 0.7, 0.035, 0, lookColour(RAPTOR_LOOK.lightColour).clone(), 0.6, 0);
    }
  }

  /** Feathers knocked loose at x. */
  private shed(x: THREE.Vector3, n: number, v: number): void {
    const up = x.clone().normalize();
    for (let i = 0; i < n; i++) {
      if (this.loose.length >= FEATHERS) this.loose.shift();
      this.loose.push({ x: x.clone().add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))), v: new THREE.Vector3(rnd(v), rnd(v), rnd(v)).addScaledVector(up, v * 0.5), age: 0, life: 2.2 + Math.random() * 1.6, size: 0.5 + Math.random() * 0.5, ax: new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize(), a: Math.random() * 6, w: rnd(5), ph: Math.random() * 6 });
    }
  }

  /** The loose feathers rock down to the ground and fade. */
  private drift(dt: number, camera: THREE.Camera): void {
    if (!this.loose.length && !this.feathers) return;
    if (!this.feathers) {
      this.feathers = new THREE.InstancedMesh((this.shapes ??= raptorShapes()).feather, this.material(uniform(1)), FEATHERS);
      this.feathers.frustumCulled = false;
      this.feathers.name = 'night-raptor-feathers';
      this.feathers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(this.feathers);
    }
    let n = 0;
    const s = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const f = this.loose[i];
      f.age += dt;
      if (f.age >= f.life) {
        this.loose.splice(i, 1);
        continue;
      }
      const up = f.x.clone().normalize(), low = this.lift(f.x, 0.05), on = f.x.length() <= low.length();
      side.copy(f.ax).cross(up).normalize();
      if (on) f.x.copy(low);
      else {
        f.v.multiplyScalar(Math.max(0, 1 - 2.4 * dt)).addScaledVector(up, -2.6 * dt).addScaledVector(side, Math.cos(f.age * 5 + f.ph) * 3.4 * dt);
        f.x.addScaledVector(f.v, dt);
        f.a += f.w * dt;
      }
      if (camera.position.distanceTo(f.x) > 160) continue;
      this.q.setFromAxisAngle(f.ax, f.a);
      this.feathers.setMatrixAt(n++, this.m.compose(f.x, this.q, s.setScalar(f.size * this.num('size') * (1 - smooth(0.75, 1, f.age / f.life)))));
    }
    this.feathers.count = n;
    this.feathers.visible = n > 0;
    this.feathers.instanceMatrix.needsUpdate = true;
  }

  /** Lights for the fire light pool: a cold glow under each, a flash as it strikes. */
  lights(out: { x: number; y: number; z: number; r: number; g: number; b: number; range: number; flicker: number; seed: number }[]): void {
    const c = lookColour(RAPTOR_LOOK.lightColour);
    for (const b of this.birds) {
      if (b.free) continue;
      const k = b.whole.value * (this.num('light') + 7 * b.flash);
      out.push({ x: b.pos.x, y: b.pos.y, z: b.pos.z, r: c.r * k, g: c.g * k, b: c.b * k, range: 10, flicker: 0.06, seed: b.key * 0.37 });
    }
  }
}
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
