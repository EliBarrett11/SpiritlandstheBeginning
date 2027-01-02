/**
 * The Starwyrm's look (step 300): a fallen star come alive, the match for Night Drake (a night with a furnace in it). The
 * Sky Stone bursts in a pillar of starlight and it spirals up out of the ground. It pours through the air along the way
 * its head flew, the sky moving inside its scales. It climbs, falls on its prey like a comet with star-fire running
 * before it, takes them in its jaws, rolls up through the air and swallows them. Its time up, it climbs into the sky,
 * comes apart into light and goes out as a star.
 *
 * The body is wyrmModel.ts, laid afresh each frame. Numbers and colours: WYRM_LOOK (src/render/spellLooks.ts). Graphics
 * only: where it hunts and whom is the rules' (wyrmTick in src/sim/units.ts).
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { otherWhirls } from './blast';
import { Debris } from './debris';
import { BONE, EYE, FLESH, SKIN } from './drakeModel';
import { otherDusks } from './eclipse';
import type { FireSource } from './fireLight';
import { gradeSun } from './mistLight';
import { lookColour, lookNum, WYRM_LOOK } from './spellLooks';
import { spellSight } from './spellSight';
import { TRIBE_COLOURS } from './standins';
import { Strands } from './strands';
import { R } from './terrainMath';
import { BROW, HORN, LONG, STAR, WBITE, WJAW, WyrmHide, type WyrmPose, type WyrmShapes, wyrmShapes } from './wyrmModel';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, cameraPosition, cross, dFdx, dFdy, dot, exp, faceDirection, float, floor, fract, fwidth, length, max, min, mix, mx_noise_float, normalView, normalWorld, normalize, positionView, positionWorld, pow, sin, smoothstep, step, uniform, uv, varying, vec2, vec3 } = tsl as any;

/** One on the hunt: where the rules have it (on the ground) at the last two ticks and how far between them it is now;
 *  its prey's feet; how far it has hatched (0..1, 1: flying); seconds since it last struck (-1: never) and whom. */
export interface WyrmNow { id: number; village: number; from: THREE.Vector3; at: THREE.Vector3; k: number; foe: THREE.Vector3 | null; rise: number; struck: number; prey: number }
/** Someone in its jaws (as the drake's: kin.ts draws them there). */
export interface WyrmHeld { p: THREE.Vector3; q: THREE.Quaternion; k: number }
type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, t: number): number => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
/** Seconds from the strike till its prey is swallowed, and when it tosses its head. */
const GULP = 1.6, TOSS = 0.85;
/** How far apart the points of its way are (m), and how many it keeps. */
const STEP = 0.4, WAY = Math.ceil(LONG / STEP) + 6;
const PUFFS = 420;
const Z = new THREE.Vector3(0, 0, 1), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), V4 = new THREE.Vector3(), Q1 = new THREE.Quaternion();
/** A way along the ground at a place (any, but never none: not even at the pole). */
const level = (up: THREE.Vector3): THREE.Vector3 => (Math.abs(up.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(up).normalize();
const c3 = (k: string): N => { const c = lookColour(WYRM_LOOK[k]); return vec3(c.r, c.g, c.b); };

interface Point { x: THREE.Vector3; u: THREE.Vector3 }
interface Wyrm {
  key: number; village: number; seen: number; free: boolean;
  root: THREE.Group; hide: WyrmHide; head: THREE.Group; jaw: THREE.Group; sheath: THREE.Mesh; flare: THREE.Mesh;
  whole: N; heat: N; blaze: N; paint: N; day: N; sheathK: N; flareK: N;
  pos: THREE.Vector3; fwd: THREE.Vector3; up: THREE.Vector3; speed: number; pace: number;
  way: Point[]; roll: number; turn: number; gape: number; gone: number; prey: number; t: number; hatch: THREE.Vector3 | null;
  pose: WyrmPose; look: THREE.Vector3; mouth: THREE.Vector3; fire: number; tips: [Tip[], Tip[], Tip[], Tip[]]; layer: number; fold: number; amp: number; lift: number; done: boolean;
}
interface Tip { x: THREE.Vector3; t: number }
interface Puff { x: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; seed: number; turn: number; hit: boolean }
/** A ring of star-fire running out over the ground, and the pillar of light when one hatches. */
interface Ring { mesh: THREE.Mesh; k: N; t: number; on: boolean }

export class WyrmFx {
  readonly group = new THREE.Group();
  readonly counts = { wyrms: 0, puffs: 0, fire: -1, height: 0, at: new THREE.Vector3() };
  readonly held = new Map<number, WyrmHeld>();
  private readonly wyrms: Wyrm[] = [];
  private shapes: WyrmShapes | null = null;
  private readonly puffs: Puff[] = [];
  private readonly fireMesh: THREE.InstancedMesh;
  private fireInfo!: THREE.InstancedBufferAttribute;
  private readonly rings: Ring[] = [];
  private readonly pillar: Ring;
  private readonly debris: Debris;
  private readonly glass: Debris;
  private readonly strands: Strands;
  private gusts: { at: THREE.Vector3; t: number; k: number }[] = [];
  private lit: { at: THREE.Vector3; t: number; k: number }[] = [];
  /** Who has been eaten, and until when they stay out of sight (the rules keep them lying a while). */
  private readonly eaten = new Map<number, number>();
  private frame = 0;
  private t = 0;
  private owed = 0;
  private readonly uT = uniform(0);
  /** How much of its light is wanted: less by night, when the eye (the picture's exposure) opens. */
  private readonly uEye = uniform(1);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private warm: THREE.Object3D[] = [];

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly dayAt: (p: THREE.Vector3) => number,
  ) {
    this.group.name = 'starwyrm';
    const star = lookColour(WYRM_LOOK.starColour);
    this.debris = new Debris('starwyrm', new THREE.Color(0.06, 0.045, 0.032), new THREE.Color(0.17, 0.14, 0.105), new THREE.Color(0.1, 0.13, 0.04), star, ground);
    // The Sky Stone's shell.
    this.glass = new Debris('starwyrm-shell', new THREE.Color(0.02, 0.026, 0.05), new THREE.Color(0.12, 0.13, 0.17), new THREE.Color(0.03, 0.05, 0.1), star, ground);
    this.fireMesh = this.makeFire();
    for (let i = 0; i < 2; i++) this.rings.push(this.makeRing());
    this.pillar = this.makePillar();
    this.strands = new Strands('starwyrm-strands', { core: lookColour(WYRM_LOOK.starCore), glow: star, deep: lookColour(WYRM_LOOK.starDeep), coreK: 1.5, glowK: this.num('strand'), pace: 0.7 }, 1500);
    this.group.add(this.debris.group, this.glass.group, this.fireMesh, this.strands.mesh, this.pillar.mesh, ...this.rings.map((r) => r.mesh));
  }

  /** While the game loads: one of it, so that nothing of it is built in play. Returned to be hidden after the first frames. */
  prepare(): THREE.Object3D[] {
    if (this.wyrms.length) return [];
    const b = this.make(0, 0, new THREE.Vector3(0, R, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));
    b.free = true;
    this.lay(b);
    this.warm = [b.sheath, b.flare, this.fireMesh, this.pillar.mesh, ...this.rings.map((r) => r.mesh)];
    for (const d of [this.debris, this.glass]) d.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) this.warm.push(o); });
    this.keepWarm();
    return [b.root];
  }
  private keepWarm(): void {
    for (const o of this.warm) { o.visible = true; const m = o as THREE.InstancedMesh; if (m.isInstancedMesh && !m.count) m.count = 1; }
  }
  prepared(): void {
    for (const o of this.warm) o.visible = false;
    this.warm = [];
  }

  private num(k: string): number { return lookNum(WYRM_LOOK, k); }
  private lift(p: THREE.Vector3, h: number, out = new THREE.Vector3()): THREE.Vector3 {
    const l = p.length() || 1;
    return out.copy(p).multiplyScalar((R + Math.max(0, this.ground(p.x / l, p.y / l, p.z / l)) + h) / l);
  }

  /** Scales, skin, mask, antlers and star in one: `dI` says which (wyrmModel.ts). */
  private material(d: { whole: N; heat: N; blaze: N; paint: N; day: N }): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
    const I: N = varying(attribute('dI', 'vec4')), around: N = I.x, along: N = I.y, tone: N = I.z, kind: N = I.w, t: N = this.uT;
    const is = (k: number): N => step(k - 0.5, kind).mul(step(kind, k + 0.5));
    const bone: N = is(BONE), eye: N = is(EYE), skin: N = is(SKIN), flesh: N = is(FLESH), gem: N = is(STAR), horn: N = is(HORN), hide: N = float(1).sub(bone).sub(eye).sub(skin).sub(flesh).sub(gem).sub(horn);
    const star: N = c3('starColour'), core: N = c3('starCore');
    // ---- scales: long shields, each over the next, a keel down the middle; broad plates beneath (around: 0 and 1 the back)
    const low: N = smoothstep(0.3, 0.34, abs(around.sub(0.5)).oneMinus().sub(0.5)), u: N = along.mul(mix(float(6.2), float(3.4), smoothstep(0.15, 0.6, tone))), rows: N = mix(float(9), float(22), smoothstep(0.1, 0.6, tone)).floor(), v: N = around.mul(rows);
    const near: N = smoothstep(0.95, 0.3, fwidth(u).add(fwidth(v)));
    const row: N = floor(u), sx: N = fract(v.add(row.mul(0.5))).sub(0.5), sy: N = fract(u).oneMinus(), lip: N = sy.sub(float(0.98).sub(sx.mul(sx).mul(sx.mul(sx).mul(5).add(1.1)))), over: N = smoothstep(0.03, -0.03, lip);
    const chip: N = fract(sin(dot(vec2(row, floor(v.add(row.mul(0.5))).mod(rows)), vec2(12.99, 78.23))).mul(43758.5));
    const shield: N = over.mul(sy.mul(0.6).add(0.3).add(smoothstep(0.13, 0, abs(sx)).mul(0.18)).sub(chip.mul(0.12))).add(over.oneMinus().mul(0.1));
    const band: N = fract(along.mul(3.1)).oneMinus(), plates: N = smoothstep(0, 0.1, band).mul(band.mul(0.45).add(0.5)), scale: N = mix(float(0.6), mix(shield, plates, low), near);
    // ---- skin: rays at every whole number, fine veins running back from them, a hem that comes apart
    const g: N = fract(around), byRay: N = min(g, g.oneMinus()), fine: N = mx_noise_float(vec3(around.mul(13), along.mul(3.2), tone.mul(7)));
    const vein: N = abs(mx_noise_float(vec3(around.mul(4.5), along.mul(1.9), tone.mul(11)))), rayLine: N = smoothstep(0.1, 0.01, byRay);
    const hem: N = along.sub(float(0.97).sub(abs(mx_noise_float(vec3(around.mul(3.1), tone.mul(13), 1))).mul(0.2)).sub(abs(mx_noise_float(vec3(around.mul(11), tone.mul(19), t.mul(0.15)))).mul(0.14))), torn: N = skin.mul(step(0, hem)).mul(step(0.045, byRay));
    const grain: N = mx_noise_float(vec3(along.mul(3.5), around.mul(15), tone.mul(11))), crack: N = smoothstep(0.04, 0, abs(mx_noise_float(vec3(along.mul(3.1), around.mul(6), tone.mul(23)))));
    const rise: N = scale.mul(hide).mul(0.04).add(rayLine.mul(skin).mul(0.02)).add(smoothstep(0.1, 0, vein).mul(skin).mul(0.012)).add(grain.mul(0.005).sub(crack.mul(0.008)).mul(bone.add(horn)));
    // ---- colour
    const edgeScale: N = scale.pow(2.6), hideCol: N = mix(c3('hideColour'), c3('hideHigh'), edgeScale.mul(0.9)).add(c3('hideHigh').mul(low).mul(0.35));
    const skinCol: N = mix(c3('skinColour'), c3('hideHigh'), rayLine.mul(0.5).add(fine.mul(0.2)).clamp(0, 1));
    const boneCol: N = c3('boneColour').mul(tone.mul(0.75).add(0.2)).mul(grain.mul(0.3).add(0.88)).mul(crack.mul(-0.75).add(1)), hornCol: N = mix(c3('hornColour'), c3('boneColour'), smoothstep(0.6, 3.2, along).mul(tone.greaterThan(0.45).select(0.75, 0.15))).mul(grain.mul(0.3).add(0.9));
    // Its tribe's paint: bars over the mask, and a broad band across each front wing.
    const a2: N = abs(around), mask: N = bone.mul(step(0.78, tone)).mul(step(tone, 0.82));
    const bars: N = max(max(smoothstep(0.05, 0.03, abs(along.sub(1.42))), smoothstep(0.045, 0.025, abs(along.sub(1.62)))), smoothstep(0.06, 0.04, a2).mul(step(1.62, along)).mul(step(along, 2.7))).mul(smoothstep(0.62, 0.55, a2));
    const worn: N = smoothstep(-0.35, 0.1, mx_noise_float(vec3(along.mul(8), around.mul(8), tone.mul(13)))), onWing: N = skin.mul(step(tone, 0.5)).mul(step(around, 6));
    const bandW: N = max(smoothstep(0.05, 0.035, abs(along.sub(0.5))), smoothstep(0.025, 0.012, abs(abs(along.sub(0.5)).sub(0.1))));
    const paint: N = mask.mul(bars).add(onWing.mul(bandW).mul(0.75)).mul(worn).mul(this.num('paint')).clamp(0, 1);
    m.colorNode = mix(hideCol.mul(hide).add(skinCol.mul(skin)).add(boneCol.mul(bone)).add(hornCol.mul(horn)).add(c3('fleshColour').mul(flesh).mul(tone)).add(c3('starDeep').mul(gem).mul(0.3)), d.paint, paint);
    m.roughnessNode = hide.mul(edgeScale.mul(-0.16).add(0.72)).add(skin.mul(0.78)).add(bone.mul(0.72)).add(horn.mul(0.5)).add(flesh.mul(0.35)).add(eye.add(gem).mul(0.25));
    m.specularIntensityNode = hide.mul(0.55).add(skin.mul(0.25)).add(bone.mul(0.6)).add(horn.mul(0.8)).add(flesh.add(eye).add(gem));
    const steep = (h: N, e: N): N => { const l: N = length(e).mul(0.5); return h.clamp(l.negate(), l); };
    const px: N = dFdx(positionView), py: N = dFdy(positionView), nv: N = normalView, r1: N = cross(py, nv), r2: N = cross(nv, px), det: N = dot(px, r1).mul(faceDirection);
    m.normalNode = normalize(abs(det).mul(nv).sub(det.sign().mul(steep(dFdx(rise), px).mul(r1).add(steep(dFdy(rise), py).mul(r2))).mul(near)));
    // ---- the sky inside it: far stars and clouds of light that hold still while it moves past them, as through a window
    const way: N = normalize(positionWorld.sub(cameraPosition)), V: N = way.negate();
    const stars = (k: number, bright: number): N => {
      const q: N = way.mul(k).add(vec3(along.mul(0.35), 0, 0)), id: N = floor(q), h: N = fract(sin(dot(id, vec3(127.1, 311.7, 74.7))).mul(43758.5)), h2: N = fract(h.mul(91.7)), h3: N = fract(h.mul(53.3));
      return smoothstep(h2.mul(h2).mul(0.16).add(0.09), 0.0, length(fract(q).sub(vec3(h, h2, h3).mul(0.6).add(0.2)))).pow(2).mul(step(0.5, h3)).mul(sin(t.mul(h.mul(5).add(2)).add(h2.mul(40))).mul(0.35).add(0.65)).mul(h2.mul(0.7).add(0.3)).mul(bright);
    };
    const q1: N = way.mul(13).add(vec3(along.mul(0.16), t.mul(0.05), 0)), w1: N = mx_noise_float(q1), w2: N = mx_noise_float(q1.mul(2.6).add(w1.mul(1.2))), cloud: N = smoothstep(-0.25, 0.75, w1.add(w2.mul(0.6)));
    const hue: N = mix(mix(c3('deepBlue'), c3('deepViolet'), smoothstep(-0.25, 0.35, mx_noise_float(vec3(along.mul(0.22), t.mul(0.06), 3)).add(w1.mul(0.4)))), c3('deepTeal'), smoothstep(0.05, 0.5, mx_noise_float(vec3(along.mul(0.17), 9, t.mul(0.05))).add(w2.mul(0.3))));
    const inside: N = hue.mul(cloud).mul(this.num('clouds')).add(mix(star, core, 0.6).mul(stars(70, 1).add(stars(125, 0.6))).mul(this.num('stars')));
    // (Through the scales' middles, not their edges; the wings are all sky, thinner toward the hem.)
    const open: N = hide.mul(mix(float(0.7), over.mul(0.75).add(0.25), near)).mul(low.mul(-0.5).add(1)).add(skin.mul(0.8).mul(rayLine.mul(-0.7).add(1)));
    // ---- the light between its scales, and the beats of it that run from its head to its tail
    const beat: N = sin(along.mul(0.55).sub(t.mul(3.1))).mul(0.5).add(0.5).pow(3), gap: N = mix(float(0.13), smoothstep(0.075, 0.0, abs(lip)).mul(low.oneMinus()).add(smoothstep(0.07, 0.01, band).mul(low).mul(0.45)), near);
    const seam: N = gap.mul(hide).mul(beat.mul(1.3).add(0.3).add(d.blaze.mul(2.6))).mul(this.num('seams')), throat: N = hide.mul(low).mul(smoothstep(6, 0.5, along)).mul(d.heat).mul(plates.oneMinus().mul(1.4).add(0.25));
    const onRay: N = smoothstep(0.045, 0.0, byRay).mul(skin).mul(smoothstep(1, 0.1, along).mul(0.2).add(beat.mul(0.4)).add(d.blaze)), veins: N = smoothstep(0.05, 0, vein).mul(skin).mul(0.22).mul(smoothstep(0.1, 0.6, along));
    const hemGlow: N = skin.mul(smoothstep(-0.14, 0, hem).pow(2.5)).mul(0.42);
    const facing: N = abs(dot(normalWorld, V)), rim: N = pow(float(1).sub(facing), float(3)).mul(this.num('rim')).mul(hide.add(skin.mul(0.5)).add(horn.mul(0.6)).add(bone.mul(0.3)));
    // The sun through its wings.
    const L: N = normalize(vec3(gradeSun)), sunN: N = dot(normalWorld, L), eyeN: N = dot(normalWorld, V), across: N = smoothstep(0.02, -0.12, sunN.mul(eyeN).sign().mul(min(abs(sunN), abs(eyeN))));
    const through: N = c3('skinLight').mul(skin).mul(across).mul(abs(sunN).mul(0.75).add(0.25)).mul(d.day).mul(rayLine.mul(-0.8).add(1)).mul(fine.mul(0.5).add(0.75)).mul(this.num('through'));
    // ---- it comes apart into light
    const nn: N = mx_noise_float(vec3(along.mul(1.1), around.mul(5), tone.mul(6))).mul(0.6).add(mx_noise_float(vec3(along.mul(4.3), around.mul(13), tone.mul(17))).mul(0.4)).mul(0.5).add(0.5), cut: N = d.whole.mul(1.25).sub(nn.add(0.12)), brink: N = smoothstep(0.12, 0, cut).mul(step(d.whole, 0.995));
    const eyes: N = eye.mul(this.num('eyeGlow')).mul(smoothstep(0.02, 0.1, abs(around.sub(0.5))).mul(0.85).add(0.15));
    const carved: N = bone.mul(crack).mul(beat.mul(0.8).add(0.35).add(d.blaze)).mul(0.9).add(horn.mul(step(0.4, tone)).mul(smoothstep(1.2, 4, along)).mul(0.22));
    const glow: N = star.mul(seam.add(onRay.mul(0.8)).add(veins).add(hemGlow).add(throat).add(eyes).add(carved)).add(mix(star, core, 0.3).mul(gem).mul(this.num('brow')).mul(sin(t.mul(2.2)).mul(0.15).add(0.9)));
    m.emissiveNode = inside.mul(open).mul(d.day.mul(-0.25).add(1)).add(glow.mul(this.uEye)).add(star.mul(rim).mul(this.uEye)).add(through).add(core.mul(brink).mul(3)).add(mix(c3('starDeep'), star, facing.oneMinus()).mul(facing.oneMinus().mul(1.1).add(0.25)).mul(d.blaze).mul(hide.add(skin.mul(0.5)).add(horn.mul(0.4)).add(bone.mul(0.2))).mul(0.16)).add(star.mul(flesh).mul(d.heat.sub(0.12).max(0)).mul(0.6).add(c3('starDeep').mul(flesh).mul(0.15)));
    m.maskNode = max(cut, step(0.995, d.whole).sub(0.5)).greaterThan(0).and(torn.lessThan(0.5));
    m.name = 'starwyrm';
    return m;
  }

  /** Light that covers what is behind it a little, or a blue sky turns it pink. */
  private glowMaterial(name: string, colour: N, alpha: N): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.colorNode = colour.mul(this.uEye);
    m.opacityNode = alpha;
    m.fog = false;
    m.name = name;
    return m;
  }

  /** The fire about its head as it falls: a blunt front and long streaks torn back from it. */
  private makeSheath(): { sheath: THREE.Mesh; sheathK: N } {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 26; i++) { const v = (i / 26) ** 1.8; pts.push(new THREE.Vector2(Math.max(0.001, 1.75 * Math.sqrt(1 - (1 - Math.min(1, v * 3.2)) ** 2) * (1 - 0.35 * Math.max(0, v - 0.3))), 4.4 - 17 * v ** 1.15)); }
    const g = new THREE.LatheGeometry(pts, 32).rotateX(Math.PI / 2), k: N = uniform(new THREE.Vector4());
    const U: N = uv(), z: N = U.y, a: N = U.x.mul(6.2832), T: N = k.y, q: N = vec3(sin(a).mul(1.9), sin(a.add(1.5708)).mul(1.9), z.mul(2.2).sub(T.mul(3.4)));
    const n1: N = mx_noise_float(q), n2: N = mx_noise_float(q.mul(vec3(2.6, 2.6, 1.3)).add(n1)), rid: N = float(1).sub(abs(n1.mul(0.7).add(n2.mul(0.5))).mul(2.2)).max(0);
    const V: N = normalize(cameraPosition.sub(positionWorld)), face: N = abs(dot(normalWorld, V)), lip: N = pow(face.oneMinus(), 1.6);
    const body: N = lip.mul(rid.mul(0.6).add(0.1)).add(rid.pow(3).mul(0.75)).mul(smoothstep(1, 0.25, z)).mul(smoothstep(0, 0.03, z)).add(smoothstep(0.12, 0.0, z).mul(0.3)).mul(k.x);
    const col: N = mix(c3('starDeep'), mix(c3('starColour'), c3('starCore'), smoothstep(0.5, 1.2, body)), smoothstep(0.05, 0.55, body)).mul(this.num('fire'));
    const sheath = new THREE.Mesh(g, this.glowMaterial('starwyrm-comet', col.mul(body), body.mul(0.55).clamp(0, 0.85)));
    sheath.name = 'starwyrm-comet'; sheath.frustumCulled = false; sheath.renderOrder = 6; sheath.visible = false;
    return { sheath, sheathK: k };
  }

  /** A star's own shine: a soft round and four thin rays, turned to the camera. */
  private makeFlare(): { flare: THREE.Mesh; flareK: N } {
    const k: N = uniform(0), p: N = uv().mul(2).sub(1), r: N = length(p), ray = (a: N, b: N): N => exp(abs(a).mul(-46)).mul(smoothstep(1, 0, abs(b)).pow(3));
    const light: N = exp(r.mul(-9)).mul(0.5).add(exp(r.mul(-26)).mul(2.5)).add(ray(p.x, p.y).add(ray(p.y, p.x)).mul(1.1)).mul(smoothstep(1, 0.1, r)).mul(k);
    const flare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.glowMaterial('starwyrm-flare', mix(c3('starColour'), c3('starCore'), smoothstep(0.3, 1.2, light)).mul(light).mul(1.6), light.mul(0.6).clamp(0, 0.9)));
    flare.name = 'starwyrm-flare'; flare.frustumCulled = false; flare.renderOrder = 7; flare.visible = false;
    return { flare, flareK: k };
  }

  private makeRing(): Ring {
    const g = new THREE.RingGeometry(0.02, 1, 72, 26), k: N = uniform(new THREE.Vector4());
    const p: N = varying(attribute('position', 'vec3')), U: N = uv().mul(2).sub(1), r: N = length(U).mul(k.y), t: N = k.x, n1: N = mx_noise_float(vec3(U.mul(k.y).mul(0.55), t.mul(0.5))), n2: N = mx_noise_float(vec3(U.mul(k.y).mul(1.7).add(n1), t.mul(0.9).add(4)));
    void p;
    // The front runs out and thins; behind it the ground is veined with light that cools.
    const at: N = k.y.mul(float(1).sub(exp(t.mul(-3.2)))).mul(0.95), off: N = r.sub(at).add(n1.mul(0.8)), front: N = exp(off.mul(off).mul(off.greaterThan(0).select(-5, -0.9))).mul(exp(t.mul(-1.9))).mul(n2.mul(0.5).add(0.9));
    const vein: N = smoothstep(0.09, 0.0, abs(n1.mul(0.6).add(n2.mul(0.55)))).mul(step(off, 0)).mul(exp(t.mul(-0.95))).mul(smoothstep(k.y.mul(0.75), k.y.mul(0.15), r)), heart: N = exp(r.mul(-0.7)).mul(exp(t.mul(-3)));
    const light: N = front.add(vein.mul(0.8)).add(heart.mul(1.2)).mul(k.z).mul(smoothstep(1, 0.88, length(U)));
    const mat = this.glowMaterial('starwyrm-ring', mix(c3('starDeep'), mix(c3('starColour'), c3('starCore'), smoothstep(0.7, 1.5, light)), smoothstep(0.05, 0.6, light)).mul(light).mul(this.num('fire')), light.mul(0.55).clamp(0, 0.85));
    mat.polygonOffset = true; mat.polygonOffsetFactor = -3; mat.polygonOffsetUnits = -3;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = mat.name; mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false;
    return { mesh, k, t: 0, on: false };
  }
  private ring(at: THREE.Vector3, r: number, k: number): void {
    const o = this.rings.reduce((a, b) => (!b.on || (a.on && b.t > a.t) ? b : a)), u = at.clone().normalize(), e1 = level(u), e2 = u.clone().cross(e1);
    const P = o.mesh.geometry.attributes.position as THREE.BufferAttribute, U = o.mesh.geometry.attributes.uv as THREE.BufferAttribute;
    o.mesh.position.copy(at);
    for (let i = 0; i < P.count; i++) {
      const x = (U.getX(i) * 2 - 1) * r, y = (U.getY(i) * 2 - 1) * r;
      this.lift(V1.copy(at).addScaledVector(e1, x).addScaledVector(e2, y), 0.14, V2).sub(at);
      P.setXYZ(i, V2.x, V2.y, V2.z);
    }
    P.needsUpdate = true;
    o.t = 0; o.on = true;
    (o.k.value as THREE.Vector4).set(0, r, k, 0);
  }

  private makePillar(): Ring {
    const g = new THREE.CylinderGeometry(1, 1, 1, 40, 30, true).translate(0, 0.5, 0), k: N = uniform(new THREE.Vector4()), U: N = uv(), y: N = U.y, a: N = U.x.mul(6.2832), t: N = k.x;
    const q: N = vec3(sin(a).mul(1.6), sin(a.add(1.5708)).mul(1.6), y.mul(4).sub(t.mul(3.6))), n1: N = mx_noise_float(q), n2: N = mx_noise_float(q.mul(vec3(3.2, 3.2, 1)).add(n1.mul(0.6))), V: N = normalize(cameraPosition.sub(positionWorld)), face: N = abs(dot(normalWorld, V));
    const streak: N = float(1).sub(abs(n1.mul(0.6).add(n2.mul(0.6))).mul(1.9)).max(0).pow(1.6), light: N = smoothstep(0, 0.85, face).mul(streak.mul(0.62).add(0.07)).mul(smoothstep(1, 0.15, y)).mul(smoothstep(0, 0.02, y)).add(smoothstep(0.85, 1, face).mul(smoothstep(0.5, 0, y)).mul(0.3)).mul(k.z);
    const mesh = new THREE.Mesh(g, this.glowMaterial('starwyrm-pillar', mix(c3('starDeep'), mix(c3('starColour'), c3('starCore'), smoothstep(0.55, 1.3, light)), smoothstep(0.05, 0.5, light)).mul(light).mul(this.num('fire')), light.mul(0.5).clamp(0, 0.8)));
    mesh.name = 'starwyrm-pillar'; mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.visible = false;
    return { mesh, k, t: 0, on: false };
  }

  private gust(p: THREE.Vector3, k: number, dust: number): void {
    const at = this.lift(p, 0.1);
    if (this.gusts.length >= 4) this.gusts.shift();
    this.gusts.push({ at, t: 0, k });
    if (dust > 0) this.debris.skirt(at, 1.8, dust, 5 + 3 * k, 1 + 0.5 * k, 0.4 * Math.min(1, k));
  }

  private make(key: number, village: number, at: THREE.Vector3, fwd: THREE.Vector3, back: THREE.Vector3): Wyrm {
    let b = this.wyrms.find((x) => x.free);
    if (!b) {
      const S = (this.shapes ??= wyrmShapes()), u = { whole: uniform(1), heat: uniform(0), blaze: uniform(0), paint: uniform(new THREE.Color()), day: uniform(1) }, mat = this.material(u);
      const part = (g: THREE.BufferGeometry): THREE.Mesh => { const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.frustumCulled = false; return mesh; };
      const root = new THREE.Group(), hide = new WyrmHide(), head = new THREE.Group(), jaw = new THREE.Group(), s = this.makeSheath(), f = this.makeFlare();
      root.name = 'starwyrm-body';
      jaw.position.copy(WJAW);
      jaw.add(part(S.jaw));
      head.add(part(S.skull), jaw);
      root.add(part(hide.geometry), head);
      this.group.add(root, s.sheath, f.flare);
      b = { root, hide, head, jaw, ...s, ...f, ...u, pos: new THREE.Vector3(), fwd: new THREE.Vector3(), up: new THREE.Vector3(), look: new THREE.Vector3(), mouth: new THREE.Vector3() } as unknown as Wyrm;
      this.wyrms.push(b);
    }
    const wing = { ph: 0, amp: 0.4, up: 0.1, fold: 0 };
    Object.assign(b, {
      key, village, seen: 0, free: false, speed: 8, pace: 0, roll: 0, turn: 0, gape: 0, gone: -1, prey: 0, t: 0, hatch: null, fire: 0, tips: [[], [], [], []], layer: -1, fold: 0, amp: 0.4, lift: 0.1, done: false,
      way: Array.from({ length: WAY }, (_, i) => ({ x: at.clone().addScaledVector(fwd, -STEP * (i + 0.5)), u: back.clone() })),
      pose: { line: () => { /* set below */ }, wings: [{ at: 5.6, size: 1, ...wing }, { at: 10.1, size: 0.6, ...wing }], t: 0 },
    });
    const w = b;
    w.pose.line = (s, x, up) => this.line(w, s, x, up);
    w.pos.copy(at); w.fwd.copy(fwd); w.look.copy(fwd); w.up.copy(back);
    w.whole.value = 1; w.heat.value = w.blaze.value = 0;
    w.paint.value.setHex(TRIBE_COLOURS[village & 3]);
    w.root.visible = true;
    return w;
  }

  /** The body's line at s m behind the head (from the root), and which way its back is there. */
  private line(b: Wyrm, s: number, x: THREE.Vector3, up: THREE.Vector3): void {
    const W = b.way, off = b.pos.distanceTo(W[0].x), f = (s - off) / STEP;
    if (f < 0) {
      const k = s / Math.max(1e-4, off);
      x.copy(b.pos).lerp(W[0].x, k);
      up.copy(b.up).lerp(W[0].u, k);
    } else {
      const i = Math.min(WAY - 3, Math.floor(f)), g = Math.min(1, f - i), g2 = g * g, g3 = g2 * g, p0 = i ? W[i - 1].x : b.pos, p1 = W[i].x, p2 = W[i + 1].x, p3 = W[i + 2].x;
      x.set(0, 0, 0).addScaledVector(p0, -0.5 * g3 + g2 - 0.5 * g).addScaledVector(p1, 1.5 * g3 - 2.5 * g2 + 1).addScaledVector(p2, -1.5 * g3 + 2 * g2 + 0.5 * g).addScaledVector(p3, 0.5 * g3 - 0.5 * g2);
      up.copy(W[i].u).lerp(W[i + 1].u, g);
      // (Slow waves run down it, more toward the tail.)
      const a = 0.55 * smooth(4, 17, s), w = s * 0.46 - b.t * 3.4;
      V3.copy(p1).sub(p2).normalize();
      V4.copy(up).cross(V3);
      x.addScaledVector(V4, a * Math.sin(w)).addScaledVector(up, a * 0.5 * Math.sin(w * 0.8 + 1));
    }
    x.sub(b.pos);
  }

  /** Flies its head toward a goal: it turns no faster than it can (radians a second) and always goes where it looks. */
  private fly(b: Wyrm, dt: number, goal: THREE.Vector3, o: { keen: number; agile: number; slow: number; fast: number; roll: number; free?: boolean }): void {
    const ease = (r: number): number => 1 - Math.exp(-dt * r), want = goal.clone().sub(b.pos), far = want.length(), out = b.pos.clone().normalize();
    if (far > 1e-3) want.multiplyScalar(1 / far); else want.copy(b.fwd);
    const a = Math.acos(clamp(want.dot(b.fwd), -1, 1)), turn = Math.min(a, o.agile * dt, a * ease(o.agile * 2.2)), axis = b.fwd.clone().cross(want);
    if (axis.lengthSq() < 1e-8) axis.copy(b.up);
    axis.normalize();
    b.fwd.applyAxisAngle(axis, turn).normalize();
    // (While what it wants is behind it, it slows to come round.)
    const speed = clamp(far * o.keen, o.slow, o.fast) * (0.55 + 0.45 * Math.max(0, Math.cos(a)));
    b.speed += (speed - b.speed) * ease(5);
    b.pos.addScaledVector(b.fwd, b.speed * dt);
    if (!o.free) { const low = this.lift(b.pos, 1.15, V1); if (b.pos.length() < low.length()) { b.pos.copy(low); const d = b.fwd.dot(out); if (d < 0) b.fwd.addScaledVector(out, -d).normalize(); } }
    // Its back: up, leaning into the turn, rolled; carried along where it flies straight up or down.
    const side = axis.dot(out) * turn / Math.max(1e-3, dt);
    b.turn += (clamp(side, -2, 2) - b.turn) * ease(4);
    b.roll += (o.roll - b.roll) * ease(12);
    V2.copy(out).addScaledVector(b.fwd, -out.dot(b.fwd));
    const flat = V2.length();
    V2.normalize().applyAxisAngle(b.fwd, -b.turn * 0.45 + b.roll);
    b.up.addScaledVector(b.fwd, -b.up.dot(b.fwd)).normalize().lerp(V2, ease(9 * smooth(0.1, 0.4, flat))).addScaledVector(b.fwd, -b.up.dot(b.fwd)).normalize();
    for (let n = 0; n < WAY && b.pos.distanceTo(b.way[0].x) > STEP; n++) {
      const p = b.way.pop()!;
      p.x.copy(b.pos).sub(b.way[0].x).setLength(STEP).add(b.way[0].x);
      p.u.copy(b.up);
      b.way.unshift(p);
    }
  }

  /** Lays the body over its way, puts the head on it, and notes where its mouth is. */
  private lay(b: Wyrm): void {
    const P = b.pose, r = V1;
    P.t = b.t;
    for (const [i, w] of P.wings.entries()) { w.ph = b.pace - i * 1.1; w.amp = b.amp; w.up = b.lift; w.fold = b.fold; }
    b.root.position.copy(b.pos);
    b.hide.pose(P);
    r.copy(b.up).cross(b.look).normalize();
    b.head.quaternion.setFromRotationMatrix(this.m.makeBasis(r, V2.copy(b.look).cross(r), b.look));
    b.head.scale.setScalar(this.num('head'));
    b.jaw.rotation.x = 0.02 + 0.8 * b.gape;
    b.root.updateMatrixWorld(true);
    b.mouth.set(0, -0.15, 1.9).applyMatrix4(b.head.matrixWorld);
  }

  update(dt: number, camera: THREE.Camera, hunting: readonly WyrmNow[]): void {
    this.frame++;
    this.t += dt;
    this.uT.value = this.t % 4000;
    if (dt <= 0) return this.keepWarm();
    this.held.clear();
    const star = lookColour(WYRM_LOOK.starColour), core = lookColour(WYRM_LOOK.starCore), ease = (r: number): number => 1 - Math.exp(-dt * r);
    this.counts.fire = -1;
    for (const h of hunting) {
      const rule = h.from.clone().lerp(h.at, h.k), up = rule.clone().normalize();
      let b = this.wyrms.find((x) => !x.free && x.key === h.id);
      if (!b) {
        // Out of the ground under the stone, or (first seen on the hunt) in the air.
        if (h.rise < 1) {
          b = this.make(h.id, h.village, this.lift(rule, -0.5 + 6 * h.rise), up.clone(), level(up));
          b.hatch = this.lift(rule, 0.3);
          if (h.rise < 0.4) this.burst(b.hatch);
        } else {
          const to = h.at.clone().sub(h.from);
          if (to.lengthSq() < 1e-6) to.copy(level(up));
          b = this.make(h.id, h.village, this.lift(rule, this.num('height')), to.normalize(), up.clone());
          b.speed = 22;
        }
      }
      b.seen = this.frame;
      b.t += dt;
      b.day.value = this.dayAt(b.pos);
      const way = h.at.clone().sub(h.from);
      way.addScaledVector(up, -way.dot(up));
      let blaze = 0, heat = 0.1, fold = 0, amp = 0.42, lift = 0.16, gape = 0.05, fire = false, look: THREE.Vector3 | null = null;
      if (h.rise < 1) {
        // ---- round and up out of the crater, unfolding its wings
        const a = h.rise * 7.4, e1 = level(up), e2 = up.clone().cross(e1), r = 7.5 * smooth(0, 0.45, h.rise), high = 2 + 17 * h.rise ** 0.8;
        const goal = this.lift(rule.addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r), high);
        this.fly(b, dt, goal, { keen: 4.5, agile: 4, slow: 9, fast: 24, roll: 0, free: h.rise < 0.35 });
        fold = 1 - smooth(0.35, 0.8, h.rise);
        blaze = 1 - smooth(0.3, 1, h.rise);
        gape = smooth(0.55, 0.7, h.rise);
        heat = 1;
        amp = 0.6;
      } else {
        const d = h.foe ? rule.distanceTo(h.foe) : 999, since = h.struck < 0 ? 99 : h.struck, near = smooth(30, 9, d), H = this.num('height') + 1.4 * Math.sin(b.t * 0.5);
        // ---- it climbs first, folds its wings, and falls; and sweeps up again with them
        let height = d < 900 ? 1.25 + (H + this.num('climb') * smooth(62, 36, d) - 1.25) * smooth(3.5, 33, d) : H;
        if (since < 3.2) height = Math.min(height, 1.3 + (H + 3) * smooth(0.05, 2.3, since));
        const calm = (1 - near) * smooth(0.4, 2.5, since), s = way.lengthSq() > 1e-9 ? way.normalize() : b.fwd.clone(), side = up.clone().cross(s);
        const lead = 25 / 4 - 3.2, goal = this.lift(rule.clone().addScaledVector(s, lead).addScaledVector(side, 2.1 * calm * Math.sin(b.t * 1.25)), height + 1.1 * calm * Math.cos(b.t * 1.7));
        // (Right behind the rules when it strikes: its jaws are there as they fall.)
        if (h.foe && d < 14) goal.lerp(this.lift(h.foe, 1).addScaledVector(s, 1.5), smooth(14, 4, d));
        this.fly(b, dt, goal, { keen: 4, agile: d < 30 || since < 1.5 ? 4.5 : 2.3, slow: 10, fast: 46, roll: since > 1.6 && since < 3.5 ? Math.PI * 2 * smooth(1.6, 3.2, since) : 0 });
        if (since >= 3.2 && since < 3.6) b.roll = 0;
        blaze = smooth(30, 12, d) + (since < 0.9 ? 1 - smooth(0.25, 0.9, since) : 0);
        fire = d < 26;
        heat = 0.12 + 1.5 * smooth(42, 24, d);
        fold = 0.95 * smooth(40, 24, d) * (1 - 0.8 * smooth(6, 2, d));
        amp = d < 40 ? 0.12 : since < 3 ? 0.66 : 0.4 * (Math.sin(b.t * 0.55) > -0.35 ? 1 : 0.15) + 0.03;
        gape = fire ? 1 : d < 34 ? smooth(34, 26, d) : since < GULP ? 0.36 + 0.5 * smooth(TOSS, TOSS + 0.12, since) * (1 - smooth(TOSS + 0.48, TOSS + 0.6, since)) - 0.3 * smooth(1.35, 1.55, since) : 0.05;
        if (h.foe && d < 34) look = this.lift(h.foe, 0.8).sub(b.pos).normalize();
        if (h.struck >= 0 && h.struck < 0.6 && h.prey && b.prey !== h.prey) {
          b.prey = h.prey;
          this.eaten.set(h.prey, this.t + 40);
          this.strike(b, h.at);
        }
        if (since < GULP && b.prey === h.prey) {
          const toss = smooth(TOSS - 0.15, TOSS + 0.12, since) * (1 - smooth(1.3, 1.6, since)), shake = smooth(0.1, 0.25, since) * (1 - smooth(0.6, 0.8, since)) * Math.sin(since * 30) * 0.28;
          look = b.fwd.clone().addScaledVector(b.up, 0.1 + 1.1 * toss).addScaledVector(V1.copy(b.up).cross(b.fwd), shake).normalize();
        }
      }
      b.blaze.value += (Math.min(1, blaze) - b.blaze.value) * ease(9);
      b.heat.value += (heat - b.heat.value) * ease(6);
      b.fold += (fold - b.fold) * ease(5);
      b.amp += (amp - b.amp) * ease(3);
      b.lift += (lift - b.lift) * ease(3);
      b.gape += (gape - b.gape) * ease(h.struck >= 0 && h.struck < GULP ? 24 : 9);
      b.pace += dt * (3.1 + 2.2 * b.amp + 1.3 * Math.max(0, b.fwd.dot(up)));
      // (No further round than its neck goes.)
      const face = look ?? b.fwd, off = face.angleTo(b.fwd);
      b.look.lerp(off > 1.1 ? V1.copy(b.fwd).lerp(face, 1.1 / off) : face, ease(look ? 14 : 8)).normalize();
      this.lay(b);
      if (h.struck >= 0 && h.struck < GULP + 0.3 && b.prey === h.prey && h.rise >= 1) this.hold(b, h.prey, h.struck);
      if (fire) { b.fire += dt; this.breathe(b, dt, h.foe!); } else b.fire = 0;
      otherDusks.push({ at: this.lift(b.pos, 0), r: 13, deep: this.num('dread') * b.day.value });
      this.shed(b, dt, star, core);
      this.counts.at.copy(b.pos);
      this.counts.height = b.pos.length() - this.lift(b.pos, 0).length();
      if (fire) this.counts.fire = b.fire;
    }
    for (const [id, until] of this.eaten) if (this.t > until) this.eaten.delete(id); else if (!this.held.has(id)) this.held.set(id, { p: new THREE.Vector3(0, R * 0.5, 0), q: new THREE.Quaternion(), k: 0.002 });

    // ---- its time up: it climbs into the sky, comes apart and goes out as a star
    let live = 0;
    for (const b of this.wyrms) {
      if (b.free) continue;
      live++;
      let flare = 0.55 + 0.5 * (b.blaze.value as number), size = 2.6;
      if (b.seen !== this.frame) {
        b.gone = Math.max(0, b.gone) + dt;
        b.t += dt;
        const up = b.pos.clone().normalize(), g = b.gone;
        this.fly(b, dt, b.pos.clone().addScaledVector(b.fwd, 6).addScaledVector(up, 2 + 11 * smooth(0, 1, g)), { keen: 2 + 1.6 * smooth(0.4, 2, g), agile: 1.9, slow: 12, fast: 44 * (1 - 0.8 * smooth(2.6, 3.4, g)), roll: g * 2.2 });
        b.blaze.value += (smooth(0.5, 2.2, g) - b.blaze.value) * ease(6);
        b.heat.value *= 1 - ease(3);
        b.amp += (0.7 - b.amp) * ease(4); b.fold += (0.6 * smooth(0.8, 1.8, g) - b.fold) * ease(4); b.gape += (0.8 * smooth(0.1, 0.4, g) * (1 - smooth(1.2, 1.6, g)) - b.gape) * ease(8);
        b.pace += dt * 5;
        b.look.lerp(b.fwd, ease(8)).normalize();
        b.whole.value = 1 - smooth(1.9, 3.5, g);
        this.lay(b);
        this.shed(b, dt * (b.whole.value > 0 ? 1 + 5 * smooth(1.7, 2.6, g) : 0), star, core);
        b.root.visible = b.whole.value > 0.01;
        // (The star: it gathers, blazes once, and is gone.)
        flare = b.root.visible ? flare + 2 * smooth(1.8, 3.2, g) : 3.2 * Math.exp(-(g - 3.5) * 2.6);
        size = 2.6 + 17 * smooth(2, 3.5, g);
        if (!b.root.visible && !b.done) { b.done = true; for (let i = 0; i < 90; i++) this.spawn(b.pos.clone(), new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(4 + Math.random() * 11), 1 + Math.random() * 1.3, 0.1, -0.04, i % 3 ? star : core, 1.3, -1.2); this.lit.push({ at: b.pos.clone(), t: 0, k: 0.8 }); }
        if (g > 5.2) { b.free = true; b.root.visible = b.flare.visible = b.sheath.visible = false; continue; }
      }
      const at = b.done ? V1.copy(b.pos) : V1.copy(BROW).applyMatrix4(b.head.matrixWorld);
      b.flare.visible = true;
      b.flare.position.copy(at).addScaledVector(V2.copy(camera.position).sub(at).normalize(), 0.5);
      b.flare.quaternion.copy(camera.quaternion);
      b.flare.scale.setScalar(size);
      b.flareK.value = flare * (1.25 - 0.45 * (b.day.value as number));
      const K = b.sheathK.value as THREE.Vector4;
      K.x = (b.blaze.value as number) ** 1.7 * (b.hatch && b.t < 4 ? 0.3 : 1) * (b.whole.value as number) * (b.hatch && b.t < 1 ? b.t : 1);
      K.y = this.t % 200;
      b.sheath.visible = K.x > 0.02;
      if (b.seen !== this.frame) this.counts.at.copy(b.pos);
      b.sheath.position.copy(b.pos);
      b.sheath.quaternion.setFromUnitVectors(Z, b.fwd);
      const layer = b.whole.value < 0.995 ? 1 : 0;
      if (b.layer !== layer) { b.layer = layer; b.root.traverse((o) => o.layers.set(layer)); }
    }
    for (const g of this.gusts) { g.t += dt; otherWhirls.push({ at: g.at, out: 5 + 11 * g.t * (0.6 + 0.4 * g.k), push: Math.min(1, g.k) * smooth(0, 0.1, g.t) * (1 - smooth(0.25, 1.1, g.t)), spin: -0.01 }); }
    this.gusts = this.gusts.filter((g) => g.t < 1.1);
    for (const l of this.lit) l.t += dt;
    this.lit = this.lit.filter((l) => l.t < 1.6);
    for (const r of this.rings) if (r.on) { r.t += dt; (r.k.value as THREE.Vector4).x = r.t; r.on = r.mesh.visible = r.t < 4.5; }
    const p = this.pillar;
    if (p.on) {
      p.t += dt;
      const K = p.k.value as THREE.Vector4, wide = 1.2 + 2.6 * (1 - Math.exp(-p.t * 7)) * (1 - 0.75 * smooth(0.5, 2.6, p.t));
      K.x = p.t; K.z = smooth(0, 0.08, p.t) * (1 - smooth(0.7, 2.7, p.t)) * 1.25;
      p.mesh.scale.set(wide, 62, wide);
      p.on = p.mesh.visible = p.t < 2.7;
    }
    const day = 0.06 + 0.94 * this.dayAt(camera.position);
    this.uEye.value = 0.42 + 0.58 * day;
    for (const d of [this.debris, this.glass]) { d.day = day; d.update(dt, camera); }
    this.burn(dt, camera);
    this.ribbons(camera);
    this.counts.wyrms = live;
    this.keepWarm();
  }

  /** The Sky Stone bursts: a pillar of starlight, its shell flung wide, a ring of light over the crater. */
  private burst(at: THREE.Vector3): void {
    const up = at.clone().normalize(), star = lookColour(WYRM_LOOK.starColour), core = lookColour(WYRM_LOOK.starCore);
    this.pillar.mesh.position.copy(at).addScaledVector(up, -1);
    this.pillar.mesh.quaternion.setFromUnitVectors(V1.set(0, 1, 0), up);
    this.pillar.t = 0; this.pillar.on = true;
    this.ring(at, 17, 1.2);
    this.glass.ownLight = 1;
    this.glass.burst(at.clone().addScaledVector(up, 1), 2.4, 90, 0, 13, 16, 16, 2.2);
    this.gust(at, 1.9, 34);
    this.lit.push({ at: at.clone().addScaledVector(up, 4), t: 0, k: 1.5 });
    for (let i = 0; i < 130; i++) this.spawn(at.clone().addScaledVector(up, 1 + Math.random() * 2), new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(5 + Math.random() * 9).addScaledVector(up, 7 + Math.random() * 10), 0.9 + Math.random() * 1.4, 0.09, -0.03, i % 3 ? star : core, 0.9, -5);
  }

  /** It strikes: earth and star-fire thrown up where they stood. */
  private strike(b: Wyrm, place: THREE.Vector3): void {
    const at = this.lift(place, 0.1), up = at.clone().normalize(), star = lookColour(WYRM_LOOK.starColour), core = lookColour(WYRM_LOOK.starCore);
    this.ring(at, 9, 1);
    this.lit.push({ at: at.clone().addScaledVector(up, 1.5), t: 0, k: 1 });
    if (!spellSight.sees(at)) return;
    this.debris.burst(at, 2.6, 60, 30, 9, 11, 14, 1.9);
    this.gust(at, 1.7, 24);
    for (let i = 0; i < 60; i++) this.spawn(at.clone(), new THREE.Vector3(rnd(1), rnd(1), rnd(1)).multiplyScalar(7).addScaledVector(up, 4 + Math.random() * 8).addScaledVector(b.fwd, 5), 0.6 + Math.random() * 0.9, 0.08, -0.04, i % 3 ? star : core, 0.9, -8);
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * 6.283, e1 = level(up), v = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(V2.copy(up).cross(e1), Math.sin(a)).multiplyScalar(5 + Math.random() * 7).addScaledVector(up, 1.5 + Math.random() * 3);
      this.puff(at.clone().addScaledVector(v, 0.06), v, 0.6 + Math.random() * 0.5, 0.7, 2.6, true);
    }
  }

  /** Dust of stars comes off it all along. */
  private shed(b: Wyrm, dt: number, star: THREE.Color, core: THREE.Color): void {
    const rate = dt * (70 + 130 * (b.blaze.value as number));
    for (let n = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0); n > 0; n--) {
      const s = 2 + Math.random() * (LONG - 3);
      this.line(b, s, V1, V2);
      const x = V1.clone().add(b.pos).add(new THREE.Vector3(rnd(0.7), rnd(0.7), rnd(0.7)));
      this.spawn(x, new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5)).addScaledVector(b.fwd, 0.1 * b.speed), 0.9 + Math.random() * 1.3, 0.035 + Math.random() * 0.045, -0.015, Math.random() < 0.6 ? star : core, 0.7, -0.35);
    }
  }

  /** Its prey, across the front of its jaws, tossed up into the air and caught, head first down its throat. */
  private hold(b: Wyrm, id: number, t: number): void {
    const M = b.head.matrixWorld, S = this.num('head'), down = smooth(TOSS, TOSS + 0.35, t), k = Math.max(0.002, 1 - smooth(TOSS + 0.42, GULP - 0.12, t)), air = clamp((t - TOSS + 0.03) / 0.5, 0, 1), ax = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).transformDirection(M);
    const lie = ax(1, 0.12, 0).lerp(ax(0.1, 0.1, -1), down).normalize(), side = ax(0, 0.25, 1);
    side.addScaledVector(lie, -side.dot(lie)).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(this.m.makeBasis(lie.clone().cross(side), lie, side));
    this.held.set(id, { p: new THREE.Vector3(0, WBITE.y, WBITE.z + 0.4 - (1.35 * down) / S).applyMatrix4(M).addScaledVector(lie, -0.95 * k).addScaledVector(V1.copy(b.pos).normalize(), 11 * air * (1 - air)), q, k });
  }

  private puff(x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, hit: boolean): void {
    if (this.puffs.length >= PUFFS) this.puffs.shift();
    this.puffs.push({ x, v, age: 0, life, size, grow, seed: Math.random(), turn: rnd(1.6), hit });
  }
  /** Star-fire from its jaws, faster than it falls: it is on them first and rolls out. */
  private breathe(b: Wyrm, dt: number, foe: THREE.Vector3): void {
    this.owed += dt * 230;
    const to = this.lift(foe, 0.6).sub(b.mouth).normalize();
    for (; this.owed >= 1; this.owed--) {
      const v = to.clone().multiplyScalar(27 + rnd(3)).add(new THREE.Vector3(rnd(1.8), rnd(1.8), rnd(1.8))).addScaledVector(b.fwd, b.speed * 0.9), a = Math.random() * dt;
      this.puff(b.mouth.clone().addScaledVector(v, a), v, 0.6 + Math.random() * 0.55, 0.45, 2.7 + Math.random(), false);
    }
    if (Math.random() < dt * 70) this.spawn(b.mouth.clone(), to.clone().multiplyScalar(30).add(new THREE.Vector3(rnd(4), rnd(4), rnd(4))), 0.7, 0.06, 0, lookColour(WYRM_LOOK.starCore), 1, -3);
  }

  private burn(dt: number, camera: THREE.Camera): void {
    this.counts.puffs = this.puffs.length;
    const right = V3.set(1, 0, 0).applyQuaternion(camera.quaternion), high = V4.set(0, 1, 0).applyQuaternion(camera.quaternion), cam = camera.position;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i];
      f.age += dt;
      if (f.age >= f.life) { this.puffs.splice(i, 1); continue; }
      const up = V1.copy(f.x).normalize(), low = R + Math.max(0, this.ground(up.x, up.y, up.z)) + 0.4;
      f.v.multiplyScalar(Math.max(0, 1 - (f.hit ? 2.4 : 0.6) * dt)).addScaledVector(up, (f.hit ? 2 : 0) * dt);
      f.x.addScaledVector(f.v, dt);
      if (f.x.length() < low) {
        f.x.setLength(low);
        const n = f.v.dot(up);
        if (!f.hit) { f.hit = true; f.v.addScaledVector(up, -n).multiplyScalar(0.4).add(V2.set(rnd(5), rnd(5), rnd(5))); f.v.addScaledVector(up, 1 - f.v.dot(up)); } else if (n < 0) f.v.addScaledVector(up, -n);
      }
    }
    this.puffs.sort((a, b) => b.x.distanceToSquared(cam) - a.x.distanceToSquared(cam));
    let n = 0;
    for (const f of this.puffs) {
      const vx = f.v.dot(right), vy = f.v.dot(high), long = Math.min(1.3, Math.hypot(vx, vy) * 0.05), wide = (f.size + f.grow * f.age) * 1.35;
      this.q.copy(camera.quaternion).multiply(Q1.setFromAxisAngle(Z, Math.atan2(vy, vx) + f.turn * f.age * 0.6));
      this.fireMesh.setMatrixAt(n, this.m.compose(f.x, this.q, V1.set(wide * (1 + long), wide, 1)));
      this.fireInfo.setXY(n++, f.age / f.life, f.seed);
    }
    this.fireMesh.count = n;
    this.fireMesh.visible = n > 0;
    if (n) this.fireMesh.instanceMatrix.needsUpdate = this.fireInfo.needsUpdate = true;
  }

  private makeFire(): THREE.InstancedMesh {
    const g = new THREE.PlaneGeometry(1, 1);
    this.fireInfo = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 2), 2).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('fP', this.fireInfo);
    const I: N = varying(attribute('fP', 'vec2')), age: N = I.x, seed: N = I.y, p: N = uv().mul(2).sub(1), r: N = length(p);
    const q: N = p.mul(vec2(0.8, 1.4)).add(vec2(seed.mul(37).sub(age.mul(1.1)), seed.mul(91))), w: N = mx_noise_float(vec3(q.mul(1.2), age.mul(1.4))), n1: N = mx_noise_float(vec3(q.mul(2).add(w.mul(0.9)), age.mul(1.9))), n2: N = mx_noise_float(vec3(q.mul(5).add(n1), age.mul(3)));
    // Thin bright tongues, and grains of light in them.
    const rid: N = float(1).sub(abs(n1.mul(0.75).add(n2.mul(0.5))).mul(2.3)), body: N = smoothstep(1, 0.1, r).mul(rid.mul(0.75).add(0.35)).sub(age.mul(age).mul(0.4)).max(0), cell: N = floor(p.mul(9)), h: N = fract(sin(dot(cell, vec2(12.99, 78.23)).add(seed.mul(40))).mul(43758.5));
    const grain: N = smoothstep(0.32, 0, length(fract(p.mul(9)).sub(0.5))).mul(step(0.86, h)).mul(smoothstep(0.9, 0.3, r)).mul(smoothstep(0.1, 0.35, age)), heat: N = body.mul(1.6).sub(age.mul(0.9)), thick: N = smoothstep(0.04, 0.4, body).mul(smoothstep(1, 0.7, r)).mul(smoothstep(1, 0.6, age)).mul(min(age.mul(14), 1));
    const col: N = mix(c3('starDeep').mul(0.8), mix(c3('starColour'), c3('starCore'), smoothstep(0.7, 1.25, heat)), smoothstep(-0.05, 0.85, heat)).mul(this.num('fire'));
    const mat = this.glowMaterial('starwyrm-fire', col.mul(thick).add(c3('starCore').mul(grain).mul(2).mul(smoothstep(1, 0.6, age))), thick.mul(0.72));
    const M = new THREE.InstancedMesh(g, mat, PUFFS);
    M.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    M.name = mat.name; M.frustumCulled = false; M.renderOrder = 5; M.count = 0; M.visible = false;
    return M;
  }

  /** Its mane, its two long barbels, and the light drawn off its wingtips. */
  private ribbons(camera: THREE.Camera): void {
    const S = this.strands;
    S.begin(camera, this.t % 1000);
    for (const b of this.wyrms) {
      if (b.free || !b.root.visible) continue;
      const on = b.whole.value as number, hot = 1 + 0.6 * (b.blaze.value as number), M = b.head.matrixWorld;
      for (let i = 0; i < 11; i++) {
        const a = (i - 5) * 0.27, s0 = 0.15 + (i % 3) * 0.6, n = 18, ph = i * 1.9;
        for (let j = 0; j < n; j++) {
          const k = j / (n - 1);
          this.line(b, s0 + k * (3.6 + (i % 4) * 0.7), V1, V2);
          this.line(b, s0 + k * 4 + 0.4, V3, V4);
          V3.sub(V1).normalize().cross(V2); // (to its side)
          const r = 0.36 + 0.75 * Math.sin(k * 2.2) + 0.13 * Math.sin(k * 7 - b.t * 6 + ph) * k;
          S.pts[j].copy(V1).add(b.pos).addScaledVector(V2, Math.cos(a) * r).addScaledVector(V3, Math.sin(a) * r + 0.2 * k * Math.sin(k * 5 - b.t * 4.6 + ph));
          S.wid[j] = 0.17 * (1 - 0.6 * k) * hot + 0.03;
          S.str[j] = Math.min(1, j / 2) * (1 - k) * 0.85 * on;
        }
        S.ribbon(n, i * 0.137 + 0.05);
      }
      for (const sd of [-1, 1]) {
        const n = 26;
        for (let j = 0; j < n; j++) {
          const k = j / (n - 1), w = smooth(0.02, 0.45, k);
          this.line(b, k * 6.5, V1, V2);
          this.line(b, k * 6.5 + 0.4, V3, V4);
          V3.sub(V1).normalize().cross(V2);
          V1.add(b.pos).addScaledVector(V3, -sd * (1.15 + 0.35 * Math.sin(k * 6 - b.t * 3.3 + sd))).addScaledVector(V2, 0.1 - 0.5 * k + 0.35 * Math.sin(k * 5 - b.t * 3.9 + sd * 2) * k);
          V4.set(sd * (0.2 + 1.1 * k), -0.1 + 0.2 * Math.sin(k * 3), 2.25 - 4.4 * k).applyMatrix4(M);
          S.pts[j].copy(V4).lerp(V1, w);
          S.wid[j] = 0.13 * (1 - 0.7 * k) + 0.025;
          S.str[j] = (1 - 0.8 * k) * 0.95 * on;
        }
        S.ribbon(n, 0.4 + sd * 0.11);
      }
      for (const i of [0, 1, 2, 3] as const) {
        const T = b.tips[i], life = i < 2 ? 0.75 : 0.5;
        T.unshift({ x: b.hide.tip(i, new THREE.Vector3()).add(b.pos), t: this.t });
        while (T.length > 1 && (this.t - T[T.length - 1].t > life || T.length > 70)) T.pop();
        for (let j = 0; j < T.length; j++) { const a = (this.t - T[j].t) / life; S.pts[j].copy(T[j].x); S.wid[j] = 0.04 + 0.26 * Math.sqrt(a); S.str[j] = (1 - a) * (1 - a) * 0.55 * on; }
        S.ribbon(T.length, 0.7 + i * 0.05);
      }
    }
    S.end();
  }

  lights(out: FireSource[]): void {
    const c = lookColour(WYRM_LOOK.starColour);
    const put = (x: THREE.Vector3, k: number, range: number, flicker: number, seed: number): void => { out.push({ x: x.x, y: x.y, z: x.z, r: c.r * k, g: c.g * k, b: c.b * k, range, flicker, seed }); };
    for (const b of this.wyrms) {
      if (b.free) continue;
      const k = this.num('light') * (1.15 - 0.85 * (b.day.value as number)) * (b.whole.value as number);
      put(b.pos, k * (1 + 2.5 * (b.blaze.value as number)), 20, 0.05, 41);
      put(V1.copy(b.way[28].x), k * 0.7, 17, 0.05, 42);
      if (b.fire > 0) put(V1.copy(b.mouth).addScaledVector(b.fwd, 6), this.num('fireLight'), 20, 0.25, 43);
    }
    for (const l of this.lit) put(l.at, this.num('fireLight') * 2.2 * l.k * Math.exp(-l.t * 3.2), 26, 0.1, 44);
  }
}
