/**
 * Stinging Swarm's hornets: thousands in each swarm, every one a small modelled hornet that finds its own place in the
 * shader from the time alone. One and the same hornet crawls out of the light at her feet, climbs round her, flies in the
 * river, takes its place on the giant one, and hunts in the swarm: streams that follow where the swarm has been, coil,
 * part and join again, and flash as they turn together. And small knots of them round those they chase. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { uniform, uniformArray } from './sharedUniforms';
import { hornetFar, hornetGeometry, hornetPoints, HINGE, WING } from './hornetShape';
import { FLIGHT, LONG, POUR, STRIKE, THROW } from './swarmRun';
import { SWARM_LOOK, lookColour, lookNum } from './spellLooks';
import { gradeSun } from './mistLight';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, clamp, cos, cross, dot, float, floor, fract, instanceIndex, int, ivec2, length, max, mix, normalize, pow, select, sin, smoothstep, sqrt, step, textureLoad, varying, vec3, vec4 } = tsl as any;

export const FLOCKS = 6;
/** Where a swarm has been: this many places, this far apart in time (s). */
export const PAST = 28, PAST_S = 0.075;
const ROWS = 8 + PAST;
const KNOTS = 90, KNOT_ROWS = 2;
const ROW = 1024;

/** One swarm, as it is this frame (everything world, m). */
export interface Flock {
  /** Its middle on the ground, how wide it is, and seconds since the rules' swarm landed (negative on the way). */
  at: THREE.Vector3; r: number; t: number;
  /** Seconds into her cast; her bead (at her thrust it stays there) and her feet. */
  cast: number; bead: THREE.Vector3; feet: THREE.Vector3;
  /** The giant one: middle, the way its nose points, its back, its wing beat. */
  giant: THREE.Vector3; fwd: THREE.Vector3; up: THREE.Vector3; beat: number;
  /** How far it is gone at its end; its own number; how light it is there. */
  end: number; seed: number; light: number;
  /** Where it has been, newest first (PAST places). */
  past: readonly THREE.Vector3[];
}
export interface Knot { at: THREE.Vector3; v: THREE.Vector3; k: number; seed: number }

export class Hornets {
  readonly group = new THREE.Group();
  private readonly per = lookNum(SWARM_LOOK, 'hornets');
  private readonly knotPer = lookNum(SWARM_LOOK, 'knotHornets');
  private readonly rows = Array.from({ length: FLOCKS * ROWS }, () => new THREE.Vector4());
  private readonly uRows: N = uniformArray(this.rows, 'vec4');
  private readonly knotRows = Array.from({ length: KNOTS * KNOT_ROWS }, () => new THREE.Vector4());
  private readonly uKnots: N = uniformArray(this.knotRows, 'vec4');
  private readonly uT: N = uniform(0);
  private readonly uLight: N = uniform(1);
  private readonly points: THREE.DataTexture;
  private readonly near: THREE.Mesh;
  private readonly far: THREE.Mesh;
  private readonly knots: THREE.Mesh;

  constructor() {
    const shape = hornetGeometry(6), small = hornetFar(), n = this.per * 2, h = Math.ceil(n / ROW), data = new Float32Array(ROW * h * 4);
    data.set(hornetPoints(hornetGeometry(14), this.per));
    this.points = new THREE.DataTexture(data, ROW, h, THREE.RGBAFormat, THREE.FloatType);
    this.points.needsUpdate = true;
    this.near = this.mesh(shape, 'hornets', (e) => this.flockPlace(e));
    this.far = this.mesh(small, 'hornets-far', (e) => this.flockPlace(e));
    this.knots = this.mesh(shape, 'hornet-knots', (e) => this.knotPlace(e));
    this.group.name = 'hornets';
  }

  private mesh(shape: THREE.BufferGeometry, name: string, place: (later: N) => N): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'kind']) g.setAttribute(k, shape.attributes[k]);
    g.setIndex(shape.index);
    g.instanceCount = 0;
    const m = new THREE.Mesh(g, this.material(place, name));
    m.frustumCulled = false;
    m.visible = false;
    // (After the outlines of people behind cover, seeThrough.ts.)
    m.renderOrder = 8;
    m.name = name;
    this.group.add(m);
    return m;
  }

  /** Six numbers of its own (0..1) for each hornet. */
  private own(i: N, k: number): N { return fract(sin(i.mul(12.9898 + k * 1.7).add(k * 3.17)).mul(43758.5453)); }

  /** Where this hornet is `later` s from now (xyz) and how big it is drawn (0..1). */
  private flockPlace(later: N): N {
    const all: N = float(instanceIndex), slot: N = floor(all.div(this.per)), i: N = all.sub(slot.mul(this.per)).toVar(), base: N = int(slot).mul(ROWS).toVar();
    const row = (k: number): N => this.uRows.element(base.add(k));
    const A: N = row(0).toVar(), B: N = row(1).toVar(), C: N = row(2).toVar(), D: N = row(3).toVar(), seed: N = C.w;
    const now: N = this.uT.add(later), t: N = B.x.add(later).toVar(), up: N = normalize(A.xyz).toVar();
    const e1: N = normalize(cross(vec3(0, 1, 0), up).add(vec3(1e-4, 0, 0))).toVar(), e2: N = cross(up, e1).toVar();
    const h = (k: number): N => this.own(i.add(seed.mul(97)), k);
    const h1: N = h(1).toVar(), h2: N = h(2).toVar(), h3: N = h(3).toVar(), h4: N = h(4).toVar(), h5: N = h(5).toVar(), h6: N = h(6).toVar();
    // Its own restless darting, over everything it does.
    const zig: N = vec3(sin(now.mul(h2.mul(7).add(5)).add(h3.mul(40))), sin(now.mul(h3.mul(8).add(5)).add(h4.mul(40))), sin(now.mul(h4.mul(7).add(6)).add(h5.mul(40)))).toVar();

    // ---- out of a cell of the comb, round her and up to the bead she whirls
    const cast: N = B.y.add(later), out: N = h1.mul(0.55).add(0.12), climb: N = clamp(cast.sub(out).div(0.5), 0, 1).toVar();
    const high: N = dot(C.xyz.sub(D.xyz), up), aside: N = C.xyz.sub(D.xyz).sub(up.mul(high));
    const ca: N = h4.mul(6.283).add(climb.mul(climb).mul(6.5)).add(max(cast.sub(out).sub(0.5), 0).mul(11)), cr: N = mix(sqrt(h2).mul(2.3).add(0.35), h3.mul(0.45).add(0.4), pow(climb, 0.55));
    const herd: N = D.xyz.add(aside.mul(climb.mul(climb))).add(up.mul(mix(float(0.1), high.add(h5.mul(0.5)).sub(0.2), pow(climb, 1.7)))).add(e1.mul(cos(ca).mul(cr))).add(e2.mul(sin(ca).mul(cr))).add(zig.mul(climb.mul(0.05)));

    // ---- the river: poured from the bead, folding over itself, to the giant one's middle
    const u: N = clamp(t.sub(THROW).sub(h1.mul(POUR)).div(FLIGHT), 0, 1).toVar(), G: N = row(4).toVar();
    const way: N = G.xyz.sub(C.xyz).toVar(), side: N = normalize(cross(way, up).add(vec3(1e-4, 0, 0))).toVar(), bow: N = sin(u.mul(Math.PI)).toVar();
    const fold: N = u.mul(8.5).sub(now.mul(6)).add(seed.mul(20)).toVar(), ta: N = h4.mul(6.283).add(u.mul(7)).add(now.mul(2)), tr: N = sqrt(h3).mul(bow.mul(0.75).mul(sin(fold.mul(0.7)).mul(0.35).add(0.75)).add(0.1));
    const river: N = C.xyz.add(way.mul(u)).add(up.mul(bow.mul(lookNum(SWARM_LOOK, 'streamArc')).add(sin(fold.mul(1.31)).mul(bow).mul(0.5)))).add(side.mul(sin(fold).mul(bow).mul(lookNum(SWARM_LOOK, 'writhe')))).add(side.mul(cos(ta).mul(tr))).add(up.mul(sin(ta).mul(tr))).add(zig.mul(0.05));

    // ---- its place on the giant one, whose wings beat
    const p2: N = int(i).mul(2).toVar(), pt = (k: number): N => { const x: N = p2.add(k).toVar(); return textureLoad(this.points, ivec2(x.mod(ROW), x.div(ROW))); };
    const Q: N = pt(0).toVar(), F: N = row(5).xyz.toVar(), U: N = row(6).xyz.toVar(), S: N = cross(U, F).toVar();
    const q: N = this.beaten(Q.xyz, Q.w, G.w.add(later.mul(34)), 0.75).mul(LONG);
    const giant: N = G.xyz.add(S.mul(q.x)).add(U.mul(q.y)).add(F.mul(q.z)).add(zig.mul(0.06));

    // ---- the swarm: streams along where it has been, some hornets loose among them
    const r: N = A.w, st: N = floor(h6.mul(7)), lag: N = pow(h2, 0.8).mul((PAST - 2) * PAST_S * 0.86).toVar(), tau: N = now.sub(lag).toVar(), ph: N = st.mul(2.399).add(seed.mul(31)).toVar();
    const was: N = clamp(lag.sub(later).div(PAST_S), 0, PAST - 1.001).toVar(), w0: N = floor(was);
    const mid: N = mix(this.uRows.element(base.add(8).add(int(w0))).xyz, this.uRows.element(base.add(9).add(int(w0))).xyz, was.sub(w0));
    const wide: N = r.mul(sin(tau.mul(0.55).add(ph)).mul(0.17).add(0.6));
    const sx: N = sin(tau.mul(st.mul(0.13).add(1.45)).add(ph)), sy: N = sin(tau.mul(st.mul(-0.11).add(2.15)).add(ph.mul(1.7))), sz: N = sin(tau.mul(1.25).add(ph.mul(2.3)));
    const thick: N = h3.mul(h3).mul(0.62).add(0.07).mul(sin(tau.mul(1.7).add(ph)).mul(0.4).add(0.75)), ra: N = h4.mul(6.283).add(tau.mul(2.6));
    const stream: N = mid.add(e1.mul(sx.mul(wide).add(cos(ra).mul(thick)))).add(e2.mul(sy.mul(wide).add(sin(ra).mul(thick)))).add(up.mul(sz.mul(1.05).add(1.75).add(sin(ra.add(1.3)).mul(thick).mul(0.7)).max(0.25)));
    const la: N = h4.mul(6.283).add(now.mul(h5.sub(0.5).mul(2.2).add(select(h5.greaterThan(0.5), 0.7, -0.7)))), lr: N = r.mul(sqrt(h2)).mul(sin(now.mul(h3.add(0.5))).mul(0.15).add(0.85));
    const loose: N = row(8).xyz.add(e1.mul(cos(la).mul(lr))).add(e2.mul(sin(la).mul(lr))).add(up.mul(h6.mul(7).fract().mul(2.6).add(0.4)));
    const hunt: N = select(h5.lessThan(0.15), loose, stream).add(zig.mul(lookNum(SWARM_LOOK, 'dart')));

    // ---- one into the other, each hornet at its own moment
    const land: N = h1.mul(POUR).add(THROW + FLIGHT), join: N = smoothstep(land.sub(0.12), land.add(0.24), t), free: N = clamp(t.sub(STRIKE).sub(h5.mul(0.12)).div(0.5), 0, 1).toVar();
    const x: N = mix(mix(mix(herd, river, smoothstep(0, 0.06, u)), giant, join), hunt, free.mul(free.mul(-1).add(2))).toVar();
    // (It bursts outward as it strikes.)
    x.addAssign(normalize(x.sub(A.xyz).add(up.mul(0.6))).mul(sin(free.mul(Math.PI)).mul(h3.mul(1.4).add(0.3))));
    // At the end they tire: up in a widening coil, and out one by one.
    const e: N = clamp(B.z.mul(1.5).sub(h1.mul(0.5)), 0, 1).toVar(), ea: N = h4.mul(6.283).add(e.mul(5));
    x.addAssign(up.mul(e.mul(e).mul(h3.mul(4).add(3))).add(e1.mul(cos(ea).mul(e).mul(1.2))).add(e2.mul(sin(ea).mul(e).mul(1.2))));
    // (Only some of them are seen before the river: she must be, too.)
    const big: N = step(out, cast).mul(max(step(h5, 0.34), smoothstep(0, 0.05, u))).mul(smoothstep(0, 0.12, climb).mul(0.75).add(0.25)).mul(smoothstep(1, 0.6, e)).mul(join.mul(free.oneMinus()).mul(0.45).add(1));
    // Where its stream turns, all of them there catch the light at once.
    this.flash = pow(sin(select(free.greaterThan(0.5), tau.mul(2.3).add(ph), fold.mul(1.3))).mul(0.5).add(0.5), 7).mul(max(bow, free)).mul(join.mul(free.oneMinus()).oneMinus());
    this.steady = join.mul(free.oneMinus());
    // On the giant one each takes the colour of its place: dark bands and bright ones, a dark chest, burning eyes.
    const gz: N = pt(1).w, gb: N = smoothstep(-0.3, 0.3, sin(gz.mul(64).add(0.8))).mul(step(gz, 0.5)), gc: N = smoothstep(0.52, 0.56, gz).mul(smoothstep(0.8, 0.76, gz)), only: N = step(Q.w, 0.5);
    this.tint = mix(h2.mul(h5).mul(0.3).add(h3.mul(0.5)).add(0.04), select(Q.w.greaterThan(0.5).and(Q.w.lessThan(1.5)), 0, mix(float(0.5), mix(select(gz.greaterThan(0.8), 0.72, 1), float(0), max(gb, gc)), only)), this.steady);
    this.nose = F;
    this.glow = e.mul(1.5).add(1);
    return vec4(x, big);
  }
  /** (What flockPlace and knotPlace found out on the way.) */
  private flash: N = null; private steady: N = null; private nose: N = null; private glow: N = null; private tint: N = null;

  /** A point of the hornet with its wings at this beat. */
  private beaten(p: N, kind: N, beat: N, far: number): N {
    const wing: N = step(WING - 0.5, kind), s: N = select(kind.greaterThan(WING + 0.5), -1, 1), a: N = sin(beat).mul(far).add(0.15).mul(wing).toVar(), x: N = p.x.mul(s).sub(HINGE[0]).toVar(), y: N = p.y.sub(HINGE[1]).toVar();
    return mix(p, vec3(x.mul(cos(a)).sub(y.mul(sin(a))).add(HINGE[0]).mul(s), x.mul(sin(a)).add(y.mul(cos(a))).add(HINGE[1]), p.z), wing);
  }

  private knotPlace(later: N): N {
    const all: N = float(instanceIndex), slot: N = floor(all.div(this.knotPer)), i: N = all.toVar(), A: N = this.uKnots.element(int(slot).mul(KNOT_ROWS)).toVar(), V: N = this.uKnots.element(int(slot).mul(KNOT_ROWS).add(1)).toVar();
    const now: N = this.uT.add(later), up: N = normalize(A.xyz).toVar(), e1: N = normalize(cross(vec3(0, 1, 0), up).add(vec3(1e-4, 0, 0))).toVar(), e2: N = cross(up, e1).toVar();
    const h1: N = this.own(i, 1), h2: N = this.own(i, 2).toVar(), h3: N = this.own(i, 3).toVar(), h4: N = this.own(i, 4).toVar(), h5: N = this.own(i, 5);
    // Close round the head, darting in and out; the later ones strung out behind.
    const a: N = h4.mul(6.283).add(now.mul(h2.mul(6).add(5)).mul(select(h3.greaterThan(0.5), 1, -1))), r: N = sin(now.mul(h3.mul(5).add(4)).add(h2.mul(30))).mul(0.16).add(h2.mul(0.3)).add(0.34);
    const x: N = A.xyz.add(V.xyz.mul(later.sub(h1.mul(h1).mul(0.55)))).add(e1.mul(cos(a).mul(r))).add(e2.mul(sin(a).mul(r))).add(up.mul(sin(now.mul(h2.mul(4).add(3)).add(h5.mul(30))).mul(0.3)));
    this.flash = float(0); this.steady = float(0); this.nose = up; this.glow = float(1.2); this.tint = float(0.5);
    return vec4(x, step(h5, A.w));
  }

  private material(place: (later: N) => N, name: string): THREE.Material {
    const L = SWARM_LOOK, c = (k: string): N => { const v = lookColour(L[k]); return vec3(v.r, v.g, v.b); }, n = (k: string): number => lookNum(L, k);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide });
    const K: N = varying(attribute('kind', 'vec2')), tag = `v${name.replaceAll('-', '')}`, vN: N = varying(vec3(0, 1, 0), `${tag}N`), vF: N = varying(float(0), `${tag}F`), vG: N = varying(float(1), `${tag}G`), vX: N = varying(vec3(0, 0, 0), `${tag}X`), vD: N = varying(float(0), `${tag}D`), vC: N = varying(float(0.5), `${tag}C`);
    m.positionNode = Fn(() => {
      const next: N = place(float(0.035)).xyz.toVar(), P: N = place(float(0)).toVar(), at: N = P.xyz, up: N = normalize(at).toVar();
      // Its nose goes where it flies (on the giant one: the way that faces), its back up, leaning into the turn.
      const f: N = normalize(next.sub(at).mul(28).add(this.nose.mul(this.steady.mul(9))).add(vec3(1e-4, 2e-4, 0))).toVar(), s: N = normalize(cross(up, f).add(vec3(1e-5, 0, 0))).toVar(), b: N = cross(f, s).toVar();
      const far: N = length(at.sub(cameraPosition)).toVar(), size: N = max(float(n('size')), far.mul(n('least'))).mul(P.w).toVar();
      const kind: N = attribute('kind', 'vec2'), q: N = this.beaten(attribute('position', 'vec3'), kind.x, this.uT.mul(95).add(float(instanceIndex).mul(2.4)), 0.7).mul(size).toVar(), o: N = attribute('normal', 'vec3');
      vN.assign(s.mul(o.x).add(b.mul(o.y)).add(f.mul(o.z)));
      vF.assign(this.flash); vG.assign(this.glow); vX.assign(at); vC.assign(this.tint); vD.assign(smoothstep(25, 90, far));
      return at.add(s.mul(q.x)).add(b.mul(q.y)).add(f.mul(q.z));
    })();
    const isWing: N = step(2.5, K.x), isEye: N = step(0.5, K.x).mul(step(K.x, 1.5)), isLeg: N = step(1.5, K.x).mul(step(K.x, 2.5)), z: N = K.y;
    // Dark bands over amber, a dark furred chest with an amber collar, an amber face.
    const band: N = smoothstep(-0.25, 0.25, sin(z.mul(64).add(0.8))).mul(step(z, 0.5)), chest: N = smoothstep(0.52, 0.56, z).mul(smoothstep(0.8, 0.76, z)), face: N = smoothstep(0.82, 0.86, z);
    const body: N = mix(mix(c('amberColour'), c('darkColour'), max(band, chest.mul(0.9))), c('faceColour'), face.mul(0.8)), solid: N = mix(mix(body, c('eyeColour'), isEye), c('darkColour'), isLeg);
    const nn: N = normalize(vN), look: N = normalize(cameraPosition.sub(vX)), sun: N = dot(nn, gradeSun).mul(0.5).add(0.5), shine: N = pow(max(dot(nn, normalize(gradeSun.add(look))), 0), 24);
    // (tint: 0 a dark one, half as it is, 1 a bright one, more: burning)
    const light: N = this.uLight, coat: N = mix(mix(c('darkColour').mul(0.7), solid, smoothstep(0, 0.5, vC)), c('amberColour'), smoothstep(0.55, 1, vC).mul(isWing.oneMinus()));
    const lit: N = coat.mul(sun.mul(sun).mul(1.5).add(0.25)).add(vec3(1, 0.9, 0.7).mul(shine).mul(0.45)).mul(light.mul(0.95).add(0.05));
    // The sting and the last bands burn from within; turning together they flash gold; by night they are embers.
    const sting: N = smoothstep(0.3, 0.02, z).mul(isWing.oneMinus()).mul(isLeg.oneMinus()), night: N = light.oneMinus();
    const ember: N = c('glowColour').mul(sting.mul(n('sting')).add(band.oneMinus().mul(step(z, 0.5)).mul(0.25)).add(vF.mul(n('flash'))).add(vD.mul(0.1)).mul(smoothstep(0, 0.5, vC)).add(smoothstep(0.55, 1, vC).mul(0.08)).add(smoothstep(1.1, 1.5, vC).mul(1.6))).mul(night.mul(n('night')).add(light.mul(n('day')))).mul(vG).mul(isWing.oneMinus());
    const membrane: N = mix(c('wingColour').mul(light.mul(0.9).add(0.06)), c('glowColour').mul(0.4), night.mul(0.4)).add(c('glowColour').mul(vF).mul(light.mul(0.8).add(0.1)));
    m.colorNode = mix(lit.add(ember), membrane, isWing);
    m.opacityNode = mix(float(1), abs(dot(nn, look)).oneMinus().mul(0.35).add(0.22).add(vF.mul(0.25)), isWing);
    m.fog = true;
    m.name = name;
    return m;
  }

  update(now: number, light: number, camera: THREE.Vector3, flocks: readonly Flock[], knots: readonly Knot[]): number {
    this.uT.value = now % 1000;
    this.uLight.value = light;
    // (Those near the camera first, in full; the rest as spindles.)
    const list = flocks.slice(0, FLOCKS), close = lookNum(SWARM_LOOK, 'closeM'), n = list.length;
    const isNear = list.some((f) => Math.min(camera.distanceTo(f.at), f.t < 0 ? camera.distanceTo(f.feet) : 1e9) < close);
    list.forEach((f, s) => {
      const R = this.rows, b = s * ROWS;
      R[b].set(f.at.x, f.at.y, f.at.z, f.r);
      R[b + 1].set(f.t, f.cast, f.end, 0);
      R[b + 2].set(f.bead.x, f.bead.y, f.bead.z, f.seed);
      R[b + 3].set(f.feet.x, f.feet.y, f.feet.z, f.light);
      R[b + 4].set(f.giant.x, f.giant.y, f.giant.z, f.beat);
      R[b + 5].set(f.fwd.x, f.fwd.y, f.fwd.z, 0);
      R[b + 6].set(f.up.x, f.up.y, f.up.z, 0);
      for (let k = 0; k < PAST; k++) { const p = f.past[Math.min(k, f.past.length - 1)]; R[b + 8 + k].set(p.x, p.y, p.z, 0); }
    });
    const show = (m: THREE.Mesh, count: number): void => { (m.geometry as THREE.InstancedBufferGeometry).instanceCount = count; m.visible = count > 0; };
    show(this.near, isNear ? n * this.per : 0);
    show(this.far, isNear ? 0 : n * this.per);
    const K = Math.min(KNOTS, knots.length);
    for (let i = 0; i < K; i++) { const k = knots[i]; this.knotRows[i * 2].set(k.at.x, k.at.y, k.at.z, k.k); this.knotRows[i * 2 + 1].set(k.v.x, k.v.y, k.v.z, k.seed); }
    show(this.knots, K * this.knotPer);
    return n * this.per + K * this.knotPer;
  }
}
