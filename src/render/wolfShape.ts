/**
 * The mist wolf (Mist Veil): modelled in code as one smooth skin on bones, like the animals (sdfModel.ts), and its
 * running and leaping poses. Metres, facing +z, feet at y = 0, shoulder about 0.85 m. Graphics only.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sdfGeometry, toModel, type Prim } from './sdfModel';

/** Rest transforms in the parent's frame. */
const BONES: readonly { parent: number; pos: readonly number[]; rx: number }[] = [
  { parent: -1, pos: [0, 0.76, 0.18], rx: 0 }, // 0 chest
  { parent: 0, pos: [0, 0.02, -0.34], rx: 0 }, // 1 loins and hips
  { parent: 0, pos: [0, 0.07, 0.2], rx: 1.0 }, // 2 neck (along its +y)
  { parent: 2, pos: [0, 0.33, 0], rx: -0.9 }, // 3 head (forward +z)
  { parent: 3, pos: [0, -0.035, 0.05], rx: 0.05 }, // 4 jaw
  { parent: 0, pos: [0.09, -0.12, 0.1], rx: 0 }, // 5 front upper L
  { parent: 5, pos: [0, -0.37, 0], rx: 0 }, // 6 front lower L
  { parent: 0, pos: [-0.09, -0.12, 0.1], rx: 0 }, // 7 front upper R
  { parent: 7, pos: [0, -0.37, 0], rx: 0 }, // 8 front lower R
  { parent: 1, pos: [0.085, -0.05, -0.26], rx: -0.4 }, // 9 thigh L
  { parent: 9, pos: [0, -0.3, 0], rx: 0.95 }, // 10 shank L
  { parent: 10, pos: [0, -0.27, 0], rx: -0.55 }, // 11 foot L
  { parent: 1, pos: [-0.085, -0.05, -0.26], rx: -0.4 }, // 12 thigh R
  { parent: 12, pos: [0, -0.3, 0], rx: 0.95 }, // 13 shank R
  { parent: 13, pos: [0, -0.27, 0], rx: -0.55 }, // 14 foot R
  { parent: 1, pos: [0, 0.07, -0.36], rx: 0.5 }, // 15 tail (along its -z)
  { parent: 15, pos: [0, 0, -0.24], rx: 0.2 }, // 16 tail's end
];
/** Poses kept: this many round the gallop, then the leap. */
export const GALLOP = 20, POSES = GALLOP + 1;

function bones(): THREE.Bone[] {
  const out = BONES.map((d) => { const b = new THREE.Bone(); b.position.set(d.pos[0], d.pos[1], d.pos[2]); b.rotation.x = d.rx; return b; });
  BONES.forEach((d, i) => { if (d.parent >= 0) out[d.parent].add(out[i]); });
  return out;
}

function prims(): Prim[] {
  const P: Prim[] = [
    // A deep narrow chest, a tucked belly, lean haunches; the ruff stands out round the neck and shoulders.
    { kind: 'ell', bone: 0, c: [0, -0.03, 0.04], r: [0.135, 0.205, 0.24] },
    { kind: 'ell', bone: 0, c: [0, 0.07, 0.08], r: [0.125, 0.15, 0.2] },
    { kind: 'ell', bone: 0, c: [0, -0.02, -0.2], r: [0.12, 0.155, 0.22] },
    { kind: 'ell', bone: 1, c: [0, 0.0, -0.08], r: [0.108, 0.125, 0.2] },
    { kind: 'ell', bone: 1, c: [0, 0.01, -0.26], r: [0.12, 0.145, 0.17] },
    { kind: 'cone', bone: 2, a: [0, -0.06, 0], b: [0, 0.31, 0], ra: 0.165, rb: 0.108 },
    { kind: 'ell', bone: 2, c: [0, 0.1, 0.07], r: [0.12, 0.19, 0.11] },
    { kind: 'ell', bone: 2, c: [0, 0.16, -0.07], r: [0.085, 0.2, 0.09] },
    // A broad skull, cheeks, a long square muzzle, pricked ears.
    { kind: 'ell', bone: 3, c: [0, 0.03, 0.03], r: [0.092, 0.082, 0.11], k: 0.05 },
    { kind: 'ell', bone: 3, c: [0, -0.01, -0.01], r: [0.115, 0.08, 0.08], k: 0.05 },
    { kind: 'cone', bone: 3, a: [0, 0.018, 0.1], b: [0, 0.0, 0.265], ra: 0.052, rb: 0.034, k: 0.035 },
    { kind: 'ell', bone: 3, c: [0, 0.018, 0.285], r: [0.02, 0.016, 0.018], k: 0.015 },
    { kind: 'cone', bone: 4, a: [0, -0.018, 0.02], b: [0, -0.014, 0.18], ra: 0.036, rb: 0.022, k: 0.02 },
  ];
  for (const s of [1, -1]) {
    P.push(
      { kind: 'cone', bone: 3, a: [0.058 * s, 0.085, -0.02], b: [0.078 * s, 0.2, -0.045], ra: 0.036, rb: 0.007, k: 0.02 },
      // (The brow over each eye.)
      { kind: 'ell', bone: 3, c: [0.045 * s, 0.062, 0.095], r: [0.028, 0.014, 0.03], k: 0.02 },
    );
    const fu = s > 0 ? 5 : 7, th = s > 0 ? 9 : 12;
    P.push(
      { kind: 'ell', bone: fu, c: [0, 0.05, 0], r: [0.06, 0.16, 0.1] },
      { kind: 'cone', bone: fu, a: [0, -0.02, 0], b: [0, -0.37, 0], ra: 0.06, rb: 0.031, k: 0.045 },
      { kind: 'cone', bone: fu + 1, a: [0, 0, 0], b: [0, -0.215, 0.012], ra: 0.03, rb: 0.024, k: 0.025 },
      { kind: 'ell', bone: fu + 1, c: [0, -0.235, 0.045], r: [0.036, 0.026, 0.062], k: 0.025 },
      { kind: 'ell', bone: th, c: [0, -0.06, 0.01], r: [0.072, 0.19, 0.125] },
      { kind: 'cone', bone: th, a: [0, -0.1, 0], b: [0, -0.3, 0], ra: 0.075, rb: 0.045, k: 0.05 },
      { kind: 'cone', bone: th + 1, a: [0, 0, 0], b: [0, -0.27, 0], ra: 0.048, rb: 0.024, k: 0.035 },
      { kind: 'cone', bone: th + 2, a: [0, 0, 0], b: [0, -0.16, 0], ra: 0.025, rb: 0.022, k: 0.02 },
      { kind: 'ell', bone: th + 2, c: [0, -0.18, 0.04], r: [0.034, 0.025, 0.06], k: 0.025 },
    );
  }
  P.push(
    { kind: 'cone', bone: 15, a: [0, 0, 0.02], b: [0, 0, -0.24], ra: 0.04, rb: 0.068, k: 0.05 },
    { kind: 'cone', bone: 16, a: [0, 0, 0], b: [0, 0, -0.26], ra: 0.07, rb: 0.016, k: 0.05 },
  );
  return P;
}

/** The skin. Colour: x its eyes (1), y how much ruff and back, z how near the legs' ends. */
export function wolfGeometry(cell = 0.0165): THREE.BufferGeometry {
  const b = bones(), root = new THREE.Object3D();
  root.add(b[0]);
  root.updateMatrixWorld(true);
  const rest = b.map((x) => x.matrixWorld.clone());
  const g = sdfGeometry(prims().map((p) => toModel(p, rest[p.bone])), {
    cell, k: 0.07, bones: BONES.length, blend: 0.03,
    paint: (_x, y, _z, bone) => new THREE.Color(0, bone <= 2 ? Math.min(1, Math.max(0, (y - 0.68) * 4)) : bone > 14 ? 0.8 : 0, y < 0.45 ? 1 - y / 0.45 : 0),
  });
  const eyes = [1, -1].map((s) => {
    const e = new THREE.SphereGeometry(0.0145, 8, 6);
    e.deleteAttribute('uv');
    e.scale(1, 0.75, 1.3).translate(0.048 * s, 0.043, 0.112).applyMatrix4(rest[3]);
    const n = e.attributes.position.count;
    e.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 ? 0 : 1)), 3));
    e.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 ? 0 : 3)), 4));
    e.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
    return e;
  });
  const out = mergeGeometries([g, ...eyes])!;
  out.computeBoundingSphere();
  return out;
}

/** Stands the bones in pose `n` (0 .. GALLOP - 1 round the gallop, GALLOP the leap). */
function pose(b: THREE.Bone[], n: number): void {
  const rx = (i: number, a: number): void => { b[i].rotation.x = BONES[i].rx + a; };
  if (n === GALLOP) {
    b[0].position.y = BONES[0].pos[1];
    rx(0, -0.24); rx(1, 0.3); rx(2, -0.2); rx(3, 0.22); rx(4, 0.62);
    rx(5, -1.2); rx(6, 0.2); rx(7, -0.95); rx(8, 0.42);
    rx(9, 1.15); rx(10, -0.5); rx(11, 0.55); rx(12, 0.9); rx(13, -0.3); rx(14, 0.5);
    rx(15, -0.55); rx(16, -0.2);
    return;
  }
  const x = (n / GALLOP) * Math.PI * 2, c = Math.cos(x), s = Math.sin(x);
  // Stretched out at 0, gathered under itself half way round: the back bends and straightens with it.
  b[0].position.y = BONES[0].pos[1] + 0.045 * Math.cos(2 * x) - 0.02;
  rx(0, 0.09 * s);
  rx(1, 0.3 * c - 0.14);
  rx(2, -0.1 * s + 0.1 * c);
  rx(3, 0.02 * s - 0.08 * c);
  rx(4, 0.22 + 0.06 * s);
  const fore = (u: number, off: number): void => {
    const a = x + off, fold = Math.max(0, -Math.sin(a));
    rx(u, 0.08 - 0.98 * Math.cos(a));
    rx(u + 1, 1.35 * fold - 0.05);
  };
  const hind = (u: number, off: number): void => {
    const a = x + off, fold = Math.max(0, Math.sin(a));
    rx(u, -0.05 + 0.88 * Math.cos(a));
    rx(u + 1, 0.55 * fold - 0.42 * Math.max(0, Math.cos(a)));
    rx(u + 2, -0.35 * fold + 0.5 * Math.max(0, Math.cos(a)));
  };
  fore(5, 0.3); fore(7, -0.3);
  hind(9, -0.22); hind(12, 0.26);
  rx(15, -0.42 + 0.16 * Math.sin(x - 0.6)); rx(16, -0.1 + 0.2 * Math.sin(x - 1.5));
}

/** Where every point of the skin is, and which way it faces, in every pose: x, y, z, 0 and nx, ny, nz, 0. */
export function wolfPoses(g: THREE.BufferGeometry): Float32Array {
  const b = bones(), root = new THREE.Object3D();
  root.add(b[0]);
  root.updateMatrixWorld(true);
  const inv = b.map((x) => x.matrixWorld.clone().invert()), n = g.attributes.position.count, out = new Float32Array(POSES * n * 8);
  const P = g.attributes.position, M = g.attributes.normal, I = g.attributes.skinIndex, W = g.attributes.skinWeight;
  const m = b.map(() => new THREE.Matrix4()), v = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let k = 0; k < POSES; k++) {
    pose(b, k);
    root.updateMatrixWorld(true);
    m.forEach((x, i) => x.multiplyMatrices(b[i].matrixWorld, inv[i]));
    for (let i = 0; i < n; i++) {
      p.set(0, 0, 0);
      q.set(0, 0, 0);
      for (let j = 0; j < 4; j++) {
        const w = W.getComponent(i, j);
        if (w <= 0) continue;
        const M4 = m[I.getComponent(i, j)];
        p.addScaledVector(v.fromBufferAttribute(P, i).applyMatrix4(M4), w);
        q.addScaledVector(v.fromBufferAttribute(M, i).transformDirection(M4), w);
      }
      const o = (k * n + i) * 8;
      p.toArray(out, o);
      q.normalize().toArray(out, o + 4);
    }
  }
  return out;
}
