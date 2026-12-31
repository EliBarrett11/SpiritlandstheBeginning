/* eslint-disable @typescript-eslint/no-explicit-any */
// The trade road without stones: what stands along it. Pieces are kit models; ropes between posts are drawn over the land.
import * as THREE from 'three/webgpu';
import { add, Builder, KIND, KL, lashing, lathe, lodOpts, pole, stone, surface, tube, type HutModel, type LodOpts, type PartInfo, type V3 } from '../../src/render/hutKit';
import { bison } from './stores';

const make = (_L: LodOpts, f: (O: Builder, C: Builder, out: { flames: V3[]; fires: any[] }) => void): HutModel => {
  const parts: PartInfo[] = [], O = new Builder(parts), C = new Builder(parts), D = new Builder(parts), o = { flames: [] as V3[], fires: [] as any[] };
  f(O, C, o);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0], fires: o.fires };
};
/** A short dyed cloth cut to a point, hung from a..b. */
function flag(C: Builder, L: LodOpts, a: V3, b: V3, drop: number, tint: V3, seed: number): void {
  C.begin('road cloth', { layer: KL.hide, kind: KIND.hide, tIn: 0.9, tint, extraC: 0.6 });
  const n = L.lod >= 2 ? 3 : 7;
  surface(C, 6, n, false, (ri, ci) => { const v = ri / 5, u = ci / (n - 1), pt = v > 0.7 ? (0.5 - Math.abs(u - 0.5)) * ((v - 0.7) / 0.3) * 0.5 : 0; return { p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - drop * (v - pt * 0.0 + (v > 0.7 ? pt - 0.12 : 0)), a[2] + (b[2] - a[2]) * u + 0.05 * Math.sin(v * 5 + u * 6 + seed) * v], u, v, ec: v * 0.6 }; }, (p) => [p[0], p[1], p[2] - 1], () => a);
}
const DYE: V3 = [1.5, 0.3, 0.16], CREAM: V3 = [1.7, 1.5, 1.15];
export type Piece = 'carved' | 'line' | 'log' | 'board' | 'lantern' | 'arch';
export const piece = (kind: Piece, v = 0): HutModel[] => [0, 1, 2, 3].map((lod) => { const L = lodOpts(lod); return make(L, (O, C, out) => {
  const K = bison(), sides = L.sides + 2;
  if (kind === 'carved') {
    // A carved way-post, a wrapped cloth and horns; a basket of trade goods at its foot.
    O.begin('way post', { layer: KL.carved, kind: KIND.carved, tIn: 0.3, grounded: true, sink: 0.3 });
    tube(O, [[0, -0.4, 0], [0, 1.2, 0], [0, 2.5, 0]], [0.21, 0.19, 0.17], sides, [0, 0, 0], true, 1, 0.05, 3 + v);
    O.begin('way cap', { layer: KL.wood, kind: KIND.solid, tIn: 0.5 }); lathe(O, [0, 2.48, 0], [[0.17, 0], [0.27, 0.03], [0.27, 0.12], [0.01, 0.24]], L.seg(12), [0, 2.5, 0]);
    for (const s of [-1, 1]) { O.begin('way horn', { layer: KL.daub, kind: KIND.solid, tIn: 0.6, tint: CREAM }); tube(O, [[s * 0.14, 2.35, 0], [s * 0.48, 2.42, 0], [s * 0.62, 2.78, 0.02]], [0.07, 0.055, 0.015], L.sides, [0, 2, 0], true); }
    O.begin('way lash', { layer: KL.rope, kind: KIND.solid, tIn: 0.6 }); lashing(O, [0, 2.18, 0], [0, 1, 0], 0.2, 0.2, L.sides + 2);
    K.hang(C, L, 'door', [0, 2.12, 0.25], [0, 0, 1], 0.66, 1.5, 0.6); K.hang(C, L, 'door', [0, 2.12, -0.25], [0, 0, -1], 0.66, 1.5, 0.6);
    if (v) for (let k = 0; k < 3; k++) { O.begin('way basket', { layer: KL.basket, kind: KIND.solid, tIn: 0.9 }); const x = 0.55 + 0.4 * (k % 2), z = -0.3 + 0.35 * k; lathe(O, [x, 0, z], [[0.17, 0], [0.22, 0.16], [0.23, 0.3], [0.19, 0.3], [0.17, 0.24], [0.01, 0.26]], L.seg(12), [x, 0, z]); for (let q = 0; q < 6; q++) { O.begin('way food', { layer: KL.daub, kind: KIND.solid, tIn: 0.9, tint: k % 2 ? [0.75, 0.9, 1] : [0.95, 0.12, 0.1] }); stone(O, [x + 0.1 * Math.cos(q * 2.4), 0.31, z + 0.1 * Math.sin(q * 2.4)], 0.07, 0.06, 0.07, q, 0, q); } }
  } else if (kind === 'line') {
    O.begin('line pole', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.3, grounded: true, sink: 0.3, tint: [1.1, 0.9, 0.75] });
    pole(O, [0, -0.4, 0], [0.05, 3.15, 0], 0.095, 0.06, 5 + v, sides, 4, 0.03, true);
    for (const y of [0.9, 2.75]) { O.begin('line lash', { layer: KL.rope, kind: KIND.solid, tIn: 0.6 }); lashing(O, [0.03, y, 0], [0, 1, 0], 0.1, 0.22, L.sides); }
    flag(C, L, [0.05, 3.05, 0.02], [0.85, 2.98, 0.02], 0.55, DYE, v); 
    K.fringe(C, L, (u) => [0.05 + 0.12 * Math.cos(u * 6.28), 2.62, 0.12 * Math.sin(u * 6.28)], 0.75, (u) => [Math.cos(u * 6.28), 0, Math.sin(u * 6.28)], 0.5, 4 + v);
  } else if (kind === 'log') {
    // One 4 m stretch of an edge: a long log held by pegs. (Its length lies along z.)
    O.begin('edge log', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.3, tint: [1.15, 0.98, 0.84] });
    pole(O, [0.05 * Math.sin(v * 3), 0.09, -2.05], [0.05 * Math.cos(v * 5), 0.09, 2.05], 0.17, 0.14, 11 + v, sides, 5, 0.05, true);
    for (const z of [-1.5, 1.45]) for (const s of [-1, 1]) { O.begin('edge peg', { layer: KL.wood, kind: KIND.solid, tIn: 0.4, grounded: true, sink: 0.2, tint: [0.95, 0.85, 0.72] }); pole(O, [s * 0.2, -0.3, z], [s * 0.22, 0.42, z + 0.05], 0.05, 0.035, z * 7 + s, L.sides, 1, 0, true); }
  } else if (kind === 'board') {
    // 4 m of a split-log road: logs side by side across the way, on two bearers.
    for (const x of [-1.0, 1.0]) { O.begin('bearer', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.3 }); pole(O, [x, 0.0, -2.05], [x, 0.0, 2.05], 0.12, 0.12, x + 5, L.sides, 3, 0.02, true); }
    const n = lod >= 2 ? 9 : 15;
    for (let k = 0; k < n; k++) { const z = -2 + (4 * (k + 0.5)) / n, d = 0.16 * Math.sin(k * 7.7 + v * 3), t = 0.85 + 0.28 * Math.abs(Math.sin(k * 3.3 + v)); O.begin('split log', { layer: KL.planks, kind: KIND.solid, tIn: 0.4, tint: [t, t * 0.94, t * 0.86] }); tube(O, [[-1.4 + d, 0.15, z], [0, 0.16, z + 0.02 * Math.sin(k)], [1.4 + d, 0.15, z]], [2 / n * 0.98, 2 / n, 2 / n * 0.95], Math.max(5, L.sides), [0, 0, z], true, 1, 0.06, k + v); }
  } else if (kind === 'lantern') {
    O.begin('crook', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.3, grounded: true, sink: 0.3, tint: [1.0, 0.86, 0.72] });
    tube(O, [[0, -0.4, 0], [0.04, 1.2, 0], [-0.03, 2.3, 0], [0.08, 2.85, 0], [0.4, 3.02, 0], [0.72, 2.86, 0]], [0.1, 0.085, 0.075, 0.065, 0.05, 0.035], sides, [0, 0, 0], true, 1, 0.05, v);
    O.begin('lantern rope', { layer: KL.rope, kind: KIND.solid, tIn: 0.6 }); tube(O, [[0.7, 2.86, 0], [0.7, 2.5, 0]], [0.018, 0.018], 5, [0, 0, 0]);
    O.begin('lantern', { layer: KL.basket, kind: KIND.solid, tIn: 0.7, tint: [1.5, 1.05, 0.6] }); lathe(O, [0.7, 1.95, 0], [[0.09, 0], [0.2, 0.12], [0.235, 0.27], [0.2, 0.42], [0.08, 0.55], [0.01, 0.56]], L.seg(14), [0.7, 2, 0]);
    for (const y of [0.12, 0.42]) { O.begin('lantern hoop', { layer: KL.wood, kind: KIND.solid, tIn: 0.7 }); const r: V3[] = Array.from({ length: 13 }, (_, k) => [0.7 + 0.21 * Math.cos(k * 0.5236), 1.95 + y, 0.21 * Math.sin(k * 0.5236)]); tube(O, r, r.map(() => 0.02), 5, [0.7, 2, 0]); }
    flag(C, L, [-0.14, 2.2, 0.11], [0.2, 2.2, 0.11], 0.85, DYE, v);
    out.fires.push({ p: [0.7, 2.15, 0], fuel: 0.12 });
  } else {
    // A gate where the road leaves a Storehouse.
    for (const s of [-1, 1]) { O.begin('arch post', { layer: KL.carved, kind: KIND.carved, tIn: 0.3, grounded: true, sink: 0.3 }); tube(O, [[s * 1.9, -0.4, 0], [s * 1.85, 1.8, 0], [s * 1.75, 3.6, 0]], [0.24, 0.22, 0.18], sides, [0, 0, 0], true, 1, 0.05, s); }
    O.begin('arch beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.5 }); pole(O, [-2.5, 3.55, 0], [2.5, 3.55, 0], 0.14, 0.13, 3, sides, 3, 0.04, true);
    for (let k = 0; k < 7; k++) flag(C, L, [-1.6 + k * 0.47, 3.42, 0.06], [-1.25 + k * 0.47, 3.42, 0.06], 0.6 + 0.2 * (k % 2), k % 2 ? CREAM : DYE, k);
  }
  void add;
}); });
export { THREE };

import { earth, Frame, height, layer, mat, R, S } from './lib';
import { place, swap } from './stage';
export type Road = 'carved' | 'line' | 'log' | 'lantern';
/** Its light at night: the lantern's heart, a halo, and warm ground under it. */
function glow(g: THREE.Group, _foot: THREE.Vector3, d: THREE.Vector3): void {
  const h = R + height(d), add2 = (geo: THREE.BufferGeometry, c: number, k: number, at: THREE.Vector3, additive: boolean, fade = false): void => {
    if (fade) { const P = geo.attributes.position, col = new Float32Array(P.count * 3), C = new THREE.Color(c); for (let i = 0; i < P.count; i++) { const q = Math.max(0, 1 - Math.hypot(P.getX(i), P.getZ(i)) / k) ** 2; col.set([C.r * q, C.g * q, C.b * q], i * 3); } geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
    const o = new THREE.Mesh(geo, new THREE.MeshBasicNodeMaterial({ color: fade ? 0xffffff : c, vertexColors: fade, transparent: additive, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: !additive, side: THREE.DoubleSide, opacity: 1 }));
    o.position.copy(at); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); o.frustumCulled = false; g.add(o);
  };
  const up = (m: number): THREE.Vector3 => d.clone().multiplyScalar(h + m);
  add2(new THREE.SphereGeometry(0.25, 14, 10).scale(1, 1.15, 1), 0xffa23c, 0, up(2.2), false);
  for (const [r, c] of [[0.36, 0x3a1c06], [0.5, 0x241003], [0.68, 0x140902]] as const) add2(new THREE.SphereGeometry(r, 14, 10), c, 0, up(2.2), true);
  for (const lift of [0.25]) add2(new THREE.RingGeometry(0.01, 5, 32, 14).rotateX(-Math.PI / 2), 0x5a2c0c, 5, up(lift), true, true);
}
/** The road from A to B winding over the land, its look along it. `pts`: metres in the frame. */
export function road(F: Frame, way: Road, pts: [number, number][], night = false): void {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z))), long = curve.getLength(), g = layer('road');
  const at = (s: number, off = 0): { d: THREE.Vector3; f: THREE.Vector3 } => {
    const t = Math.max(0, Math.min(1, s / long)), p = curve.getPointAt(t), q = curve.getTangentAt(t), d = F.dir(p.x + q.z * off, p.z - q.x * off), f = F.x.clone().multiplyScalar(q.x).addScaledVector(F.z, q.z);
    return { d, f: f.addScaledVector(d, -f.dot(d)).normalize() };
  };
  const line: THREE.Vector3[] = []; for (let s = 0; s <= long; s += 4) line.push(at(s).d);
  earth(line.slice(1).map((d, k) => [...line[k].toArray(), ...d.toArray(), -1, k, 0.37, way === 'log' ? 1 : 1]), line.map((d) => ({ d, r: 8 })));
  const post = (type: number, s: number, off: number, turn = 0): THREE.Vector3 => { const { d, f } = at(s, off), side = d.clone().cross(f), w = f.clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn)); place(type, d, w, height(d)); return d; };
  if (way === 'carved') { swap(8, piece('carved', 0)); swap(10, piece('carved', 1)); for (let s = 3, n = 0; s < long; s += 7.5, n++) post(n % 3 === 1 ? 10 : 8, s, n % 2 ? 2.5 : -2.5, 0.2); }
  else if (way === 'lantern') { swap(8, piece('lantern', 0)); for (let s = 3, n = 0; s < long; s += 8, n++) { const d = post(8, s, n % 2 ? 2.4 : -2.4, n % 2 ? Math.PI : 0); if (night) glow(g, d, at(s, n % 2 ? 1.7 : -1.7).d); } }
  else if (way === 'log') {
    for (const [t, k, v] of [[8, 'log', 0], [10, 'log', 1], [9, 'board', 0]] as const) swap(t, piece(k, v));
    const slope = (type: number, s: number, off: number): void => { const a = at(s - 1.8, off).d, b = at(s + 1.8, off).d, m = at(s, off), A = a.clone().multiplyScalar(R + height(a)), B = b.clone().multiplyScalar(R + height(b)), f = B.clone().sub(A).normalize(), up = m.d.clone().addScaledVector(f, -f.dot(m.d)).normalize(); place(type, m.d, f, (A.length() + B.length()) / 2 - R - 0.02, { tip: up.toArray() }); };
    for (let s = 2, n = 0; s < long; s += 4.15, n++) { if (n % 5 < 2) slope(9, s, 0); else for (const q of [-1.75, 1.75]) slope(n % 2 ? 8 : 10, s, q); }
  } else {
    // Poles down one side, a sagging rope between them hung with small cloths and feathers.
    swap(8, piece('line', 0));
    const feet: THREE.Vector3[] = []; for (let s = 2; s < long; s += 8.5) feet.push(post(8, s, 2.3, 0.3));
    const rope = mat({ color: 0x9a7c52 }), dyes = [0xb42318, 0xe9d3a4, 0xc7772a, 0x3b2417].map((c) => mat({ color: c, side: THREE.DoubleSide }));
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.21, 0, 0, 0.21, 0, 0, 0.12, -0.36, 0.06, -0.12, -0.36, 0.06, 0, -0.72, 0.02], 3)); tri.setIndex([0, 3, 2, 0, 2, 1, 3, 4, 2]); tri.computeVertexNormals();
    for (let k = 1; k < feet.length; k++) {
      const top = (d: THREE.Vector3): THREE.Vector3 => d.clone().multiplyScalar(R + height(d) + 2.72), A = top(feet[k - 1]), B = top(feet[k]), ps: THREE.Vector3[] = [];
      for (let q = 0; q <= 14; q++) { const t = q / 14, p = A.clone().lerp(B, t); p.addScaledVector(p.clone().normalize(), -0.75 * 4 * t * (1 - t)); ps.push(p); }
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ps), 28, 0.024, 5), rope); m.castShadow = true; m.frustumCulled = false; g.add(m);
      const along = B.clone().sub(A).normalize();
      for (let q = 1; q < 14; q++) { const p = ps[q], up = p.clone().normalize(), z = along.clone().cross(up).normalize(), o = new THREE.Mesh(tri, dyes[(q * 3 + k) % 4]); o.matrixAutoUpdate = false; o.matrix.makeBasis(along, up, z).multiply(new THREE.Matrix4().makeRotationX(0.25 * Math.sin(q * 2.2 + k))).setPosition(p); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; g.add(o); }
    }
  }
  void S;
}
