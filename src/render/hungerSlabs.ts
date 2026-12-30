/**
 * The land that Sea's Hunger swallows: the turf inside the rim breaks into great uneven slabs, soil and roots hanging
 * from them. They crack apart, tip toward the middle, slide as the ground goes from under them and go down in the water,
 * the middle ones first. One shape for every bite, turned its own way; the graphics card moves each slab from its row of
 * numbers. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { Land } from './windRun';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, mat3, mix, mx_noise_float, normalize, positionGeometry, smoothstep, uniform, uniformArray, varying, vec3 } = tsl as any;

/** A slab: its middle (of the rim's radius) and corners round it, in turn. */
export interface Cell { x: number; z: number; ring: [number, number][]; seed: [number, number] }
/** A disc cut into uneven pieces: the cells round scattered seeds ([how many, how far out] each round), their edges cut every `step`, drawn in to `big` less up to `rag`. Every one the same each time. */
export function shatter(rounds: readonly (readonly [number, number])[], step: number, first: number, big: number, rag: number): Cell[] {
  let s = first;
  const rand = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const seeds: [number, number][] = [[0.04, -0.03]];
  for (const [n, r] of rounds) for (let i = 0; i < n; i++) { const a = ((i + (rand() - 0.5) * 0.55) / n) * 6.2832 + r * 3, q = r + (rand() - 0.5) * 0.11; seeds.push([Math.cos(a) * q, Math.sin(a) * q]); }
  return seeds.map(([x, z], k) => {
    // The disc's outline, cut down by the line halfway to each other seed.
    let poly: [number, number][] = Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * 6.2832, q = 1 + 0.02 * Math.sin(a * 5) + 0.015 * Math.sin(a * 11 + 1); return [Math.cos(a) * q, Math.sin(a) * q]; });
    seeds.forEach(([ox, oz], o) => {
      if (o === k) return;
      const nx = ox - x, nz = oz - z, d = (nx * (x + ox) + nz * (z + oz)) / 2, side = (p: [number, number]): number => p[0] * nx + p[1] * nz - d;
      const out: [number, number][] = [];
      poly.forEach((p, i) => {
        const q = poly[(i + 1) % poly.length], a = side(p), b = side(q);
        if (a <= 0) out.push(p);
        if (a < 0 !== b < 0 && a !== b) { const f = a / (a - b); out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); }
      });
      poly = out;
    });
    const mx = poly.reduce((m, p) => m + p[0], 0) / poly.length, mz = poly.reduce((m, p) => m + p[1], 0) / poly.length;
    // Broken edges: more corners, each pushed in or out a little.
    const ring: [number, number][] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length], n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
      for (let j = 0; j < n; j++) { const e = big - rag * rand(); ring.push([(p[0] + ((q[0] - p[0]) * j) / n - mx) * e, (p[1] + ((q[1] - p[1]) * j) / n - mz) * e]); }
    });
    return { x: mx, z: mz, ring, seed: [x, z] };
  });
}

export const CELLS = shatter([[6, 0.3], [11, 0.58], [16, 0.86]], 0.07, 7, 0.965, 0.05);
const THICK = 0.085;
/** All of it in one shape: `own` is which slab a point is of, `kind` 0 turf, 1 soil, 2 a root, 3 a blade of grass (its tip 4). */
function shape(): THREE.BufferGeometry {
  let s = 11;
  const rand = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pos: number[] = [], own: number[] = [], idx: number[] = [];
  CELLS.forEach((c, k) => {
    const add = (x: number, y: number, z: number, kind: number): number => { pos.push(x, y, z); own.push(k, kind); return pos.length / 3 - 1; };
    const n = c.ring.length, thick = THICK * (0.8 + 0.5 * rand());
    // The turf: its middle, a ring halfway, its rim a little rounded.
    const mid = add(0, 0.004, 0, 0), half = c.ring.map(([x, z]) => add(x * 0.55, 0.006 * (rand() - 0.2), z * 0.55, 0)), rim = c.ring.map(([x, z]) => add(x, -0.006, z, 0));
    // The soil: overhung by the turf, then ragged down to a rough point.
    const lip = c.ring.map(([x, z]) => add(x * 0.985, -0.012, z * 0.985, 1)), low = c.ring.map(([x, z]) => { const e = 0.9 - 0.16 * rand(); return add(x * e, -thick * (0.42 + 0.25 * rand()), z * e, 1); });
    const foot = c.ring.map(([x, z]) => { const e = 0.5 - 0.2 * rand(); return add(x * e, -thick * (0.85 + 0.4 * rand()), z * e, 1); }), end = add(0, -thick * 1.25, 0, 1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(mid, half[j], half[i], half[i], half[j], rim[i], rim[i], half[j], rim[j]);
      idx.push(lip[i], lip[j], low[i], low[i], lip[j], low[j], low[i], low[j], foot[i], foot[i], low[j], foot[j], foot[i], foot[j], end);
    }
    // Roots that hang out of the broken sides.
    for (let r = 0; r < 9; r++) {
      const [x, z] = c.ring[Math.floor(rand() * n)], e = 0.9, y = -0.02 - rand() * 0.03, l = 0.05 + rand() * 0.09, w = 0.0035, o = 1 + 0.25 * rand(), b = (rand() - 0.5) * 0.04;
      const p = add(x * e - w, y, z * e + w, 2), q = add(x * e + w, y, z * e - w, 2), m1 = add(x * o + b, y - l * 0.45, z * o - b, 2), m2 = add(x * o + b + w, y - l * 0.45, z * o - b, 2), t = add(x * o * 1.01 - b, y - l, z * o * 1.01 + b, 2);
      idx.push(p, q, m1, m1, q, m2, m1, m2, t);
    }
    // Its grass: tufts all over, thicker near the broken edge.
    for (let g = 0; g < 46; g++) {
      const [x, z] = c.ring[Math.floor(rand() * n)], e = Math.sqrt(rand()) * 0.97;
      for (let b = 0; b < 4; b++) {
        const a = rand() * 6.2832, w = 0.0024, h = 0.012 + 0.016 * rand(), l = 0.013 * rand(), px = x * e + (rand() - 0.5) * 0.014, pz = z * e + (rand() - 0.5) * 0.014, cx = Math.cos(a), cz = Math.sin(a);
        idx.push(add(px - cz * w, -0.004, pz + cx * w, 3), add(px + cz * w, -0.004, pz - cx * w, 3), add(px + cx * l, h, pz + cz * l, 4));
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('own', new THREE.Float32BufferAttribute(own, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
let made: THREE.BufferGeometry | null = null;

/** The slabs of one bite. */
export class Slabs {
  readonly mesh: THREE.Mesh;
  /** Each slab: where its middle is (m, in the bite's own frame) and how far it has tipped; the way it tips over (an axis). */
  readonly at = Array.from({ length: CELLS.length }, () => new THREE.Vector4());
  readonly tip = Array.from({ length: CELLS.length }, () => new THREE.Vector4());
  private readonly uAt: N;
  private readonly uTip: N;
  private readonly turf: N = uniform(new THREE.Color(0.1, 0.14, 0.04));
  private readonly dry: N = uniform(new THREE.Color(0.2, 0.18, 0.08));
  private readonly soil: N = uniform(new THREE.Color(0.08, 0.055, 0.035));
  /** How grassy it is, how wet. */
  readonly how: N = uniform(new THREE.Vector2(1, 0));
  constructor() {
    made ??= shape();
    this.uAt = uniformArray(this.at, 'vec4'); this.uTip = uniformArray(this.tip, 'vec4');
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    mat.name = 'hunger-slabs';
    const O: N = attribute('own', 'vec2'), k: N = O.x.add(0.5).toInt(), a: N = this.uAt.element(k), t: N = this.uTip.element(k);
    // Tipped by t.w about the axis t.xyz, then set in its place. (A blade shows only where the land is grassy.)
    const c: N = t.w.cos(), s: N = t.w.sin(), ax: N = t.xyz;
    const turn = (v: N): N => v.mul(c).add(ax.cross(v).mul(s)).add(ax.mul(ax.dot(v)).mul(c.oneMinus()));
    const blade: N = O.y.greaterThan(2.5).select(this.how.x, float(1)), g: N = positionGeometry.mul(vec3(1, blade, 1));
    mat.positionNode = turn(g.mul(a.w)).add(a.xyz);
    mat.normalNode = (tsl as any).transformNormalToView(turn(mix(attribute('normal', 'vec3'), vec3(0, 1, 0), O.y.greaterThan(2.5).select(0.85, 0)))).normalize();
    const K: N = varying(O.y), P: N = varying(positionGeometry.mul(10)), S: N = varying(O.x);
    const n1: N = mx_noise_float(P.mul(0.7).add(S)), n2: N = mx_noise_float(P.mul(2.6)), n3: N = mx_noise_float(P.mul(9));
    const top: N = mix(this.turf, this.dry, smoothstep(-0.25, 0.5, n1.add(n2.mul(0.5)))).mul(n3.mul(0.5).add(n2.mul(0.25)).add(1));
    const stones: N = smoothstep(0.4, 0.5, mx_noise_float(P.mul(4.2).add(3)));
    const earth: N = this.soil.mul(n2.mul(0.8).add(n3.mul(0.6)).add(1.05).max(0.3)).mul(mix(vec3(1), vec3(2.6, 2.6, 2.6), stones));
    const root: N = vec3(0.2, 0.14, 0.085), grass: N = mix(this.turf.mul(0.8), this.dry.mul(1.15).add(this.turf.mul(0.6)), smoothstep(3, 4, K));
    const col: N = K.lessThan(0.5).select(top, K.lessThan(1.5).select(earth, K.lessThan(2.5).select(root, grass)));
    mat.colorNode = col.mul(this.how.y.mul(0.5).oneMinus());
    mat.roughnessNode = mix(float(0.92), float(0.35), this.how.y.mul(0.8));
    void mat3; void normalize;
    this.mesh = new THREE.Mesh(made, mat);
    this.mesh.name = 'hunger-slabs';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }
  /** Its middle, two directions along the ground and up; the land's colours. */
  place(at: THREE.Vector3, x: THREE.Vector3, up: THREE.Vector3, z: THREE.Vector3, land: Land): void {
    this.mesh.matrix.makeBasis(x, up, z).setPosition(at);
    this.mesh.matrixWorldNeedsUpdate = true;
    const g = land.grass, d = land.dust, e = land.deep;
    (this.turf.value as THREE.Color).setRGB(0.105 * g + d[0] * (1 - g), 0.135 * g + d[1] * (1 - g), 0.042 * g + d[2] * (1 - g));
    (this.dry.value as THREE.Color).setRGB(0.19 * g + d[0] * 1.2 * (1 - g), 0.2 * g + d[1] * 1.2 * (1 - g), 0.085 * g + d[2] * 1.2 * (1 - g));
    (this.soil.value as THREE.Color).setRGB(e[0] * 0.75, e[1] * 0.75, e[2] * 0.75);
    this.how.value.x = g;
  }
}
