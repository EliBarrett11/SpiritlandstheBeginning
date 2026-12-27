/**
 * Night Drake's look (step 170). As she calls, the air high behind her darkens and turns; a great black dragon comes
 * out of it, whole, and passes over her head toward the target. It roams on long beats and glides; when it picks
 * someone it drops, wings high, its neck reaching out ahead, and takes them in its jaws, climbs, tosses its head and
 * they are gone; or the fire in its chest brightens and runs up its throat, and it burns the ground before it as it
 * passes over. Shot down, it falls, slides and burns away to ash. When its time is up it climbs off into the dark.
 *
 * The body is drakeModel.ts, laid afresh each frame over the pose worked out here. Every number and colour is in
 * DRAKE_LOOK (src/render/spellLooks.ts). Graphics only: where it hunts and whom is the rules'.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { DRAKE_LOOK, lookColour, lookNum } from './spellLooks';
import { BITE, BONE, DrakeHide, drakeShapes, EYE, FLESH, HIP, JAW, PLATE, SKIN, type DrakePose, type DrakeShapes } from './drakeModel';
import { TRIBE_COLOURS } from './standins';
import { R } from './terrainMath';
import { Strands } from './strands';
import { Wisps } from './wisps';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, cameraPosition, cos, cross, dFdx, dFdy, dot, faceDirection, float, fract, fwidth, length, log, max, min, mix, mx_noise_float, mx_worley_noise_float, normalView, normalWorld, normalize, positionView, positionWorld, pow, sin, smoothstep, step, uniform, uv, varying, vec2, vec3 } = tsl as any;

/** Her call under way: key, whose, her feet, the target, seconds into it, and the flight to the target 0..1 (0: still gathering). */
export interface DrakeCast { key: number; village: number; feet: THREE.Vector3; to: THREE.Vector3; t: number; k: number }
/** One hunting: id, whose, the ground under its jaws, the way it heads, its prey's feet (or null) and what it means to
 *  do (0 eat, 1 burn), seconds since it came, seconds left, seconds since it last bit (-1: never) and whom, seconds
 *  into its breath (-1: not breathing), how much of its life is left 0..1 and seconds since it was hurt (-1: never). */
export interface DrakeNow { id: number; village: number; at: THREE.Vector3; to: THREE.Vector3; foe: THREE.Vector3 | null; how: number; t: number; left: number; struck: number; prey: number; fire: number; life: number; hurt: number }
/** Someone in its jaws: where their feet are, and how they lie; size 1..0 as they go down. */
export interface DrakeHeld { p: THREE.Vector3; q: THREE.Quaternion; k: number }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, t: number): number => {
  const x = clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
/** How far its jaws are ahead of its middle in level flight (m): the rules' place is its jaws'. */
const AHEAD = 4.4;
/** Seconds from the bite till the last of them is gone (the rules' eatTicks), and when it tosses its head. */
const GULP = 1.25, TOSS = 0.62;
const PUFFS = 300;

interface Drake {
  root: THREE.Group; hide: DrakeHide; head: THREE.Group; jaw: THREE.Group; legL: THREE.Group; legR: THREE.Group;
  /** How much of it is there (0 none .. 1 whole); the fire in it; how hurt it flashes. */
  whole: N; heat: N; hurt: N; paint: N;
  key: number; village: number; seen: number; born: number;
  pos: THREE.Vector3; vel: THREE.Vector3; fwd: THREE.Vector3; h: number;
  pose: DrakePose;
  ph: number; bank: number; pitch: number; beat: number; brake: number; turn: number; gape: number; struckT: number; low: number;
  free: boolean; going: boolean;
  /** Shot down: seconds since (-1: no), and whether it has hit the ground. */
  fall: number; landed: number;
  /** Its mouth and the way its breath goes, in the world. */
  mouth: THREE.Vector3; breath: THREE.Vector3; fire: number;
  /** Where its wingtips were (left, right), newest first, and when. */
  tips: [Tip[], Tip[]];
}
interface Tip { x: THREE.Vector3; t: number; k: number }
interface Sky { mesh: THREE.Mesh; on: N; t: N; key: number; age: number; seen: number; gone: number; size: number; of: Drake | null }
interface Puff { x: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; seed: number; turn: number; hit: boolean }

export class DrakeFx {
  readonly group = new THREE.Group();
  /** For the tools. */
  readonly counts = { drakes: 0, puffs: 0 };
  /** Those in its jaws, by unit: drawn there (kin.ts). */
  readonly held = new Map<number, DrakeHeld>();
  private shapes: DrakeShapes | null = null;
  private readonly drakes: Drake[] = [];
  private readonly smoke: Wisps;
  private readonly skies: Sky[] = [];
  private readonly puffs: Puff[] = [];
  private fireMesh: THREE.InstancedMesh | null = null;
  private fireInfo: THREE.InstancedBufferAttribute | null = null;
  private frame = 0;
  private t = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly uT = uniform(0);
  private strands: Strands | null = null;
  private readonly mid = new THREE.Vector3();

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'night-drake';
    this.smoke = new Wisps('night-drake-smoke', lookColour(DRAKE_LOOK.darkColour), new THREE.Color(0.02, 0.018, 0.02), 90);
    this.group.add(this.smoke.mesh);
  }

  /**
   * Makes the first drake, whirl, fire and trails while the game loads (the first cast uses them), so the warm-up can
   * build their pipelines: built as she cast, they stopped the game for up to two seconds. All hidden but the drake
   * itself, returned to be hidden after the first frames: they build its shadow's pipelines.
   */
  prepare(camera: THREE.Camera): THREE.Object3D[] {
    if (this.drakes.length) return [];
    const b = this.make(0, 0, new THREE.Vector3(0, R, 0), new THREE.Vector3(1, 0, 0));
    b.free = true;
    this.skies.push(this.makeSky());
    this.skies[0].mesh.visible = false;
    if (!this.fireMesh) this.group.add((this.fireMesh = this.makeFire()));
    this.trails(camera);
    return [b.root];
  }

  private num(k: string): number {
    return lookNum(DRAKE_LOOK, k);
  }

  /** Hide, bone, skin and flesh in one: `dI` says which (drakeModel.ts). */
  private material(d: { whole: N; heat: N; hurt: N; paint: N }): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
    const I: N = varying(attribute('dI', 'vec4')), around: N = I.x, along: N = I.y, tone: N = I.z, kind: N = I.w;
    const is = (k: number): N => step(k - 0.5, kind).mul(step(kind, k + 0.5));
    const bone: N = is(BONE), eye: N = is(EYE), skin: N = is(SKIN), flesh: N = is(FLESH), plate: N = is(PLATE), hide: N = float(1).sub(bone).sub(eye).sub(skin).sub(flesh).sub(plate);
    const c3 = (k: string): N => { const c = lookColour(DRAKE_LOOK[k]); return vec3(c.r, c.g, c.b); };
    const ember: N = c3('emberColour');
    // Scales: rows of small shields, broad bands across the belly.
    const belly: N = smoothstep(0.7, 0.78, around).mul(hide);
    // (Fewer round the thin parts; too small to see, they even out, so nothing glitters.)
    const u: N = along.mul(5.2), v: N = around.mul(mix(float(4), float(13), smoothstep(0.26, 0.45, tone))), near: N = smoothstep(0.85, 0.32, fwidth(u).add(fwidth(v)));
    const cell: N = mx_worley_noise_float(vec3(u, v, tone.mul(3)), float(0.75));
    const band: N = fract(along.mul(3.4)).sub(0.5).abs().mul(2);
    const scale: N = mix(float(0.62), mix(smoothstep(0.75, 0.12, cell), smoothstep(1, 0.72, band), belly), near);
    // Skin: veins running out from the wrist, creases across; bone: fine cracks and grain.
    const vein: N = mx_noise_float(vec3(around.mul(7), along.mul(2.2), tone.mul(9))).abs(), fine: N = mx_noise_float(vec3(around.mul(24), along.mul(9), tone.mul(5)));
    const grain: N = mx_noise_float(vec3(along.mul(3), around.mul(16), tone.mul(11))), crack: N = smoothstep(0.045, 0, mx_noise_float(vec3(along.mul(4.6), around.mul(5.5), tone.mul(21))).abs());
    const rise: N = scale.mul(hide).mul(0.022).add(smoothstep(0.14, 0, vein).mul(skin).mul(0.02)).add(fine.mul(skin).mul(0.005)).add(grain.mul(0.004).sub(crack.mul(0.005)).mul(bone.add(plate)));

    const hideCol: N = mix(c3('hideColour'), c3('hideHigh'), scale.mul(0.55).add(belly.mul(0.3)));
    const skinCol: N = mix(c3('hideColour'), c3('skinColour'), smoothstep(0.02, 0.3, vein).mul(0.75).add(fine.mul(0.2)).add(0.15).clamp(0, 1)).mul(smoothstep(0, 0.1, around.min(around.oneMinus())).mul(0.45).add(0.55));
    const boneCol: N = c3('boneColour').mul(tone.mul(0.8).add(0.12)).mul(grain.mul(0.35).add(0.85)).mul(crack.mul(-0.65).add(1));
    // Its tribe's paint: bars across the snout and brow of the mask, and rings of it in the middle of each wing's skin.
    const mask: N = bone.mul(step(0.78, tone)).mul(step(tone, 0.82));
    const bars: N = smoothstep(0.08, 0.13, along).mul(smoothstep(0.58, 0.52, around)).mul(max(max(smoothstep(0.035, 0.02, abs(along.sub(1.18))), smoothstep(0.035, 0.02, abs(along.sub(1.36)))), smoothstep(0.05, 0.03, abs(around.sub(0.02))).mul(step(1.36, along).oneMinus()).mul(step(0.5, along))));
    const at: N = length(vec2(around.sub(0.5).mul(1.5), along.sub(0.55).mul(1.9))), panel: N = skin.mul(step(tone, 3.3));
    const rings: N = max(max(smoothstep(0.045, 0.03, abs(at.sub(0.42))), smoothstep(0.035, 0.02, abs(at.sub(0.27)))), smoothstep(0.13, 0.11, at));
    const worn: N = smoothstep(-0.35, 0.1, mx_noise_float(vec3(along.mul(9), around.mul(9), tone.mul(13))));
    const paint: N = mask.mul(bars).add(panel.mul(rings).mul(0.6)).mul(worn).mul(this.num('paint'));
    const plateCol: N = mix(c3('hideHigh'), c3('boneColour'), smoothstep(0.2, 1, along).mul(0.55)).mul(grain.mul(0.3).add(0.9));
    m.colorNode = mix(hideCol.mul(hide).add(skinCol.mul(skin)).add(boneCol.mul(bone)).add(plateCol.mul(plate)).add(c3('fleshColour').mul(flesh).mul(tone)), d.paint, paint.clamp(0, 1));
    // (Dull: a low sun on anything smoother turns the black dragon silver.)
    m.roughnessNode = hide.mul(scale.mul(-0.06).add(0.89)).add(skin.mul(0.85)).add(bone.mul(0.81)).add(plate.mul(0.81)).add(flesh.mul(0.4)).add(eye.mul(0.4));
    // (Its relief, from how the height changes across the screen.)
    const px: N = dFdx(positionView), py: N = dFdy(positionView), nv: N = normalView, r1: N = cross(py, nv), r2: N = cross(nv, px), det: N = dot(px, r1).mul(faceDirection);
    m.normalNode = normalize(abs(det).mul(nv).sub(det.sign().mul(dFdx(rise).mul(r1).add(dFdy(rise).mul(r2))).mul(near)));
    // The fire in it: between the scales of its throat and chest, brighter as it draws breath; in its mouth and eyes.
    const V: N = normalize(cameraPosition.sub(positionWorld)), edge: N = pow(float(1).sub(abs(dot(normalWorld, V))), float(3));
    const chest: N = smoothstep(0.5, 0.6, tone).mul(smoothstep(0.5, 0.85, around)).mul(hide).mul(step(along, 13));
    const pulse: N = sin(this.uT.mul(2.4).sub(along.mul(1.1))).mul(0.25).add(0.75);
    const seams: N = float(1).sub(scale).pow(3).mul(chest).mul(d.heat).mul(pulse);
    const n: N = mx_noise_float(vec3(along.mul(1.3), around.mul(4), tone.mul(6).add(this.uT.mul(0.2)))).mul(0.6).add(mx_noise_float(vec3(along.mul(5), around.mul(13), tone.mul(17))).mul(0.4)).mul(0.5).add(0.5);
    const cut: N = d.whole.mul(1.25).sub(n.add(0.12)), brink: N = smoothstep(0.08, 0, cut).mul(step(d.whole, 0.995));
    m.emissiveNode = ember.mul(seams.add(eye.mul(this.num('eyeGlow'))).add(flesh.mul(d.heat).mul(0.6)).add(brink.mul(2.2)))
      .add(c3('lightColour').mul(edge.mul(0.014).mul(hide.add(skin))))
      .add(vec3(1, 0.16, 0.05).mul(d.hurt).mul(edge.mul(1.2).add(0.1)));
    m.maskNode = max(cut, step(0.995, d.whole).sub(0.5)).greaterThan(0);
    m.name = 'night-drake';
    return m;
  }

  /** The dark air it comes out of: one torn whirl of shadow facing the camera, drawn into its middle, a cold light on its brink. */
  private makeSky(): Sky {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), on = uniform(0), t = uniform(0);
    const dark = lookColour(DRAKE_LOOK.darkColour), light = lookColour(DRAKE_LOOK.lightColour);
    const p: N = uv().mul(2).sub(1), r: N = length(p);
    // Turned further the nearer the middle, so the noise is drawn out into arms.
    const a: N = t.mul(-1.3).sub(log(r.add(0.12)).mul(1.9)), c: N = cos(a), s: N = sin(a);
    const w: N = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
    const n: N = mx_noise_float(vec3(w.mul(2.1), t.mul(0.35))).mul(0.6).add(mx_noise_float(vec3(w.mul(5.2), t.mul(0.6).add(7))).mul(0.3)).add(mx_noise_float(vec3(w.mul(12.5), t.add(3))).mul(0.13));
    const reach: N = smoothstep(0.98, 0.1, r), cut: N = n.mul(0.8).add(reach.mul(1.25)).sub(float(1.12).sub(on.mul(0.62)));
    const thick: N = smoothstep(0, 0.55, cut).mul(smoothstep(1, 0.82, r));
    const brink: N = smoothstep(0, 0.1, cut).mul(smoothstep(0.32, 0.08, cut)).mul(smoothstep(1, 0.7, r));
    m.colorNode = vec3(dark.r, dark.g, dark.b).mul(float(0.7).add(n.mul(0.5))).add(vec3(light.r, light.g, light.b).mul(brink.mul(0.05).add(smoothstep(0.12, 0.5, n).mul(0.018)).add(smoothstep(0.5, 0, r).mul(smoothstep(-0.1, 0.35, n)).mul(0.02))));
    m.opacityNode = thick.mul(0.93).mul(smoothstep(0, 0.25, on));
    m.name = 'night-drake-sky';
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    mesh.name = m.name;
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, on, t, key: 0, age: 0, seen: 0, gone: 0, size: 1, of: null };
  }

  private make(key: number, village: number, at: THREE.Vector3, fwd: THREE.Vector3): Drake {
    // One that has gone is used again.
    let b = this.drakes.find((x) => x.free);
    if (!b) {
      const S = (this.shapes ??= drakeShapes()), u = { whole: uniform(0), heat: uniform(0), hurt: uniform(0), paint: uniform(new THREE.Color()) }, mat = this.material(u);
      const part = (g: THREE.BufferGeometry, at: THREE.Vector3 | null, flip = 1): THREE.Group => {
        const G = new THREE.Group(), mesh = new THREE.Mesh(g, mat);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        if (at) G.position.set(at.x * flip, at.y, at.z);
        G.add(mesh);
        return G;
      };
      const root = new THREE.Group(), hide = new DrakeHide(), head = part(S.skull, null), jaw = part(S.jaw, JAW), legL = part(S.legL, HIP, -1), legR = part(S.legR, HIP);
      root.name = 'night-drake-body';
      head.add(jaw);
      root.add(part(hide.geometry, null), head, legL, legR);
      this.group.add(root);
      b = { root, hide, head, jaw, legL, legR, ...u, pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(), mouth: new THREE.Vector3(), breath: new THREE.Vector3() } as Drake;
      this.drakes.push(b);
    }
    Object.assign(b, {
      key, village, seen: 0, born: this.t, h: 0, ph: 0, bank: 0, pitch: 0, beat: 1, brake: 0, turn: 0, gape: 0, struckT: -1, low: 0, free: false, going: false, fall: -1, landed: -1, fire: 0, tips: [[], []],
      pose: { head: new THREE.Vector3(0, 0.9, 4), face: new THREE.Vector3(0, -0.1, 1), arm: [0, 0], hand: [0, 0], fold: 0, belly: 0.2, swing: 0, lift: 0, wave: 0 },
    });
    b.pos.copy(at);
    b.fwd.copy(fwd);
    b.vel.copy(fwd).multiplyScalar(5);
    b.whole.value = b.hurt.value = 0;
    b.heat.value = this.num('heat');
    b.paint.value.setHex(TRIBE_COLOURS[village & 3]);
    b.root.visible = true;
    return b;
  }

  private lift(p: THREE.Vector3, h: number): THREE.Vector3 {
    const l = p.length() || 1;
    return p.clone().multiplyScalar((R + this.ground(p.x / l, p.y / l, p.z / l) + h) / l);
  }

  /** Starts a whirl of dark air at x, or round one that is going. */
  private darken(key: number, x: THREE.Vector3, size: number, of: Drake | null): Sky {
    let y = this.skies.find((k) => !k.mesh.visible);
    if (!y) this.skies.push((y = this.makeSky()));
    Object.assign(y, { key, age: 0, gone: 0, seen: this.frame, size, of });
    y.mesh.visible = true;
    y.mesh.position.copy(x);
    return y;
  }

  /** dt: effect time (slowed with the game). down: those shot down, by id. */
  update(dt: number, camera: THREE.Camera, casts: DrakeCast[], hunting: DrakeNow[], down: readonly number[] = []): void {
    this.frame++;
    this.t += dt;
    this.uT.value = this.t;
    if (dt <= 0) return;
    this.held.clear();
    const light = lookColour(DRAKE_LOOK.lightColour);

    // ---- her call: it gathers in the air behind her, then passes over her to the target
    for (const c of casts) {
      const up = c.feet.clone().normalize(), e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1), start = this.lift(c.feet.clone().addScaledVector(e1, -10), 12);
      let b = this.drakes.find((x) => !x.free && x.key === c.key);
      // The air darkens and turns where it will be.
      const sky = this.skies.find((x) => x.key === c.key) ?? this.darken(c.key, start.clone().addScaledVector(e1, -4), 1, null);
      if (c.k <= 0) sky.seen = this.frame;
      if (c.k <= 0 && c.t > 0.3 && Math.random() < dt * 70) {
        const g = Math.random() * 6.28, out = e2.clone().multiplyScalar(Math.cos(g)).addScaledVector(up, Math.sin(g));
        this.spawn(start.clone().addScaledVector(out, 7).addScaledVector(e1, rnd(2)), out.clone().multiplyScalar(-5).addScaledVector(e1.clone().cross(out), 4), 1, 0.06, 0, light.clone().multiplyScalar(1.4), 0.2, 0);
      }
      if (c.t < 0.7) continue;
      b ??= this.make(c.key, c.village, start, e1);
      b.seen = this.frame;
      b.whole.value = Math.min(1, b.whole.value + dt / 1.1);
      const k = smooth(0, 1, c.k) * 0.5 + c.k * 0.5;
      // Hanging on slow beats till she sends it; then down over her head and on.
      const goal = this.lift(start.clone().lerp(c.to, k).addScaledVector(e1, -AHEAD * k), 12 - 5 * Math.sin(Math.min(1, k * 1.6) * 3.14) + (this.num('height') - 12) * k);
      this.fly(b, dt, { goal, speed: 24, keen: 4.5, face: e1, look: null, gape: c.k > 0 && c.k < 0.7 ? 0.8 : 0.1, beat: c.k > 0.05 && c.k < 0.5 ? 0.3 : 1, brake: c.k > 0 ? 0 : 0.35, low: 0, fire: 0 });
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
      let b = this.drakes.find((x) => !x.free && x.key === -h.id);
      if (!b) {
        // The one her call brought takes over.
        b = this.drakes.find((x) => !x.free && !x.going && x.key > 0 && x.village === h.village && x.seen !== this.frame);
        if (b) b.key = -h.id;
        else b = this.make(-h.id, h.village, this.lift(h.at.clone().addScaledVector(h.to, -AHEAD), this.num('height')), h.to.clone());
      }
      b.seen = this.frame;
      b.whole.value = Math.min(1, b.whole.value + dt / 1.1);
      b.hurt.value = h.hurt >= 0 && h.hurt < 0.45 ? 1 - h.hurt / 0.45 : 0;
      b.struckT = h.struck;
      const high = this.num('height') + 0.7 * Math.sin(this.t * 0.45 + h.id), biting = h.struck >= 0 && h.struck < GULP;
      let height = high, gape = 0.04, beat = Math.sin(this.t * 0.8 + h.id * 2) > -0.25 ? 1 : 0.06, brake = 0, look: THREE.Vector3 | null = null;
      const d = h.foe ? b.pos.distanceTo(h.foe) : 99;
      if (h.fire >= 0) {
        // Its breath: the fire strikes the ground where the rules burn it (aheadCm), so it aims on past that: the jet takes
        // half a second to land, and it flies on meanwhile.
        height = 6.4;
        gape = 1;
        beat = 0.55;
        look = this.lift(h.at.clone().addScaledVector(h.to, 9.5), 0).addScaledVector(h.to.clone().cross(b.pos.clone().normalize()), 0.9 * Math.sin(h.fire * 6));
      } else if (biting) {
        height = 2.9 + 4 * smooth(0.05, 1.2, h.struck);
        gape = 0.34 + 0.5 * smooth(TOSS, TOSS + 0.12, h.struck) * (1 - smooth(TOSS + 0.28, TOSS + 0.42, h.struck)) - 0.32 * smooth(1, 1.2, h.struck);
      } else if (h.foe) {
        // Down on them, wings held high as it comes in; its head reaches out for them.
        height = h.how === 1 ? 6.4 + (high - 6.4) * smooth(16, 26, d) : 2.9 + (high - 2.9) * smooth(8, 24, d);
        look = h.foe.clone().addScaledVector(h.foe.clone().normalize(), 1);
        gape = h.how === 1 ? 0.35 * smooth(24, 16, d) : smooth(11, 6, d);
        beat = d < 9 && h.how === 0 ? 0.35 : 1;
        brake = h.how === 0 ? 0.4 * smooth(8, 5, d) : 0;
      }
      const heat = this.num('heat') * (1 + 0.5 * (1 - h.life)) + (h.fire >= 0 ? 2.6 : h.foe && h.how === 1 ? 2.2 * smooth(26, 15, d) : 0);
      b.heat.value += (heat - b.heat.value) * (1 - Math.exp(-dt * 5));
      const goal = this.lift(h.at.clone().addScaledVector(h.to, -AHEAD), height);
      this.fly(b, dt, { goal, speed: 22, keen: 6, face: h.to, look, gape, beat, brake, low: smooth(7.5, 3, height), fire: h.fire, bite: biting ? h.struck : -1 });
      if (h.struck >= 0 && h.struck < GULP + 0.6) this.hold(b, h.prey, h.struck);
      if (h.fire >= 0) this.breathe(b, dt);
      // Wounded, it trails smoke.
      if (h.life < 0.55 && Math.random() < dt * 9 * (1 - h.life)) this.smoke.add(b.pos.clone().add(new THREE.Vector3(rnd(0.8), rnd(0.5), rnd(0.8))), b.vel.clone().multiplyScalar(0.25), 0.8, 1.6, 1.4, 0.7);
      if (down.includes(h.id)) b.fall = 0;
    }

    // ---- gone: shot down, it falls; its time up, it climbs away into the dark
    let live = 0;
    for (const b of this.drakes) {
      if (b.free) continue;
      if (b.seen !== this.frame) {
        if (b.fall < 0 && b.key < 0 && !b.going && down.includes(-b.key)) b.fall = 0;
        if (b.fall >= 0) this.tumble(b, dt);
        else {
          const up = b.pos.clone().normalize();
          this.fly(b, dt, { goal: b.pos.clone().addScaledVector(b.fwd, 5).addScaledVector(up, 3), speed: 18, keen: 3, face: b.fwd.clone(), look: null, gape: b.going ? 0.05 : 0.7, beat: 1, brake: 0, low: 0, fire: 0 });
          b.h += dt;
          if (b.h > 1.6 && !b.going) {
            b.going = true;
            this.darken(b.key - 1e6, b.pos, 0.7, b);
          }
          if (b.going) b.whole.value = Math.max(0, b.whole.value - dt / 1.5);
        }
        if (b.whole.value <= 0 && (b.going || b.landed >= 0)) {
          b.free = true;
          b.root.visible = false;
          continue;
        }
      } else b.h = 0;
      live++;
    }
    this.counts.drakes = live;
    this.burn(dt, camera);
    this.trails(camera);
    this.smoke.update(dt, camera);
  }

  /** Flies it toward a goal and works out how it holds itself. */
  private fly(b: Drake, dt: number, o: { goal: THREE.Vector3; speed: number; keen: number; face: THREE.Vector3; look: THREE.Vector3 | null; gape: number; beat: number; brake: number; low: number; fire: number; bite?: number }): void {
    const up = b.pos.clone().normalize(), ease = (r: number): number => 1 - Math.exp(-dt * r), P = b.pose, bite = o.bite ?? -1;
    const want = o.goal.clone().sub(b.pos).multiplyScalar(o.keen);
    if (want.length() > o.speed) want.setLength(o.speed);
    // (Up and down it eases: a great weight.)
    const rise = want.dot(up);
    want.addScaledVector(up, clamp(rise, -9, 7) - rise);
    b.vel.lerp(want, ease(o.keen * 1.8));
    b.pos.addScaledVector(b.vel, dt);
    const climb = b.vel.dot(up), before = b.fwd.clone();
    b.fwd.lerp(o.face, ease(3.2));
    b.fwd.addScaledVector(up, -b.fwd.dot(up)).normalize();
    // It leans into its turns, noses down as it drops and rears a little as it brakes.
    const turn = up.dot(before.cross(b.fwd)) / Math.max(1e-3, dt);
    b.turn += (clamp(turn, -1.6, 1.6) - b.turn) * ease(4);
    b.bank += (clamp(-b.turn * 0.75, -0.8, 0.8) * (1 - 0.6 * o.low) - b.bank) * ease(4);
    b.beat += (o.beat - b.beat) * ease(3);
    b.brake += (o.brake - b.brake) * ease(6);
    b.low += (o.low - b.low) * ease(5);
    b.pitch += (clamp(-climb * 0.06, -0.45, 0.5) - 0.45 * b.brake - b.pitch) * ease(4);
    b.gape += (o.gape - b.gape) * ease(bite >= 0 ? 30 : 11);
    const S = this.num('size'), root = b.root, right = up.clone().cross(b.fwd).normalize();
    // The beat: a strong downstroke and a slower rise with the wings drawn in, the hand trailing behind the arm.
    b.ph += dt * (5.4 + 0.45 * clamp(climb, 0, 5) + 1.6 * b.brake);
    const w = b.ph + 0.42 * Math.sin(b.ph), s = Math.sin(w), lag = Math.sin(w - 1.05), A = b.beat;
    const arm = 0.14 + 0.5 * s * A + 0.42 * b.low * (1 - 0.35 * A) + 0.22 * b.brake, hand = -0.1 + 0.42 * lag * A - 0.1 * (1 - A) + 0.12 * b.brake;
    for (const k of [0, 1] as const) {
      const d = (k ? 1 : -1) * 0.12 * b.bank;
      P.arm[k] = arm + d;
      P.hand[k] = hand + 0.03 * Math.sin(this.t * 2.3 + k * 2);
    }
    // (Drawn in as they rise, bellied out as they press down.)
    P.fold = clamp(0.06 + 0.3 * Math.max(0, Math.cos(w)) * A + 0.12 * Math.max(0, -climb - 2) * (1 - A), 0, 0.5);
    P.belly = 0.24 - 0.55 * Math.cos(w) * A * 0.8 + 0.25 * b.brake;
    P.swing += (clamp(-b.turn * 0.75, -1.1, 1.1) - P.swing) * ease(2.2);
    P.lift += (clamp(0.12 - climb * 0.03 + 0.35 * b.brake, -0.5, 0.6) - P.lift) * ease(2.5);
    P.wave = this.t * 2.1 + b.key * 0.7;
    root.position.copy(b.pos).addScaledVector(up, -0.32 * s * A * S);
    root.quaternion.setFromRotationMatrix(this.m.makeBasis(right, up, b.fwd));
    root.quaternion.multiply(this.q.setFromAxisAngle(X, b.pitch)).multiply(this.q.setFromAxisAngle(Z, b.bank));
    root.scale.setScalar(S);
    root.updateMatrixWorld(true);

    // The neck: carried in a curve, level ahead; it reaches for what it looks at; after the bite it swings up and tosses.
    const head = new THREE.Vector3(0.25 * Math.sin(this.t * 0.9 + b.key) - 0.5 * b.turn, 1.0 + 0.1 * s * A, 4.1), face = new THREE.Vector3(-0.3 * b.turn, -0.12 + b.pitch * 0.7, 1);
    if (o.look) {
      const l = root.worldToLocal(o.look.clone());
      if (o.fire >= 0) {
        head.set(clamp(l.x * 0.12, -0.6, 0.6), 0.75, 4.0);
        face.copy(l).sub(head);
      } else {
        const k = smooth(16, 6, l.length());
        face.lerp(l.clone().sub(head).normalize(), 0.3 + 0.7 * k);
        // (Its jaws, not its skull, go to them.)
        const reach = l.clone().addScaledVector(face.clone().normalize(), -BITE.z).sub(CHEST);
        reach.setLength(clamp(reach.length(), 2.2, 3.6)).add(CHEST);
        reach.set(clamp(reach.x, -1.8, 1.8), clamp(reach.y, -2, 2), Math.max(2.8, reach.z));
        head.lerp(reach, k);
      }
    }
    if (bite >= 0) {
      const a = smooth(0, 0.5, bite), toss = smooth(TOSS - 0.12, TOSS + 0.12, bite) * (1 - smooth(1.05, 1.35, bite));
      const shake = (1 - a * 0.4) * smooth(0.05, 0.2, bite) * (1 - smooth(0.5, 0.65, bite)) * Math.sin(bite * 34);
      head.lerp(new THREE.Vector3(shake * 0.35, 1.5 + 0.35 * toss, 3.5 + 0.25 * toss), a);
      face.lerp(new THREE.Vector3(shake * 0.6, 0.25 + 1.5 * toss, 1), a);
    }
    const fast = bite >= 0 ? 16 : o.look ? 9 : 5;
    P.head.lerp(head, ease(fast));
    P.face.lerp(face.normalize(), ease(fast)).normalize();
    this.shape(b, S);

    // The dark drawn off its wingtips.
    if (b.whole.value > 0.3) for (const k of [0, 1] as const) {
      const T = b.tips[k], tip = this.tip(b, k);
      T.unshift({ x: tip, t: this.t, k: smooth(4, 9, b.vel.length()) });
      if (T.length > 90) T.pop();
    }
    b.fire = o.fire;
  }

  /** Lays the body over the pose, sets head, jaw and legs on it, and notes where its mouth is. */
  private shape(b: Drake, S: number): void {
    const P = b.pose;
    b.hide.pose(P);
    b.head.position.copy(P.head);
    const f = P.face, r = V1.set(0, 1, 0).cross(f).normalize();
    b.head.quaternion.setFromRotationMatrix(this.m.makeBasis(r, V2.copy(f).cross(r), f));
    b.jaw.rotation.x = 0.03 + 0.72 * b.gape;
    // Legs trail back under the tail, and come forward as it brakes.
    const leg = 1.15 - 1.3 * b.brake;
    b.legL.rotation.set(leg + 0.06 * Math.sin(this.t * 2.1), 0, -0.12);
    b.legR.rotation.set(leg + 0.06 * Math.sin(this.t * 2.1 + 1), 0, 0.12);
    b.root.updateMatrixWorld(true);
    b.mouth.set(0, -0.12, 0.95).applyMatrix4(b.head.matrixWorld);
    b.breath.set(0, -0.12, 0.95 + 1 / S).applyMatrix4(b.head.matrixWorld).sub(b.mouth).normalize();
  }

  private tip(b: Drake, k: 0 | 1): THREE.Vector3 {
    const P = b.pose, a = P.arm[k], h = a + P.hand[k] * 0.85;
    return new THREE.Vector3((k ? 1 : -1) * (0.5 + Math.cos(a) * 3 + Math.cos(h) * 4), 0.4 + Math.sin(a) * 3 + Math.sin(h) * 4, -0.3).applyMatrix4(b.root.matrixWorld);
  }

  /** Whoever it has caught: across its jaws, then head first down its throat as it tosses them. */
  private hold(b: Drake, id: number, t: number): void {
    const M = b.head.matrixWorld, down = smooth(TOSS, TOSS + 0.3, t), k = Math.max(0.002, 1 - smooth(TOSS + 0.2, GULP - 0.15, t));
    const ax = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).transformDirection(M);
    // The way they lie, feet to head: across the jaws; then in along the throat.
    const lie = ax(1, 0.12, 0).lerp(ax(0.1, 0.1, -1), down).normalize(), side = ax(0, 0.25, 1).addScaledVector(lie, 0);
    side.addScaledVector(lie, -side.dot(lie)).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(this.m.makeBasis(lie.clone().cross(side), lie, side));
    const p = new THREE.Vector3(0, BITE.y, BITE.z - 0.75 * down).applyMatrix4(M).addScaledVector(lie, -0.95 * k);
    this.held.set(id, { p, q, k });
  }

  /** Shot down: it drops, wings streaming up, hits, slides, and burns away. */
  private tumble(b: Drake, dt: number): void {
    const up = b.pos.clone().normalize(), P = b.pose, ease = (r: number): number => 1 - Math.exp(-dt * r), S = this.num('size');
    b.fall += dt;
    const floor = this.lift(b.pos, 0.5 * S);
    if (b.landed < 0) {
      b.vel.addScaledVector(up, -11 * dt);
      b.pos.addScaledVector(b.vel, dt);
      b.bank += dt * 1.5;
      b.pitch += (0.75 - b.pitch) * ease(2.5);
      if (b.pos.length() <= floor.length()) {
        b.landed = 0;
        for (let i = 0; i < 22; i++) this.smoke.add(b.pos.clone().add(new THREE.Vector3(rnd(3), rnd(3), rnd(3))), new THREE.Vector3(rnd(5), rnd(5), rnd(5)).addScaledVector(up, 1.2), 1.4, 2.4, 1.2 + Math.random(), 0.8);
        for (let i = 0; i < 40; i++) this.spawn(b.pos.clone(), new THREE.Vector3(rnd(7), rnd(7), rnd(7)).addScaledVector(up, 5), 0.8 + Math.random() * 0.6, 0.07, 0, lookColour(DRAKE_LOOK.emberColour).clone().multiplyScalar(2), 1, -5);
      }
    } else {
      b.landed += dt;
      b.vel.addScaledVector(up, -b.vel.dot(up)).multiplyScalar(Math.exp(-dt * 2.6));
      b.pos.copy(this.lift(b.pos.addScaledVector(b.vel, dt), 0.5 * S));
      b.pitch += (0 - b.pitch) * ease(9);
      b.bank += (0.3 - b.bank) * ease(9);
      if (b.landed > 1.6) {
        b.whole.value = Math.max(0, b.whole.value - dt / 3.4);
        if (Math.random() < dt * 40) this.spawn(b.pos.clone().add(new THREE.Vector3(rnd(3), rnd(1), rnd(3))), new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6)).addScaledVector(up, 1.4), 1.4, 0.05, 0, lookColour(DRAKE_LOOK.emberColour).clone().multiplyScalar(1.8), 0.4, 0.6);
        if (Math.random() < dt * 8) this.smoke.add(b.pos.clone().add(new THREE.Vector3(rnd(3), rnd(1), rnd(3))), up.clone().multiplyScalar(1.1), 0.9, 1.3, 1.8, 0.6);
      }
    }
    const on = b.landed >= 0 ? smooth(0, 0.35, b.landed) : 0;
    b.hurt.value = Math.max(0, b.hurt.value - dt * 2);
    b.heat.value += ((on ? 0.12 : 1.4) - b.heat.value) * ease(1.5);
    const flap = 0.12 * Math.sin(this.t * 13) * (1 - on);
    for (const k of [0, 1] as const) {
      P.arm[k] += ((on ? (k ? -0.28 : 0.26) : 1.05) + flap - P.arm[k]) * ease(on ? 10 : 4);
      P.hand[k] += ((on ? (k ? -0.02 : -0.3) : 0.35) - flap - P.hand[k]) * ease(on ? 10 : 4);
    }
    P.fold += (0.38 - P.fold) * ease(3);
    P.belly += ((on ? 0.12 : -0.7) - P.belly) * ease(4);
    P.lift += ((on ? -0.02 : 1) - P.lift) * ease(on ? 9 : 3);
    P.wave += dt * 5 * (1 - on);
    P.head.lerp(V1.set(on ? 0.9 : 0.3, on ? -0.35 : 1.7, on ? 3.9 : 3.3), ease(on ? 8 : 4));
    P.face.lerp(V1.set(on ? 0.5 : 0, on ? -0.08 : 0.8, 1).normalize(), ease(on ? 8 : 4)).normalize();
    b.gape += ((on ? 0.25 : 0.9) - b.gape) * ease(6);
    const right = up.clone().cross(b.fwd).normalize();
    b.root.position.copy(b.pos);
    b.root.quaternion.setFromRotationMatrix(this.m.makeBasis(right, up, b.fwd));
    b.root.quaternion.multiply(this.q.setFromAxisAngle(X, b.pitch)).multiply(this.q.setFromAxisAngle(Z, b.bank));
    b.root.updateMatrixWorld(true);
    this.shape(b, S);
    b.fire = -1;
  }

  /** Its breath: a jet from the jaws that strikes the ground and rolls out over it. */
  private breathe(b: Drake, dt: number): void {
    this.owed += dt * 120;
    const side = V1.set(rnd(1), rnd(1), rnd(1));
    for (; this.owed >= 1; this.owed--) {
      if (this.puffs.length >= PUFFS) this.puffs.shift();
      const a = Math.random() * dt, v = b.breath.clone().multiplyScalar(17 + rnd(2.5)).addScaledVector(side.set(rnd(1), rnd(1), rnd(1)), 1.5).addScaledVector(b.vel, 0.55);
      this.puffs.push({ x: b.mouth.clone().addScaledVector(v, a), v, age: a, life: 0.75 + Math.random() * 0.55, size: 0.42, grow: 3.1 + Math.random(), seed: Math.random(), turn: rnd(1.6), hit: false });
    }
    if (Math.random() < dt * 60) this.spawn(b.mouth.clone().addScaledVector(b.breath, Math.random() * 4), b.breath.clone().multiplyScalar(12).add(side.set(rnd(3), rnd(3), rnd(3))), 0.9, 0.06, 0, lookColour(DRAKE_LOOK.fireColour).clone().multiplyScalar(2.2), 1.2, -2);
  }
  private owed = 0;

  private burn(dt: number, camera: THREE.Camera): void {
    this.counts.puffs = this.puffs.length;
    if (!this.puffs.length && !this.fireMesh) return;
    if (!this.fireMesh) this.group.add((this.fireMesh = this.makeFire()));
    const s = V1;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i];
      f.age += dt;
      if (f.age >= f.life) {
        // Now and then the last of one goes up as smoke.
        if (Math.random() < 0.22) this.smoke.add(f.x, f.x.clone().normalize().multiplyScalar(1.6), f.size + f.grow * f.life * 0.6, 1.3, 1.4, 0.5);
        this.puffs.splice(i, 1);
        continue;
      }
      const up = f.x.clone().normalize(), low = R + this.ground(up.x, up.y, up.z) + 0.35;
      f.v.multiplyScalar(Math.max(0, 1 - (f.hit ? 2.6 : 0.7) * dt)).addScaledVector(up, (f.hit ? 5 : 0.5) * dt);
      f.x.addScaledVector(f.v, dt);
      if (f.x.length() < low) {
        f.x.setLength(low);
        const n = f.v.dot(up);
        if (!f.hit) {
          // It strikes and rolls outward.
          f.v.addScaledVector(up, -n).multiplyScalar(0.55).add(s.set(rnd(1), rnd(1), rnd(1)).multiplyScalar(3.4));
          f.v.addScaledVector(up, 0.9 - f.v.dot(up));
          f.hit = true;
        } else if (n < 0) f.v.addScaledVector(up, -n);
      }
    }
    // (The far ones first.)
    const cam = camera.position;
    this.puffs.sort((a, b) => b.x.distanceToSquared(cam) - a.x.distanceToSquared(cam));
    let n = 0;
    for (const f of this.puffs) {
      this.q.copy(camera.quaternion).multiply(Q1.setFromAxisAngle(Z, f.seed * 6.28 + f.turn * f.age));
      this.fireMesh.setMatrixAt(n, this.m.compose(f.x, this.q, s.setScalar((f.size + f.grow * f.age) * 1.35)));
      this.fireInfo!.setXY(n++, f.age / f.life, f.seed);
    }
    this.fireMesh.count = n;
    this.fireMesh.visible = n > 0;
    this.fireMesh.instanceMatrix.needsUpdate = this.fireInfo!.needsUpdate = true;
  }

  private makeFire(): THREE.InstancedMesh {
    const g = new THREE.PlaneGeometry(1, 1), mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    this.fireInfo = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 2), 2);
    this.fireInfo.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('fP', this.fireInfo);
    const I: N = varying(attribute('fP', 'vec2')), age: N = I.x, seed: N = I.y, p: N = uv().mul(2).sub(1), r: N = length(p);
    const n1: N = mx_noise_float(vec3(p.mul(1.7).add(seed.mul(37)), age.mul(2.2))), n2: N = mx_noise_float(vec3(p.mul(4.6).add(n1).add(seed.mul(71)), age.mul(4)));
    const body: N = float(0.98).sub(r).add(n1.mul(0.62)).add(n2.mul(0.34)).sub(age.mul(age).mul(0.75)), thick: N = smoothstep(0.02, 0.5, body).mul(smoothstep(1, 0.72, r));
    const c = (k: string): N => { const x = lookColour(DRAKE_LOOK[k]); return vec3(x.r, x.g, x.b); };
    // White-hot at the jaws, then gold, orange, deep red; soot in its last breath.
    const heat: N = body.mul(1.15).add(n2.mul(0.25)).sub(age.mul(1.05)).add(0.12);
    const flame: N = mix(c('fireDeep'), mix(c('fireColour'), c('fireCore'), smoothstep(0.4, 1.1, heat)), smoothstep(-0.25, 0.32, heat));
    mat.colorNode = mix(flame.mul(this.num('fire')).mul(smoothstep(0.25, 0, age).mul(1.6).add(1)), vec3(0.012, 0.01, 0.01), smoothstep(0.62, 0.98, age.add(n1.mul(0.25))).mul(0.85));
    mat.opacityNode = thick.mul(0.8).mul(smoothstep(1, 0.7, age)).mul(min(age.mul(12), 1).mul(0.5).add(0.5));
    mat.name = 'night-drake-fire';
    const M = new THREE.InstancedMesh(g, mat, PUFFS);
    M.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    M.name = mat.name;
    M.frustumCulled = false;
    M.renderOrder = 5;
    M.count = 0;
    M.visible = false;
    return M;
  }

  /** Dark air drawn off the wingtips. */
  private trails(camera: THREE.Camera): void {
    if (!this.drakes.length) return;
    if (!this.strands) {
      const light = lookColour(DRAKE_LOOK.lightColour), dark = lookColour(DRAKE_LOOK.darkColour);
      this.strands = new Strands('night-drake-trails', { core: light, glow: dark.clone().lerp(light, 0.01), deep: dark, coreK: 0.05, glowK: 1, pace: 0.5 }, 1600);
      this.group.add(this.strands.mesh);
    }
    const S = this.strands, life = this.num('trail');
    S.begin(camera, this.t);
    for (const b of this.drakes) {
      if (b.free) continue;
      for (const side of [0, 1]) {
        const T = b.tips[side];
        while (T.length && this.t - T[T.length - 1].t > life) T.pop();
        // (Sharp turns soften as the air spreads.)
        for (let i = 2; i < T.length - 1; i++) T[i].x.lerp(this.mid.copy(T[i - 1].x).add(T[i + 1].x).multiplyScalar(0.5), 0.3);
        for (let i = 0; i < T.length; i++) {
          const a = (this.t - T[i].t) / life;
          S.pts[i].copy(T[i].x);
          S.wid[i] = 0.05 + 0.4 * Math.sqrt(a);
          S.str[i] = Math.min(1, i / 2) * (1 - a) * 0.8 * T[i].k * b.whole.value;
        }
        S.ribbon(T.length, b.key * 0.37 + side * 0.5);
      }
    }
    S.end();
  }

  /** Lights for the fire light pool: the ember in its chest, and the blaze where its breath strikes. */
  lights(out: { x: number; y: number; z: number; r: number; g: number; b: number; range: number; flicker: number; seed: number }[]): void {
    const c = lookColour(DRAKE_LOOK.fireColour);
    for (const b of this.drakes) {
      if (b.free) continue;
      const k = b.whole.value * this.num('light') * b.heat.value;
      out.push({ x: b.pos.x, y: b.pos.y, z: b.pos.z, r: c.r * k, g: c.g * k, b: c.b * k, range: 9, flicker: 0.06, seed: b.key * 0.37 });
      if (b.fire >= 0) {
        const f = this.num('fireLight'), at = b.mouth.clone().addScaledVector(b.breath, 5);
        out.push({ x: at.x, y: at.y, z: at.z, r: c.r * f, g: c.g * f, b: c.b * f, range: 17, flicker: 0.3, seed: b.key * 0.61 });
      }
    }
  }
}
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), CHEST = new THREE.Vector3(0, 0.2, 1.25);
