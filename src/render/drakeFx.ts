/**
 * Night Drake's look (steps 170, 252): a piece of the night with a furnace inside it. As she calls, the daylight drains
 * away round her and a tear opens in the air behind her, stars in it (drakeNight.ts); two eyes, then a great black dragon
 * leans on the dark and comes through it, rears and roars. It roams on long beats that throw up dust and lay the grass
 * down. When it picks someone it climbs, folds its wings and falls on them, and labours up again with them in its jaws; or
 * the fire in its chest brightens, runs up its throat, and pours over the ground as a river that leaves the grass burning.
 * Its time up, it goes back through another tear. Shot down, it crashes, ploughs up the ground and burns out from inside.
 *
 * The body is drakeModel.ts, laid afresh each frame over the pose worked out here. Every number and colour is in
 * DRAKE_LOOK (src/render/spellLooks.ts). Graphics only: where it hunts and whom is the rules'.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { otherWhirls } from './blast';
import { Debris } from './debris';
import { DrakeNight } from './drakeNight';
import { DrakeCall } from './drakeCall';
import { otherDusks } from './eclipse';
import type { FireFx } from './fire';
import { gradeSun } from './mistLight';
import { DRAKE_LOOK, lookColour, lookNum } from './spellLooks';
import { BITE, BONE, DrakeHide, drakeShapes, EYE, FLESH, HIP, JAW, PLATE, SKIN, type DrakePose, type DrakeShapes } from './drakeModel';
import { TRIBE_COLOURS } from './standins';
import { R } from './terrainMath';
import { Strands } from './strands';
import { Wisps } from './wisps';
import { spellSight } from './spellSight';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, cameraPosition, cross, exp, floor, dFdx, dFdy, dot, faceDirection, float, fract, fwidth, length, max, min, mix, mx_noise_float, normalView, normalWorld, normalize, positionView, positionWorld, pow, sin, smoothstep, step, uniform, uv, varying, vec2, vec3 } = tsl as any;

/** Her call under way: key, whose, her feet, the target, seconds into it, and the flight to the target 0..1 (0: still gathering). */
export interface DrakeCast { key: number; village: number; feet: THREE.Vector3; staff?: THREE.Vector3 | null; to: THREE.Vector3; t: number; k: number }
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
const PUFFS = 460;
/** Cut nowhere. */
const WARM = new THREE.Color(1, 0.72, 0.36);
const WHOLE = new THREE.Vector4(0, 0, 0, -99);

interface Drake {
  root: THREE.Group; hide: DrakeHide; head: THREE.Group; jaw: THREE.Group; legL: THREE.Group; legR: THREE.Group;
  /** How much of it is there (0 none .. 1 whole); the fire in it; how hurt it flashes. */
  whole: N; heat: N; hurt: N; paint: N; cut: N; gorge: N; out: N; day: N;
  jet: THREE.Mesh; jetK: N; tear: DrakeNight | null; roared: boolean; sin: number; bitten: number; breaths: number; mid: THREE.Vector3 | null; litAt: number; plough: number; layer: number;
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
interface Gust { at: THREE.Vector3; t: number; k: number }
interface Puff { x: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; seed: number; turn: number; hit: boolean; of: Drake }

export class DrakeFx {
  readonly group = new THREE.Group();
  /** For the tools. */
  readonly counts = { drakes: 0, puffs: 0 };
  /** Those in its jaws, by unit: drawn there (kin.ts). */
  readonly held = new Map<number, DrakeHeld>();
  private shapes: DrakeShapes | null = null;
  private readonly drakes: Drake[] = [];
  private readonly smoke: Wisps;
  private readonly tears: DrakeNight[] = [];
  private readonly called: DrakeCall;
  /** The streams of night from her staff into the sky this frame: from, to, seconds of her call. */
  private readonly streams: { a: THREE.Vector3; b: THREE.Vector3; t: number; key: number }[] = [];
  private gusts: Gust[] = [];
  private readonly debris: Debris;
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
    private readonly fire: FireFx,
    private readonly dayAt: (p: THREE.Vector3) => number,
    /** Sets the grass alight: one key for each breath, the middle of the burnt place, where, how wide (m). */
    private readonly scorch: (key: number, mid: THREE.Vector3, p: THREE.Vector3, wide: number) => void,
  ) {
    this.group.name = 'night-drake';
    this.smoke = new Wisps('night-drake-smoke', lookColour(DRAKE_LOOK.darkColour), new THREE.Color(0.02, 0.018, 0.02), 170);
    this.group.add(this.smoke.mesh);
    this.debris = new Debris('night-drake', new THREE.Color(0.06, 0.045, 0.032), new THREE.Color(0.17, 0.14, 0.105), new THREE.Color(0.1, 0.13, 0.04), lookColour(DRAKE_LOOK.fireColour), ground);
    this.debris.ownLight = 0;
    this.group.add(this.debris.group);
    this.called = new DrakeCall(ground);
    this.group.add(this.called.group);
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
    this.tear();
    if (!this.fireMesh) this.group.add((this.fireMesh = this.makeFire()));
    this.trails(camera);
    // (Its fire, jet, tear, dust and smoke are kept drawn, empty, till prepared().)
    this.warm = [b.jet, this.tears[0].mesh, this.fireMesh, this.smoke.mesh, ...this.called.parts];
    this.debris.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) this.warm.push(o); });
    this.keepWarm();
    return [b.root];
  }
  private warm: THREE.Object3D[] = [];
  private keepWarm(): void {
    for (const o of this.warm) { o.visible = true; const m = o as THREE.InstancedMesh; if (m.isInstancedMesh && !m.count) m.count = 1; }
  }
  prepared(): void {
    for (const o of this.warm) o.visible = false;
    this.warm = [];
  }

  private num(k: string): number {
    return lookNum(DRAKE_LOOK, k);
  }

  /** Hide, bone, skin and flesh in one: `dI` says which (drakeModel.ts). */
  private material(d: { whole: N; heat: N; hurt: N; paint: N; cut: N; gorge: N; out: N; day: N }): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
    const I: N = varying(attribute('dI', 'vec4')), around: N = I.x, along: N = I.y, tone: N = I.z, kind: N = I.w;
    const is = (k: number): N => step(k - 0.5, kind).mul(step(kind, k + 0.5));
    const bone: N = is(BONE), eye: N = is(EYE), skin: N = is(SKIN), flesh: N = is(FLESH), plate: N = is(PLATE), hide: N = float(1).sub(bone).sub(eye).sub(skin).sub(flesh).sub(plate);
    const c3 = (k: string): N => { const c = lookColour(DRAKE_LOOK[k]); return vec3(c.r, c.g, c.b); };
    const ember: N = c3('emberColour');
    // Scales: rows of small shields, each lying over the next, a keel down its middle; broad plates across the belly.
    const belly: N = smoothstep(0.7, 0.78, around).mul(hide);
    // (Fewer round the thin parts; too small to see, they even out, so nothing glitters.)
    const u: N = along.mul(6.4), v: N = around.mul(mix(float(5), float(17), smoothstep(0.26, 0.5, tone))), near: N = smoothstep(0.9, 0.3, fwidth(u).add(fwidth(v)));
    const row: N = floor(u), sx: N = fract(v.add(row.mul(0.5))).sub(0.5), sy: N = fract(u), tip: N = float(0.98).sub(sx.mul(sx).mul(2.6)), over: N = smoothstep(0.02, -0.03, sy.sub(tip));
    const chip: N = fract(sin(dot(vec2(row, floor(v.add(row.mul(0.5)))), vec2(12.99, 78.23))).mul(43758.5));
    const shield: N = over.mul(sy.mul(0.62).add(0.3).add(smoothstep(0.12, 0, abs(sx)).mul(0.16)).sub(chip.mul(0.14))).add(over.oneMinus().mul(0.12));
    const band: N = fract(along.mul(3.4)), plates: N = smoothstep(0, 0.1, band).mul(band.mul(0.45).add(0.5));
    const scale: N = mix(float(0.6), mix(shield, plates, belly), near), ribs: N = smoothstep(0.35, 0.95, sin(along.mul(9.5))).mul(smoothstep(0.4, 0.46, tone)).mul(smoothstep(0.63, 0.56, tone)).mul(smoothstep(0.28, 0.4, around)).mul(smoothstep(0.74, 0.62, around)).mul(hide);
    // Skin: veins running out from the wrist, creases across; bone: fine cracks and grain.
    const vein: N = mx_noise_float(vec3(around.mul(7), along.mul(2.2), tone.mul(9))).abs(), fine: N = mx_noise_float(vec3(around.mul(24), along.mul(9), tone.mul(5)));
    const grain: N = mx_noise_float(vec3(along.mul(3), around.mul(16), tone.mul(11))), crack: N = smoothstep(0.045, 0, mx_noise_float(vec3(along.mul(4.6), around.mul(5.5), tone.mul(21))).abs());
    // Old wounds in the wings: healed seams, holes that never closed, a torn hem.
    const inWing: N = skin.mul(step(tone, 4)), wound: N = mx_noise_float(vec3(around.mul(3.1), along.mul(2.6), tone.mul(31))).toVar(), clear: N = smoothstep(0.1, 0.24, around.min(around.oneMinus())).mul(smoothstep(0.2, 0.35, along));
    const hole: N = inWing.mul(clear).mul(smoothstep(0.42, 0.44, wound.add(fine.mul(0.12)))), healed: N = inWing.mul(clear).mul(smoothstep(0.3, 0.4, wound));
    const seam: N = inWing.mul(smoothstep(0.016, 0.004, abs(mx_noise_float(vec3(around.mul(1.9), along.mul(1.5), tone.mul(17))).sub(0.13)))).mul(smoothstep(-0.2, 0.1, grain));
    const hem: N = along.sub(float(1).sub(abs(mx_noise_float(vec3(around.mul(5.5), tone.mul(23), 1))).mul(0.2)).sub(abs(mx_noise_float(vec3(around.mul(17), tone.mul(29), 2))).mul(0.075))), torn: N = inWing.mul(step(0, hem)).mul(smoothstep(0.03, 0.09, around.min(around.oneMinus())));
    const rise: N = scale.mul(hide).mul(0.03).add(ribs.mul(0.05)).add(healed.add(seam).mul(0.012)).add(smoothstep(0.14, 0, vein).mul(skin).mul(0.02)).add(fine.mul(skin).mul(0.005)).add(grain.mul(0.004).sub(crack.mul(0.005)).mul(bone.add(plate)));

    const mott: N = mx_noise_float(vec3(along.mul(0.8), around.mul(3), 4)).mul(0.5).add(0.5);
    const hideCol: N = mix(c3('hideColour').mul(0.6), c3('hideHigh'), scale.pow(1.6).mul(mott.mul(0.6).add(0.45)).add(belly.mul(0.25)).add(ribs.mul(0.12)));
    const skinCol: N = mix(c3('hideColour'), c3('skinColour'), smoothstep(0.02, 0.3, vein).mul(0.75).add(fine.mul(0.2)).add(0.15).clamp(0, 1)).mul(smoothstep(0, 0.1, around.min(around.oneMinus())).mul(0.45).add(0.55));
    const scarred: N = mix(skinCol, c3('scarColour'), healed.mul(0.55).add(seam.mul(0.8)).clamp(0, 1).mul(grain.mul(0.4).add(0.7)));
    const boneCol: N = c3('boneColour').mul(tone.mul(0.8).add(0.12)).mul(grain.mul(0.35).add(0.85)).mul(crack.mul(-0.65).add(1));
    // Its tribe's paint: bars across the snout and brow of the mask, and rings of it in the middle of each wing's skin.
    const mask: N = bone.mul(step(0.78, tone)).mul(step(tone, 0.82));
    const bars: N = smoothstep(0.08, 0.13, along).mul(smoothstep(0.58, 0.52, around)).mul(max(max(smoothstep(0.035, 0.02, abs(along.sub(1.18))), smoothstep(0.035, 0.02, abs(along.sub(1.36)))), smoothstep(0.05, 0.03, abs(around.sub(0.02))).mul(step(1.36, along).oneMinus()).mul(step(0.5, along))));
    const at: N = length(vec2(around.sub(0.5).mul(1.5), along.sub(0.55).mul(1.9))), panel: N = skin.mul(step(tone, 3.3));
    const rings: N = max(max(smoothstep(0.045, 0.03, abs(at.sub(0.42))), smoothstep(0.035, 0.02, abs(at.sub(0.27)))), smoothstep(0.13, 0.11, at));
    const worn: N = smoothstep(-0.35, 0.1, mx_noise_float(vec3(along.mul(9), around.mul(9), tone.mul(13))));
    const paint: N = mask.mul(bars).add(panel.mul(rings).mul(0.6)).mul(worn).mul(this.num('paint'));
    const plateCol: N = mix(c3('hideHigh'), c3('boneColour'), smoothstep(0.2, 1, along).mul(0.55)).mul(grain.mul(0.3).add(0.9));
    m.colorNode = mix(hideCol.mul(hide).add(scarred.mul(skin)).add(boneCol.mul(bone)).add(plateCol.mul(plate)).add(c3('fleshColour').mul(flesh).mul(tone)), d.paint, paint.clamp(0, 1)).mul(step(faceDirection, 0).mul(hide.add(bone)).mul(step(-50, d.cut.w)).oneMinus());
    // (Dull: a low sun on anything smoother turns the black dragon silver.)
    m.roughnessNode = hide.mul(scale.mul(-0.06).add(0.89)).add(skin.mul(0.85)).add(bone.mul(0.81)).add(plate.mul(0.81)).add(flesh.mul(0.4)).add(eye.mul(0.4));
    // (Little sheen: the sun on a rough black thing is grey all the same.)
    m.specularIntensityNode = hide.mul(0.45).add(skin.mul(0.16)).add(bone.add(plate).mul(0.6)).add(flesh.add(eye));
    // (Its relief, from how the height changes across the screen.)
    // (No steeper than this: the brink of a scale would throw single white sparks.)
    const steep = (h: N, d: N): N => { const l: N = length(d).mul(0.5); return h.clamp(l.negate(), l); };
    const px: N = dFdx(positionView), py: N = dFdy(positionView), nv: N = normalView, r1: N = cross(py, nv), r2: N = cross(nv, px), det: N = dot(px, r1).mul(faceDirection);
    m.normalNode = normalize(abs(det).mul(nv).sub(det.sign().mul(steep(dFdx(rise), px).mul(r1).add(steep(dFdy(rise), py).mul(r2))).mul(near)));
    // The fire in it: between the scales of its throat and chest, brighter as it draws breath; in its mouth and eyes.
    const V: N = normalize(cameraPosition.sub(positionWorld)), edge: N = pow(float(1).sub(abs(dot(normalWorld, V))), float(3));
    const chest: N = smoothstep(0.47, 0.58, tone).mul(smoothstep(0.86, 0.66, tone)).mul(smoothstep(0.3, 0.62, around)).mul(hide).mul(step(along, 13));
    const pulse: N = sin(this.uT.mul(2.4).sub(along.mul(1.1))).mul(0.2).add(0.8), roil: N = mx_noise_float(vec3(along.mul(1.7), around.mul(5), this.uT.mul(1.6))).mul(0.6).add(mx_noise_float(vec3(along.mul(4.5), around.mul(11), this.uT.mul(2.6))).mul(0.35)).mul(0.5).add(0.5);
    // (Dark ribs stand before the glow; between the scales it is brightest. The breath runs up the throat as a knot of light.)
    const gap: N = float(1).sub(scale).pow(2), knot: N = exp(pow(tone.sub(mix(float(0.6), float(1.02), d.gorge)).div(0.055), 2).negate()).mul(step(0.01, d.gorge)).mul(smoothstep(0.2, 0.6, around)).mul(hide);
    const crackle: N = smoothstep(0.55, 0.12, scale).mul(near).add(near.oneMinus().mul(0.22)), deepIn: N = smoothstep(0.42, 0.8, roil).mul(smoothstep(0.5, 0.95, around));
    const furnace: N = chest.mul(d.heat).mul(pulse).mul(crackle.mul(roil.mul(1.5).add(0.25)).mul(1.5).add(deepIn.mul(smoothstep(0.5, 2, d.heat)).mul(0.55))).mul(ribs.mul(-0.75).add(1)).add(knot.mul(gap.mul(2.2).add(0.5)).mul(1.4)).add(gap.mul(hide).mul(d.out).mul(roil).mul(1.7)).mul(this.num('furnace'));
    const seams: N = furnace;
    // The sun through its wings: warm where the skin is thin, veins and scars dark across it.
    const L: N = normalize(vec3(gradeSun)), sunN: N = dot(normalWorld, L), eyeN: N = dot(normalWorld, V), across: N = smoothstep(0.02, -0.12, sunN.mul(eyeN).sign().mul(min(abs(sunN), abs(eyeN))));
    const thin: N = smoothstep(0.015, 0.16, vein).mul(0.72).add(0.28).mul(smoothstep(-0.5, 0.45, mx_noise_float(vec3(around.mul(2.3), along.mul(1.8), tone.mul(13)))).mul(0.75).add(0.25)).mul(healed.mul(-0.5).add(1)).mul(seam.mul(-0.8).add(1)).mul(smoothstep(0, 0.16, around.min(around.oneMinus())).mul(0.6).add(0.4)).mul(fine.mul(0.35).add(0.9));
    const lit: N = c3('skinLight').mul(skin).mul(across).mul(abs(sunN).mul(0.75).add(0.25)).mul(thin).mul(d.day).mul(this.num('through'));
    // Where it is still coming through the dark: the cold light of the tear on the cut.
    const depth: N = dot(positionWorld, d.cut.xyz).sub(d.cut.w), ragged: N = depth.sub(mx_noise_float(positionWorld.mul(2.2)).mul(0.25).add(0.1)), wet: N = smoothstep(0.7, 0.0, ragged).mul(step(-50, d.cut.w));
    const n: N = mx_noise_float(vec3(along.mul(1.3), around.mul(4), tone.mul(6).add(this.uT.mul(0.2)))).mul(0.6).add(mx_noise_float(vec3(along.mul(5), around.mul(13), tone.mul(17))).mul(0.4)).mul(0.5).add(0.5);
    const cut: N = d.whole.mul(1.25).sub(n.add(0.12)), brink: N = smoothstep(0.08, 0, cut).mul(step(d.whole, 0.995));
    // (Cut open, there is only the dark inside it.)
    const inside: N = step(faceDirection, 0).mul(hide.add(bone)).mul(step(-50, d.cut.w));
    m.emissiveNode = lit.add(c3('lightColour').mul(wet.mul(wet).mul(0.22))).add(ember.mul(seams.add(eye.mul(this.num('eyeGlow'))).add(flesh.mul(d.heat).mul(0.6)).add(brink.mul(2.2))).mul(inside.oneMinus()))
      .add(c3('lightColour').mul(edge.mul(d.day.mul(-0.031).add(0.045)).mul(hide.add(skin).add(bone.mul(0.5)).add(plate.mul(0.6)))))
      .add(vec3(1, 0.16, 0.05).mul(d.hurt).mul(edge.mul(1.2).add(0.1)));
    m.maskNode = max(cut, step(0.995, d.whole).sub(0.5)).greaterThan(0).and(ragged.greaterThan(0)).and(max(hole, torn).lessThan(0.5));
    m.name = 'night-drake';
    return m;
  }

  /** A tear that is not in use. */
  private tear(): DrakeNight {
    let y = this.tears.find((x) => !x.mesh.visible);
    if (!y) { this.tears.push((y = new DrakeNight())); this.group.add(y.mesh); }
    return y;
  }
  /** Opens a tear at x across the way `fwd`, turned somewhat to the player so that it is seen. */
  private open(key: number, x: THREE.Vector3, fwd: THREE.Vector3, camera: THREE.Camera, size: number): DrakeNight {
    const up = x.clone().normalize(), side = camera.position.clone().sub(x);
    side.addScaledVector(fwd, -side.dot(fwd)).addScaledVector(up, -side.dot(up)).normalize();
    const y = this.tear();
    y.start(key, x, fwd.clone().addScaledVector(side, 0.75).addScaledVector(up, 0.12), size);
    y.seen = this.frame;
    return y;
  }
  /** Air struck down at the ground below p: the grass lies down in a ring and dust rolls out of it. */
  private gust(p: THREE.Vector3, k: number, dust: number): void {
    const at = this.lift(p, 0.1);
    if (this.gusts.length >= 5) this.gusts.shift();
    this.gusts.push({ at, t: 0, k });
    if (dust > 0) this.debris.skirt(at, 1.6, dust, 4.5 + 3 * k, 0.9 + 0.5 * k, 0.4 * Math.min(1, k));
  }

  private make(key: number, village: number, at: THREE.Vector3, fwd: THREE.Vector3): Drake {
    // One that has gone is used again.
    let b = this.drakes.find((x) => x.free);
    if (!b) {
      const S = (this.shapes ??= drakeShapes()), u = { whole: uniform(0), heat: uniform(0), hurt: uniform(0), paint: uniform(new THREE.Color()), cut: uniform(WHOLE.clone()), gorge: uniform(0), out: uniform(0), day: uniform(1) }, mat = this.material(u);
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
      const { jet, jetK } = this.makeJet();
      this.group.add(root, jet);
      b = { jet, jetK, root, hide, head, jaw, legL, legR, ...u, pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(), mouth: new THREE.Vector3(), breath: new THREE.Vector3() } as Drake;
      this.drakes.push(b);
    }
    Object.assign(b, {
      key, village, seen: 0, born: this.t, h: 0, ph: 0, bank: 0, pitch: 0, beat: 1, brake: 0, turn: 0, gape: 0, struckT: -1, low: 0, free: false, going: false, fall: -1, landed: -1, fire: 0, tips: [[], []], tear: null, roared: false, sin: 0, bitten: 0, breaths: 0, mid: null, litAt: 0, plough: 0,
      pose: { head: new THREE.Vector3(0, 0.9, 4), face: new THREE.Vector3(0, -0.1, 1), arm: [0, 0], hand: [0, 0], fold: 0, belly: 0.2, swing: 0, lift: 0, wave: 0 },
    });
    b.pos.copy(at);
    b.fwd.copy(fwd);
    b.vel.copy(fwd).multiplyScalar(5);
    b.whole.value = b.hurt.value = b.gorge.value = b.out.value = 0;
    b.cut.value.copy(WHOLE);
    b.heat.value = this.num('heat');
    b.paint.value.setHex(TRIBE_COLOURS[village & 3]);
    b.root.visible = true;
    return b;
  }

  private lift(p: THREE.Vector3, h: number): THREE.Vector3 {
    const l = p.length() || 1;
    return p.clone().multiplyScalar((R + this.ground(p.x / l, p.y / l, p.z / l) + h) / l);
  }

  /** dt: effect time (slowed with the game). down: those shot down, by id. */
  update(dt: number, camera: THREE.Camera, casts: DrakeCast[], hunting: DrakeNow[], down: readonly number[] = []): void {
    this.frame++;
    this.t += dt;
    this.uT.value = this.t;
    if (dt <= 0) return this.keepWarm();
    this.held.clear();
    this.called.begin();
    this.streams.length = 0;
    const light = lookColour(DRAKE_LOOK.lightColour);

    // ---- her call: it gathers in the air behind her, then passes over her to the target
    for (const c of casts) {
      const up = c.feet.clone().normalize(), e1 = c.to.clone().sub(c.feet);
      e1.addScaledVector(up, -e1.dot(up)).normalize();
      const e2 = up.clone().cross(e1), start = this.lift(c.feet.clone().addScaledVector(e1, -10), this.num('sky') * 0.44);
      let b = this.drakes.find((x) => !x.free && x.key === c.key);
      const day = this.dayAt(c.feet);
      // The day drains away round her, and the dark is torn open behind her.
      otherDusks.push({ at: c.feet.clone().addScaledVector(e1, -4), r: 21, deep: smooth(0.05, 1.1, c.t) * (1 - smooth(0.5, 1, c.k)) * this.num('drain') * (0.25 + 0.75 * day) });
      const y = this.tears.find((x) => x.mesh.visible && x.key === c.key) ?? this.open(c.key, start, e1, camera, this.num('sky') / 2);
      y.seen = this.frame;
      // The light about her runs into the stone of her staff, which goes black; from it night streams up into the sky.
      const stone = c.staff ?? c.feet.clone().addScaledVector(up, 2.6);
      if (c.t < 0.85) for (let i = Math.random() < (dt * 150) % 1 ? 1 : 0; i < Math.floor(dt * 150) + 1; i++) {
        const g = Math.random() * 6.28, out = e2.clone().multiplyScalar(Math.cos(g)).addScaledVector(e1, Math.sin(g)).addScaledVector(up, rnd(0.5) + 0.1).normalize(), far = 2.5 + Math.random() * 4;
        this.spawn(stone.clone().addScaledVector(out, far), out.clone().multiplyScalar(-far * 1.9).addScaledVector(up.clone().cross(out), 2.6), 0.5, 0.045, -0.04, light.clone().lerp(WARM, 0.55 * day).multiplyScalar(1.4), 0, 0);
      }
      this.called.black(stone, smooth(0.35, 0.75, c.t) * (1 - smooth(0.25, 0.8, c.k)) * (1 + 0.06 * Math.sin(c.t * 30)));
      if (c.t > 0.35 && c.t < 1.5 && Math.random() < dt * 55) {
        const k = Math.random() * smooth(0.3, 0.8, c.t), way = start.clone().sub(stone);
        this.smoke.add(stone.clone().addScaledVector(way, k).addScaledVector(up, 3.2 * k * (1 - k)), way.clone().multiplyScalar(0.5), 0.35 + 1.1 * k, 0.7, 0.7, 0.75);
      }
      if (c.t > 0.3 && c.t < 2.1) this.streams.push({ a: stone, b: start, t: c.t, key: c.key });
      // Her shadow stretches out behind her and grows wings; it goes as the drake comes.
      this.called.shade(c.feet, e1.clone().negate(), smooth(0.05, 1.05, c.t), 1 - smooth(1.45, 2.1, c.t), this.t, day);
      if (c.t > 1.0 && c.t < 2.7) {
        // Black smoke pours from the wound and rolls out over the ground.
        for (let i = Math.random() < dt * 60 ? 1 : 0; i > 0; i--) {
          const g = Math.random() * 6.28, out = e2.clone().multiplyScalar(Math.cos(g)).addScaledVector(e1, Math.sin(g)), low = Math.random() < 0.7;
          if (low) this.smoke.add(this.lift(start.clone().addScaledVector(out, 1.5 + Math.random() * 2.5), 0.5), out.clone().multiplyScalar(6 + Math.random() * 5), 2.4, 2.2, 1.9 + Math.random(), 0.42);
          else this.smoke.add(start.clone().addScaledVector(e2, rnd(5)).addScaledVector(up, -4 + rnd(3)).addScaledVector(e1, 0.8), up.clone().multiplyScalar(-8 - Math.random() * 4).addScaledVector(e1, 1.5), 1.3, 1.6, 1.3, 0.7);
        }
      }
      const cuts = clamp((c.t - 0.55) / 0.5, 0, 1), torn = smooth(1.02, 1.5, c.t), blaze = smooth(0.6, 1.5, c.t) * (1 - 0.85 * smooth(0.2, 0.8, c.k));
      const dark = smooth(0.6, 1.0, c.t), eyes = smooth(0.75, 1.0, c.t);
      let push = 0, z = -9;
      V3.set(0, -0.08, 0);
      if (c.t >= 0.75) {
        b ??= this.make(c.key, c.village, start.clone().addScaledVector(e1, -10.5), e1);
        b.seen = y.seen = this.frame;
        b.tear = y;
        b.whole.value = 1;
        const k = smooth(0, 1, c.k) * 0.5 + c.k * 0.5, come = smooth(1.12, 1.92, c.t), roar = smooth(1.45, 1.62, c.t) * (1 - smooth(2.15, 2.4, c.t));
        // Out of the dark, up on its beating wings with a roar; then down over her head and on.
        const goal = this.lift(start.clone().addScaledVector(e1, (come - 1) * 10.5 * (1 - k)).lerp(c.to, k).addScaledVector(e1, -AHEAD * k), this.num('sky') * 0.44 * (1 - k) + 1.2 * roar - 4 * Math.sin(Math.min(1, k * 1.6) * 3.14) + this.num('height') * k);
        this.fly(b, dt, { goal, speed: 26, keen: 5, face: e1, look: null, gape: Math.max(roar, 0.12), beat: c.k > 0.05 && c.k < 0.5 ? 0.35 : 1, brake: 0.85 * roar, low: 0, fire: -1 });
        b.heat.value += (this.num('heat') + 2.2 * roar - b.heat.value) * (1 - Math.exp(-dt * 7));
        b.day.value = day;
        y.on(b.mouth, V3);
        z = V3.z;
        push = 3.2 * smooth(-4.5, 0.4, z) * (1 - smooth(0.4, 2.2, z));
        if (!b.roared && c.t > 1.5) {
          b.roared = true;
          this.called.burst(start, e1, this.num('sky') / 2 * 0.62, 46);
          this.gust(start.clone().addScaledVector(e1, 5), 1.6, 26);
          this.gust(c.feet, 0.8, 0);
        }
      }
      y.put(cuts, torn * (1 - smooth(0, 0.7, y.shut)), 1 - smooth(0.6, 1, y.shut), blaze, z < 0 ? dark : dark * (1 - smooth(0, 2, z)), z < -1 ? eyes : 0, push, clamp(V3.x, -0.4, 0.4), clamp(V3.y, -0.4, 0.4), day, camera.position);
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
      const day = (b.day.value = this.dayAt(b.pos));
      otherDusks.push({ at: this.lift(b.pos.clone().addScaledVector(h.to, 5), 0), r: 11, deep: this.num('dread') * day * b.whole.value });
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
        height = 2.9 + 8.5 * smooth(0.12, 1.2, h.struck);
        gape = 0.34 + 0.5 * smooth(TOSS, TOSS + 0.12, h.struck) * (1 - smooth(TOSS + 0.28, TOSS + 0.42, h.struck)) - 0.32 * smooth(1, 1.2, h.struck);
      } else if (h.foe) {
        // Down on them, wings held high as it comes in; its head reaches out for them.
        // (Up first, then wings in and down like a stone, and open again at the last.)
        height = h.how === 1 ? 6.4 + (high - 6.4) * smooth(16, 26, d) : 2.9 + (high + 3.5 * smooth(36, 22, d) - 2.9) * smooth(6.5, 16.5, d);
        look = h.foe.clone().addScaledVector(h.foe.clone().normalize(), 1);
        gape = h.how === 1 ? 0.35 * smooth(24, 16, d) : smooth(11, 6, d);
        beat = d < 17 && h.how === 0 ? 0.12 : 1;
        brake = h.how === 0 ? 0.75 * smooth(8.5, 5.5, d) : 0;
      }
      const heat = this.num('heat') * (1 + 0.5 * (1 - h.life)) + 0.12 * Math.sin(this.t * 1.7) + (h.fire >= 0 ? 2 : h.foe && h.how === 1 ? 2 * smooth(28, 16, d) : 0);
      // Its breath gathers in the chest and climbs the throat; while it pours, more keeps coming.
      const gorge = h.fire >= 0 ? (h.fire * 2.6) % 1 : h.foe && h.how === 1 ? smooth(24, 14.5, d) : 0;
      b.gorge.value = gorge > 0.02 ? gorge : 0;
      b.heat.value += (heat - b.heat.value) * (1 - Math.exp(-dt * 5));
      const goal = this.lift(h.at.clone().addScaledVector(h.to, -AHEAD), height);
      this.fly(b, dt, { goal, speed: 22, keen: 6, face: h.to, look, gape, beat, brake, low: smooth(7.5, 3, height), fire: h.fire, bite: biting ? h.struck : -1 });
      if (h.struck >= 0 && h.struck < GULP + 0.6) this.hold(b, h.prey, h.struck);
      if (biting && b.bitten !== h.prey) {
        b.bitten = h.prey;
        const at = this.lift(h.at, 0.1);
        this.debris.burst(at, 1.4, 26, 16, 6.8, 6, 9, 1.3);
        this.gust(h.at, 1.3, 14);
      }
      if (h.fire < 0) b.mid = null;
      else if (b.fire < 0 || !b.mid) { if (!b.mid) { b.breaths++; b.mid = this.lift(h.at.clone().addScaledVector(h.to, 12), 0); } }
      if (h.fire >= 0) this.breathe(b, dt);
      // Wounded, it trails smoke.
      if (h.life < 0.55 && Math.random() < dt * 9 * (1 - h.life)) this.smoke.add(b.pos.clone().add(new THREE.Vector3(rnd(0.8), rnd(0.5), rnd(0.8))), b.vel.clone().multiplyScalar(0.25), 0.8, 1.6, 1.4, 0.7);
      if (down.includes(h.id)) b.fall = 0;
    }

    // ---- gone: shot down, it falls; its time up, it climbs away into the dark
    let live = 0;
    for (const y of this.tears) if (y.mesh.visible) y.age += dt;
    for (const b of this.drakes) {
      if (b.free) continue;
      if (b.seen !== this.frame) {
        if (b.fall < 0 && b.key < 0 && !b.going && down.includes(-b.key)) b.fall = 0;
        if (b.fall >= 0) this.tumble(b, dt);
        else {
          const up = b.pos.clone().normalize();
          b.h += dt;
          b.gorge.value = 0;
          if (b.key > 0) b.whole.value = Math.max(0, b.whole.value - dt / 0.5); // (her call was broken off)
          else if (!b.going) {
            // Its time is up: the dark opens ahead of it.
            b.tear = this.open(b.key - 1e6, b.pos.clone().addScaledVector(b.fwd, 17).addScaledVector(up, 3.5), b.fwd.clone(), camera, this.num('sky') * 0.42);
          }
          b.going = true;
          this.fly(b, dt, { goal: b.pos.clone().addScaledVector(b.fwd, 5).addScaledVector(up, b.h < 1.1 ? 1.1 : 0), speed: 15, keen: 3.5, face: b.fwd.clone(), look: null, gape: 0.7 * smooth(0, 0.3, b.h) * (1 - smooth(0.8, 1.1, b.h)), beat: 1, brake: 0, low: 0, fire: -1 });
          const y = b.tear;
          if (y && b.key < 0) {
            const past = b.pos.clone().sub(y.at).dot(y.n);
            y.on(b.pos, V3);
            y.seen = this.frame;
            b.cut.value.copy(y.plane(-1, V4));
            y.put(clamp(y.age / 0.3, 0, 1), smooth(0.22, 0.7, y.age), 1, 0.3 * smooth(-3, 4, past), smooth(-3, 4, past) * 0.6, 0, -2.6 * smooth(-7, -3, past) * (1 - smooth(0, 4, past)), clamp(V3.x, -0.5, 0.5), clamp(V3.y, -0.5, 0.5), b.day.value, camera.position);
            if (past > 8.5 || b.h > 5) b.whole.value = 0;
          }
        }
        if (b.whole.value <= 0 && (b.going || b.landed >= 0)) {
          b.free = true;
          b.root.visible = b.jet.visible = false;
          b.tear = null;
          continue;
        }
      } else b.h = 0;
      live++;
    }
    // (Cut, it may not be in the depth prepass: that draws all of it, and the picture would show its ghost.)
    for (const b of this.drakes) {
      const layer = b.tear || b.whole.value < 0.995 ? 1 : 0;
      if (b.layer !== layer) { b.layer = layer; b.root.traverse((o) => o.layers.set(layer)); }
    }
    // The tears: cut the one that comes out of each; when its tail is clear, or no one is there, they draw shut.
    for (const b of this.drakes) {
      if (b.free || b.going) continue;
      if (b.tear) {
        b.cut.value.copy(b.tear.plane(1, V4));
        if (b.pos.clone().sub(b.tear.at).dot(b.tear.n) > 8) { b.tear.shut = Math.max(b.tear.shut, 1e-3); b.tear = null; }
      } else b.cut.value.copy(WHOLE);
    }
    for (const y of this.tears) {
      if (!y.mesh.visible) continue;
      if (y.shut > 0 || y.seen !== this.frame) {
        y.shut += dt / 1.1;
        y.put(1, 1 - smooth(0, 0.7, y.shut), 1 - smooth(0.6, 1, y.shut), y.blaze * Math.max(0, 1 - dt * 3), 0, 0, 0, 0, 0, this.dayAt(y.at), camera.position);
        if (y.shut >= 1) y.mesh.visible = false;
      }
    }
    for (const g of this.gusts) {
      g.t += dt;
      otherWhirls.push({ at: g.at, out: 5 + 9 * g.t * (0.6 + 0.4 * g.k), push: Math.min(1, g.k * this.num('gust')) * smooth(0, 0.12, g.t) * (1 - smooth(0.25, 1.1, g.t)), spin: -0.01 });
    }
    this.gusts = this.gusts.filter((g) => g.t < 1.1);
    this.debris.day = 0.06 + 0.94 * this.dayAt(camera.position);
    this.debris.update(dt, camera);
    this.called.update(dt);
    this.counts.drakes = live;
    this.burn(dt, camera);
    this.trails(camera);
    this.smoke.update(dt, camera);
    this.keepWarm();
  }

  /** Flies it toward a goal and works out how it holds itself. */
  private fly(b: Drake, dt: number, o: { goal: THREE.Vector3; speed: number; keen: number; face: THREE.Vector3; look: THREE.Vector3 | null; gape: number; beat: number; brake: number; low: number; fire: number; bite?: number }): void {
    const up = b.pos.clone().normalize(), ease = (r: number): number => 1 - Math.exp(-dt * r), P = b.pose, bite = o.bite ?? -1;
    const want = o.goal.clone().sub(b.pos).multiplyScalar(o.keen);
    if (want.length() > o.speed) want.setLength(o.speed);
    // (Up and down it eases: a great weight.)
    const rise = want.dot(up);
    want.addScaledVector(up, clamp(rise, -16, 10) - rise);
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
    b.pitch += (clamp(-climb * 0.065, -0.6, 0.95) - 0.5 * b.brake - b.pitch) * ease(4);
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
    // Each downstroke strikes the ground under it.
    if (b.sin > 0 && s <= 0 && A > 0.4 && b.whole.value > 0.5 && !b.tear) {
      const k = smooth(17, 4, b.pos.length() - this.lift(b.pos, 0).length()) * (0.6 + 0.4 * A);
      if (k > 0.05) this.gust(b.pos, k * 1.15, spellSight.sees(b.pos) ? Math.round(9 * k) : 0);
    }
    b.sin = s;
    // (Drawn in as they rise, bellied out as they press down.)
    P.fold = clamp(0.06 + 0.3 * Math.max(0, Math.cos(w)) * A + 0.11 * Math.max(0, -climb - 2) * (1 - A) * (1 - b.brake), 0, 0.8);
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
    // (The fire goes where it means it to, however its head still swings.)
    if (o.fire >= 0 && o.look) b.breath.copy(o.look).sub(b.mouth).normalize();
    this.pour(b, dt);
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
        const at = this.lift(b.pos, 0.1), hot = lookColour(DRAKE_LOOK.emberColour).clone().multiplyScalar(2);
        this.debris.burst(at, 3.6, 70, 34, 9.5, 14, 18, 2.4);
        this.gust(b.pos, 1.8, 30);
        this.scorch(-b.key * 1000 + 999, at.clone().addScaledVector(b.vel, 0.25), at, 1.6);
        for (let i = 0; i < 16; i++) this.smoke.add(b.pos.clone().add(new THREE.Vector3(rnd(3), rnd(3), rnd(3))), new THREE.Vector3(rnd(5), rnd(5), rnd(5)).addScaledVector(up, 1.2), 1.4, 2.4, 1.2 + Math.random(), 0.8);
        for (let i = 0; i < 70; i++) this.spawn(b.pos.clone(), new THREE.Vector3(rnd(8), rnd(8), rnd(8)).addScaledVector(up, 6), 0.9 + Math.random() * 0.8, 0.08, -0.04, hot, 1, -6);
      }
    } else {
      b.landed += dt;
      b.vel.addScaledVector(up, -b.vel.dot(up)).multiplyScalar(Math.exp(-dt * 1.7));
      // It ploughs a furrow: earth and turf fly up before its breast, and what it leaves behind smoulders.
      const pace = b.vel.length();
      b.plough += pace * dt;
      if (pace > 0.8 && b.plough > 0.45) {
        b.plough = 0;
        const front = this.lift(b.pos.clone().addScaledVector(b.fwd, 1.6 * S), 0.1);
        this.debris.burst(front, 1.5, 7, 4, 3 + pace * 0.45, 13, 2, 1.3);
        this.scorch(-b.key * 1000 + 999, front, this.lift(b.pos, 0), 1.1);
      }
      b.pos.copy(this.lift(b.pos.addScaledVector(b.vel, dt), 0.5 * S));
      b.pitch += (0 - b.pitch) * ease(9);
      b.bank += (0.3 - b.bank) * ease(9);
      // The furnace gets out: light runs between all its scales, then it burns through.
      b.out.value = smooth(1, 3, b.landed) * (0.85 + 0.15 * Math.sin(this.t * 9));
      if (b.landed > 1.4 && Math.random() < dt * 26) this.fire.licks(b.pos.clone().addScaledVector(b.fwd, rnd(4)).addScaledVector(right0(b), rnd(1.4)).addScaledVector(up, 0.4), 2, 0.5, 0.26 + 0.12 * b.out.value);
      if (b.landed > 2.9) {
        b.whole.value = Math.max(0, b.whole.value - dt / 3.8);
        if (Math.random() < dt * 40) this.spawn(b.pos.clone().add(new THREE.Vector3(rnd(3), rnd(1), rnd(3))), new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6)).addScaledVector(up, 1.4), 1.4, 0.05, 0, lookColour(DRAKE_LOOK.emberColour).clone().multiplyScalar(1.8), 0.4, 0.6);
        if (Math.random() < dt * 8) this.smoke.add(b.pos.clone().add(new THREE.Vector3(rnd(3), rnd(1), rnd(3))), up.clone().multiplyScalar(1.1), 0.9, 1.3, 1.8, 0.6);
      }
    }
    const on = b.landed >= 0 ? smooth(0, 0.35, b.landed) : 0;
    b.hurt.value = Math.max(0, b.hurt.value - dt * 2);
    b.heat.value += ((on ? 0.2 + 2.2 * b.out.value : 1.6) - b.heat.value) * ease(1.5);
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
    b.gorge.value = 0;
    b.day.value = this.dayAt(b.pos);
    this.pour(b, dt);
  }

  /** The stream itself at its jaws: a flaring cone of flowing fire. */
  private makeJet(): { jet: THREE.Mesh; jetK: N } {
    const g = new THREE.CylinderGeometry(1, 0.16, 1, 28, 14, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), k = uniform(new THREE.Vector4());
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), U: N = uv(), V: N = normalize(cameraPosition.sub(positionWorld)), face: N = abs(dot(normalWorld, V));
    const z: N = U.y, a: N = U.x.mul(6.2832), T: N = k.y, q: N = vec3(sin(a).mul(1.5), sin(a.add(1.5708)).mul(1.5), z.mul(3.4).sub(T.mul(5.5)));
    const n1: N = mx_noise_float(q), n2: N = mx_noise_float(q.mul(2.7).add(n1)), rid: N = float(1).sub(abs(n1.mul(0.7).add(n2.mul(0.5))).mul(2));
    const c = (x: string): N => { const w = lookColour(DRAKE_LOOK[x]); return vec3(w.r, w.g, w.b); };
    const body: N = smoothstep(0.05, 0.75, face).mul(rid.mul(0.55).add(0.6)).sub(smoothstep(0.35, 1, z).mul(0.75)).add(smoothstep(0.3, 0, z).mul(0.35));
    const heat: N = body.add(smoothstep(0.7, 0, z).mul(0.45));
    m.colorNode = mix(c('fireDeep'), mix(c('fireColour'), c('fireCore'), smoothstep(0.55, 1.15, heat)), smoothstep(0.05, 0.6, heat)).mul(this.num('fire')).mul(smoothstep(0.4, 0, z).mul(0.8).add(1));
    m.opacityNode = smoothstep(0.08, 0.5, body).mul(k.x).mul(smoothstep(1, 0.75, z));
    m.name = 'night-drake-jet';
    const jet = new THREE.Mesh(g, m);
    jet.name = m.name; jet.frustumCulled = false; jet.renderOrder = 6; jet.visible = false;
    return { jet, jetK: k };
  }
  private pour(b: Drake, dt: number): void {
    const k = b.jetK.value as THREE.Vector4, on = b.fire >= 0 ? 1 : 0;
    k.x += ((b.fire > 0.1 ? on : 0) - k.x) * (1 - Math.exp(-dt * (on ? 9 : 18)));
    k.y = this.t % 100;
    b.jet.visible = k.x > 0.01;
    if (!b.jet.visible) return;
    b.jet.position.copy(b.mouth);
    b.jet.quaternion.setFromUnitVectors(Z, b.breath);
    b.jet.scale.set(1.35, 1.35, 8.5 * (0.35 + 0.65 * k.x));
  }

  /** Its breath: a jet from the jaws that strikes the ground and rolls out over it. */
  private breathe(b: Drake, dt: number): void {
    this.owed += b.fire > 0.18 ? dt * 190 : 0; // (its head is down by then)
    const side = V1.set(rnd(1), rnd(1), rnd(1));
    for (; this.owed >= 1; this.owed--) {
      if (this.puffs.length >= PUFFS) this.puffs.shift();
      const a = Math.random() * dt, v = b.breath.clone().multiplyScalar(17 + rnd(2.5)).addScaledVector(side.set(rnd(1), rnd(1), rnd(1)), 1.5).addScaledVector(b.vel, 0.55);
      this.puffs.push({ x: b.mouth.clone().addScaledVector(v, a), v, age: a, life: 0.85 + Math.random() * 0.75, size: 0.42, grow: 2.7 + Math.random(), seed: Math.random(), turn: rnd(1.6), hit: false, of: b });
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
      f.v.multiplyScalar(Math.max(0, 1 - (f.hit ? 2.6 : 0.7) * dt)).addScaledVector(up, (f.hit ? 3.2 : 0.5) * dt);
      f.x.addScaledVector(f.v, dt);
      if (f.x.length() < low) {
        f.x.setLength(low);
        const n = f.v.dot(up);
        if (!f.hit) {
          // It strikes and rolls outward.
          f.v.addScaledVector(up, -n).multiplyScalar(0.55).add(s.set(rnd(1), rnd(1), rnd(1)).multiplyScalar(3.4));
          f.v.addScaledVector(up, 0.9 - f.v.dot(up));
          f.hit = true;
          const b = f.of;
          if (b.mid && this.t > b.litAt) {
            b.litAt = this.t + 0.06;
            this.scorch(-b.key * 1000 + (b.breaths % 900), b.mid, f.x, 1.7);
          }
          if (Math.random() < 0.3) this.fire.licks(f.x, 1, 0.8, 0.6 + Math.random() * 0.4);
          if (Math.random() < 0.16) this.spawn(f.x.clone(), new THREE.Vector3(rnd(5), rnd(5), rnd(5)).addScaledVector(up, 4 + Math.random() * 3), 0.7 + Math.random() * 0.6, 0.06, -0.03, lookColour(DRAKE_LOOK.fireColour).clone().multiplyScalar(2.4), 0.8, -6);
          if (Math.random() < 0.09) this.fire.cloud(f.x, up.clone().multiplyScalar(2.6 + Math.random() * 1.6).add(new THREE.Vector3(rnd(0.7), rnd(0.7), rnd(0.7))), 1, 1.3, 2.4 + Math.random() * 1.4, SOOT0, SOOT1, 0.5, 0.5);
        } else if (n < 0) f.v.addScaledVector(up, -n);
      }
    }
    // (The far ones first.)
    const cam = camera.position;
    this.puffs.sort((a, b) => b.x.distanceToSquared(cam) - a.x.distanceToSquared(cam));
    let n = 0;
    for (const f of this.puffs) {
      // (While it is fast it is drawn out along its way.)
      const vx = f.v.dot(V1.set(1, 0, 0).applyQuaternion(camera.quaternion)), vy = f.v.dot(V1.set(0, 1, 0).applyQuaternion(camera.quaternion)), long = Math.min(0.9, Math.hypot(vx, vy) * 0.06);
      this.q.copy(camera.quaternion).multiply(Q1.setFromAxisAngle(Z, Math.atan2(vy, vx) + f.turn * f.age * 0.6));
      const wide = (f.size + f.grow * f.age) * 1.35;
      this.fireMesh.setMatrixAt(n, this.m.compose(f.x, this.q, s.set(wide * (1 + long), wide, 1)));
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
    // Tongues, not clouds: noise bent by noise, its ridges bright, eaten away from the edges as it cools.
    const q: N = p.mul(vec2(0.9, 1.35)).add(vec2(seed.mul(37).sub(age.mul(1.1)), seed.mul(91))), w: N = mx_noise_float(vec3(q.mul(1.2), age.mul(1.4))), n1: N = mx_noise_float(vec3(q.mul(2).add(w.mul(0.9)), age.mul(1.9))), n2: N = mx_noise_float(vec3(q.mul(5).add(n1), age.mul(3)));
    const rid: N = float(1).sub(abs(n1.mul(0.75).add(n2.mul(0.5))).mul(1.9)), body: N = smoothstep(1, 0.15, r).mul(rid.mul(0.6).add(0.5)).sub(age.mul(age).mul(0.42)), thick: N = smoothstep(0.1, 0.36, body).mul(smoothstep(1, 0.7, r));
    const c = (k: string): N => { const x = lookColour(DRAKE_LOOK[k]); return vec3(x.r, x.g, x.b); };
    // White-hot at the jaws, then gold, orange, deep red; soot in its last breath.
    const heat: N = body.mul(1.5).sub(age.mul(0.85)).sub(0.12);
    const flame: N = mix(c('fireDeep'), mix(c('fireColour'), c('fireCore'), smoothstep(0.4, 1.1, heat)), smoothstep(-0.25, 0.32, heat));
    mat.colorNode = mix(flame.mul(this.num('fire')).mul(smoothstep(0.25, 0, age).mul(1.6).add(1)), vec3(0.012, 0.01, 0.01), max(smoothstep(0.55, 0.95, age.add(n1.mul(0.35))).mul(0.92), smoothstep(0.02, 0.45, n1.mul(0.8).add(n2.mul(0.5)).negate()).mul(smoothstep(0.1, 0.35, age)).mul(0.9)));
    mat.opacityNode = thick.mul(0.92).mul(smoothstep(1, 0.7, age)).mul(min(age.mul(12), 1).mul(0.5).add(0.5));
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
    if (!this.drakes.length && !this.streams.length) return;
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
          S.wid[i] = 0.05 + 0.75 * Math.sqrt(a);
          S.str[i] = Math.min(1, i / 2) * (1 - a) * (1 - a) * 0.5 * T[i].k * b.whole.value;
        }
        S.ribbon(T.length, b.key * 0.37 + side * 0.5);
      }
    }
    for (const o of this.streams) {
      // Three cords wound round each other, that climb, then are drawn up after it.
      const head = smooth(0.3, 0.8, o.t), tail = smooth(1.3, 2.1, o.t), up = o.a.clone().normalize(), way = o.b.clone().sub(o.a), s1 = up.clone().cross(way).normalize(), s2 = s1.clone().cross(way).normalize();
      for (let c = 0; c < 4; c++) {
        for (let i = 0; i < 34; i++) {
          const k = tail + (head - tail) * (i / 33), a = k * 3.6 - this.t * 3 + c * 2.09, r = (0.06 + 1.5 * k) * (c === 3 ? 0.1 : 1);
          S.pts[i].copy(o.a).addScaledVector(way, k).addScaledVector(up, 3.2 * k * (1 - k)).addScaledVector(s1, Math.cos(a) * r).addScaledVector(s2, Math.sin(a) * r);
          S.wid[i] = 0.12 + (c === 3 ? 2.2 : 1.2) * k;
          S.str[i] = Math.min(1, i / 9) * Math.min(1, (33 - i) / 14);
        }
        S.ribbon(34, o.key * 0.13 + c * 0.27);
      }
    }
    S.end();
  }

  /** Lights for the fire light pool: the ember in its chest, and the blaze where its breath strikes. */
  lights(out: { x: number; y: number; z: number; r: number; g: number; b: number; range: number; flicker: number; seed: number }[]): void {
    const c = lookColour(DRAKE_LOOK.fireColour), cold = lookColour(DRAKE_LOOK.lightColour);
    for (const y of this.tears) if (y.mesh.visible && y.blaze > 0.05) { const k = 46 * y.blaze * (1 - y.shut) * (1.2 - 0.8 * this.dayAt(y.at)), e = lookColour(DRAKE_LOOK.emberColour), x = y.at.clone().addScaledVector(y.n, 3); out.push({ x: x.x, y: x.y, z: x.z, r: e.r * k, g: e.g * k, b: e.b * k, range: 24, flicker: 0.25, seed: y.seed + 3 }); }
    for (const y of this.tears) if (y.mesh.visible) { const k = 14 * (1 - y.shut) * smooth(0, 0.8, y.age) * (1.15 - this.dayAt(y.at)); out.push({ x: y.at.x, y: y.at.y, z: y.at.z, r: cold.r * k, g: cold.g * k, b: cold.b * k, range: 20, flicker: 0.08, seed: 8600 }); }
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
const SOOT0 = new THREE.Color(0.03, 0.026, 0.024), SOOT1 = new THREE.Color(0.11, 0.105, 0.1), V3 = new THREE.Vector3(), V4 = new THREE.Vector4();
const right0 = (b: Drake): THREE.Vector3 => b.pos.clone().normalize().cross(b.fwd).normalize();
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), CHEST = new THREE.Vector3(0, 0.2, 1.25);
