/**
 * What Wasting Fever does to the ground: it greys and dries in a ragged ring that creeps outward, white threads of
 * fungus branching ahead through it, which glow faintly by night; and a crop of pale mushrooms comes up, that opens,
 * then shrivels when the sickness has passed. (The grass itself withers in blast.ts.) Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { across } from './callGround';
import { Sheet, type Ground } from './swarmGround';
import { shroomAt } from './feverRun';
import { FEVER_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, cross, dot, float, fract, length, max, mix, mx_noise_float, mx_worley_noise_vec2, normalize, positionGeometry, normalGeometry, positionWorld, sin, smoothstep, transformNormalToView, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(FEVER_LOOK[k]); return vec3(c.r, c.g, c.b); };

/** k: how far it has crept (m), how withered, light of day, its own number. */
const blight = (P: N, k: N, t: N): N => Fn(() => {
  const Q: N = P.add(k.w.mul(37)), r: N = length(P).toVar(), n1: N = mx_noise_float(Q.mul(0.55)).toVar(), n2: N = mx_noise_float(Q.mul(2.1)).toVar(), n3: N = mx_noise_float(Q.mul(9)).toVar();
  // It creeps out in fingers.
  const reach: N = k.x.add(n1.mul(0.95)).add(n2.mul(0.4)).toVar(), in0: N = reach.sub(r).toVar(), dead: N = smoothstep(0, 1.1, in0.add(n3.mul(0.22))).toVar();
  // Threads of fungus: the seams between patches, twice as fine again, branching ahead of the dead ground.
  const bent: N = Q.add(vec2(n2, mx_noise_float(Q.mul(2.1).add(9))).mul(0.13)).toVar();
  const seam = (s: number, w: number): N => { const c: N = mx_worley_noise_vec2(bent.mul(s)); return smoothstep(w, w * 0.25, c.y.sub(c.x)); };
  const thread: N = max(seam(1.3, 0.028).mul(0.85), max(seam(3.1, 0.045).mul(0.6), seam(7.5, 0.07).mul(0.3))).mul(smoothstep(-0.55, 0.25, in0)).mul(smoothstep(-0.5, 0.35, n1.add(n2.mul(0.6)).add(0.3))).toVar();
  const fresh: N = smoothstep(0.75, 0, abs(in0.sub(0.05))).mul(smoothstep(0.99, 0.7, k.x.div(5.2)));
  const beat: N = sin(t.mul(1.5).sub(r.mul(1.6)).add(n1.mul(3))).mul(0.3).add(0.7), night: N = k.z.oneMinus();
  const earth: N = mix(c3('deadDark'), c3('deadColour'), n2.mul(0.45).add(n3.mul(0.4)).add(0.5).clamp(0, 1)).mul(mix(vec3(0.03, 0.05, 0.085), vec3(1), k.z));
  const cover: N = dead.mul(n3.mul(0.12).add(0.86)).toVar(), web: N = thread.mul(0.7);
  const light: N = earth.mul(cover).mul(web.oneMinus()).add(c3('threadColour').mul(web).mul(mix(vec3(0.04, 0.065, 0.11), vec3(1), k.z)))
    .add(c3('nightColour').mul(web.mul(beat).add(dead.mul(0.035)).add(fresh.mul(0.12))).mul(night).mul(lookNum(FEVER_LOOK, 'threadNight')));
  return vec4(light.mul(k.y), max(cover, web).mul(k.y));
})();

/** Side of the crop's shape: a stem, a cap with gills under it; y 0..1 of a grown one. aM: 0 stem .. 1 cap, how far under the cap. */
export function shroomShape(): THREE.BufferGeometry {
  const pos: number[] = [], mark: number[] = [], index: number[] = [], S = 14;
  // Rings: radius, height, cap?, gill?
  const ring: [number, number, number, number][] = [
    [0.1, -0.06, 0, 0], [0.085, 0.1, 0, 0], [0.062, 0.36, 0, 0], [0.058, 0.62, 0, 0], [0.066, 0.76, 0, 0.6],
    [0.2, 0.765, 1, 1], [0.345, 0.715, 1, 1], [0.385, 0.69, 1, 0.45], [0.375, 0.735, 1, 0], [0.315, 0.82, 1, 0], [0.215, 0.9, 1, 0], [0.105, 0.96, 1, 0], [0.0, 1.0, 1, 0],
  ];
  ring.forEach(([r, y, cap, gill], j) => {
    for (let i = 0; i < S; i++) {
      const a = (i / S) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r); mark.push(cap, gill);
      if (j) { const p = (j - 1) * S, q = j * S, n = (i + 1) % S; index.push(p + i, q + i, q + n, p + i, q + n, p + n); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aM', new THREE.Float32BufferAttribute(mark, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

interface Shroom { at: THREE.Vector3; x: THREE.Vector3; up: THREE.Vector3; size: number; d: number; own: number }

/** The crops: every mushroom one instance of one shape. */
export class Shrooms {
  readonly mesh: THREE.Mesh;
  private readonly all: THREE.InstancedInterleavedBuffer;
  private readonly geom = new THREE.InstancedBufferGeometry();
  private readonly crops = new Map<number, Shroom[]>();
  private readonly day: N = uniform(1);
  private readonly t: N = uniform(0);
  private n = 0;

  constructor(private readonly ground: Ground, private readonly cap: number) {
    const s = shroomShape(), g = this.geom;
    for (const k of ['position', 'normal', 'aM']) g.setAttribute(k, s.attributes[k]);
    g.setIndex(s.index);
    this.all = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 12), 12, 1);
    this.all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, at] of [['sA', 0], ['sB', 4], ['sC', 8]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.all, 4, at));
    g.instanceCount = 0;
    // A: foot, size. B: its x, grown. C: up, shrivelled + own number * 0.5 packed as whole and part.
    const A: N = attribute('sA', 'vec4'), B: N = attribute('sB', 'vec4'), C: N = attribute('sC', 'vec4'), M: N = attribute('aM', 'vec2'), p: N = positionGeometry;
    const own: N = fract(C.w), dead: N = C.w.sub(own).div(100), z: N = cross(B.xyz, C.xyz);
    // Young, the cap is a shut button; it opens as it grows, flat or bell-shaped by its own chance. Dying, it wrinkles, sags and sinks.
    const shut: N = B.w.min(1).oneMinus().max(dead.mul(0.75)), wide: N = M.x.mul(mix(own.mul(0.55).add(0.75), float(0.42), shut)).add(M.x.oneMinus());
    const droop: N = M.x.mul(length(p.xz)).mul(shut.mul(0.75).add(own.sub(0.6).mul(0.55)));
    const crumple: N = sin(p.x.mul(31).add(own.mul(40))).mul(sin(p.z.mul(29))).mul(sin(p.y.mul(23))).mul(dead).mul(0.09);
    const lean: N = p.y.mul(p.y).mul(own.sub(0.5).mul(0.5).add(dead.mul(0.5)).add(sin(this.t.mul(1.4).add(own.mul(30))).mul(0.012)));
    const q: N = vec3(p.x.mul(wide).add(lean).add(crumple), p.y.sub(droop).add(crumple).mul(dead.mul(-0.55).add(1)), p.z.mul(wide).add(crumple)).mul(A.w).mul(B.w.max(0));
    const turn = (v: N): N => B.xyz.mul(v.x).add(C.xyz.mul(v.y)).add(z.mul(v.z));
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, metalness: 0, roughness: 0.62 });
    m.positionNode = A.xyz.add(turn(q));
    const nW: N = normalize(varying(turn(normalGeometry))), P: N = varying(p), V: N = varying(vec4(M, own, dead));
    m.normalNode = transformNormalToView(nW);
    const r: N = length(P.xz), a: N = tsl.atan(P.z, P.x), spots: N = smoothstep(0.3, 0.12, mx_worley_noise_vec2(vec3(P.mul(9)).add(V.z.mul(50))).x).mul(smoothstep(0.08, 0.2, r));
    const gills: N = smoothstep(-0.5, 0.6, sin(a.mul(34))).mul(0.55).add(0.45), top: N = mix(c3('capMiddle'), c3('capColour'), smoothstep(0.02, 0.3, r));
    const skin: N = mix(c3('stemColour').mul(P.y.mul(0.5).add(0.55)), mix(mix(top, c3('capSpot'), spots.mul(0.6)), c3('gillColour').mul(gills), V.y), V.x.max(V.y));
    m.colorNode = mix(skin, c3('deadDark'), V.w.mul(0.8));
    // Thin flesh: the light comes through it a little; by night it glows, most of all the gills.
    const look: N = normalize(cameraPosition.sub(positionWorld)), rim: N = abs(dot(nW, look)).oneMinus().pow(2), glow: N = sin(this.t.mul(1.5).add(V.z.mul(9))).mul(0.25).add(0.75);
    m.emissiveNode = skin.mul(rim.mul(0.12).add(0.03)).mul(this.day).add(c3('nightColour').mul(V.y.mul(1.4).add(rim.mul(0.8)).add(V.x.mul(0.22)).add(0.05)).mul(glow).mul(this.day.oneMinus()).mul(lookNum(FEVER_LOOK, 'shroomNight'))).mul(V.w.oneMinus());
    m.name = 'fever-shrooms';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    this.mesh.name = 'fever-shrooms';
  }

  /** Where they stand: clusters round a ragged ring, and a few strays. */
  private crop(key: number, at: THREE.Vector3, r: number): Shroom[] {
    let s = (key * 7919 + 13) >>> 0;
    const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, up0 = at.clone().normalize(), [e1, e2] = across(up0), out: Shroom[] = [];
    const h = (p: THREE.Vector3): number => this.ground(p.x, p.y, p.z);
    for (let c = 0; c < 13; c++) {
      const a = (c / 13) * 6.283 + rnd() * 0.45, d0 = c % 4 === 3 ? 0.15 + rnd() * 0.4 : 0.62 + rnd() * 0.3, big = 0.5 + rnd() * 0.5, many = 3 + Math.floor(rnd() * 5);
      for (let k = 0; k < many; k++) {
        const b = rnd() * 6.283, w = k ? 0.12 + rnd() * 0.42 : 0, p = at.clone().addScaledVector(e1, Math.cos(a) * d0 * r + Math.cos(b) * w).addScaledVector(e2, Math.sin(a) * d0 * r + Math.sin(b) * w).normalize();
        const g = h(p);
        if (g < 0.1) continue;
        const up = p.clone().addScaledVector(e1, (rnd() - 0.5) * 0.5).addScaledVector(e2, (rnd() - 0.5) * 0.5).normalize(), x = across(up)[0].applyAxisAngle(up, rnd() * 6.283);
        out.push({ at: p.multiplyScalar(R + g), x, up, size: lookNum(FEVER_LOOK, 'shroom') * big * (k ? 0.35 + rnd() * 0.5 : 1), d: d0, own: rnd() * 0.98 });
      }
    }
    return out;
  }

  begin(t: number, day: number): void { this.t.value = t % 3600; this.day.value = day; this.n = 0; }

  put(key: number, at: THREE.Vector3, r: number, t: number): void {
    let c = this.crops.get(key);
    if (!c) this.crops.set(key, (c = this.crop(key, at, r)));
    const D = this.all.array as Float32Array;
    for (const s of c) {
      if (this.n >= this.cap) return;
      const k = shroomAt(t, s.d, s.own);
      if (k.grown <= 0.01 || k.dead >= 0.999) continue;
      const g = k.grown * (1 - 0.75 * k.dead ** 3);
      D.set([s.at.x, s.at.y, s.at.z, s.size, s.x.x, s.x.y, s.x.z, g, s.up.x, s.up.y, s.up.z, Math.round(k.dead * 100) + s.own], this.n++ * 12);
    }
  }
  forget(key: number): void { this.crops.delete(key); }
  get count(): number { return this.n; }

  end(warm: boolean): void {
    if (warm && !this.n) this.n = 1;
    this.geom.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.all.needsUpdate = true;
  }
}

export class FeverGround {
  readonly group = new THREE.Group();
  readonly shrooms: Shrooms;
  private readonly sheets: Sheet[];
  constructor(ground: Ground, count: number) {
    this.shrooms = new Shrooms(ground, count * 90);
    this.sheets = Array.from({ length: count }, () => new Sheet('fever-blight', 7.2, 0.05, blight, ground, 30));
    for (const s of this.sheets) { s.mesh.renderOrder = 2; this.group.add(s.mesh); }
    this.group.add(this.shrooms.mesh);
    this.group.name = 'fever-ground';
  }
  begin(warm: boolean): void { for (const s of this.sheets) s.mesh.visible = warm; }
  put(slot: number, at: THREE.Vector3, out: number, there: number, day: number, seed: number, t: number): void {
    const s = this.sheets[slot];
    if (!s || there <= 0.005) return;
    s.k.value.set(out, there, day, seed); s.t.value = t % 3600;
    s.lay(at);
  }
}
