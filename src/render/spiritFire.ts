/**
 * Spirit fire: one mesh of ribbons built afresh each frame, drawn as living flame. Hot and sharp at its head, a body
 * that flows, a tail that frays into wisps and goes from white through cyan to deep blue. It covers what is behind it
 * (added light alone washes out to a pale strip over sunlit grass). The owner fills pts / wid / and calls ribbon().
 * Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, clamp, mix, mx_noise_float, smoothstep, uniform, varying, vec3 } = tsl as any;

export interface FireColours { core: THREE.Color; tint: THREE.Color; deep: THREE.Color }

export const MOST = 128;

export class SpiritFire {
  /** One ribbon being built: points from the head back, half widths (m), how far down it 0 (head) .. 1 (tail), metres along. */
  readonly pts: THREE.Vector3[] = Array.from({ length: MOST }, () => new THREE.Vector3());
  readonly wid = new Float32Array(MOST);
  readonly down = new Float32Array(MOST);
  readonly run = new Float32Array(MOST);
  readonly mesh: THREE.Mesh;
  /** Points written this frame. */
  n = 0;
  private ni = 0;
  private readonly geom = new THREE.BufferGeometry();
  private readonly pos: THREE.BufferAttribute;
  /** Across (-1..1), down it, seed, metres along. */
  private readonly inf: THREE.BufferAttribute;
  /** How bright, and how far it has burnt out (0..1). */
  private readonly str: THREE.BufferAttribute;
  private readonly idx: THREE.BufferAttribute;
  private readonly uT = uniform(0);
  private readonly cam = new THREE.Vector3();
  private readonly tan = new THREE.Vector3();
  private readonly side = new THREE.Vector3();

  constructor(name: string, col: FireColours, private readonly cap: number) {
    this.pos = new THREE.BufferAttribute(new Float32Array(cap * 2 * 3), 3);
    this.inf = new THREE.BufferAttribute(new Float32Array(cap * 2 * 4), 4);
    this.str = new THREE.BufferAttribute(new Float32Array(cap * 2 * 2), 2);
    this.idx = new THREE.BufferAttribute(new Uint32Array(cap * 6), 1);
    for (const a of [this.pos, this.inf, this.str, this.idx]) a.setUsage(THREE.DynamicDrawUsage);
    this.geom.setAttribute('position', this.pos);
    this.geom.setAttribute('fI', this.inf);
    this.geom.setAttribute('fS', this.str);
    this.geom.setIndex(this.idx);
    this.geom.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geom, this.material(name, col));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.name = name;
  }

  private material(name: string, c: FireColours): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const I: N = varying(attribute('fI', 'vec4')), S: N = varying(attribute('fS', 'vec2'));
    const x: N = I.x.abs(), u: N = I.y, t: N = this.uT;
    // The flame flows back along it; big folds bend the small ones.
    const big: N = mx_noise_float(vec3(I.w.mul(0.55).add(t.mul(3.2)), I.x.mul(1.3).add(I.z.mul(31)), t.mul(1.6)));
    const small: N = mx_noise_float(vec3(I.w.mul(1.5).add(t.mul(7)).add(big.mul(0.8)), I.x.mul(4.2).add(big.mul(1.4)).add(I.z.mul(57)), t.mul(3.1)));
    const torn: N = u.mul(0.9).add(0.28);
    const d: N = x.oneMinus().add(big.mul(0.75).add(small.mul(0.5)).mul(torn)).sub(u.mul(0.42)).sub(S.y.mul(1.15));
    const body: N = smoothstep(0.02, 0.5, d).mul(smoothstep(1, 0.8, x)).mul(smoothstep(1, 0.72, u));
    // (Threads of heat run through it, dark between them.)
    const heat: N = clamp(d.sub(0.12).add(small.mul(0.55)).mul(u.mul(0.75).oneMinus()).mul(S.y.mul(0.6).oneMinus()), 0, 1);
    const v = (k: THREE.Color): N => vec3(k.r, k.g, k.b);
    const col: N = mix(mix(v(c.deep), v(c.tint), smoothstep(0.08, 0.45, heat)), v(c.core), smoothstep(0.66, 1, heat).pow(1.5));
    m.colorNode = col.mul(S.x.max(0.6));
    m.opacityNode = body.mul(smoothstep(0, 0.35, heat).mul(0.55).add(0.4)).mul(S.x.min(1));
    m.fog = true;
    m.name = name;
    return m;
  }

  /** A new frame: nothing written yet. t: seconds, for the flow. */
  begin(camera: THREE.Camera, t: number): void {
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    this.uT.value = t;
    this.n = this.ni = 0;
  }

  /** Writes the ribbon in pts[0..n), turned to the camera: how bright it is and how far burnt out (0..1). */
  ribbon(n: number, seed: number, bright: number, out = 0): void {
    if (n < 2 || bright <= 0.01 || out >= 1 || this.n + n > this.cap) return;
    const P = this.pos.array as Float32Array, I = this.inf.array as Float32Array, S = this.str.array as Float32Array, X = this.idx.array as Uint32Array;
    const { tan, side } = this, first = this.n;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i];
      tan.copy(this.pts[Math.min(n - 1, i + 1)]).sub(this.pts[Math.max(0, i - 1)]);
      side.copy(this.cam).sub(p).cross(tan);
      const l = side.length();
      side.multiplyScalar(l > 1e-6 ? this.wid[i] / l : 0);
      const o = this.n * 6, q = this.n * 8, s = this.n * 4;
      P[o] = p.x - side.x; P[o + 1] = p.y - side.y; P[o + 2] = p.z - side.z;
      P[o + 3] = p.x + side.x; P[o + 4] = p.y + side.y; P[o + 5] = p.z + side.z;
      I[q] = -1; I[q + 4] = 1;
      I[q + 1] = I[q + 5] = this.down[i];
      I[q + 2] = I[q + 6] = seed;
      I[q + 3] = I[q + 7] = this.run[i];
      S[s] = S[s + 2] = bright;
      S[s + 1] = S[s + 3] = out;
      this.n++;
      if (i) {
        const a = (first + i - 1) * 2;
        X[this.ni++] = a; X[this.ni++] = a + 1; X[this.ni++] = a + 2;
        X[this.ni++] = a + 2; X[this.ni++] = a + 1; X[this.ni++] = a + 3;
      }
    }
  }

  /** Hands what was written to the drawing. */
  end(): void {
    this.geom.setDrawRange(0, this.ni);
    this.mesh.visible = this.ni > 0;
    if (this.ni) for (const [a, k] of [[this.pos, this.n * 6], [this.inf, this.n * 8], [this.str, this.n * 4], [this.idx, this.ni]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, k);
      a.needsUpdate = true;
    }
  }
}
