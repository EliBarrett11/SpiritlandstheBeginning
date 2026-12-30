/**
 * Strands of light (step 162, on its own since step 164): one mesh of ribbons built afresh each frame, for the spells that
 * draw with them (Trance Song, War Fever and after). A ribbon is a bright thin core in a soft glow with beats of light
 * running along it; it faces the camera, or lies on the ground. The owner fills pts / wid / str and calls ribbon().
 * Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, exp, float, int, mix, sin, uniform, uniformArray, varying, vec3 } = tsl as any;

export interface StrandLook { core: THREE.Color; glow: THREE.Color; deep: THREE.Color; coreK: number; glowK: number; /** How fast the beats run. */ pace?: number; /** Step 258: colours to choose from by the whole part of a ribbon's seed (in place of glow and deep). */ hues?: readonly THREE.Color[] }

export class Strands {
  /** One ribbon being built: points, half widths (m), strengths 0..1. */
  readonly pts: THREE.Vector3[] = Array.from({ length: 128 }, () => new THREE.Vector3());
  readonly wid = new Float32Array(128);
  readonly str = new Float32Array(128);
  readonly mesh: THREE.Mesh;
  /** Points written this frame. */
  n = 0;
  private ni = 0;
  private readonly geom = new THREE.BufferGeometry();
  private readonly pos: THREE.BufferAttribute;
  /** Across (-1..1), strength, metres along, seed. */
  private readonly inf: THREE.BufferAttribute;
  private readonly idx: THREE.BufferAttribute;
  private readonly uT = uniform(0);
  private readonly cam = new THREE.Vector3();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  constructor(name: string, look: StrandLook, private readonly cap: number) {
    this.pos = new THREE.BufferAttribute(new Float32Array(cap * 2 * 3), 3);
    this.inf = new THREE.BufferAttribute(new Float32Array(cap * 2 * 4), 4);
    this.idx = new THREE.BufferAttribute(new Uint32Array(cap * 6), 1);
    for (const a of [this.pos, this.inf, this.idx]) a.setUsage(THREE.DynamicDrawUsage);
    this.geom.setAttribute('position', this.pos);
    this.geom.setAttribute('tI', this.inf);
    this.geom.setIndex(this.idx);
    this.geom.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geom, this.material(name, look));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.mesh.name = name;
  }

  private material(name: string, look: StrandLook): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const I: N = varying(attribute('tI', 'vec4'));
    const x: N = I.x.abs();
    const core: N = exp(x.mul(x).mul(-90)), halo: N = x.mul(x).oneMinus().max(0).pow(2.2);
    // Beats of light running along it, no two strands together.
    const beat: N = sin(I.z.mul(2.6).sub(this.uT.mul(7 * (look.pace ?? 1))).add(I.w.mul(40))).mul(0.5).add(0.5);
    const beat2: N = sin(I.z.mul(6.1).sub(this.uT.mul(11 * (look.pace ?? 1))).add(I.w.mul(91))).mul(0.5).add(0.5);
    const b: N = beat.mul(beat).mul(0.7).add(beat2.mul(0.3));
    const { core: c, glow: g, deep: d } = look;
    const hue: N | null = look.hues ? vec3(uniformArray(look.hues.map((h) => new THREE.Vector3(h.r, h.g, h.b)), 'vec3').element(int(I.w.add(0.001)))) : null;
    const glow: N = hue ? hue.mul(b.mul(0.65).add(0.35)) : mix(vec3(d.r, d.g, d.b), vec3(g.r, g.g, g.b), b);
    m.colorNode = mix(glow.mul(look.glowK), (hue ? mix(hue, vec3(c.r, c.g, c.b), 0.55) : vec3(c.r, c.g, c.b)).mul(look.coreK), core.mul(b.mul(0.75).add(0.1)));
    m.opacityNode = core.mul(b.mul(0.6).add(0.25)).add(halo.mul(b.mul(0.42).add(0.38))).mul(I.y).min(float(1));
    m.fog = true;
    m.name = name;
    return m;
  }

  /** A new frame: nothing written yet. t: seconds, for the beats. */
  begin(camera: THREE.Camera, t: number): void {
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    this.uT.value = t;
    this.n = this.ni = 0;
  }

  /** Writes the ribbon in pts[0..n): facing the camera, or (flat) lying on the ground. */
  ribbon(n: number, seed: number, flat = false): void {
    if (n < 2 || this.n + n > this.cap) return;
    const P = this.pos.array as Float32Array, I = this.inf.array as Float32Array, X = this.idx.array as Uint32Array;
    const tan = this.v1, side = this.v2, first = this.n;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i];
      tan.copy(this.pts[Math.min(n - 1, i + 1)]).sub(this.pts[Math.max(0, i - 1)]);
      if (i) along += p.distanceTo(this.pts[i - 1]);
      if (flat) side.copy(p);
      else side.copy(this.cam).sub(p);
      side.cross(tan);
      const l = side.length();
      side.multiplyScalar(l > 1e-6 ? this.wid[i] / l : 0);
      const o = this.n * 6, q = this.n * 8;
      P[o] = p.x - side.x; P[o + 1] = p.y - side.y; P[o + 2] = p.z - side.z;
      P[o + 3] = p.x + side.x; P[o + 4] = p.y + side.y; P[o + 5] = p.z + side.z;
      I[q] = -1; I[q + 4] = 1;
      I[q + 1] = I[q + 5] = this.str[i];
      I[q + 2] = I[q + 6] = along;
      I[q + 3] = I[q + 7] = seed;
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
    if (this.ni) for (const [a, k] of [[this.pos, this.n * 6], [this.inf, this.n * 8], [this.idx, this.ni]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, k);
      a.needsUpdate = true;
    }
  }
}
