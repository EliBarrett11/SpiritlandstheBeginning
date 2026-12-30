/**
 * The plates an Earthshake breaks the land into: thick uneven pieces of turf with soil, stones and roots down their broken
 * sides. They come loose from the middle outward, lean and grind against each other, tip into the rifts and at last sink
 * back into the land. One shape for every quake, turned its own way; the card moves each plate. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { shatter } from './hungerSlabs';
import type { Land } from './windRun';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, mix, mx_noise_float, positionGeometry, smoothstep, texture, uniform, uniformArray, varying, vec2, vec3 } = tsl as any;

export const PIECES = shatter([[6, 0.2], [12, 0.41], [18, 0.64], [25, 0.87]], 0.045, 23, 0.975, 0.035);
const THICK = 0.07;
function shape(): THREE.BufferGeometry {
  let s = 17;
  const rand = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pos: number[] = [], own: number[] = [], rest: number[] = [], idx: number[] = [];
  PIECES.forEach((c, k) => {
    const add = (x: number, y: number, z: number, kind: number): number => { pos.push(x, y, z); own.push(k, kind); rest.push(x + c.x, z + c.z); return pos.length / 3 - 1; };
    const n = c.ring.length, thick = THICK * (0.8 + 0.5 * rand());
    // The turf, its rim a little rounded and worn.
    const mid = add(0, 0, 0, 0), half = c.ring.map(([x, z]) => add(x * 0.8, 0.0012 * (rand() - 0.6), z * 0.8, 0)), rim = c.ring.map(([x, z]) => add(x, -0.0045, z, 0));
    // The soil under it in broken steps, down to a rough foot.
    const rows = [[0.985, -0.007, 0], [0.97, -0.3 * thick, 0.05], [0.9, -0.62 * thick, 0.1], [0.62, -0.95 * thick, 0.2]].map(([e, y, w]) => c.ring.map(([x, z]) => { const j = e - w * rand(); return add(x * j, y * (0.85 + 0.3 * rand()), z * j, 1); }));
    const end = add(0, -thick * 1.15, 0, 1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(mid, half[j], half[i], half[i], half[j], rim[i], rim[i], half[j], rim[j]);
      for (let r = 0; r < 3; r++) idx.push(rows[r][i], rows[r][j], rows[r + 1][i], rows[r + 1][i], rows[r][j], rows[r + 1][j]);
      idx.push(rows[3][i], rows[3][j], end);
    }
    // Roots that hang out of the broken sides.
    for (let r = 0; r < 7; r++) {
      const [x, z] = c.ring[Math.floor(rand() * n)], e = 0.94, y = -0.01 - rand() * 0.02, l = 0.02 + rand() * 0.04, w = 0.0016, o = 1.02 + 0.1 * rand(), b = (rand() - 0.5) * 0.02;
      const p = add(x * e - w, y, z * e + w, 2), q = add(x * e + w, y, z * e - w, 2), m1 = add(x * o + b, y - l * 0.45, z * o - b, 2), m2 = add(x * o + b + w, y - l * 0.45, z * o - b, 2), t = add(x * o - b, y - l, z * o + b, 2);
      idx.push(p, q, m1, m1, q, m2, m1, m2, t);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('own', new THREE.Float32BufferAttribute(own, 2));
  g.setAttribute('rest', new THREE.Float32BufferAttribute(rest, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
let made: THREE.BufferGeometry | null = null;

export const PHOTO = 1.05;
export class Plates {
  readonly mesh: THREE.Mesh;
  /** Each plate: where its middle is (m, in the quake's own frame) and its size; the axis it leans about, and how far. */
  readonly at = PIECES.map(() => new THREE.Vector4());
  readonly tip = PIECES.map(() => new THREE.Vector4(0, 1, 0, 0));
  /** The land's own colours before it broke (groundPhoto.ts), PHOTO times the reach wide each way. */
  readonly photo = new THREE.RenderTarget(1024, 1024, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
  private readonly turf: N = uniform(new THREE.Color());
  private readonly dry: N = uniform(new THREE.Color());
  private readonly soil: N = uniform(new THREE.Color());
  constructor() {
    made ??= shape();
    this.photo.texture.anisotropy = 8;
    const uAt: N = uniformArray(this.at, 'vec4'), uTip: N = uniformArray(this.tip, 'vec4');
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0, side: THREE.DoubleSide });
    mat.name = 'quake-plates';
    const O: N = attribute('own', 'vec2'), k: N = O.x.add(0.5).toInt(), a: N = uAt.element(k), t: N = uTip.element(k);
    const c: N = t.w.cos(), s: N = t.w.sin(), ax: N = t.xyz;
    const turn = (v: N): N => v.mul(c).add(ax.cross(v).mul(s)).add(ax.mul(ax.dot(v)).mul(c.oneMinus()));
    mat.positionNode = turn(positionGeometry.mul(a.w)).add(a.xyz);
    const K: N = varying(O.y), P: N = varying(positionGeometry.mul(10)), S: N = varying(O.x);
    const n1: N = mx_noise_float(P.mul(0.55).add(S)), n2: N = mx_noise_float(P.mul(2.6)), n3: N = mx_noise_float(P.mul(9)), n4: N = mx_noise_float(P.mul(23));
    // (Lumpy earth on the broken sides, a fine nap on the turf.)
    mat.normalNode = (tsl as any).transformNormalToView(turn(attribute('normal', 'vec3'))).add(vec3(n3, n4, n2).mul(K.greaterThan(0.5).select(0.5, 0.14))).normalize();
    const W: N = varying(attribute('rest', 'vec2')), shot: N = texture(this.photo.texture, vec2(W.x, W.y.negate()).div(PHOTO * 2).add(0.5));
    const plain: N = mix(this.turf, this.dry, smoothstep(-0.25, 0.5, n1.add(n2.mul(0.5)))).mul(n3.mul(0.4).add(n4.mul(0.35)).add(n2.mul(0.2)).add(1).max(0.3)), top: N = mix(plain, shot.rgb.mul(shot.rgb), shot.a);
    // The side: a band of dark topsoil full of roots, paler earth in layers below it, stones.
    const depth: N = P.y.negate().div(THICK * 10), layer: N = smoothstep(-0.2, 0.35, mx_noise_float(vec3(P.x.mul(0.4), P.y.mul(9), P.z.mul(0.4)))), stones: N = smoothstep(0.36, 0.46, mx_noise_float(P.mul(3.6).add(3)));
    const earth: N = this.soil.mul(mix(float(0.75), float(1.7), smoothstep(0.12, 0.75, depth))).mul(layer.mul(0.5).add(0.8)).mul(n2.mul(0.5).add(n3.mul(0.6)).add(1.05).max(0.3)).mul(mix(vec3(1), vec3(2.4, 2.4, 2.5), stones));
    mat.colorNode = K.lessThan(0.5).select(top, K.lessThan(1.5).select(earth, vec3(0.2, 0.14, 0.085)));
    this.mesh = new THREE.Mesh(made, mat);
    this.mesh.name = 'quake-plates';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }
  /** Its middle and frame; the land's colours. */
  place(at: THREE.Vector3, x: THREE.Vector3, up: THREE.Vector3, z: THREE.Vector3, land: Land): void {
    this.mesh.matrix.makeBasis(x, up, z).setPosition(at);
    this.mesh.matrixWorldNeedsUpdate = true;
    const g = land.grass, d = land.dust, e = land.deep;
    (this.turf.value as THREE.Color).setRGB(0.105 * g + d[0] * (1 - g), 0.135 * g + d[1] * (1 - g), 0.042 * g + d[2] * (1 - g));
    (this.dry.value as THREE.Color).setRGB(0.19 * g + d[0] * 1.2 * (1 - g), 0.2 * g + d[1] * 1.2 * (1 - g), 0.085 * g + d[2] * 1.2 * (1 - g));
    (this.soil.value as THREE.Color).setRGB(e[0], e[1], e[2]);
  }
}
