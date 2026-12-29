/**
 * Spirit Step's water: the ground turns to a still, dark pool in which the spirit world's sky can be seen: stars at
 * different depths, slow clouds of light, small lights adrift, and far down the light of the other pool. The eye looks
 * through the surface along its real line of sight, so the depths move against each other as the camera does. Rings
 * spread from each foot that touches it. Between the pools the same water runs just under the ground as a river.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { across } from './callGround';
import { STEP_LOOK, lookColour, lookNum } from './spellLooks';
import { SWAY, swayAt } from './stepRun';
import { gradeSun } from './mistLight';
import { Sheet, type Ground } from './swarmGround';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, Loop, abs, atan, attribute, cameraPosition, dot, exp, float, floor, fract, length, max, mix, mx_noise_float, normalize, positionWorld, sin, smoothstep, uniform, uniformArray, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(STEP_LOOK[k]); return vec3(c.r, c.g, c.b); };
const num = (k: string): number => lookNum(STEP_LOOK, k);
const hash = (p: N): N => fract(sin(vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)))).mul(43758.5));

/** Stars `per` metre in a plane: each in its own square, its own size, colour and twinkle. */
const stars = (p: N, per: number, size: number, t: N): N => {
  const q: N = p.mul(per), id: N = floor(q), h: N = hash(id).toVar(), d: N = length(fract(q).sub(h.xy.mul(0.6).add(0.2))).toVar();
  const big: N = h.z.mul(h.z).mul(h.z).mul(0.9).add(0.12), tw: N = sin(t.mul(h.x.mul(2.2).add(0.7)).add(h.y.mul(40))).mul(0.3).add(0.7);
  const rim: N = fract(q).sub(0.5).abs(), clear: N = smoothstep(0.5, 0.34, max(rim.x, rim.y));
  const spot: N = exp(d.mul(d).div(big.mul(size * size)).negate()).mul(big.add(0.25)).mul(tw).add(exp(d.div(big.mul(size * 2.2)).negate()).mul(big).mul(0.12));
  return mix(c3('starColour'), mix(c3('coldColour'), c3('warmColour'), h.x), h.y.mul(0.75)).mul(spot).mul(clear).mul(smoothstep(0.25, 0.5, fract(h.x.mul(17.3).add(h.y.mul(9.1)))));
};

/** What is seen in the depths at p (m in the surface), looking along `slant` (metres sideways for each metre down). */
const depths = (p: N, slant: N, t: N, seed: N): N => {
  const at = (d: number): N => p.add(slant.mul(d)).add(seed.mul(23.7));
  const a: N = at(3.2), n1: N = mx_noise_float(vec3(a.mul(0.23), t.mul(0.05))).toVar(), n2: N = mx_noise_float(vec3(a.mul(0.62).add(n1.mul(1.3)), t.mul(0.07).add(5))).toVar(), n3: N = mx_noise_float(vec3(at(1.6).mul(1.7).add(n2), t.mul(0.1).add(9)));
  // Clouds of light: a lit side, thin bright folds, and dark lanes through them.
  const cloud: N = smoothstep(-0.3, 0.75, n1.add(n2.mul(0.7))).toVar(), fold: N = smoothstep(0.34, 0, abs(n2.add(n3.mul(0.35)))).pow(2).mul(cloud).mul(n3.mul(0.6).add(0.5).clamp(0, 1));
  let c: N = mix(c3('deepColour2'), c3('cloudColour'), cloud.mul(cloud).mul(0.8)).add(c3('foldColour').mul(fold.mul(num('fold')))).add(c3('violetColour').mul(smoothstep(0.1, 0.8, n1.negate().add(n3.mul(0.4))).mul(0.5)));
  c = c.add(stars(at(7), 3.4, 0.09, t).mul(0.8)).add(stars(at(3.4), 1.9, 0.06, t).mul(1.3)).add(stars(at(1.3), 0.75, 0.034, t).mul(2.4));
  return c;
};
/** Small lights adrift at a depth, like far lanterns. */
const adrift = (p: N, slant: N, t: N, seed: N): N => {
  const q: N = p.add(slant.mul(1.9)).add(seed.mul(11)).mul(0.42).toVar(), id: N = floor(q), h: N = hash(id.add(3)), w: N = vec2(sin(t.mul(0.5).add(h.x.mul(30))), sin(t.mul(0.37).add(h.y.mul(30)))).mul(0.16);
  const d: N = length(fract(q).sub(h.xy.mul(0.3).add(0.35)).sub(w));
  return c3('lanternColour').mul(exp(d.mul(d).mul(-420)).mul(1.6).add(exp(d.mul(-15)).mul(0.22))).mul(smoothstep(0.62, 0.75, h.z).mul(smoothstep(0.5, 0.36, max(fract(q).sub(0.5).abs().x, fract(q).sub(0.5).abs().y))));
};

const RINGS = 24;
/** One pool. k: how far open (m), how much of it is there, how far the other is open (0..1), how bright the light in it. */
export class StepPool {
  readonly sheet: Sheet;
  private readonly e1: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly e2: N = uniform(new THREE.Vector3(0, 0, 1));
  private readonly up: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly m: N = uniform(new THREE.Vector4());
  private readonly list = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0));
  private readonly rings: N = uniformArray(this.list, 'vec4');
  private readonly at = new THREE.Vector3();
  private next = 0;

  constructor(readonly radius: number, ground: Ground) {
    this.sheet = new Sheet('step-pool', radius + 1.1, 0.045, (P, k, t) => this.paint(P, k, t), ground, 30);
    this.sheet.mesh.renderOrder = 4;
  }

  private paint(P: N, k: N, t: N): N {
    return Fn(() => {
      const r: N = length(P).toVar(), dir: N = P.div(r.max(0.001)), m = this.m;
      // Its edge laps a little; the line of it is drawn round by her staff first.
      const lap: N = mx_noise_float(vec3(dir.mul(2.4), t.mul(0.55).add(m.y.mul(9)))).mul(0.13).add(mx_noise_float(vec3(P.mul(2.6), t.mul(0.4))).mul(0.05)), in0: N = k.x.sub(r).add(lap.mul(smoothstep(0, 2, k.x))).toVar();
      const water: N = smoothstep(0, 0.09, in0).mul(k.y).toVar();
      // Rings from the feet: how the surface leans.
      const lean: N = vec2(mx_noise_float(vec3(P.mul(0.9), t.mul(0.35))), mx_noise_float(vec3(P.mul(0.9).add(31), t.mul(0.35)))).mul(0.035).toVar(), crest: N = float(0).toVar();
      Loop(RINGS, ({ i }: { i: N }) => {
        const g: N = this.rings.element(i), d: N = P.sub(g.xy), l: N = length(d).max(0.02), age: N = t.sub(g.z), f: N = l.sub(age.mul(1.55));
        const env: N = exp(f.mul(f).mul(-6)).mul(exp(age.mul(-1.15))).mul(g.w).mul(smoothstep(0, 0.12, age)).mul(age.lessThan(4).select(1, 0)), w: N = sin(f.mul(12));
        lean.addAssign(d.div(l).mul(w.mul(env)));
        crest.addAssign(w.max(0).mul(env));
      });
      const look: N = cameraPosition.sub(positionWorld).normalize(), lx: N = dot(look, this.e1), ly: N = dot(look, this.e2), lz: N = dot(look, this.up).max(0.16).toVar();
      const slant: N = vec2(lx, ly).negate().div(lz).add(lean.mul(1.4)).toVar();
      let c: N = depths(P, slant, t, m.y).mul(m.x);
      c = c.add(adrift(P, slant, t, m.y).mul(m.x));
      // Far down, the light of the other place: a round mouth that opens as the other pool does, with rays coming up from it.
      const q: N = P.add(slant.mul(5.5)).toVar(), l: N = length(q), a: N = atan(q.y, q.x), o: N = k.z, wob: N = mx_noise_float(vec3(q.mul(1.3), t.mul(0.8))).mul(0.25);
      const mouth: N = smoothstep(o.mul(1.9), o.mul(1.1), l.add(wob)), ray: N = mx_noise_float(vec3(sin(a.mul(3)).mul(2.4), sin(a.mul(2).add(1)).mul(2.4), t.mul(0.5))).mul(0.5).add(0.5);
      c = c.add(c3('mouthColour').mul(mouth.mul(0.75).add(exp(l.mul(-0.55)).mul(ray).mul(o).mul(0.6))).mul(num('mouth')).mul(m.x));
      // The surface: the sky's pale light where one looks along it, the sun on the rings.
      const nn: N = normalize(this.up.sub(this.e1.mul(lean.x.mul(0.9))).sub(this.e2.mul(lean.y.mul(0.9)))), fres: N = dot(nn, look).clamp(0, 1).oneMinus().pow(4).toVar(), spec: N = dot(normalize(look.add(gradeSun)), nn).max(0.001).pow(180);
      c = c.add(c3('skyColour').mul(fres.mul(0.5).add(crest.mul(crest).mul(0.09))).mul(m.z)).add(c3('starColour').mul(spec.mul(0.8).add(crest.pow(3).mul(0.1))).mul(m.z.mul(0.8).add(0.2)));
      // Its edge: a dark, wet lip and a fine bright line just inside.
      const lip: N = smoothstep(0.42, 0.02, abs(in0.add(0.16))).mul(k.y).mul(0.55), line: N = exp(in0.sub(0.05).mul(in0.sub(0.05)).mul(-900)).mul(mx_noise_float(vec3(dir.mul(3), t.mul(0.7))).mul(0.6).add(0.6)).add(exp(abs(in0.sub(0.05)).mul(-6)).mul(0.13));
      const turn: N = fract(atan(P.y, P.x).div(6.2832).add(m.w)), drawn: N = smoothstep(m.y.mul(0).add(k.w), k.w.sub(0.03), turn);
      const ring0: N = this.radius, first: N = abs(r.sub(ring0).add(lap.mul(0.4))), before: N = drawn.mul(smoothstep(1.5, 5, k.x).oneMinus()).mul(smoothstep(0.02, 0.06, k.w)), head: N = exp(fract(turn.sub(k.w).add(0.5)).sub(0.5).abs().mul(-26));
      const edge: N = line.mul(k.y).mul(smoothstep(0.05, 0.6, k.x)).add(exp(first.mul(first).mul(-700)).add(exp(first.mul(-7)).mul(0.12)).mul(before).mul(head.mul(1.6).add(0.5)));
      const body: N = max(water, lip.mul(water.oneMinus()));
      return vec4(c.mul(water).add(c3('edgeColour').mul(edge).mul(num('edge')).mul(m.z.mul(0.55).add(0.45)).mul(m.x)), body.max(edge.mul(0.35)).min(1));
    })();
  }

  /** A ring from a foot at x (world), `strong` 0..1. */
  ring(x: THREE.Vector3, strong: number, time: number): void {
    const d = x.clone().sub(this.at);
    this.list[this.next].set(d.dot(this.e1.value), d.dot(this.e2.value), time, strong);
    this.next = (this.next + 1) % RINGS;
  }
  forget(): void { for (const r of this.list) r.z = -99; }

  /** drawn: how far its first line is drawn; open 0..1; other: how far the other is open; bright: the light in it; day 0..1; from: where the line begins (turns). */
  put(at: THREE.Vector3, drawn: number, open: number, there: number, other: number, bright: number, day: number, seed: number, from: number, time: number): void {
    this.at.copy(at);
    const up = at.clone().normalize(), [e1, e2] = across(up);
    this.e1.value.copy(e1); this.e2.value.copy(e2); this.up.value.copy(up);
    this.m.value.set(bright, seed, day, from);
    this.sheet.k.value.set(open * this.radius, there, other, drawn);
    this.sheet.t.value = time;
    this.sheet.lay(at);
  }
}

/** (swayAt of stepRun.ts.) */
export const swayNode = (s: N, L: N): N => sin(s.mul(SWAY.a).add(1)).mul(SWAY.ka).add(sin(s.mul(SWAY.b).add(4)).mul(SWAY.kb)).mul(smoothstep(1, SWAY.in, s)).mul(smoothstep(L.sub(1), L.sub(SWAY.in), s));

const ALONG = 170, OVER = 12, HALF = 3.6, WIDE = 1.5;
/** The river of stars: a strip laid over the land (and the sea) from one pool to the other. */
export class StepRiver {
  readonly mesh: THREE.Mesh;
  private readonly pos = new THREE.BufferAttribute(new Float32Array((ALONG + 1) * (OVER + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
  private readonly sw = new THREE.BufferAttribute(new Float32Array((ALONG + 1) * (OVER + 1) * 2), 2).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
  /** The side of the way (it is the same all along). */
  readonly side: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly k: N = uniform(new THREE.Vector4());
  private readonly m: N = uniform(new THREE.Vector4());
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private angle = 0;

  constructor(private readonly ground: Ground) {
    const g = new THREE.BufferGeometry(), index: number[] = [], w = OVER + 1;
    for (let i = 1; i <= ALONG; i++) for (let j = 1; j <= OVER; j++) { const a = i * w + j; index.push(a - w - 1, a - w, a, a - w - 1, a, a - 1); }
    g.setAttribute('position', this.pos);
    g.setAttribute('aS', this.sw);
    g.setIndex(index);
    // k: from and to along it (m), half its width (m), how much of it is there. m: light, time, day, its length (m).
    const S: N = varying(attribute('aS', 'vec2')), k = this.k, t: N = this.m.y;
    const paint = Fn(() => {
      const s: N = S.x, up: N = normalize(positionWorld), along: N = this.side.cross(up), look: N = cameraPosition.sub(positionWorld).normalize(), lz: N = dot(look, up).max(0.16);
      const slant: N = vec2(dot(look, along), dot(look, this.side)).negate().div(lz);
      const n: N = mx_noise_float(vec3(s.mul(0.45).sub(t.mul(5)), S.y.mul(0.8), t.mul(0.6))).toVar(), wave: N = swayNode(s, this.m.w);
      // It thins to a point at both ends.
      const ends: N = smoothstep(k.x.sub(0.5), k.x.add(9), s).mul(smoothstep(k.y.add(0.5), k.y.sub(8), s)).pow(0.6), half: N = k.z.mul(ends).mul(n.mul(0.22).add(1)), w: N = abs(S.y.sub(wave)).toVar(), in0: N = half.sub(w).toVar();
      const water: N = smoothstep(0, 0.12, in0).mul(k.w).mul(smoothstep(0.02, 0.12, half)).toVar();
      // The sky in it streams past: the same depths, drawn out along the way.
      const run: N = t.mul(16), q: N = vec2(s.mul(0.3).sub(run.mul(0.3)), S.y.add(n.mul(0.25)));
      let c: N = depths(q, slant.mul(vec2(0.3, 1)), t, float(0.37));
      const long: N = mx_noise_float(vec3(s.mul(0.22).sub(run.mul(0.3)), S.y.mul(6.5), 1)), fine: N = mx_noise_float(vec3(s.mul(0.35).sub(run.mul(0.55)), S.y.mul(17), 4));
      c = c.add(c3('foldColour').mul(smoothstep(0.25, 0.75, long).mul(0.7))).add(c3('starColour').mul(smoothstep(0.42, 0.8, fine).mul(0.9)));
      const edge: N = exp(in0.sub(0.05).mul(in0.sub(0.05)).mul(-700)).mul(0.8).add(exp(abs(in0.sub(0.05)).mul(-6)).mul(0.13)).mul(k.w).mul(smoothstep(0, 0.08, half));
      return vec4(c.mul(water).add(c3('edgeColour').mul(edge.mul(num('edge')).mul(this.m.z.mul(0.55).add(0.45)))).mul(this.m.x), water.mul(0.96).max(edge.mul(0.3)));
    })();
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.colorNode = paint.xyz;
    m.opacityNode = paint.w;
    m.fog = false;
    m.name = 'step-river';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'step-river';
  }

  /** A point of the way (f 0..1), on the ground or the sea; and which way it runs there. */
  point(f: number, out: THREE.Vector3, aside = 0): THREE.Vector3 {
    out.copy(this.from).applyAxisAngle(this.side.value, this.angle * f).addScaledVector(this.side.value, (swayAt(f * this.length, this.length) + aside) / R).normalize();
    return out.setLength(R + Math.max(0, this.ground(out.x, out.y, out.z)));
  }
  way(at: THREE.Vector3): THREE.Vector3 { return new THREE.Vector3().crossVectors(this.side.value, at).normalize(); }
  get length(): number { return this.angle * R; }

  lay(from: THREE.Vector3, to: THREE.Vector3): void {
    const a = from.clone().normalize(), b = to.clone().normalize();
    if (a.distanceToSquared(this.from) < 1e-10 && b.distanceToSquared(this.to) < 1e-10) return;
    this.from.copy(a); this.to.copy(b);
    this.angle = a.angleTo(b);
    const n = this.side.value as THREE.Vector3;
    n.crossVectors(a, b);
    if (n.lengthSq() < 1e-12) n.copy(across(a)[0]); else n.normalize();
    const p = new THREE.Vector3();
    for (let i = 0, v = 0; i <= ALONG; i++) for (let j = 0; j <= OVER; j++, v++) {
      const w = (j / OVER) * 2 * HALF - HALF;
      p.copy(a).applyAxisAngle(n, (this.angle * i) / ALONG).addScaledVector(n, w / R).normalize();
      const h = this.ground(p.x, p.y, p.z);
      p.setLength(R + (h > 0 ? h + 0.07 : 0.3));
      this.pos.setXYZ(v, p.x, p.y, p.z);
      this.sw.setXY(v, (this.angle * R * i) / ALONG, w);
    }
    this.pos.needsUpdate = this.sw.needsUpdate = true;
  }

  put(from: number, to: number, wide: number, there: number, bright: number, day: number, time: number): void {
    const L = this.length;
    this.k.value.set(from * L, to * L, wide * WIDE, there);
    this.m.value.set(bright, time, day, L);
    this.mesh.visible = there > 0.01;
  }
}
