/**
 * War Fever on the ground: red-hot cracks that spread from her feet with each beat of her fist, the great drum of ember
 * light under her fighters (its skin, its rings, their tribe's signs round its rim, a ripple with every beat), and the
 * wall of fire that carries her cry over the grass and runs out to the drum's rim. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { signTexture } from './people';
import { WAR_LOOK, lookColour, lookNum } from './spellLooks';
import { Sheet, type Ground } from './swarmGround';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, dot, float, floor, fract, length, max, min, mix, mx_noise_float, pow, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(WAR_LOOK[k]); return vec3(c.r, c.g, c.b); };

/** The edges between cells of a broken pattern: 0 on an edge. */
const edges = (P: N): N => Fn(() => {
  const i: N = floor(P).toVar(), f: N = fract(P).toVar(), a: N = float(8).toVar(), b: N = float(8).toVar();
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    const g: N = vec2(x, y), q: N = i.add(g), o: N = fract(sin(vec2(dot(q, vec2(127.1, 311.7)), dot(q, vec2(269.5, 183.3)))).mul(43758.5453)), d: N = length(g.add(o.mul(0.9)).sub(f)).toVar();
    b.assign(min(b, max(a, d)));
    a.assign(min(a, d));
  }
  return b.sub(a);
})();

/** The colour of an ember, from cold (0) to its hottest (1): never so bright that the picture pales it. */
const ember = (h: N): N => mix(mix(c3('emberLow'), c3('emberMid'), smoothstep(0, 0.45, h)), c3('emberTop'), smoothstep(0.5, 1.05, h)).mul(smoothstep(0, 0.12, h));

/** k: how far the cracks are out (m), how hot, light of day, its own number. */
const cracks = (P0: N, k: N, t: N): N => Fn(() => {
  const d: N = length(P0).toVar(), a: N = atan(P0.y, P0.x), wob: N = mx_noise_float(vec3(P0.mul(1.6), k.w)).toVar();
  // Rays from her feet and the net between them, finer the farther out.
  const ray: N = abs(sin(a.mul(4.5).add(wob.mul(1.5)).add(k.w))).mul(d.add(0.15)).mul(0.6), net: N = edges(P0.mul(1.35).add(wob.mul(0.35)).add(k.w));
  const line: N = min(ray, net).toVar(), there: N = smoothstep(k.x, k.x.mul(0.72), d.add(wob.mul(0.5))).toVar(), wide: N = smoothstep(3.6, 0, d).mul(0.09).add(0.025);
  const core: N = smoothstep(wide, wide.mul(0.3), line).mul(there), halo: N = smoothstep(0.34, 0, line).pow(2).mul(there);
  const pulse: N = sin(t.mul(9).sub(d.mul(3))).mul(0.15).add(0.85), hot: N = k.y;
  const light: N = ember(core.mul(0.95).add(halo.mul(0.35)).mul(hot).mul(pulse)).mul(k.z.mul(0.65).add(0.35));
  return vec4(light, core.mul(0.95).max(halo.mul(0.6)).mul(smoothstep(0, 0.25, hot)));
})();

/** k: how far it is open (0..1 of its radius), how bright, light of day, whose sign (0..3). t: seconds since it opened. */
const drum = (radius: number, signs: THREE.Texture) => (P0: N, k: N, t: N): N => Fn(() => {
  const d: N = length(P0).div(radius).toVar(), a: N = atan(P0.y, P0.x).toVar(), rough: N = mx_noise_float(vec3(P0.mul(2.2), 5)).toVar(), fine: N = mx_noise_float(vec3(P0.mul(7), 9)).toVar();
  const open: N = smoothstep(k.x, k.x.sub(0.12), d).toVar(), lip: N = smoothstep(0.09, 0, abs(d.sub(k.x))).mul(smoothstep(1.02, 0.9, k.x));
  // The skin: hide stretched over the rim, darker and hotter where it is struck; veins of ember in it.
  const vein: N = smoothstep(0.13, 0.02, edges(P0.mul(0.8).add(rough.mul(0.5)))).mul(rough.mul(0.5).add(0.7));
  const struck: N = smoothstep(0.42, 0, d);
  // Waves run out over it from each blow.
  const wave: N = pow(sin(d.mul(26).sub(t.mul(15))).mul(0.5).add(0.5), 5).mul(smoothstep(0, 0.2, d)).mul(smoothstep(1, 0.6, d));
  const line = (r: number, w: number): N => smoothstep(w, w * 0.35, abs(d.add(fine.mul(0.004)).sub(r)));
  const rings: N = line(0.62, 0.02).add(line(0.9, 0.016)).add(line(0.965, 0.026)).add(line(0.3, 0.01)).min(1);
  // Teeth between two of the rings, pointing out; and lacing at the very edge.
  const s36: N = abs(fract(a.mul(36 / (Math.PI * 2))).sub(0.5)).mul(2), teeth: N = smoothstep(0.02, 0, d.sub(0.34).sub(s36.mul(0.05))).mul(smoothstep(0.3, 0.31, d));
  const lace: N = smoothstep(0.5, 0.3, s36).mul(smoothstep(0.9, 0.91, d)).mul(smoothstep(0.965, 0.955, d));
  // Their tribe's sign, ten times round, upright to one who looks from outside; the whole ring turns slowly.
  const n = 10, turn: N = a.add(t.mul(0.12)).mul(n / (Math.PI * 2)), along: N = fract(turn).sub(0.5).mul(d.mul(radius * Math.PI * 2 / n)), out: N = d.sub(0.76).mul(radius);
  const q: N = vec2(along, out).div(2.1).add(0.5), inside: N = smoothstep(0, 0.02, q.x).mul(smoothstep(1, 0.98, q.x)).mul(smoothstep(0, 0.02, q.y)).mul(smoothstep(1, 0.98, q.y));
  const sign: N = texture(signs, vec2(k.w.add(q.x.clamp(0.01, 0.99)).div(4), q.y.clamp(0.01, 0.99))).r.mul(inside);
  const drawn: N = max(max(rings, teeth), max(lace.mul(0.8), sign)).mul(fine.mul(0.45).add(0.85).clamp(0.3, 1)).toVar();
  // (Drawn in coals, not in paint: broken, black between, the cracks in them hottest.)
  const coal: N = smoothstep(0.2, 0.02, edges(P0.mul(4.2).add(fine.mul(0.5)))).toVar(), breath: N = mx_noise_float(vec3(P0.mul(1.3), t.mul(0.8))).mul(0.35).add(0.75);
  const heat: N = drawn.mul(coal.mul(0.6).add(0.36)).mul(breath).mul(k.y.mul(0.75).add(0.3)).add(vein.mul(0.3)).add(wave.mul(coal.mul(0.4).add(0.08))).add(struck.mul(0.07)).add(lip.mul(1.1)).toVar();
  const light: N = ember(heat).mul(open.max(lip)).mul(k.y.min(1.15)).mul(k.z.mul(0.7).add(0.3)).mul(lookNum(WAR_LOOK, 'drum'));
  // (The ground darkens to char under it, or the sun would wash the light away.)
  const char: N = open.mul(smoothstep(1.0, 0.97, d)).mul(drawn.mul(0.36).add(rough.mul(0.16)).add(0.62).min(0.97)).max(lip.mul(0.6)).mul(k.y.clamp(0, 1));
  return vec4(light, char);
})();

/** A curved wall of fire standing on the ground. */
const COLS = 84;
class Wall {
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  readonly k: N = uniform(new THREE.Vector4());
  constructor(t: N, private readonly ground: Ground) {
    const g = new THREE.BufferGeometry(), n = (COLS + 1) * 2, flat = new Float32Array(n * 2), index: number[] = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i <= COLS; i++) { flat.set([i / COLS, 0, i / COLS, 1], i * 4); if (i) { const b = i * 2; index.push(b - 2, b, b - 1, b - 1, b, b + 1); } }
    g.setAttribute('position', this.pos);
    g.setAttribute('aP', new THREE.BufferAttribute(flat, 2));
    g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    // k: strength, metres along it, its own number, 1 where it closes on itself.
    const P: N = varying(attribute('aP', 'vec2')), all: N = Fn(() => {
      const x: N = P.x.mul(this.k.y), y: N = P.y, s: N = this.k.z, ends: N = max(this.k.w, smoothstep(0, 0.16, P.x).mul(smoothstep(1, 0.84, P.x)));
      const big: N = mx_noise_float(vec3(x.mul(0.55), y.mul(0.8).sub(t.mul(1.5)), s)), mid: N = mx_noise_float(vec3(x.mul(1.5).add(big), y.mul(2.2).sub(t.mul(3.4)), s.add(7))), fine: N = mx_noise_float(vec3(x.mul(4.5), y.mul(5).sub(t.mul(6)), s.add(3)));
      const tall: N = big.mul(0.55).add(0.62).mul(ends).toVar(), body: N = tall.sub(y).add(mid.mul(0.42).mul(y.add(0.25))).add(fine.mul(0.16)).toVar();
      const thick: N = smoothstep(0, 0.28, body).mul(smoothstep(0, 0.05, y)).mul(this.k.x).toVar(), hot: N = smoothstep(0.25, 0.8, body).mul(y.oneMinus()).toVar();
      const col: N = mix(mix(c3('emberMid'), c3('flameColour'), smoothstep(0.02, 0.3, body)), c3('flameCore'), hot).mul(hot.mul(hot).mul(0.9).add(0.95));
      return vec4(col.mul(thick), thick.mul(0.86));
    })();
    m.colorNode = all.xyz;
    m.opacityNode = all.w;
    m.name = 'war-wall';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
    this.mesh.name = 'war-wall';
  }
  /** Round `at`, r m out, from angle a0 to a1 (e1 to e2), `high` m tall, leaning outward by `lean` of its height. */
  put(at: THREE.Vector3, e1: THREE.Vector3, e2: THREE.Vector3, r: number, a0: number, a1: number, high: number, lean: number, k: number, seed: number): void {
    const q = new THREE.Vector3(), out = new THREE.Vector3(), up = new THREE.Vector3(), round = a1 - a0 > 6.2;
    this.mesh.position.copy(at);
    for (let i = 0; i <= COLS; i++) {
      const a = a0 + ((a1 - a0) * i) / COLS;
      out.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
      q.copy(at).addScaledVector(out, r);
      up.copy(q).normalize();
      q.setLength(R + Math.max(0, this.ground(up.x, up.y, up.z)) - 0.05).sub(at);
      this.pos.setXYZ(i * 2, q.x, q.y, q.z);
      q.addScaledVector(up, high).addScaledVector(out, high * lean);
      this.pos.setXYZ(i * 2 + 1, q.x, q.y, q.z);
    }
    this.pos.needsUpdate = true;
    this.k.value.set(k, round ? Math.max(6, Math.round(r * (a1 - a0))) : r * (a1 - a0), seed, round ? 1 : 0);
    this.mesh.visible = k > 0.01;
  }
}

export const WAR_SPOTS = 2;
export class WarGround {
  readonly group = new THREE.Group();
  private readonly cracks: Sheet[];
  private readonly drums: Sheet[];
  private readonly walls: Wall[];
  private readonly t: N = uniform(0);
  private used = 0;

  constructor(ground: Ground, readonly radius: number) {
    this.group.name = 'war-ground';
    this.cracks = Array.from({ length: WAR_SPOTS }, () => new Sheet('war-cracks', 4.2, 0.07, cracks, ground));
    const signs = signTexture();
    this.drums = Array.from({ length: WAR_SPOTS }, () => new Sheet('war-drum', radius * 1.06, 0.09, drum(radius, signs), ground, 30));
    this.walls = Array.from({ length: WAR_SPOTS * 3 }, () => new Wall(this.t, ground));
    for (const s of [...this.cracks, ...this.drums, ...this.walls]) this.group.add(s.mesh);
  }
  begin(t: number): void {
    this.t.value = t % 1000;
    this.used = 0;
    for (const s of [...this.cracks, ...this.drums, ...this.walls]) s.mesh.visible = false;
  }
  crack(slot: number, at: THREE.Vector3, out: number, hot: number, light: number, seed: number, t: number): void {
    const s = this.cracks[slot];
    if (!s || hot <= 0.004) return;
    s.k.value.set(out, hot, light, seed); s.t.value = t; s.lay(at);
  }
  drum(slot: number, at: THREE.Vector3, open: number, bright: number, light: number, tribe: number, t: number): void {
    const s = this.drums[slot];
    if (!s || bright <= 0.004) return;
    s.k.value.set(open, bright, light, tribe); s.t.value = t; s.lay(at);
  }
  wall(...a: Parameters<Wall['put']>): void { this.walls[this.used++]?.put(...a); }
}
