/**
 * The wind made visible (Whirlwind): long thin ribbons that stream off the Shaman as she spins, race over the ground to
 * the spot, and wind up round the storm like ropes. Each is a strip that turns to the eye. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mistTint } from './mistLight';
import { WIND_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, float, mix, mx_noise_float, smoothstep, uniform, varying, vec3, vec4 } = tsl as any;

const ALONG = 34;

export class WindRibbons {
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  private readonly info: THREE.BufferAttribute;
  private readonly t: N = uniform(0);
  private readonly light: N = uniform(1);
  private n = 0;
  private readonly p = Array.from({ length: ALONG + 1 }, () => new THREE.Vector3());
  private readonly d = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(private readonly cap: number) {
    const V = cap * (ALONG + 1) * 2, index: number[] = [], g = new THREE.BufferGeometry();
    for (let k = 0; k < cap; k++) for (let i = 0; i < ALONG; i++) { const a = (k * (ALONG + 1) + i) * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.pos = new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.info = new THREE.BufferAttribute(new Float32Array(V * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    g.setAttribute('position', this.pos); g.setAttribute('aI', this.info); g.setIndex(index);
    // I: along it (m), across (-1..1), how much of it there is, its own number.
    const c = lookColour(WIND_LOOK.ribbonColour), I: N = varying(attribute('aI', 'vec4'));
    const paint: N = Fn(() => {
      const run: N = I.x.sub(this.t.mul(9)), n: N = mx_noise_float(vec3(run.mul(0.35), I.y.mul(2.6), I.w.mul(37))), fine: N = mx_noise_float(vec3(run.mul(0.9), I.y.mul(7), I.w.mul(11).add(5)));
      const body: N = smoothstep(1, 0.25, abs(I.y).add(n.mul(0.35))), hair: N = smoothstep(0.05, 0.5, fine).mul(0.75).add(0.25);
      const a: N = body.mul(hair).mul(I.z).mul(mix(float(lookNum(WIND_LOOK, 'ribbonNight')), float(lookNum(WIND_LOOK, 'ribbon')), smoothstep(0.1, 0.5, this.light))).clamp(0, 1);
      return vec4(vec3(c.r, c.g, c.b).mul(mistTint(this.light)).mul(a), a.mul(0.75));
    })();
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.colorNode = paint.xyz; m.opacityNode = paint.w; m.fog = false; m.name = 'wind-ribbons';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 12; this.mesh.name = 'wind-ribbons';
  }

  begin(dt: number, light: number): void { this.t.value = (this.t.value + dt) % 900; this.light.value = light; this.n = 0; }

  /** One ribbon: its line for u 0 (tail) .. 1 (head), half its width (m), and how much of it there is along it. */
  add(eye: THREE.Vector3, seed: number, half: number, line: (u: number, out: THREE.Vector3) => void, there: (u: number) => number): void {
    if (this.n >= this.cap) return;
    const base = this.n++ * (ALONG + 1) * 2, p = this.p;
    for (let i = 0; i <= ALONG; i++) line(i / ALONG, p[i]);
    let far = 0;
    for (let i = 0; i <= ALONG; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(ALONG, i + 1)], u = i / ALONG;
      if (i) far += p[i].distanceTo(p[i - 1]);
      this.d.copy(b).sub(a);
      this.s.copy(eye).sub(p[i]).cross(this.d).normalize().multiplyScalar(half * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7));
      const k = there(u) * Math.min(1, u * 5) * Math.min(1, (1 - u) * 7);
      for (const e of [0, 1]) {
        const v = base + i * 2 + e, w = e * 2 - 1;
        this.pos.setXYZ(v, p[i].x + this.s.x * w, p[i].y + this.s.y * w, p[i].z + this.s.z * w);
        this.info.setXYZW(v, far, w, k, seed);
      }
    }
  }

  end(warm: boolean): void {
    this.mesh.geometry.setDrawRange(0, Math.max(1, this.n) * ALONG * 6);
    this.mesh.visible = this.n > 0 || warm;
    if (this.n) this.pos.needsUpdate = this.info.needsUpdate = true;
  }
}
