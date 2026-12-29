/**
 * Spirit Ward's guardians: the four tribes' spirit animals (bison, lion, serpent, owl), each modelled in code as one
 * smooth skin (sdfModel.ts) with a coat of threads of light grown out of it: mane and beard, crest, feathers. Head,
 * neck and forequarters; below they fade into the ring they rise from. About 2 high, facing +z, feet at y = 0
 * (wardSpirits.ts draws them many times that size). Graphics only.
 *
 * Bones: 0 body, 1 neck, 2 head, 3 jaw, 4 and 5 its limbs (forelegs, or wings). Colour: r what it is (KIND / 4),
 * g along a thread (0 root .. 1 tip; on the skin: how dark its markings are), b its own number.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sdfGeometry, type Prim } from './sdfModel';

export const KIND = { skin: 0, thread: 1, eye: 2, horn: 3 } as const;
type V = readonly [number, number, number];
/** One strand to grow from a point of the skin (undefined: none there). */
interface Hair { dir: V; len: number; wide: number; droop: number; lift: number }
interface Beast {
  /** Where the bones turn (model space): neck, head, jaw, left limb, right limb. */
  pivots: readonly V[];
  prims: Prim[];
  horns: Prim[];
  eyes: readonly { at: V; r: number }[];
  /** Where its face is dark: nostrils, mouth, round the eyes (place, reach). */
  dark: readonly (readonly [number, number, number, number])[];
  hair: (p: THREE.Vector3, n: THREE.Vector3, bone: number, rnd: () => number) => Hair | undefined;
  hairs: number;
  /** Long feathers: root, tip, half width, limb. */
  plumes: { a: V; b: V; w: number; bone: number }[];
}

const both = (f: (s: number) => Prim[]): Prim[] => [...f(1), ...f(-1)];
const cone = (bone: number, a: V, b: V, ra: number, rb: number, k?: number): Prim => ({ kind: 'cone', bone, a, b, ra, rb, k });
const ell = (bone: number, c: V, r: V, rot?: V, k?: number): Prim => ({ kind: 'ell', bone, c, r, rot, k });
/** A chain of cones through points (x, y, z, radius). */
const chain = (bone: number | ((i: number) => number), pts: readonly (readonly [number, number, number, number])[], k?: number): Prim[] =>
  pts.slice(1).map((q, i) => { const p = pts[i]; return cone(typeof bone === 'number' ? bone : bone(i), [p[0], p[1], p[2]], [q[0], q[1], q[2]], p[3], q[3], k); });

function bison(): Beast {
  return {
    pivots: [[0, 1.25, 0.1], [0, 1.22, 0.48], [0, 0.98, 0.62], [0.26, 0.95, 0.02], [-0.26, 0.95, 0.02]],
    prims: [
      ell(0, [0, 1.12, -0.3], [0.44, 0.52, 0.66]), ell(0, [0, 1.56, -0.26], [0.27, 0.36, 0.46], [-0.25, 0, 0], 0.2), ell(0, [0, 0.95, -0.85], [0.36, 0.42, 0.5]),
      cone(1, [0, 1.3, 0.05], [0, 1.18, 0.46], 0.36, 0.27, 0.16),
      ell(2, [0, 1.24, 0.6], [0.21, 0.2, 0.17], [0.55, 0, 0]), cone(2, [0, 1.16, 0.68], [0, 0.84, 0.9], 0.165, 0.115), ell(2, [0, 0.79, 0.93], [0.125, 0.085, 0.09]),
      ...both((s) => [ell(2, [0.065 * s, 0.81, 0.995], [0.04, 0.035, 0.03], undefined, 0.02), ell(2, [0.135 * s, 1.16, 0.72], [0.05, 0.035, 0.05], [0, 0, -0.3 * s], 0.04),
        ell(2, [0.27 * s, 1.24, 0.52], [0.11, 0.045, 0.03], [0, 0.4 * s, -0.35 * s], 0.03),
        ...chain(s > 0 ? 4 : 5, [[0.27 * s, 0.98, 0.02, 0.2], [0.27 * s, 0.55, 0.1, 0.105], [0.26 * s, 0.1, 0.06, 0.075]]), cone(s > 0 ? 4 : 5, [0.26 * s, 0.05, 0.07], [0.26 * s, 0.0, 0.12], 0.095, 0.1)]),
      cone(3, [0, 0.98, 0.64], [0, 0.745, 0.86], 0.1, 0.065, 0.05),
    ],
    horns: both((s) => chain(2, [[0.17 * s, 1.34, 0.56, 0.075], [0.33 * s, 1.36, 0.55, 0.066], [0.45 * s, 1.45, 0.55, 0.05], [0.49 * s, 1.59, 0.56, 0.033], [0.45 * s, 1.73, 0.58, 0.01]], 0.03)),
    eyes: [{ at: [0.152, 1.125, 0.745], r: 0.036 }, { at: [-0.152, 1.125, 0.745], r: 0.036 }],
    dark: [[0.075, 0.82, 1.02, 0.05], [-0.075, 0.82, 1.02, 0.05], [0, 0.745, 1.0, 0.05], [0.155, 1.125, 0.75, 0.075], [-0.155, 1.125, 0.75, 0.075]],
    hairs: 3600,
    hair: (p, n, bone, r) => {
      if (p.y < 0.35) return undefined;
      if (bone === 3 || (bone === 2 && p.y < 0.98 && n.y < -0.1)) return { dir: [0, -1, -0.12], len: 0.24 + r() * 0.22, wide: 0.012, droop: 0.3, lift: 0.15 }; // the beard
      if (bone === 2) return p.y > 1.2 ? { dir: [n.x * 0.3, -0.35, 0.8], len: 0.14 + r() * 0.12, wide: 0.012, droop: 0.9, lift: 0.7 } : r() < 0.6 ? { dir: [0, -0.7, 0.4], len: 0.055, wide: 0.006, droop: 0.2, lift: 0.1 } : undefined; // the woolly crown
      if (bone >= 4) return p.y > 0.5 ? { dir: [0, -1, 0], len: 0.16 + r() * 0.14, wide: 0.011, droop: 0.3, lift: 0.25 } : undefined; // its shaggy legs
      const fore = p.z > -0.45;
      return { dir: [n.x * 0.2, -0.75, fore ? 0.15 : -0.6], len: fore ? 0.17 + r() * 0.17 : 0.09, wide: 0.012, droop: 0.6, lift: 0.35 };
    },
    plumes: [],
  };
}

function lion(): Beast {
  return {
    pivots: [[0, 1.3, -0.02], [0, 1.56, 0.26], [0, 1.46, 0.4], [0.2, 0.98, 0.08], [-0.2, 0.98, 0.08]],
    prims: [
      ell(0, [0, 1.0, -0.32], [0.31, 0.38, 0.62]), ell(0, [0, 1.08, 0.02], [0.32, 0.42, 0.3]), cone(1, [0, 1.25, 0], [0, 1.52, 0.2], 0.26, 0.2),
      // A broad skull, a long flat nose, a deep square muzzle, heavy brows and cheeks.
      ell(2, [0, 1.66, 0.34], [0.215, 0.185, 0.22]), cone(2, [0, 1.735, 0.5], [0, 1.575, 0.77], 0.085, 0.07, 0.06), ell(2, [0, 1.505, 0.7], [0.115, 0.085, 0.13], undefined, 0.05),
      ell(2, [0, 1.57, 0.84], [0.066, 0.036, 0.03], [0.35, 0, 0], 0.012),
      ...both((s) => [ell(2, [0.062 * s, 1.505, 0.775], [0.068, 0.058, 0.07], undefined, 0.02), ell(2, [0.1 * s, 1.735, 0.555], [0.075, 0.03, 0.05], [0, 0, 0.12 * s], 0.03), ell(2, [0.135 * s, 1.585, 0.49], [0.07, 0.08, 0.1], undefined, 0.11),
        ell(2, [0.205 * s, 1.875, 0.32], [0.082, 0.088, 0.035], [0, 0.3 * s, -0.45 * s], 0.025),
        ...chain(s > 0 ? 4 : 5, [[0.2 * s, 0.98, 0.08, 0.16], [0.2 * s, 0.55, 0.06, 0.095], [0.2 * s, 0.12, 0.08, 0.075]]), ell(s > 0 ? 4 : 5, [0.2 * s, 0.06, 0.16], [0.1, 0.07, 0.15])]),
      cone(3, [0, 1.45, 0.42], [0, 1.4, 0.72], 0.1, 0.07, 0.03),
    ],
    horns: both((s) => [cone(2, [0.055 * s, 1.47, 0.8], [0.052 * s, 1.385, 0.805], 0.015, 0.002, 0.004)]),
    eyes: [{ at: [0.1, 1.692, 0.592], r: 0.034 }, { at: [-0.1, 1.692, 0.592], r: 0.034 }],
    dark: [[0, 1.575, 0.87, 0.075], [0, 1.5, 0.86, 0.03], [0.045, 1.445, 0.84, 0.042], [-0.045, 1.445, 0.84, 0.042], [0.09, 1.45, 0.77, 0.04], [-0.09, 1.45, 0.77, 0.04], [0.1, 1.69, 0.6, 0.07], [-0.1, 1.69, 0.6, 0.07], [0.075, 1.63, 0.68, 0.035], [-0.075, 1.63, 0.68, 0.035], [0.205, 1.88, 0.36, 0.05], [-0.205, 1.88, 0.36, 0.05]],
    hairs: 4200,
    hair: (p, n, bone, r) => {
      if (p.y < 0.35) return undefined;
      const face = bone === 2 && (p.z > 0.4 || (p.y > 1.8 && Math.abs(p.x) > 0.13)) && Math.hypot(p.x / 0.3, (p.y - 1.62) / 0.33) < 1;
      if (face) return r() < 0.55 ? { dir: [n.x, n.y * 0.6, -0.5], len: 0.04, wide: 0.004, droop: 0.05, lift: 0.1 } : undefined;
      if (bone === 3) return p.z < 0.6 ? { dir: [n.x * 0.5, -1, 0.05], len: 0.2 + r() * 0.15, wide: 0.012, droop: 0.3, lift: 0.2 } : undefined;
      if (bone === 2 || bone === 1 || (bone === 0 && p.z > -0.12 && p.y > 0.75)) { // the mane, streaming from the face outward and down
        const a = Math.atan2(p.y - 1.6, p.x), up = Math.max(0, Math.sin(a));
        return { dir: [Math.cos(a) * 1.1, Math.sin(a) * 0.9 + 0.1, -0.35 - 0.5 * up], len: 0.24 + r() * 0.26, wide: 0.014, droop: 0.75, lift: 0.5 };
      }
      return r() < 0.35 ? { dir: [0, -0.5, -0.8], len: 0.06, wide: 0.007, droop: 0.2, lift: 0.12 } : undefined;
    },
    plumes: [],
  };
}

function serpent(): Beast {
  const coil: [number, number, number, number][] = [];
  for (let i = 0; i <= 15; i++) { const a = -0.6 + (i / 15) * 5.6; coil.push([Math.sin(a) * (0.62 - i * 0.012), 0.16 + i * 0.012, -Math.cos(a) * (0.62 - i * 0.012) - 0.1, 0.1 + i * 0.006]); }
  const e = coil[coil.length - 1];
  return {
    pivots: [[0, 1.05, -0.2], [0, 1.72, 0.02], [0, 1.74, 0.1], [0.12, 1.4, -0.05], [-0.12, 1.4, -0.05]],
    prims: [
      ...chain(0, [...coil, [e[0] * 0.75, 0.5, e[2] * 0.85, 0.19], [0, 0.85, -0.36, 0.185], [0, 1.15, -0.26, 0.17]], 0.05),
      ...chain(1, [[0, 1.15, -0.26, 0.17], [0, 1.45, -0.1, 0.15], [0, 1.72, 0.0, 0.12]], 0.05),
      ell(4, [0.17, 1.45, -0.09], [0.2, 0.33, 0.055], [-0.35, 0.25, 0.18], 0.1), ell(5, [-0.17, 1.45, -0.09], [0.2, 0.33, 0.055], [-0.35, -0.25, -0.18], 0.1),
      ell(2, [0, 1.8, 0.12], [0.145, 0.095, 0.2]), ell(2, [0, 1.775, 0.32], [0.1, 0.062, 0.14]),
      ...both((s) => [ell(2, [0.095 * s, 1.85, 0.17], [0.05, 0.024, 0.1], [0.1, 0, -0.35 * s], 0.03), ell(2, [0.035 * s, 1.8, 0.44], [0.018, 0.012, 0.018], undefined, 0.01)]),
      cone(3, [0, 1.735, 0.08], [0, 1.715, 0.36], 0.075, 0.045, 0.02),
    ],
    horns: both((s) => [cone(2, [0.055 * s, 1.75, 0.38], [0.05 * s, 1.655, 0.37], 0.012, 0.002, 0.004), cone(2, [0.1 * s, 1.88, 0.08], [0.16 * s, 1.99, -0.06], 0.022, 0.004, 0.01)]),
    eyes: [{ at: [0.112, 1.822, 0.24], r: 0.029 }, { at: [-0.112, 1.822, 0.24], r: 0.029 }],
    dark: [[0.03, 1.8, 0.45, 0.025], [-0.03, 1.8, 0.45, 0.025], [0.112, 1.822, 0.24, 0.055], [-0.112, 1.822, 0.24, 0.055], [0.17, 1.52, -0.02, 0.07], [-0.17, 1.52, -0.02, 0.07]],
    hairs: 1500,
    hair: (p, n, bone, r) => {
      if (n.z < 0.1 && Math.abs(p.x) < 0.07 && p.y > 0.6 && n.y > -0.4) return { dir: [p.x * 2, 0.5, -0.8], len: 0.12 + r() * 0.16, wide: 0.014, droop: 0.35, lift: 0.6 }; // the crest down its back
      if (bone >= 4 && Math.abs(p.x) > 0.24) return { dir: [Math.sign(p.x), 0.1, -0.25], len: 0.07 + r() * 0.08, wide: 0.012, droop: 0.2, lift: 0.1 }; // the hood's fringe
      return undefined;
    },
    plumes: [],
  };
}

function owl(): Beast {
  const plumes: Beast['plumes'] = [];
  for (const s of [1, -1]) {
    for (let i = 0; i < 26; i++) { // three rows along each spread wing: long flight feathers, then shorter ones over them
      const row = i < 13 ? 0 : i < 20 ? 1 : 2, n = row === 0 ? 13 : row === 1 ? 7 : 6, k = (row === 0 ? i : row === 1 ? i - 13 : i - 20) / (n - 1);
      const x = 0.36 + k * 1.05, y = 1.38 + Math.sin(k * 2.4) * 0.26, z = -0.06 - k * 0.06 + row * 0.025, out = 0.12 + k * 1.05, len = (row === 0 ? 0.62 + k * 0.34 : row === 1 ? 0.42 : 0.25);
      plumes.push({ a: [x * s, y, z], b: [(x + Math.sin(out) * len) * s, y - Math.cos(out) * len, z + 0.1 + row * 0.02], w: row === 0 ? 0.052 : 0.06, bone: s > 0 ? 4 : 5 });
    }
  }
  return {
    pivots: [[0, 1.4, 0], [0, 1.52, 0.04], [0, 1.6, 0.3], [0.3, 1.38, -0.04], [-0.3, 1.38, -0.04]],
    prims: [
      ell(0, [0, 0.95, -0.04], [0.36, 0.58, 0.32]), ell(0, [0, 1.22, 0.02], [0.35, 0.34, 0.3]), cone(1, [0, 1.35, 0], [0, 1.55, 0.05], 0.27, 0.26),
      ell(2, [0, 1.75, 0.05], [0.37, 0.3, 0.29]),
      ...both((s) => [ell(2, [0.15 * s, 1.74, 0.275], [0.17, 0.19, 0.05], [0, 0.35 * s, 0], 0.015), cone(2, [0.03 * s, 1.78, 0.35], [0.24 * s, 1.95, 0.25], 0.026, 0.034, 0.02), cone(2, [0.22 * s, 1.96, 0.12], [0.36 * s, 2.24, 0.04], 0.075, 0.012, 0.06),
        ...chain(s > 0 ? 4 : 5, [[0.3 * s, 1.36, -0.04, 0.12], [0.72 * s, 1.6, -0.08, 0.085], [1.15 * s, 1.62, -0.11, 0.055], [1.42 * s, 1.5, -0.12, 0.03]])]),
    ],
    horns: [cone(2, [0, 1.73, 0.35], [0, 1.59, 0.42], 0.042, 0.006, 0.01)],
    eyes: [{ at: [0.14, 1.75, 0.295], r: 0.062 }, { at: [-0.14, 1.75, 0.295], r: 0.062 }],
    dark: [[0.14, 1.75, 0.31, 0.105], [-0.14, 1.75, 0.31, 0.105], [0, 1.66, 0.34, 0.05]],
    hairs: 3600,
    hair: (p, n, bone, r) => {
      if (p.y < 0.4) return undefined;
      if (bone === 2) {
        for (const s of [1, -1]) { const dx = p.x - 0.14 * s, dy = p.y - 1.75, d = Math.hypot(dx, dy); if (p.z > 0.2 && p.x * s > 0 && d > 0.07 && d < 0.2) return { dir: [dx / d, dy / d, -0.1], len: 0.05 + r() * 0.03, wide: 0.007, droop: 0, lift: 0.08 }; } // the rays round its eyes
        return p.y > 1.98 && Math.abs(p.x) > 0.2 ? { dir: [Math.sign(p.x) * 0.5, 1, -0.1], len: 0.09 + r() * 0.07, wide: 0.014, droop: 0, lift: 0.1 } : { dir: [n.x * 0.4, -0.6, -0.5], len: 0.07 + r() * 0.04, wide: 0.014, droop: 0.2, lift: 0.18 };
      }
      return { dir: [n.x * 0.15, -1, 0], len: bone >= 4 ? 0.08 : 0.1 + r() * 0.06, wide: 0.02, droop: 0.15, lift: 0.2 };
    },
    plumes,
  };
}

const BEASTS = [bison, lion, serpent, owl];
/** Each guardian's turning points (wardSpirits.ts poses it). */
export const PIVOTS: readonly (readonly V[])[] = BEASTS.map((b) => b().pivots);

const seeded = (n: number): (() => number) => { let s = n; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

/** A guardian's shape (tribe 0..3). cell: how finely it is meshed (m). */
export function guardianGeometry(tribe: number, cell = 0.021): THREE.BufferGeometry {
  const B = BEASTS[tribe](), rnd = seeded(77 + tribe * 131);
  const skin = (prims: Prim[], kind: number, k: number, c: number): THREE.BufferGeometry => sdfGeometry(prims, { cell: c, k, bones: 6, blend: 0.05, paint: (x, y, z) => new THREE.Color(kind / 4, kind === KIND.skin ? Math.max(0, ...B.dark.map(([a, b, d, r]) => Math.min(1, 1.6 - (1.2 * Math.hypot(x - a, y - b, z - d)) / r))) : 0, Math.abs(Math.sin(x * 91.7 + y * 37.1 + z * 53.9))) });
  const body = skin(B.prims, KIND.skin, 0.09, cell), parts = [body];
  if (B.horns.length) parts.push(skin(B.horns, KIND.horn, 0.01, tribe === 0 ? 0.014 : 0.006));
  const P: number[] = [], M: number[] = [], C: number[] = [], I: number[] = [], S: number[] = [], W: number[] = [];
  const put = (p: THREE.Vector3, n: THREE.Vector3, kind: number, along: number, own: number, bones: readonly number[], weights: readonly number[]): number => {
    P.push(p.x, p.y, p.z); M.push(n.x, n.y, n.z); C.push(kind / 4, along, own); S.push(...bones); W.push(...weights);
    return P.length / 3 - 1;
  };
  // The coat: thin ribbons that taper to a point, each leaving the skin along its own way and bending down.
  const bp = body.attributes.position, bn = body.attributes.normal, bi = body.attributes.skinIndex, bw = body.attributes.skinWeight, p = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3(), side = new THREE.Vector3(), q = new THREE.Vector3();
  let grown = 0;
  for (let tries = 0; tries < B.hairs * 3 && grown < B.hairs; tries++) {
    const v = Math.floor(rnd() * bp.count);
    p.fromBufferAttribute(bp, v); n.fromBufferAttribute(bn, v);
    const h = B.hair(p, n, bi.getX(v), rnd);
    if (!h) continue;
    grown++;
    d.set(h.dir[0], h.dir[1], h.dir[2]).normalize();
    d.addScaledVector(n, h.lift - d.dot(n)).add(q.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.35)).normalize();
    side.crossVectors(d, n);
    if (side.lengthSq() < 1e-4) continue;
    side.normalize();
    const own = rnd(), bones = [bi.getX(v), bi.getY(v), bi.getZ(v), bi.getW(v)], weights = [bw.getX(v), bw.getY(v), bw.getZ(v), bw.getW(v)], steps = 4, curl = (rnd() - 0.5) * 0.5;
    let a = -1, b = -1;
    q.copy(p).addScaledVector(n, -0.01);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, w = h.wide * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.6 + 0.2) * Math.PI * 0.5)) * (1 - t ** 3);
      const l = put(q.clone().addScaledVector(side, w), n, KIND.thread, t, own, bones, weights), r = k < steps ? put(q.clone().addScaledVector(side, -w), n, KIND.thread, t, own, bones, weights) : l;
      if (a >= 0) { I.push(a, b, l); if (k < steps) I.push(b, r, l); }
      a = l; b = r;
      q.addScaledVector(d, h.len / steps);
      d.y -= (h.droop * 1.1) / steps; d.addScaledVector(side, curl / steps).normalize();
    }
  }
  // The long feathers: broad blades with a bright quill, a little bowed.
  for (const f of B.plumes) {
    const a = new THREE.Vector3(...f.a), b = new THREE.Vector3(...f.b), dir = b.clone().sub(a), len = dir.length(), own = rnd(), bones = [f.bone, 0, 0, 0], one = [1, 0, 0, 0], steps = 7;
    dir.normalize(); side.crossVectors(dir, q.set(0, 0, 1)).normalize(); n.crossVectors(side, dir).normalize();
    let last: number[] = [];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, w = f.w * Math.min(1, 0.35 + t * 2.2) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.72) / 0.28) ** 2)), c = a.clone().addScaledVector(dir, len * t).addScaledVector(n, 0.05 * Math.sin(t * Math.PI));
      const row = [-1, 0, 1].map((s) => put(c.clone().addScaledVector(side, w * s).addScaledVector(n, s ? -0.012 : 0), n.clone().addScaledVector(side, s * 0.5).normalize(), KIND.thread, s ? t * 0.55 : 0.85, own, bones, one));
      if (last.length) for (let i = 0; i < 2; i++) I.push(last[i], last[i + 1], row[i], last[i + 1], row[i + 1], row[i]);
      last = row;
    }
  }
  const coat = new THREE.BufferGeometry();
  coat.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  coat.setAttribute('normal', new THREE.Float32BufferAttribute(M, 3));
  coat.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  coat.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(S, 4));
  coat.setAttribute('skinWeight', new THREE.Float32BufferAttribute(W, 4));
  coat.setIndex(I);
  parts.push(coat);
  for (const e of B.eyes) {
    const g = new THREE.SphereGeometry(e.r, 14, 10); g.deleteAttribute('uv'); g.translate(...e.at);
    const c = g.attributes.position.count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: c * 3 }, (_, i) => (i % 3 === 0 ? KIND.eye / 4 : 0)), 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: c * 4 }, (_, i) => (i % 4 ? 0 : 2)), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: c * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
    parts.push(g);
  }
  const out = mergeGeometries(parts)!;
  out.computeBoundingSphere();
  return out;
}
