/**
 * Shadow Host's shapes in the air: the small black moon with its ring of cold fire, and the hands that reach up out of
 * the glass. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HOST_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cameraPosition, cos, cross, dot, float, length, max, mix, mx_noise_float, normalize, pow, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const col = (k: string): N => { const v = lookColour(HOST_LOOK[k]); return vec3(v.r, v.g, v.b); };

/** The black moon: a square that faces the camera. */
export class BlackMoon {
  readonly mesh: THREE.Mesh;
  /** way (-1..1), there (0..1), time, day. */
  private readonly k: N = uniform(new THREE.Vector4());
  constructor() {
    const g = new THREE.PlaneGeometry(2, 2), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const P: N = varying(attribute('position', 'vec3'));
    const all: N = Fn(() => {
      const q: N = P.xy.toVar(), r: N = length(q).toVar(), a: N = atan(q.y, q.x).toVar(), k: N = this.k, t: N = k.z, M = 0.27;
      const dir: N = q.div(max(r, 1e-4)), n1: N = mx_noise_float(vec3(dir.mul(2.3), t.mul(0.12))).toVar(), n2: N = mx_noise_float(vec3(dir.mul(8), t.mul(0.3).sub(r.mul(1.2)))).toVar(), n3: N = mx_noise_float(vec3(dir.mul(21), t.mul(0.2).sub(r.mul(2)))).toVar();
      const out: N = max(r.sub(M), 0), reach: N = n1.mul(0.3).add(0.36).max(0.1);
      // Streamers of cold fire: long and short, fine as hair, brightest at the brim.
      const hair: N = n2.mul(0.7).add(n3.mul(0.65)).add(0.75).clamp(0.05, 2), rays: N = pow(smoothstep(reach.mul(1.75), 0, out), 2.6).mul(hair);
      const brim: N = smoothstep(0.03, 0, abs(r.sub(M + 0.006))).mul(n2.mul(0.5).add(1)), glow: N = pow(smoothstep(0.73, 0, out), 3).mul(0.32);
      // (While it slides over, only the side it has not yet covered burns.)
      const side: N = smoothstep(-1.1, 0.2, dot(dir, vec2(k.x, 0.25)).mul(abs(k.x).mul(2.4)).add(abs(k.x).oneMinus().mul(1.4)).sub(0.2));
      const bead: N = pow(smoothstep(0.2, 0, length(q.sub(vec2(k.x.mul(0.2).add(0.17), 0.21).normalize().mul(M + 0.01)))), 2).mul(sin(t.mul(3.1)).mul(0.2).add(0.9));
      const fire: N = mix(col('lightColour'), col('coreColour'), smoothstep(0.35, 1.2, brim.add(rays))).mul(brim.mul(2.6).add(rays.mul(1.15)).add(glow).add(bead.mul(2.4))).mul(side).mul(k.y);
      const round: N = smoothstep(M + 0.004, M - 0.004, r).toVar(), disc: N = round.mul(smoothstep(0, 0.3, k.y)), shade: N = max(disc, smoothstep(0.75, 0, out).mul(0.3).mul(k.y).mul(k.w));
      void a;
      return vec4(fire.mul(lookNum(HOST_LOOK, 'corona')).mul(round.oneMinus()).add(col('darkColour').mul(disc.mul(0.6))), shade.min(1));
    })();
    m.colorNode = all.xyz; m.opacityNode = all.w; m.fog = false; m.name = 'host-moon';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 9; this.mesh.name = 'host-moon';
  }
  put(at: THREE.Vector3, camera: THREE.Camera, size: number, way: number, there: number, day: number, t: number): void {
    this.mesh.visible = there > 0.004;
    this.mesh.position.copy(at);
    camera.getWorldQuaternion(this.mesh.quaternion);
    this.mesh.scale.setScalar(size);
    this.k.value.set(way, there, t % 1000, day);
  }
}

/** One arm, bent at the wrist as if holding an edge: its elbow deep below, the palm at 0, fingers along +z (m). */
function armShape(): THREE.BufferGeometry {
  const tube = (P: number[][], round: number, steps: number): THREE.BufferGeometry => {
    const c = new THREE.CatmullRomCurve3(P.map(([x, y, z]) => new THREE.Vector3(x, y, z))), g = new THREE.TubeGeometry(c, steps, 1, round, false), pos = g.attributes.position as THREE.BufferAttribute, q = new THREE.Vector3(), m = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) {
      c.getPointAt(i / steps, m);
      const f = (i / steps) * (P.length - 1), a = Math.min(P.length - 2, Math.floor(f)), wide = P[a][3] + (P[a + 1][3] - P[a][3]) * (f - a);
      for (let j = 0; j <= round; j++) { const n = i * (round + 1) + j; q.fromBufferAttribute(pos, n).sub(m).multiplyScalar(wide).add(m); pos.setXYZ(n, q.x, q.y, q.z); }
    }
    g.deleteAttribute('uv');
    return g;
  };
  const parts = [tube([[0, -1.15, -0.3, 0.052], [0, -0.7, -0.26, 0.056], [0, -0.25, -0.17, 0.045], [0, 0.0, -0.075, 0.032], [0, 0.045, -0.01, 0.03]], 9, 16)];
  parts.push(tube([[-0.035, 0.045, -0.02, 0.02], [-0.03, 0.045, 0.06, 0.024], [-0.028, 0.03, 0.1, 0.012]], 7, 6), tube([[0.035, 0.045, -0.02, 0.02], [0.03, 0.045, 0.06, 0.024], [0.028, 0.03, 0.1, 0.012]], 7, 6), tube([[0, 0.05, -0.02, 0.026], [0, 0.052, 0.06, 0.026], [0, 0.035, 0.1, 0.014]], 7, 6));
  for (const [x, s, long] of [[-0.05, -0.028, 0.15], [-0.018, -0.008, 0.18], [0.016, 0.012, 0.17], [0.048, 0.034, 0.13]]) parts.push(tube([[x, 0.045, 0.075, 0.013], [x + s * 0.5, 0.075, 0.075 + long * 0.4, 0.0125], [x + s, 0.045, 0.075 + long * 0.8, 0.011], [x + s * 1.1, 0.0, 0.075 + long, 0.006]], 6, 9));
  parts.push(tube([[-0.05, 0.035, 0.0, 0.016], [-0.105, 0.045, 0.045, 0.014], [-0.125, 0.015, 0.1, 0.008]], 6, 7));
  return mergeGeometries(parts)!;
}

export interface Hand { at: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; mirror: number; rise: number; grip: number; k: number }
/** The hands. */
export class Hands {
  readonly mesh: THREE.Mesh;
  private readonly data: Float32Array;
  private readonly buf: THREE.InstancedInterleavedBuffer;
  private readonly geom = new THREE.InstancedBufferGeometry();
  private n = 0;
  constructor(private readonly cap: number) {
    const s = armShape(), g = this.geom;
    g.index = s.index;
    for (const k of ['position', 'normal']) g.setAttribute(k, s.attributes[k]);
    this.data = new Float32Array(cap * 12);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, 12);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    ['hA', 'hB', 'hC'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide });
    // hA: where, how there; hB: up, how far it has come down; hC: forward times 1 (left) or -1 (right).
    const A: N = attribute('hA', 'vec4'), B: N = attribute('hB', 'vec4'), C: N = attribute('hC', 'vec4'), P: N = attribute('position', 'vec3'), Nn: N = attribute('normal', 'vec3'), vN: N = varying(vec3(0, 1, 0), 'hostHandN'), vX: N = varying(vec3(0, 0, 0), 'hostHandX'), K: N = varying(A.w), Y: N = varying(P);
    m.positionNode = Fn(() => {
      const a: N = B.w.oneMinus().mul(-1.15), c: N = cos(a), s: N = sin(a), turn = (v: N): N => vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c)));
      // (It turns about the elbow: raised, it stands straight up with its fingers spread.)
      const p: N = turn(P.sub(vec3(0, -0.45, -0.22))).add(vec3(0, -0.45, -0.22)).mul(vec3(C.w, 1, 1)), n: N = turn(Nn).mul(vec3(C.w, 1, 1));
      const side: N = cross(B.xyz, C.xyz);
      vN.assign(side.mul(n.x).add(B.xyz.mul(n.y)).add(C.xyz.mul(n.z)));
      const at: N = A.xyz.add(side.mul(p.x)).add(B.xyz.mul(p.y)).add(C.xyz.mul(p.z)).toVar();
      vX.assign(at);
      return at;
    })();
    const rim: N = pow(abs(dot(normalize(vN), normalize(cameraPosition.sub(vX)))).oneMinus(), 2), wet: N = smoothstep(0.35, 0.75, mx_noise_float(vec3(Y.mul(vec3(14, 5, 14)))).add(0.35));
    m.colorNode = col('darkColour').add(col('rimColour').mul(rim.mul(lookNum(HOST_LOOK, 'shadeRim') * 1.4))).add(col('lightColour').mul(rim.mul(wet).mul(0.35)));
    m.opacityNode = K;
    m.fog = true; m.name = 'host-hands';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 10; this.mesh.name = 'host-hands';
    void vec4; void float;
  }
  begin(): void { this.n = 0; }
  put(h: Hand): void {
    if (this.n >= this.cap) return;
    const at = h.at.clone().addScaledVector(h.up, (h.rise - 1) * 1.05);
    this.data.set([at.x, at.y, at.z, h.k, h.up.x, h.up.y, h.up.z, h.grip, h.fwd.x, h.fwd.y, h.fwd.z, h.mirror], this.n++ * 12);
  }
  end(warm: boolean): void { this.geom.instanceCount = warm ? Math.max(1, this.n) : this.n; this.mesh.visible = warm || this.n > 0; this.buf.needsUpdate = true; }
}
