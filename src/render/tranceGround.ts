/**
 * Trance Song on the ground: the pattern of a great moth's wings pressed into the grass and lined with light, and the
 * rings of light its wingbeats send out. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { across } from './callGround';
import { eyeLight, wingEye } from './moths';
import { bodyPrint, wingsGeometry } from './mothShape';
import { TRANCE_LOOK, lookColour, lookNum } from './spellLooks';
import { Sheet, type Ground } from './swarmGround';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, float, fract, length, max, mix, mx_noise_float, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const col = (k: string): N => { const v = lookColour(TRANCE_LOOK[k]); return vec3(v.r, v.g, v.b); };
export const RINGS_HALF = 11;

/** The wings, laid on the ground point by point. */
class Print {
  readonly mesh: THREE.Mesh;
  /** drawn 0..1, bright, day, how far across (m). */
  readonly k: N = uniform(new THREE.Vector4());
  readonly t: N = uniform(0);
  private readonly flat: Float32Array;
  private last = new THREE.Vector3(1e9, 0, 0);
  constructor(name: string, private readonly ground: Ground) {
    const g = mergeGeometries([wingsGeometry(16, 40), bodyPrint(3, 28)])!;
    this.flat = (g.attributes.position.array as Float32Array).slice();
    g.setAttribute('aP', new THREE.BufferAttribute(this.flat.slice(), 3));
    (g.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const K: N = varying(attribute('kind', 'vec4')), P: N = varying(attribute('aP', 'vec3'));
    const all: N = Fn(() => {
      const r: N = K.y, q: N = vec2(abs(P.x), P.z).toVar(), k: N = this.k, night: N = k.z.oneMinus();
      const wave: N = r.add(sin(K.z.mul(38).add(K.x.mul(2))).mul(0.016)).add(mx_noise_float(vec3(q.mul(14), 5)).mul(0.02)).toVar(), line = (at: number, wide: number): N => smoothstep(wide, wide * 0.3, abs(wave.sub(at)));
      // Drawn from the body outward; where it is being drawn it burns white.
      const from: N = length(q), on: N = smoothstep(0, 0.08, k.x.mul(1.35).sub(from)), fresh: N = on.mul(smoothstep(0.14, 0, k.x.mul(1.35).sub(from))).mul(smoothstep(1, 0.8, k.x));
      const E: N = wingEye(K.x, q, this.t.mul(0.5)).toVar();
      const beat: N = sin(K.z.mul(30).add(r.mul(9)).sub(this.t.mul(3))).mul(0.25).add(0.8);
      const vein: N = smoothstep(0.075, 0.015, abs(fract(K.z.mul(11)).sub(0.5)).mul(r)).mul(smoothstep(0.12, 0.3, r)).mul(smoothstep(0.8, 0.76, r));
      const lines: N = max(max(line(0.975, 0.022), line(0.8, 0.018)), max(line(0.42, 0.012), vein.mul(0.55))).mul(E.w.oneMinus()).toVar();
      const scales: N = mx_noise_float(vec3(q.mul(24), 3)).mul(0.5).add(0.6);
      const light: N = mix(col('glowColour'), col('silverColour'), lines.mul(0.4)).mul(lines).mul(beat).add(eyeLight(E).mul(0.7)).add(col('silverColour').mul(fresh.mul(lines.mul(0.7).add(0.12))));
      // (The grass between lies flat and dark, dusted violet.)
      const shade: N = max(lines.mul(0.55), scales.mul(0.52).mul(smoothstep(1, 0.9, r)).add(E.z.mul(E.w).mul(0.45))).mul(on).mul(k.y);
      return vec4(light.mul(lookNum(TRANCE_LOOK, 'print')).mul(mix(float(0.5), float(1), k.z)).add(col('glowColour').mul(scales.mul(night.mul(-0.105).add(0.15)))).mul(on).mul(k.y), shade.min(0.85));
    })();
    m.colorNode = all.xyz; m.opacityNode = all.w; m.fog = false; m.name = name;
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 4; this.mesh.name = name;
  }
  lay(at: THREE.Vector3, fwd: THREE.Vector3, half: number): void {
    this.mesh.visible = true;
    if (this.last.distanceToSquared(at) < 1e-4) return;
    this.last.copy(at);
    const up = at.clone().normalize(), s = up.clone().cross(fwd).normalize(), f = s.clone().cross(up), P = this.mesh.geometry.attributes.position as THREE.BufferAttribute, q = new THREE.Vector3(), F = this.flat;
    this.mesh.position.copy(at);
    for (let i = 0; i < P.count; i++) {
      q.copy(at).addScaledVector(s, F[i * 3] * half).addScaledVector(f, (F[i * 3 + 2] + 0.2) * half).normalize();
      q.multiplyScalar(R + Math.max(0, this.ground(q.x, q.y, q.z)) + 0.09).sub(at);
      P.setXYZ(i, q.x, q.y, q.z);
    }
    P.needsUpdate = true;
  }
}

export class TranceGround {
  readonly group = new THREE.Group();
  private readonly prints: Print[] = [];
  private readonly rings: Sheet[] = [];
  constructor(ground: Ground, count: number) {
    this.group.name = 'trance-ground';
    for (let i = 0; i < count; i++) {
      const print = new Print('trance-print', ground);
      // k: how far out each of the three rings is (m; 0: none). Their strength goes with it.
      const paint = (P: N, k: N, t: N): N => Fn(() => {
        const r: N = length(P).toVar(), a: N = atan(P.y, P.x).toVar();
        let light: N = float(0);
        for (const [i, ch] of ['x', 'y', 'z'].entries()) {
          const at: N = k[ch], w: N = r.add(sin(a.mul(8 + i * 3).add(t.mul(2))).mul(0.12)).sub(at), there: N = smoothstep(0, 0.6, at).mul(smoothstep(RINGS_HALF - 0.5, 4, at));
          light = light.add(smoothstep(0.16, 0.02, abs(w)).add(smoothstep(-2.2, 0, w).mul(smoothstep(0.05, 0, w)).mul(0.3).mul(mx_noise_float(vec3(P.mul(3), t)).mul(0.6).add(0.7))).mul(there));
        }
        light = light.min(1.4);
        return vec4(mix(col('glowColour'), col('silverColour'), light.mul(0.6)).mul(light).mul(lookNum(TRANCE_LOOK, 'ring')).mul(k.w), light.mul(0.4).mul(k.w).min(0.8));
      })();
      const s = new Sheet('trance-rings', RINGS_HALF, 0.1, paint, ground, 30);
      this.prints.push(print); this.rings.push(s);
      this.group.add(s.mesh, print.mesh);
    }
  }
  begin(warm: boolean): void { for (const x of [...this.prints, ...this.rings]) x.mesh.visible = warm; }
  put(i: number, at: THREE.Vector3, fwd: THREE.Vector3, half: number, p: { drawn: number; k: number }, rings: readonly number[], day: number, t: number): void {
    const P = this.prints[i], S = this.rings[i];
    if (!P) return;
    if (p.k > 0.01) { P.k.value.set(p.drawn, p.k, day, half); P.t.value = t % 1000; P.lay(at, fwd, half); }
    if (rings.some((r) => r > 0)) { S.k.value.set(rings[0], rings[1], rings[2], 0.55 + 0.45 * day); S.t.value = t % 1000; S.lay(at); }
  }
}
void across;
