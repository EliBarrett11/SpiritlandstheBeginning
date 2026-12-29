/**
 * Trance Song's moths: velvet wings in violet dusk and moonlight, silver at the edges, with eyes on them whose rings turn
 * inward. The small ones and the great one are the same moth, drawn by one paint. Where each is comes from tranceFx.ts.
 * Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { uniform } from './sharedUniforms';
import { BODY, EYES, FEELER, FORE, HIND, mothGeometry } from './mothShape';
import { TRANCE_LOOK, lookColour, lookNum } from './spellLooks';
import { gradeSun } from './mistLight';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cameraPosition, cos, cross, dot, float, fract, length, max, min, mix, mx_noise_float, normalize, pow, select, sin, smoothstep, step, varying, vec2, vec3, vec4 } = tsl as any;

/** One moth now: where, half its span (m), its nose and its back, its wings (rad, up is more), how far crumbled 0..1, how bright, own number, how solid. */
export interface Moth { at: THREE.Vector3; size: number; fwd: THREE.Vector3; up: THREE.Vector3; flap: number; crumble: number; glow: number; own: number; solid: number }

const col = (k: string): N => { const v = lookColour(TRANCE_LOOK[k]); return vec3(v.r, v.g, v.b); };
const num = (k: string): number => lookNum(TRANCE_LOOK, k);

/**
 * One eye: p from its middle in its own size; turn: rad. x: how far the light in it burns, y: 0 rose .. 1 pale, z: dark
 * (its pupil and the ring round it), w: how far anything of it is there.
 */
export function eyePaint(p: N, turn: N): N {
  const d: N = length(p).toVar(), a: N = atan(p.y, p.x).toVar();
  const arms: N = sin(a.mul(5).add(d.mul(13)).add(turn.mul(5))).mul(0.5).add(0.5), rays: N = sin(a.mul(34).sub(turn.mul(9))).mul(0.12).add(0.88);
  const iris: N = smoothstep(0.24, 0.3, d).mul(smoothstep(0.62, 0.56, d)), rim: N = smoothstep(0.6, 0.64, d).mul(smoothstep(0.75, 0.71, d)), last: N = smoothstep(0.9, 0.94, d).mul(smoothstep(1.02, 0.98, d));
  const glint: N = smoothstep(0.12, 0.05, length(p.sub(vec2(-0.09, 0.1))));
  const there: N = smoothstep(1.02, 0.98, d);
  return vec4(iris.mul(arms.mul(0.75).add(0.35)).mul(rays).add(rim.mul(1.25)).add(last.mul(0.7)).add(glint), max(max(rim, last), max(glint, arms.oneMinus().mul(iris).mul(0.45))), max(smoothstep(0.3, 0.24, d), smoothstep(0.72, 0.76, d).mul(smoothstep(0.94, 0.9, d))), there);
}
/** The eye on a wing of this kind at q (x to its own side, z). */
export const wingEye = (kind: N, q: N, turn: N): N => {
  const E: N = select(kind.lessThan(1.5), vec3(...EYES[FORE]), vec3(...EYES[HIND]));
  return eyePaint(q.sub(E.xy).div(E.z), turn.mul(select(kind.lessThan(1.5), 1, -1.3)));
};

/** What light an eye gives: rose fire with gold arms turning in it, moonlight round it. */
export const eyeLight = (E: N): N => mix(col('roseColour'), mix(col('goldColour'), col('silverColour'), smoothstep(0.5, 0.9, E.y)), smoothstep(0, 0.45, E.y)).mul(E.x).mul(E.w);

export class Moths {
  readonly mesh: THREE.Mesh;
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly uT: N = uniform(0);
  private readonly uDay: N = uniform(1);
  private n = 0;

  /** great: the one drawn large, with fine work on its wings, seen through a little. */
  constructor(name: string, private readonly cap: number, great: boolean) {
    const shape = great ? mothGeometry(18, 40, 14) : mothGeometry(3, 11, 5), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', shape.attributes.position);
    g.setAttribute('kind', shape.attributes.kind);
    g.setIndex(shape.index);
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 16), 16, 1);
    this.all.setUsage(THREE.DynamicDrawUsage);
    ['mA', 'mB', 'mC', 'mD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, i * 4)));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, this.material(name, great));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = great ? 9 : 10; // (after the outlines of people behind cover)
    this.mesh.name = name;
  }

  private material(name: string, great: boolean): THREE.Material {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: !great });
    const A: N = attribute('mA', 'vec4'), B: N = attribute('mB', 'vec4'), C: N = attribute('mC', 'vec4'), P: N = attribute('position', 'vec3'), K0: N = attribute('kind', 'vec4');
    const K: N = varying(K0), Q: N = varying(P), D: N = varying(attribute('mD', 'vec4')), crumble: N = varying(C.w), tag = name.replaceAll('-', ''), vN: N = varying(vec3(0, 1, 0), `${tag}N`), vX: N = varying(vec3(0, 0, 0), `${tag}X`);
    m.positionNode = Fn(() => {
      const wing: N = step(0.5, K0.x).mul(step(K0.x, 2.5)), side: N = K0.w, x: N = abs(P.x);
      // The wing bends as it beats: its tip goes further than its root, and it ripples.
      const a: N = B.w.mul(x.mul(0.75).add(0.6)).add(sin(x.mul(5).add(P.z.mul(3)).sub(this.uT.mul(5))).mul(great ? 0.035 : 0)).mul(wing).toVar();
      const q: N = mix(P, vec3(x.mul(cos(a)).mul(side), x.mul(sin(a)).add(P.y), P.z), wing).toVar();
      const f: N = B.xyz, u: N = C.xyz, s: N = cross(u, f).toVar();
      const nn: N = mix(normalize(vec3(P.x, P.y.sub(0.01), P.z.mul(0.15)).add(vec3(0, 1e-4, 0))), vec3(sin(a).mul(side).negate(), cos(a), 0), wing);
      vN.assign(s.mul(nn.x).add(u.mul(nn.y)).add(f.mul(nn.z)));
      const at: N = A.xyz.add(s.mul(q.x).add(u.mul(q.y)).add(f.mul(q.z)).mul(A.w)).toVar();
      vX.assign(at);
      return at;
    })();
    const all: N = Fn(() => {
      const kind: N = K.x, r: N = K.y, q: N = vec2(abs(Q.x), Q.z).toVar(), own: N = D.y;
      const wing: N = step(0.5, kind).mul(step(kind, 2.5)), feeler: N = step(2.5, kind), body: N = step(kind, 0.5);
      const look: N = normalize(cameraPosition.sub(vX)), n0: N = normalize(vN), n1: N = n0.mul(select(dot(n0, look).lessThan(0), -1, 1)).toVar();
      // (Nothing on a wing is drawn with a ruler: its lines wander, and every scale of it catches the light its own way.)
      const wob: N = great ? mx_noise_float(vec3(q.mul(13), 2)).toVar() : float(0), fine: N = great ? mx_noise_float(vec3(q.mul(46), 4)).toVar() : float(0);
      const scale: N = great ? mx_noise_float(vec3(K.z.mul(260), r.mul(70), kind)).mul(0.6).add(mx_noise_float(vec3(K.z.mul(110), r.mul(24), kind.add(5))).mul(0.5)).toVar() : float(0);
      if (great) {
        // Between the veins the wing is drawn like cloth between ribs.
        const rib: N = sin(K.z.mul(11 * 6.2832)).mul(smoothstep(0.1, 0.4, r)).mul(0.4).add(wob.mul(0.25)), s1: N = normalize(cross(n1, vec3(0.3, 0.9, 0.2)));
        n1.assign(normalize(n1.add(s1.mul(rib)).add(cross(n1, s1).mul(fine.mul(0.25)))));
      }
      const E: N = wingEye(kind, q.add(vec2(fine, wob).mul(great ? 0.006 : 0)), this.uT.mul(great ? 0.9 : 0.6).add(own.mul(6))).mul(wing).toVar();
      // Velvet: dark at the root, dusk violet outward; scales; two waving bands and a silver edge.
      const wave: N = r.add(sin(K.z.mul(great ? 38 : 20).add(kind.mul(2))).mul(0.018)).add(wob.mul(0.022)).add(fine.mul(0.008)).toVar(), grain: N = scale;
      const cloud: N = great ? mx_noise_float(vec3(q.mul(5), 7)).mul(0.5).add(0.5) : float(0.5);
      const base: N = mix(mix(mix(col('rootColour'), col('velvetColour'), smoothstep(0.04, 0.3, r)), col('duskColour'), smoothstep(0.42, 0.78, r.add(cloud.sub(0.5).mul(0.3)))), col('velvetColour'), smoothstep(0.84, 0.92, wave)).add(col('wineColour').mul(smoothstep(0.1, 0.02, abs(wave.sub(0.7))).add(smoothstep(0.12, 0.02, abs(wave.sub(0.36))).mul(0.6)))).mul(grain.mul(1.5).add(cloud.mul(0.7)).add(0.65).max(0.12)).toVar();
      const line = (at: number, wide: number): N => smoothstep(wide, wide * 0.35, abs(wave.sub(at)));
      const bands: N = line(0.8, great ? 0.02 : 0.045).add(line(0.42, great ? 0.012 : 0.03).mul(0.7)).add(great ? line(0.845, 0.008).mul(0.6) : 0), edge: N = smoothstep(0.945, 0.985, wave).mul(great ? 0.7 : 1);
      const vein: N = great ? smoothstep(0.09, 0.02, abs(fract(K.z.mul(11)).sub(0.5)).mul(r)).mul(smoothstep(0.1, 0.3, r)).mul(smoothstep(1, 0.8, r)) : float(0);
      const silver: N = max(max(bands, edge), vein.mul(0.22)).mul(E.w.oneMinus()).mul(great ? scale.mul(1.3).add(0.75).clamp(0.1, 1) : 1);
      // The body: pale fur with dark belts; the feelers combed like feathers.
      const fur: N = mix(col('furColour'), col('velvetColour'), smoothstep(0.3, 0.7, sin(r.mul(44).add(great ? mx_noise_float(vec3(K.z.mul(40), r.mul(8), 1)).mul(1.6) : 0)).mul(0.5).add(0.5)).mul(step(r, 0.46)).mul(0.8)).mul(great ? mx_noise_float(vec3(K.z.mul(70), r.mul(16), 3)).mul(1.1).add(0.85) : 1);
      const flat: N = mix(mix(mix(base, col('silverColour'), silver.mul(0.85)), col('darkColour'), max(E.z, 0.85).mul(E.w)), mix(fur, col('furColour'), feeler), max(body, feeler));
      const sun: N = max(dot(n1, gradeSun), 0), through: N = max(dot(n1.negate(), gradeSun), 0).mul(wing), rim: N = pow(abs(dot(n1, look)).oneMinus(), 3);
      const lit: N = flat.mul(sun.mul(0.6).add(through.mul(0.45)).add(0.24)).mul(this.uDay.mul(0.92).add(0.08)).add(col('silverColour').mul(rim.mul(0.1)).mul(this.uDay.mul(0.7).add(0.3)));
      // Its own light: the eyes, the edges, the fur; by night the whole wing breathes with it.
      const night: N = this.uDay.oneMinus(), eye: N = eyeLight(E);
      const shine: N = eye.mul(mix(float(num('eyeGlow')), float(num('eyeDay')), this.uDay)).add(col('silverColour').mul(silver.mul(night.mul(great ? 0.3 : 0.06).add(0.06)))).add(col('glowColour').mul(night.mul(great ? 0.075 : 0.16).add(0.02)).mul(max(wing.mul(r).mul(base.z.mul(5).min(1.6)), max(body, feeler)))).mul(D.x);
      // Crumbling: eaten from the edges in, burning silver where it goes.
      const dust: N = mx_noise_float(vec3(q.mul(great ? 10 : 6), own.mul(50))).mul(0.3).add(great ? mx_noise_float(vec3(q.mul(34), own)).mul(0.24) : 0).add(0.5).add(r.oneMinus().mul(0.35)).sub(crumble.mul(1.45)).toVar(), burn: N = smoothstep(0.07, 0.01, dust).mul(smoothstep(0, 0.05, crumble));
      const comb: N = mix(float(1), max(smoothstep(0.18, 0.06, abs(r.sub(0.5))), step(0.45, fract(K.z.mul(great ? 30 : 9).add(abs(r.sub(0.5)).mul(1.4))))), feeler);
      // (The great one's hem is a fringe of scales.)
      const cover: N = great ? mix(mix(float(num('sheer')), float(0.97), max(max(silver, E.w), smoothstep(0.35, 0.1, r))).mul(smoothstep(1.0, 0.955, r.add(mx_noise_float(vec3(K.z.mul(190), kind, 2)).mul(0.035)))), float(1), max(body, feeler)) : float(1);
      return vec4(lit.add(shine).add(col('silverColour').mul(burn.mul(0.9))), cover.mul(D.w).mul(comb).mul(smoothstep(0, 0.02, dust.add(step(crumble, 0.001)))));
    })();
    m.colorNode = all.xyz;
    m.opacityNode = all.w;
    if (!great) m.alphaTest = 0.04;
    m.fog = true;
    m.name = name;
    return m;
  }

  begin(t: number, day: number): void { this.uT.value = t % 1000; this.uDay.value = day; this.n = 0; }
  put(o: Moth): void {
    if (this.n >= this.cap || o.solid < 0.01 || o.crumble >= 1) return;
    this.all.array.set([o.at.x, o.at.y, o.at.z, o.size, o.fwd.x, o.fwd.y, o.fwd.z, o.flap, o.up.x, o.up.y, o.up.z, o.crumble, o.glow, o.own, 0, o.solid], this.n++ * 16);
  }
  /** warm: drawn once though there is none, while the game loads. */
  end(warm = false): number {
    if (warm && !this.n) this.put({ at: new THREE.Vector3(), size: 0.001, fwd: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), flap: 0, crumble: 0, glow: 0, own: 0, solid: 1 });
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) { this.all.clearUpdateRanges(); this.all.addUpdateRange(0, this.n * 16); this.all.needsUpdate = true; }
    return this.n;
  }
}
void BODY; void FEELER; void min;
