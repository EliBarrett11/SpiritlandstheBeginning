/**
 * The moth of Trance Song, modelled in code: wings spread 2 across, facing +z, y up, long tails on its hind wings. One
 * shape for the small ones, the great one they make and the pattern in the grass. Graphics only.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** kind.x of a corner. kind.y: 0 at the hinge .. 1 at the wing's edge; kind.z: 0..1 along the edge; kind.w: which side (-1, 1). */
export const BODY = 0, FORE = 1, HIND = 2, FEELER = 3;
type P2 = readonly [number, number];
/** Each wing: where it is hinged, and its edge from front to back (right side, x and z), seen from there never folding back. */
const WINGS: Record<number, { hinge: P2; edge: readonly P2[] }> = {
  [FORE]: { hinge: [0.05, 0.1], edge: [[0.05, 0.19], [0.2, 0.33], [0.45, 0.47], [0.74, 0.54], [0.97, 0.49], [1.0, 0.41], [0.92, 0.29], [0.86, 0.16], [0.8, 0.02], [0.66, -0.05], [0.4, -0.04], [0.09, 0.0]] },
  [HIND]: { hinge: [0.05, -0.02], edge: [[0.1, 0.04], [0.4, 0.05], [0.66, 0.0], [0.77, -0.13], [0.73, -0.29], [0.6, -0.42], [0.5, -0.53], [0.47, -0.7], [0.5, -0.93], [0.46, -1.06], [0.38, -1.02], [0.33, -0.86], [0.27, -0.64], [0.19, -0.44], [0.1, -0.25], [0.05, -0.12]] },
};
/** The eyes on them: middle and size (the paint's, moths.ts). */
export const EYES: Record<number, readonly [number, number, number]> = { [FORE]: [0.6, 0.23, 0.175], [HIND]: [0.47, -0.19, 0.14] };

/** A place on a wing (right side): k 0..1 along its edge, r 0..1 from the hinge out to it. */
export function wingAt(kind: number, k: number, r: number): [number, number] {
  const { hinge: h, edge: E } = WINGS[kind], x = Math.min(1, Math.max(0, k)) * (E.length - 1), i = Math.min(E.length - 2, Math.floor(x)), f = x - i;
  const at = (j: number): P2 => E[Math.min(E.length - 1, Math.max(0, j))];
  const c = (n: 0 | 1): number => {
    const a = at(i - 1)[n], b = at(i)[n], d = at(i + 1)[n], e = at(i + 2)[n];
    return b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
  };
  return [h[0] + (c(0) - h[0]) * r, h[1] + (c(1) - h[1]) * r];
}

function part(P: number[], K: number[], I: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(K, 4));
  g.setIndex(I);
  return g;
}
function wing(kind: number, side: number, out: number, along: number): THREE.BufferGeometry {
  const P: number[] = [], K: number[] = [], I: number[] = [], w = along + 1;
  for (let j = 0; j <= out; j++) for (let i = 0; i <= along; i++) {
    const r = j / out, [x, z] = wingAt(kind, i / along, r);
    P.push(x * side, 0.035 * Math.sin(r * 2.6) + (kind === HIND ? -0.012 : 0.012), z);
    K.push(kind, r, i / along, side);
    if (i && j) { const a = j * w + i; I.push(a - w - 1, a - w, a, a - w - 1, a, a - 1); }
  }
  return part(P, K, I);
}
/** The body seen from above, flat, for the pattern in the grass. */
export function bodyPrint(out: number, along: number): THREE.BufferGeometry {
  const P: number[] = [], K: number[] = [], I: number[] = [], w = along + 1;
  for (let j = 0; j <= out; j++) for (let i = 0; i <= along; i++) {
    const r = j / out, a = (i / along) * Math.PI * 2, z = Math.cos(a) * 0.44;
    P.push(Math.sin(a) * (z > 0 ? 0.1 : 0.075) * r, 0, z * r - 0.0);
    K.push(BODY, r, i / along, 0);
    if (i && j) { const k = j * w + i; I.push(k - w - 1, k - w, k, k - w - 1, k, k - 1); }
  }
  return part(P, K, I);
}
/** The four wings alone, flat: the pattern in the grass. */
export const wingsGeometry = (out: number, along: number): THREE.BufferGeometry => mergeGeometries([1, -1].flatMap((s) => [wing(HIND, s, out, along), wing(FORE, s, out, along)]))!;

export function mothGeometry(out: number, along: number, round: number): THREE.BufferGeometry {
  // A fat furred body: tail, belly, chest, head.
  const cuts: readonly [number, number, number][] = [[-0.44, -0.01, 0.004], [-0.38, -0.005, 0.045], [-0.22, 0, 0.068], [-0.06, 0.01, 0.062], [0.04, 0.02, 0.085], [0.17, 0.025, 0.1], [0.27, 0.02, 0.078], [0.31, 0.015, 0.058], [0.37, 0.01, 0.06], [0.42, 0.0, 0.032], [0.435, 0, 0.002]];
  const P: number[] = [], K: number[] = [], I: number[] = [];
  cuts.forEach(([z, y, w], i) => {
    for (let s = 0; s <= round; s++) {
      const a = (s / round) * Math.PI * 2;
      P.push(Math.sin(a) * w, y + Math.cos(a) * w, z);
      K.push(BODY, (z + 0.44) / 0.875, s / round, 0);
      if (i && s < round) { const k = i * (round + 1) + s, b = k - round - 1; I.push(b, k + 1, k, b, b + 1, k + 1); }
    }
  });
  const bits = [part(P, K, I), wingsGeometry(out, along)];
  // Feathered feelers: flat, combed in the paint.
  const n = Math.max(3, out);
  for (const s of [1, -1]) {
    const p: number[] = [], k: number[] = [], ix: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = 0.03 + 0.27 * u + 0.05 * Math.sin(u * 3.1), z = 0.4 + 0.27 * u - 0.09 * u * u, w = 0.055 * Math.sin(Math.PI * (0.12 + 0.86 * u));
      for (const e of [-1, 1]) { p.push((x - w * e * 0.7) * s, 0.03 + 0.05 * Math.sin(u * 3.1), z + w * e * 0.7); k.push(FEELER, e * 0.5 + 0.5, u, s); }
      if (i) { const a = i * 2; ix.push(a - 2, a - 1, a, a, a - 1, a + 1); }
    }
    bits.push(part(p, k, ix));
  }
  return mergeGeometries(bits)!;
}

/** Where moth i of n has its place on the great one's wings: x, z (of a moth 2 across), evenly spread. */
export function perch(i: number, n: number): [number, number] {
  const h = (i * 0.754877) % 1, g = (i * 0.569840) % 1, kind = i % 5 < 3 ? FORE : HIND, [x, z] = wingAt(kind, h, 0.25 + 0.75 * Math.sqrt(g));
  return [x * ((i + (n ? 0 : 1)) % 2 ? 1 : -1), z];
}
