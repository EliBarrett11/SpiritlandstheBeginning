/**
 * The hornet of Stinging Swarm, modelled in code: about 1 long, facing +z, y up. The same shape is one small hornet and,
 * as points spread evenly over it, the giant one thousands of them make together. Graphics only.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** What a corner belongs to (kind.x): body 0, eye 1, leg or feeler 2, wing 3 (left) or 4 (right). kind.y: 0 sting .. 1 head. */
export const WING = 3;

type Cut = readonly [z: number, y: number, wide: number, high: number];
/** A smooth body through these cuts (from the back forward). */
function hull(cuts: readonly Cut[], round: number): THREE.BufferGeometry {
  const P: number[] = [], K: number[] = [], I: number[] = [];
  cuts.forEach(([z, y, w, h], i) => {
    for (let s = 0; s <= round; s++) {
      const a = (s / round) * Math.PI * 2;
      P.push(Math.sin(a) * w, y + Math.cos(a) * h, z);
      K.push(0, z + 0.55);
      if (i && s < round) { const k = i * (round + 1) + s, b = k - round - 1; I.push(b, k + 1, k, b, b + 1, k + 1); }
    }
  });
  return part(P, K, I);
}
function part(P: number[], K: number[], I: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(K, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** A thin leg or feeler through these points. */
function thread(points: readonly (readonly [number, number, number])[], w: number): THREE.BufferGeometry {
  const P: number[] = [], K: number[] = [], I: number[] = [];
  points.forEach(([x, y, z], i) => {
    const t = w * (1 - (0.6 * i) / points.length);
    P.push(x - t, y, z, x + t, y, z + t, x, y + t, z - t);
    for (let k = 0; k < 3; k++) K.push(2, 0.5);
    if (i) for (let k = 0; k < 3; k++) { const a = (i - 1) * 3 + k, b = (i - 1) * 3 + ((k + 1) % 3); I.push(a, a + 3, b, b, a + 3, b + 3); }
  });
  return part(P, K, I);
}

/** Where a wing is hinged (x to its own side). */
export const HINGE = [0.075, 0.12, 0.12] as const;
function wing(side: 1 | -1, back: boolean): THREE.BufferGeometry {
  // Its outline from the hinge, swept back: long and narrow, the hind one shorter.
  const L = back ? 0.4 : 0.62, W = back ? 0.1 : 0.14, sweep = back ? 0.95 : 0.42, P: number[] = [], K: number[] = [], I: number[] = [], n = 5;
  for (let i = 0; i <= n; i++) {
    const u = i / n, w = W * Math.sin(Math.PI * Math.min(1, 0.1 + u * 0.88)) ** 0.7, x = u * L * Math.cos(sweep), z = -u * L * Math.sin(sweep);
    const nx = Math.sin(sweep), nz = Math.cos(sweep);
    for (const s of [0.35, -0.65]) { P.push((HINGE[0] + x + nx * w * s) * side, HINGE[1] + u * 0.05, HINGE[2] - (back ? 0.08 : 0) + z + nz * w * s); K.push(side > 0 ? 3 : 4, u); }
    if (i) { const k = i * 2; if (side > 0) I.push(k - 2, k, k - 1, k - 1, k, k + 1); else I.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
  return part(P, K, I);
}

export function hornetGeometry(round = 7): THREE.BufferGeometry {
  // Sting and striped abdomen, the thin waist, the thick furred chest, the broad head.
  const body = hull([[-0.6, -0.13, 0.001, 0.001], [-0.5, -0.09, 0.022, 0.022], [-0.42, -0.055, 0.075, 0.075], [-0.3, -0.015, 0.128, 0.122], [-0.17, 0.018, 0.135, 0.125], [-0.06, 0.03, 0.08, 0.075], [-0.015, 0.025, 0.026, 0.026],
    [0.03, 0.03, 0.07, 0.07], [0.12, 0.045, 0.125, 0.13], [0.22, 0.035, 0.1, 0.1], [0.27, 0.02, 0.035, 0.035], [0.31, 0.015, 0.105, 0.09], [0.38, 0.0, 0.1, 0.095], [0.44, -0.035, 0.045, 0.05], [0.46, -0.045, 0.001, 0.001]], round);
  const bits = [body];
  for (const s of [1, -1] as const) {
    const eye = new THREE.SphereGeometry(0.045, 5, 4);
    eye.scale(0.7, 1.35, 0.9).translate(0.082 * s, 0.03, 0.375).deleteAttribute('uv');
    eye.setAttribute('kind', new THREE.Float32BufferAttribute(Array.from({ length: eye.attributes.position.count }, () => [1, 1]).flat(), 2));
    bits.push(eye, thread([[0.03 * s, 0.07, 0.4], [0.07 * s, 0.13, 0.5], [0.13 * s, 0.1, 0.6]], 0.009));
    bits.push(thread([[0.06 * s, -0.03, 0.18], [0.17 * s, -0.09, 0.27], [0.19 * s, -0.24, 0.25]], 0.013), thread([[0.06 * s, -0.04, 0.12], [0.2 * s, -0.08, 0.08], [0.21 * s, -0.27, 0.0]], 0.013), thread([[0.05 * s, -0.04, 0.06], [0.17 * s, -0.07, -0.12], [0.18 * s, -0.3, -0.27]], 0.013));
    bits.push(wing(s, false), wing(s, true));
  }
  const g = mergeGeometries(bits)!;
  g.computeBoundingSphere();
  return g;
}

/** Far off: a small spindle and one pair of wings. */
export function hornetFar(): THREE.BufferGeometry {
  const body = hull([[-0.55, -0.05, 0.001, 0.001], [-0.22, 0, 0.14, 0.13], [0.0, 0.02, 0.06, 0.06], [0.16, 0.04, 0.13, 0.13], [0.46, 0, 0.001, 0.001]], 4);
  return mergeGeometries([body, wing(1, false), wing(-1, false)])!;
}

/** n points spread evenly over the hornet (x, y, z, kind) and which way it faces there (x, y, z, along): the giant one. */
export function hornetPoints(g: THREE.BufferGeometry, n: number): Float32Array {
  const P = g.attributes.position, N = g.attributes.normal, K = g.attributes.kind, I = g.index!, tri = I.count / 3, sum = new Float32Array(tri);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let all = 0;
  for (let t = 0; t < tri; t++) {
    a.fromBufferAttribute(P, I.getX(t * 3)); b.fromBufferAttribute(P, I.getX(t * 3 + 1)); c.fromBufferAttribute(P, I.getX(t * 3 + 2));
    // (Legs, feelers and eyes get more than their share, or they would not be seen; wings, seen through, less.)
    const kind = K.getX(I.getX(t * 3)), w = kind === 2 ? 2.4 : kind === 1 ? 1.6 : kind >= WING ? 0.75 : 1;
    sum[t] = all += b.sub(a).cross(c.sub(a)).length() * w;
  }
  const out = new Float32Array(n * 8);
  for (let i = 0, t = 0; i < n; i++) {
    const at = ((i + 0.5) / n) * all;
    while (t < tri - 1 && sum[t] < at) t++;
    let u = (i * 0.754877) % 1, v = (i * 0.56984) % 1;
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, j = I.getX(t * 3), k = I.getX(t * 3 + 1), l = I.getX(t * 3 + 2);
    const mixed = (A: typeof P, x: number): number => A.getComponent(j, x) * w + A.getComponent(k, x) * u + A.getComponent(l, x) * v;
    out.set([mixed(P, 0), mixed(P, 1), mixed(P, 2), K.getX(j), mixed(N, 0), mixed(N, 1), mixed(N, 2), mixed(K, 1)], i * 8);
  }
  return out;
}
