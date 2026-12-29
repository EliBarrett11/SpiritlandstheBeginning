/**
 * What Stinging Swarm does to the ground: a honeycomb of amber light that opens cell by cell round her feet, and under
 * each swarm its flickering shadow by day and the glow of its embers by night. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { across } from './callGround';
import { R } from './terrainMath';
import { SWARM_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, dot, float, floor, fract, length, max, mix, mx_noise_float, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;
export type Ground = (x: number, y: number, z: number) => number;

/** A square net laid over the ground (it can move: `lay` each frame), whose light covers what is under it by its alpha. */
export class Sheet {
  readonly mesh: THREE.Mesh;
  readonly k: N = uniform(new THREE.Vector4());
  readonly t: N = uniform(0);
  private readonly pos: THREE.BufferAttribute;
  private readonly q = new THREE.Vector3();
  private last = new THREE.Vector3(1e9, 0, 0);

  constructor(name: string, private readonly half: number, private readonly lift: number, paint: (P: N, k: N, t: N) => N, private readonly ground: Ground, CELLS = 20) {
    const g = new THREE.BufferGeometry(), w = CELLS + 1, flat = new Float32Array(w * w * 2), index: number[] = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(w * w * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    for (let y = 0, i = 0; y < w; y++) for (let x = 0; x < w; x++, i++) {
      flat[i * 2] = (x / CELLS) * 2 - 1; flat[i * 2 + 1] = (y / CELLS) * 2 - 1;
      if (x && y) index.push(i - w - 1, i - w, i, i - w - 1, i, i - 1);
    }
    g.setAttribute('position', this.pos);
    g.setAttribute('aP', new THREE.BufferAttribute(flat, 2));
    g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const all: N = paint(varying(attribute('aP', 'vec2')).mul(half), this.k, this.t);
    m.colorNode = all.xyz;
    m.opacityNode = all.w;
    m.fog = false;
    m.name = name;
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = name;
  }

  lay(at: THREE.Vector3): void {
    this.mesh.visible = true;
    if (this.last.distanceToSquared(at) < 1e-4) return;
    this.last.copy(at);
    const [e1, e2] = across(this.q.copy(at).normalize()), f = this.mesh.geometry.attributes.aP as THREE.BufferAttribute, q = this.q;
    this.mesh.position.copy(at);
    for (let i = 0; i < f.count; i++) {
      q.copy(at).addScaledVector(e1, f.getX(i) * this.half).addScaledVector(e2, f.getY(i) * this.half);
      q.setLength(R + Math.max(0, this.ground(q.x, q.y, q.z)) + this.lift).sub(at);
      this.pos.setXYZ(i, q.x, q.y, q.z);
    }
    this.pos.needsUpdate = true;
  }
}

const c3 = (k: string): N => { const c = lookColour(SWARM_LOOK[k]); return vec3(c.r, c.g, c.b); };

/** k: how far the comb is open (m), how bright, light of day, its own number. */
const comb = (P0: N, k: N, t: N): N => Fn(() => {
  const S = 0.3, P: N = P0.add(mx_noise_float(vec3(P0.mul(1.3), 2)).mul(0.05)).div(S).toVar();
  // Six-sided cells: the nearer of two rows of middles.
  const r: N = vec2(1, 1.7320508), a: N = fract(P.div(r)).sub(0.5).mul(r).toVar(), b: N = fract(P.div(r).sub(0.5)).sub(0.5).mul(r).toVar();
  const g: N = select(dot(a, a).lessThan(dot(b, b)), a, b).toVar(), id: N = P.sub(g).toVar(), wall: N = float(0.5).sub(max(abs(g.x), abs(g.x).mul(0.5).add(abs(g.y).mul(0.8660254)))).toVar();
  const h: N = fract(sin(dot(floor(id.mul(2).add(0.5)), vec2(127.1, 311.7))).mul(43758.5)), h2: N = fract(h.mul(57.3)), far: N = length(id).mul(S);
  // Each opens in its turn, some never do; the farthest ones are single.
  const open: N = smoothstep(0, 0.4, k.x.sub(far).sub(h.mul(0.55))).mul(smoothstep(2.75, 1.7, far.add(h2.mul(0.8)))).toVar(), fresh: N = open.mul(open.oneMinus()).mul(4);
  const line: N = smoothstep(0.075, 0.02, wall), inner: N = smoothstep(0.0, 0.3, wall), pulse: N = sin(t.mul(5).sub(far.mul(4)).add(h.mul(3))).mul(0.25).add(0.8);
  // Honey light stands in the cells, deeper toward the wall; a dark mouth in those the hornets come out of.
  const mouth: N = smoothstep(0.16, 0.34, wall).mul(h2.greaterThan(0.45).select(1, 0)).mul(open);
  const honey: N = mix(c3('honeyColour'), c3('glowColour'), inner.oneMinus()).mul(inner.oneMinus().mul(0.75).add(0.22)).mul(mouth.oneMinus());
  const lit: N = c3('glowColour').mul(line.mul(1.35)).add(honey).add(c3('glowColour').mul(fresh.mul(0.9))).mul(pulse).mul(k.z.mul(0.7).add(0.3));
  const there: N = open.mul(k.y);
  return vec4(lit.mul(there).mul(lookNum(SWARM_LOOK, 'comb')), there.mul(0.86).mul(k.z.mul(0.5).add(0.5)));
})();

/** k: the swarm's radius (m), how much of it there is, light of day, its own number. */
const shade = (P: N, k: N, t: N): N => Fn(() => {
  const w: N = k.w.mul(19), d: N = length(P.add(vec2(sin(t.mul(1.3).add(w)), sin(t.mul(1.7).add(w.mul(2)))).mul(0.6))).div(k.x).toVar();
  // Streams of them pass over: soft drifting bands, and in them the flicker of single ones.
  const flow: N = mx_noise_float(vec3(P.mul(0.5).add(vec2(sin(t.mul(0.9)), sin(t.mul(1.1).add(2)))), t.mul(0.9).add(w))).toVar();
  const speck: N = smoothstep(0.12, 0.5, mx_noise_float(vec3(P.mul(9).add(vec2(t.mul(5), sin(t.mul(2)).mul(2))), t.mul(3))));
  const under: N = smoothstep(1.15, 0.15, d.add(flow.mul(-0.35))).mul(k.y).toVar(), dark: N = under.mul(flow.mul(0.2).add(0.3).add(speck.mul(0.7)).clamp(0, 1)).mul(k.z).mul(lookNum(SWARM_LOOK, 'shade'));
  const glow: N = c3('glowColour').mul(under.mul(under).mul(speck.mul(0.6).add(0.4)).mul(k.z.oneMinus().pow(2))).mul(lookNum(SWARM_LOOK, 'nightGround'));
  return vec4(glow, dark);
})();

export class SwarmGround {
  readonly group = new THREE.Group();
  private readonly combs: Sheet[];
  private readonly shades: Sheet[];

  constructor(ground: Ground, n: number) {
    this.combs = Array.from({ length: 3 }, () => new Sheet('swarm-comb', 2.9, 0.06, comb, ground));
    this.shades = Array.from({ length: n }, () => new Sheet('swarm-shade', 7, 0.08, shade, ground));
    for (const s of [...this.combs, ...this.shades]) this.group.add(s.mesh);
    this.group.name = 'swarm-ground';
  }

  begin(): void { for (const s of [...this.combs, ...this.shades]) s.mesh.visible = false; }
  comb(slot: number, at: THREE.Vector3, open: number, bright: number, light: number, t: number): void {
    const s = this.combs[slot];
    if (!s || bright <= 0.004) return;
    s.k.value.set(open, bright, light, 0); s.t.value = t;
    s.lay(at);
  }
  shade(slot: number, at: THREE.Vector3, r: number, there: number, light: number, seed: number, t: number): void {
    const s = this.shades[slot];
    if (!s || there <= 0.004) return;
    s.k.value.set(r, there, light, seed); s.t.value = t;
    s.lay(at);
  }
}
