/**
 * The spear the storm throws (Sky Spear): lightning in the shape of a hunter's spear. A twisted shaft, bindings, a long
 * carved leaf of a head with barbs and a hole through it, and feathers streaming behind the head. Its tip is at 0, it lies
 * along +y to its end. White-hot inside, violet at its edges, light running down it. And the two halves of a tree split by
 * it. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DRAWN, SPEAR_M } from './spearRun';
import { SPEAR_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, dot, float, max, mix, mx_noise_float, normalWorld, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, uniform, varying, vec3 } = tsl as any;

const HEAD = 2.1;
/** (Drawn a little larger than the storm's other sizes: it is what one looks at.) */
export const SPEAR_DRAWN = DRAWN * 1.15;
export function spearGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, kind: number): void => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); q.computeVertexNormals(); q.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count).fill(kind), 1)); parts.push(q); };
  // The shaft: two strands wound round each other, thinner toward the end.
  for (const s of [0, Math.PI]) {
    const pts = Array.from({ length: 60 }, (_, i) => { const k = i / 59, a = s + k * 26, r = 0.085 * (1 - 0.6 * k); return new THREE.Vector3(Math.cos(a) * r, HEAD * 0.8 + (SPEAR_M - HEAD * 0.8) * k, Math.sin(a) * r); });
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 110, 0.1, 7), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const k = Math.max(0, (p.getY(i) - 6) / (SPEAR_M - 6)); p.setX(i, p.getX(i) * (1 - 0.75 * k)); p.setZ(i, p.getZ(i) * (1 - 0.75 * k)); }
    add(g, 0);
  }
  // The head: a leaf, edged, with two barbs a side and an eye through it.
  const half: [number, number][] = [[0, 0], [0.16, 0.42], [0.36, 1], [0.42, 1.36], [0.3, 1.62], [0.56, 1.98], [0.22, 1.86], [0.2, 2.06], [0.38, 2.36], [0.11, 2.2], [0.1, 2.44]];
  const leaf = new THREE.Shape();
  half.forEach(([x, y], i) => (i ? leaf.lineTo(x, y) : leaf.moveTo(x, y)));
  for (const [x, y] of [...half].reverse()) leaf.lineTo(-x, y);
  const eye = new THREE.Path(); eye.absellipse(0, 1.28, 0.1, 0.2, 0, Math.PI * 2, true, 0); leaf.holes.push(eye);
  const h = new THREE.ExtrudeGeometry(leaf, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.05, bevelOffset: -0.05, bevelSegments: 2 }); h.translate(0, 0, -0.025);
  add(h, 1);
  for (const y of [2.42, 2.56, 2.7, 2.84, 5.4, 5.52]) add(new THREE.TorusGeometry(0.19, 0.055, 6, 14).rotateX(Math.PI / 2).translate(0, y, 0), 2);
  // Feathers bound behind the head, swept back along the shaft.
  for (let i = 0; i < 7; i++) {
    const g = new THREE.PlaneGeometry(1, 1, 4, 8), p = g.attributes.position as THREE.BufferAttribute, len = 1.5 + 0.5 * ((i * 0.618) % 1);
    for (let k = 0; k < p.count; k++) { const v = p.getY(k) + 0.5, x = p.getX(k); p.setXYZ(k, x * 0.3 * Math.sin(Math.PI * (0.08 + 0.88 * v ** 0.8)), 2.85 + v * len, 0.2 + 0.5 * v ** 1.5 + 0.12 * Math.abs(x)); }
    add(g.rotateY((i / 7) * Math.PI * 2), 3);
  }
  return mergeGeometries(parts)!;
}

export class Spears {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; k: N; t: N }[] = [];

  constructor(count: number) {
    const g = spearGeometry(), c = (n: string): N => { const v = lookColour(SPEAR_LOOK[n]); return vec3(v.r, v.g, v.b); };
    for (let i = 0; i < count; i++) {
      const k: N = uniform(0), t: N = uniform(0), m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide });
      const K: N = varying(attribute('aK', 'float')), P: N = varying(positionGeometry);
      m.positionNode = Fn(() => {
        const p: N = positionGeometry, f: N = smoothstep(2.85, 4.8, p.y).mul(smoothstep(2.5, 2.9, attribute('aK', 'float')));
        // The feathers stream and flutter.
        return p.add(vec3(sin(t.mul(23).add(p.y.mul(3))), 0, sin(t.mul(29).add(p.y.mul(4)))).mul(f.mul(0.13)));
      })();
      m.colorNode = Fn(() => {
        const face: N = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld)))).toVar(), run: N = mx_noise_float(vec3(P.x.mul(5), P.y.mul(1.7).add(t.mul(14)), P.z.mul(5))).mul(0.5).add(0.5).toVar();
        const cut: N = smoothstep(0.5, 1.5, K).mul(smoothstep(1.5, 1.4, K)), feather: N = smoothstep(2.5, 2.9, K);
        // The head's carving: chevrons cut into its faces, darker, with light in them.
        const chev: N = smoothstep(0.2, 0.05, abs(P.y.sub(abs(P.x).mul(1.1)).mul(4.2).fract().sub(0.5))).mul(cut).mul(smoothstep(0.7, 0.95, face));
        const barb: N = sin(P.y.mul(75)).mul(0.12).add(0.75), hot: N = pow(face, 1.6).mul(run.mul(0.7).add(0.55)).mul(mix(float(1), barb.mul(0.95), feather)).toVar();
        return mix(c('deepColour').mul(1.1), c('glowColour').mul(1.7), smoothstep(0, 0.4, hot)).add(c('coreColour').mul(max(hot.sub(0.32), 0).mul(lookNum(SPEAR_LOOK, 'spearGlow')))).mul(chev.mul(0.72).oneMinus());
      })();
      m.opacityNode = k;
      m.fog = false;
      m.name = 'sky-spear-shape';
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 9; mesh.name = 'sky-spear-shape';
      this.group.add(mesh);
      this.all.push({ mesh, k, t });
    }
  }
  begin(t: number): void { for (const s of this.all) { s.mesh.visible = false; s.t.value = t; } }
  put(i: number, tip: THREE.Vector3, dir: THREE.Vector3, k: number, eye: THREE.Vector3): void {
    const s = this.all[i];
    if (!s || k <= 0.01) return;
    s.mesh.position.copy(tip);
    // (The flat of its head toward who looks.)
    const y = back.copy(dir).negate(), z = eye.clone().sub(tip); z.addScaledVector(y, -z.dot(y)).normalize();
    s.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
    s.mesh.scale.setScalar((0.4 + 0.6 * k) * SPEAR_DRAWN);
    s.k.value = k;
    s.mesh.visible = true;
  }
}
const Y = new THREE.Vector3(0, 1, 0), back = new THREE.Vector3();

/**
 * A roof blown open: rafters and bundles of thatch torn up and outwards round the smoke hole, burnt black, their ends
 * still glowing, round a mouth of embers. It stands on the roof while the building does.
 */
export class BrokenRoofs {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; heat: N; t: number; stands: () => boolean }[] = [];
  private next = 0;
  constructor(count: number, private readonly life: number) {
    const P: number[] = [], K: number[] = [], h = (k: number): number => { const v = Math.sin(k * 127.1 + 3.7) * 43758.5453; return v - Math.floor(v); };
    const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ka: number, kb: number, kc: number): void => { for (const p of [a, b, c]) P.push(p.x, p.y, p.z); K.push(ka, kb, kc); };
    // aK: 0 at the foot .. 1 at the torn end; 2..3 = the mouth (3 in its middle).
    const n = 44;
    for (let i = 0; i < n; i++) {
      const pole = i % 4 === 0, a = ((i + h(i) * 0.7) / n) * Math.PI * 2, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-out.z, 0, out.x);
      const r0 = 0.95 + h(i + 50) * 0.25, long = pole ? 1.1 + h(i + 90) * 0.7 : 0.55 + h(i + 90) * 0.6, lean = 0.35 + h(i + 130) * 0.55, w = pole ? 0.06 : 0.13 + h(i + 170) * 0.1;
      const foot = out.clone().multiplyScalar(r0).setY(-0.5), dir = out.clone().multiplyScalar(Math.cos(lean)).setY(Math.sin(lean) + 0.35).addScaledVector(side, (h(i + 210) - 0.5) * 0.5).normalize(), thick = dir.clone().cross(side).multiplyScalar(pole ? 0.06 : 0.035);
      const mid = foot.clone().addScaledVector(dir, long * 0.6), end = foot.clone().addScaledVector(dir, long).add(new THREE.Vector3(0, pole ? 0 : -0.1, 0));
      const ring = (c: THREE.Vector3, k: number): THREE.Vector3[] => [c.clone().addScaledVector(side, w * k), c.clone().add(thick), c.clone().addScaledVector(side, -w * k), c.clone().sub(thick)];
      const A = ring(foot, 1), B = ring(mid, pole ? 0.9 : 1.15);
      for (let q = 0; q < 4; q++) { const q1 = (q + 1) % 4; tri(A[q], A[q1], B[q1], 0, 0, 0.6); tri(A[q], B[q1], B[q], 0, 0.6, 0.6); tri(B[q], B[q1], end, 0.6, 0.6, 1); }
    }
    const m = 20, rim = (k: number): THREE.Vector3 => { const a = (k / m) * Math.PI * 2, r = 1.02 + h((k % m) + 300) * 0.22; return new THREE.Vector3(Math.cos(a) * r, 0.1, Math.sin(a) * r); };
    for (let k = 0; k < m; k++) tri(new THREE.Vector3(0, 0.36, 0), rim(k + 1), rim(k), 3, 2, 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 1)); g.computeVertexNormals();
    const c = (nm: string): N => { const v = lookColour(SPEAR_LOOK[nm]); return vec3(v.r, v.g, v.b); };
    for (let i = 0; i < count; i++) {
      const heat: N = uniform(0), mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide }), k: N = varying(attribute('aK', 'float')), Q: N = positionGeometry;
      const grain: N = mx_noise_float(Q.mul(vec3(9, 5, 9))).toVar(), mouth: N = smoothstep(1.5, 2, k), torn: N = mouth.oneMinus();
      mat.colorNode = mix(mix(vec3(0.3, 0.2, 0.1), vec3(0.02, 0.017, 0.015), smoothstep(-0.15, 0.3, k.add(grain.mul(0.4)))), vec3(0.008, 0.007, 0.006), mouth);
      const ends: N = smoothstep(0.72, 1, k.add(grain.mul(0.25))).mul(torn), coals: N = smoothstep(0.1, 0.6, grain.add(k.sub(2.4).mul(0.5))).mul(mouth);
      mat.emissiveNode = mix(c('emberLow'), c('emberMid'), heat).mul(ends.mul(0.3).add(coals)).mul(heat.mul(0.8).add(0.2)).mul(lookNum(SPEAR_LOOK, 'scarEmber') * 1.8);
      mat.name = 'broken-roof';
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mesh.receiveShadow = true; mesh.visible = false; mesh.name = 'broken-roof';
      this.group.add(mesh);
      this.all.push({ mesh, heat, t: 1e9, stands: () => false });
    }
  }
  /** At the roof's top; stands: whether the building still does. */
  put(top: THREE.Vector3, stands: () => boolean): void {
    const s = this.all[(this.next = (this.next + 1) % this.all.length)];
    s.t = 0; s.stands = stands;
    s.mesh.position.copy(top);
    s.mesh.quaternion.setFromUnitVectors(Y, back.copy(top).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.random() * 6.28));
  }
  update(dt: number): void {
    for (const s of this.all) {
      s.t += dt;
      s.mesh.visible = s.t < this.life && s.stands();
      if (!s.mesh.visible) { s.t = 1e9; continue; }
      s.heat.value = Math.exp(-s.t / 7);
      s.mesh.scale.setScalar(Math.min(1, s.t / 0.07) * Math.min(1, (this.life - s.t) / 2));
    }
  }
}

/** What stands where it split a tree: two torn halves leaning apart, burnt outside, their torn faces glowing as they cool. */
export class SplitStumps {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; heat: N; t: number }[] = [];
  private next = 0;
  constructor(count: number, private readonly life: number) {
    const bits: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const P: number[] = [], K: number[] = [], m = 9, rows = 7, tall = s < 0 ? 1.9 : 1.35;
      // (x: away from the split. The torn face lies at x = 0.)
      const at = (r: number, a: number): THREE.Vector3 => { const v = r / rows, w = 0.3 * (1 - 0.25 * v), up = v * tall * (1 - 0.35 * Math.abs(Math.sin(a * 5.3 + s)) * v); return new THREE.Vector3(s * (0.05 + Math.sin(a) * w + 0.85 * v ** 1.6), up - 0.15, Math.cos(a) * w * (1 + 0.1 * Math.sin(a * 7))); };
      const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, kind: number): void => { for (const p of [a, b, c, a, c, d]) { P.push(p.x, p.y, p.z); K.push(kind); } };
      for (let r = 0; r < rows; r++) {
        for (let k = 0; k < m; k++) quad(at(r, (k / m) * Math.PI), at(r, ((k + 1) / m) * Math.PI), at(r + 1, ((k + 1) / m) * Math.PI), at(r + 1, (k / m) * Math.PI), 0);
        quad(at(r, 0), at(r, Math.PI), at(r + 1, Math.PI), at(r + 1, 0), 1);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 1)); g.computeVertexNormals(); bits.push(g);
    }
    const g = mergeGeometries(bits)!, c = (n: string): N => { const v = lookColour(SPEAR_LOOK[n]); return vec3(v.r, v.g, v.b); };
    for (let i = 0; i < count; i++) {
      const heat: N = uniform(0), mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide }), K: N = varying(attribute('aK', 'float')), P: N = positionGeometry;
      const grain: N = mx_noise_float(vec3(P.x.mul(14), P.y.mul(2.2), P.z.mul(14))).toVar();
      mat.colorNode = mix(vec3(0.035, 0.03, 0.028), mix(vec3(0.42, 0.28, 0.16), vec3(0.03, 0.025, 0.022), smoothstep(-0.1, 0.35, grain.add(P.y.mul(0.3)))), K).mul(grain.mul(0.5).add(1));
      const vein: N = smoothstep(0.14, 0, abs(grain)).mul(K.mul(0.85).add(0.15));
      mat.emissiveNode = mix(c('emberLow'), c('emberMid'), heat).mul(vein.mul(heat).mul(lookNum(SPEAR_LOOK, 'scarEmber') * 1.6));
      mat.name = 'split-stump';
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mesh.receiveShadow = true; mesh.visible = false; mesh.name = 'split-stump';
      this.group.add(mesh);
      this.all.push({ mesh, heat, t: 1e9 });
    }
  }
  put(at: THREE.Vector3): void {
    const s = this.all[(this.next = (this.next + 1) % this.all.length)];
    s.t = 0;
    s.mesh.position.copy(at);
    s.mesh.quaternion.setFromUnitVectors(Y, back.copy(at).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.random() * 6.28));
  }
  update(dt: number): void {
    for (const s of this.all) {
      s.t += dt;
      s.mesh.visible = s.t < this.life;
      if (!s.mesh.visible) continue;
      s.heat.value = Math.exp(-s.t / 4);
      s.mesh.scale.setScalar(Math.min(1, s.t / 0.08) * Math.min(1, (this.life - s.t) / 2));
    }
  }
}
