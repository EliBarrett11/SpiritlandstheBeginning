/**
 * Tribe identities proof: the Bison Huts as in the approved picture (docs/reference/tribes/bison_huts.jpg): a shaggy
 * dark roof with a dyed cloth in cream steps, tied down with ropes; painted clay walls on big boulders; two thick log posts
 * with a crossbar and a great bison skull over the door. What every tribe's Huts share is in tribeHut.ts. Pure geometry.
 */
import {
  add, cross, DOOR_H, DOOR_W, KIND, KL, lashing, lerp3, mul, noise2, norm, pole, roofNormal, roofPoint, smooth, stone, sub, surface, tube, wallPoint,
  rng,
  type Builder, type HutModel, type LodOpts, type RoofSpec, type V3, type WallSpec,
} from './hutKit';
import { BISON_ART } from './tribeArt';
import { art, BONE, buildTribeHuts, CORD, doorway, overRidge, type LodgeLook, type Path } from './tribeHut';

/** Two bone toggles and red beads hanging on cords from p. */
function toggles(O: Builder, p: V3, side: V3, drop: number, tIn: number, k: number): void {
  for (const sgn of [-1, 1]) {
    const top = add(p, mul(side, sgn * 0.035 * k)), foot = add(top, [0, -drop, 0]);
    O.begin('charm cord', { layer: KL.rope, kind: KIND.solid, tIn, tint: CORD });
    tube(O, [top, foot], [0.009 * k, 0.009 * k], 3, p);
    O.begin('charm bead', { layer: KL.daub, kind: KIND.solid, tIn, tint: [1.1, 0.28, 0.16] });
    tube(O, [add(foot, [0, 0.03 * k, 0]), foot, add(foot, [0, -0.03 * k, 0])], [0.012 * k, 0.022 * k, 0.012 * k], 5, p);
    O.begin('bone toggle', { layer: KL.daub, kind: KIND.solid, tIn, tint: BONE });
    const q = add(foot, [0, -0.03 * k, 0]);
    tube(O, [q, add(q, [0, -0.05 * k, 0]), add(q, [0, -0.13 * k, 0]), add(q, [0, -0.17 * k, 0])], [0.012 * k, 0.02 * k, 0.029 * k, 0.012 * k], 6, p);
  }
}

/** A bison skull seen from the front: broad brow, eye sockets, a long narrow nose; great horns out and up. */
function greatSkull(O: Builder, L: LodOpts, at: V3, out: V3, k: number, tIn: number): void {
  const side = norm(cross([0, 1, 0], out));
  const P = (x: number, y: number, z: number): V3 => add(at, add(add(mul(side, x * k), [0, y * k, 0]), mul(out, z * k)));
  const rows = [18, 10, 6, 3][L.lod], cols = [24, 14, 8, 5][L.lod];
  // Half width and depth down the face, from the poll (0) to the nose tip (1).
  const prof: [number, number, number][] = [[0, 0.1, 0.05], [0.08, 0.155, 0.12], [0.22, 0.165, 0.15], [0.36, 0.15, 0.15], [0.5, 0.1, 0.13], [0.72, 0.075, 0.11], [0.9, 0.066, 0.085], [1, 0.035, 0.03]];
  const ev = (t: number): [number, number] => {
    let i = 0;
    while (i < prof.length - 2 && prof[i + 1][0] < t) i++;
    const f = smooth(prof[i][0], prof[i + 1][0], t);
    return [prof[i][1] + (prof[i + 1][1] - prof[i][1]) * f, prof[i][2] + (prof[i + 1][2] - prof[i][2]) * f];
  };
  O.begin('great skull', { layer: KL.daub, kind: KIND.solid, tIn, tint: BONE });
  surface(O, rows + 1, cols, true, (ri, ci) => {
    const t = ri / rows, a = (ci / cols) * Math.PI * 2;
    const [w, d] = ev(t);
    const x = Math.cos(a) * w, front = Math.sin(a);
    let z = front * d * (front > 0 ? 1 : 0.5);
    const hole = (hx: number, ht: number, rx: number, rt: number): number => (front > 0 ? smooth(1, 0.55, Math.hypot((Math.abs(x) - hx) / rx, (t - ht) / rt)) : 0);
    const eye = hole(0.104, 0.37, 0.05, 0.085), nose = hole(0.024, 0.86, 0.02, 0.09);
    z -= eye * 0.09 + nose * 0.05;
    // The brow's ridge over the eyes, the seam down the middle.
    if (front > 0) z += 0.018 * Math.exp(-(((t - 0.24) / 0.05) ** 2)) * smooth(0.03, 0.1, Math.abs(x));
    const dark = 1 - 0.93 * Math.max(eye, nose);
    const age = (0.86 + 0.2 * noise2(x * 40 + 3, t * 13, 5)) * (1 - 0.22 * Math.exp(-((x / 0.008) ** 2)) * (front > 0 ? 1 : 0)) * dark;
    return { p: P(x, 0.24 - t * 0.62, z), u: a * 0.03, v: t * 0.16, tint: [BONE[0] * age, BONE[1] * age * 0.98, BONE[2] * age * 0.93] };
  }, (p) => [at[0], p[1], at[2]], () => at);
  for (const sgn of [-1, 1]) {
    const pts = ([[0.1, 0.13, 0.02], [0.22, 0.115, 0.03], [0.34, 0.12, 0.05], [0.44, 0.17, 0.07], [0.5, 0.26, 0.08], [0.505, 0.36, 0.07], [0.46, 0.455, 0.05]] as V3[]).map(([x, y, z]) => P(sgn * x, y, z));
    const radii = [0.062, 0.066, 0.062, 0.053, 0.04, 0.024, 0.005].map((r) => r * k);
    O.begin('great horn', { layer: KL.wood, kind: KIND.solid, tIn });
    const from = O.count;
    tube(O, pts, radii, [10, 7, 5, 4][L.lod], at, false, 1, 0.12, 7);
    O.retint(from, (p) => {
      const t = smooth(0.18 * k, 0.46 * k, p[1] - at[1]);
      return [1.15 - 0.9 * t, 1.0 - 0.8 * t, 0.82 - 0.66 * t];
    });
    if (L.lod <= 1) {
      O.begin('horn binding', { layer: KL.rope, kind: KIND.solid, tIn, tint: CORD });
      lashing(O, lerp3(pts[0], pts[1], 0.75), sub(pts[1], pts[0]), 0.066 * k, 0.06 * k, 9);
    }
  }
}

/** The dark, shaggy colour of the roof: brown-black at the roots, sun-bleached in patches. */
function furTint(p: V3, seed: number): V3 {
  const n = noise2(p[0] * 2.3 + p[1] * 1.7, p[2] * 2.3, seed), f = noise2(p[0] * 9, p[2] * 9 + p[1] * 6, seed + 1);
  const k = 0.42 + 0.24 * n + 0.2 * f;
  return [k * 0.92, k * 0.86, k * 0.92];
}

/** Boulders at even steps along the wall's foot, half buried. */
export function boulders(O: Builder, W: WallSpec, L: LodOpts, n: number, at: (u: number) => number, seed: number, r: () => number, big = 1): void {
  for (let k = 0; k < n; k++) {
    const a = at(k / (n - 1));
    const p = wallPoint(W, a, 0, -0.16 - r() * 0.08);
    const size = (0.27 + r() * 0.16) * big, sink = 0.14 + r() * 0.1;
    O.begin(`footing stone ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.01 + (0.11 * k) / n, grounded: true, sink, tint: [0.62 + r() * 0.2, 0.62 + r() * 0.18, 0.62 + r() * 0.18] });
    stone(O, [p[0], size * 0.62 - sink, p[2]], size, size * 0.84, size * 0.86, seed + 100 + k, L.lod >= 2 ? 1 : 2, a + r());
  }
}

/** The front (facing +z): thick posts a step out from the wall, clay cheeks between, the crossbar, the skull and the
 *  door cloth. front: the ground under the door; skull: its size; bar: the crossbar's half length. */
function porch(O: Builder, C: Builder, L: LodOpts, front: V3, o: { skull: number; bar: number }, seed: number): void {
  const out: V3 = [0, 0, 1], side: V3 = [1, 0, 0];
  const px = DOOR_W / 2 + 0.17, barY = DOOR_H + 0.34;
  for (const sgn of [-1, 1]) {
    const foot = add(front, mul(side, sgn * px));
    O.begin(`door post ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: sgn > 0 ? 0.16 : 0.12, grounded: true, sink: 0.25, tint: [0.98, 0.9, 0.8] });
    tube(O, [add(foot, [0, -0.25, 0]), add(foot, [0, 0.25, 0]), add(foot, [0, 1.2, 0]), add(foot, [0, barY + 0.2, 0])], [0.2, 0.18, 0.165, 0.16], [14, 9, 6, 4][L.lod], foot, true, 1, 0.1, seed + sgn);
    if (L.lod <= 2) art(C, 'post paint', BISON_ART.post, 1.0, [12, 8, 4, 2][L.lod], 1, 0, (p) => [foot[0], p[1], foot[2]], (x, y) => {
      const a = (x - 0.5) * Math.PI * 1.35;
      const rr = 0.186;
      return add(foot, [Math.sin(a) * rr, 0.62 + y * 0.95, Math.cos(a) * rr]);
    });
    O.begin('porch cheek', { layer: KL.daub, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.16, tint: [0.72, 0.64, 0.56] });
    surface(O, 2, 3, false, (ri, ci) => ({ p: [foot[0] + sgn * 0.05 * ci, front[1] + (ri === 0 ? -0.16 : barY), foot[2] - ci * 0.32], u: ci * 0.32, v: ri * barY }), (p) => add(p, [-sgn, 0, 0]), () => foot);
    if (L.lod <= 1) for (const [y, h, rr] of [[0.33, 0.06, 0.182], [0.42, 0.05, 0.18], [barY - 0.02, 0.2, 0.172]]) {
      O.begin('post binding', { layer: KL.rope, kind: KIND.solid, tIn: 0.46, tint: CORD });
      lashing(O, add(foot, [0, y, 0]), [0, 1, 0], rr, h, 12);
    }
  }
  const bar = add(front, [0, barY, 0.2]);
  O.begin('crossbar', { layer: KL.wood, kind: KIND.solid, tIn: 0.19, tint: [1.1, 1.0, 0.88] });
  pole(O, add(bar, mul(side, -o.bar)), add(bar, mul(side, o.bar)), 0.085, 0.08, seed + 210, [10, 7, 5, 4][L.lod], 3, 0.02, true);
  if (L.lod <= 1) for (const sgn of [-1, 1]) {
    // Crossed cords over the joint.
    for (const d of [-1, 1]) {
      O.begin('crossbar lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.46, tint: CORD });
      const c = add(bar, mul(side, sgn * px));
      tube(O, [-1, -0.5, 0, 0.5, 1].map((t) => add(c, [t * 0.17, t * d * 0.13, 0.1 - 0.07 * t * t])), [0.02, 0.024, 0.026, 0.024, 0.02], 5, c);
    }
    toggles(O, add(bar, [sgn * 0.3, -0.06, 0.09]), side, 0.11, 1.02, 1.15);
  }
  if (o.skull) greatSkull(O, L, add(bar, [0, 0.4 * (o.skull / 1.45), 0.07]), out, o.skull, 1.02);
  doorway(O, C, L, BISON, front, barY, seed);
}

/** A rope down the roof at angle at(k), k 0..9, from height `top` (0..1), knotted, with bone toggles at its end. */
function roofRope(O: Builder, L: LodOpts, R: RoofSpec, at: (k: number) => number, top: number, seed: number): void {
  const line: V3[] = [];
  const a = at(9);
  for (let k = 0; k <= 9; k++) {
    const s = top - ((top - 0.17) * k) / 9, p = roofPoint(R, s, at(k), 0.265 + (top === 1 ? 0.03 : 0));
    line.push(top === 1 ? overRidge(R, p, s, 0.33) : p);
  }
  O.begin('roof rope', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
  tube(O, line, line.map(() => 0.026), Math.max(4, L.sides - 1), line[0]);
  if (L.lod <= 1) {
    O.begin('roof rope knot', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
    stone(O, line[6], 0.075, 0.06, 0.075, seed + 9, 1, a);
    const end = line[9];
    toggles(O, add(end, mul(roofNormal(R, 0.17, a), 0.04)), norm([-Math.sin(a), 0, Math.cos(a)]), 0.06, 1.01, 1.9);
  }
}

/** Whole hides thrown over the longhouse's slopes, their edges ragged. */
function roofHides(O: Builder, L: LodOpts, R: RoofSpec, eave: Path, seed: number, r: () => number): void {
  for (const [u, w, s0] of [[0.12, 1.5, 0.2], [0.27, 1.7, 0.14], [0.66, 1.6, 0.18], [0.83, 1.4, 0.13]]) {
    const n = [12, 7, 4][L.lod], k = 0.8 + 0.25 * r(), ph = r() * 20;
    O.begin('roof hide', { layer: KL.hide, kind: KIND.solid, tIn: 0.985, tint: [0.5 * k, 0.45 * k, 0.45 * k] });
    surface(O, n + 1, n + 1, false, (ri, ci) => {
      const x = ci / n - 0.5, y = ri / n;
      // Legs of the hide reach down at its corners; the edge between is torn.
      const foot = 0.06 * Math.cos(x * Math.PI * 2) + 0.14 * noise2(x * 13 + ph, 1, seed);
      const s = s0 + foot * 0.55 + (0.72 - s0) * y;
      const wide = w * (1 + 0.14 * noise2(y * 7 + ph, 4, seed) - 0.1 * Math.sin(y * Math.PI));
      return { p: roofPoint(R, s, eave.a(u + (x * wide) / eave.length), 0.235 + 0.02 * noise2(x * 5 + ph, y * 5, seed)), u: x * w, v: y * 1.9 };
    }, (p) => [0, Math.min(p[1] - 1, 1), p[2]], () => roofPoint(R, 0.6, eave.a(u), 0.2));
  }
}

/** A short pair of horns on a carved pole's top. */
function poleHorns(O: Builder, L: LodOpts, at: V3, r: number, tIn: number): void {
  for (const sgn of [-1, 1]) {
    O.begin('pole horn', { layer: KL.wood, kind: KIND.solid, tIn });
    const from = O.count;
    tube(O, ([[0.1, 0, 0], [0.9, 0.05, 0], [1.9, 0.35, 0], [2.4, 1.2, 0], [2.2, 2.3, 0]] as V3[]).map(([x, y, z]) => add(at, [sgn * x * r, y * r, z])), [0.55, 0.52, 0.42, 0.26, 0.04].map((k) => k * r), [8, 6, 4, 3][L.lod], at);
    O.retint(from, (p) => { const t = smooth(0.3 * r, 2 * r, p[1] - at[1]); return [1.15 - 0.9 * t, 1.0 - 0.8 * t, 0.82 - 0.66 * t]; });
  }
}

/** A heap of boulders round a heavy post's foot. */
export function boulderHeap(O: Builder, L: LodOpts, at: V3, w: number, h: number, tIn: number, seed: number): void {
  const n = [6, 5, 4, 3][L.lod], r = rng(seed);
  for (let k = 0; k < n; k++) {
    const a = ((k + r() * 0.4) / n) * Math.PI * 2, size = h * (0.75 + r() * 0.4);
    O.begin('footing boulder', { layer: KL.stone, kind: KIND.solid, tIn, grounded: true, sink: 0.14, tint: mul([0.62, 0.62, 0.62], 1 + r() * 0.3) });
    stone(O, add(at, [Math.cos(a) * w * 0.5, size * 0.55 - 0.14, Math.sin(a) * w * 0.5]), size, size * 0.8, size * 0.85, seed + k, L.lod >= 2 ? 0 : 1, a);
  }
}

export const BISON: LodgeLook = {
  art: { ...BISON_ART, ridge: BISON_ART.skirt },
  thatch: (p, t, seed) => { const f = furTint(p, seed); return [t[0] * f[0] * 0.5, t[1] * f[1] * 0.46, t[2] * f[2] * 0.46]; },
  footings: boulders,
  footGap: 0.52,
  porch: (O, C, L, front, large, seed) => porch(O, C, L, front, large ? { skull: 2.0, bar: 1.25 } : { skull: 1.45, bar: 1.0 }, seed),
  band: [[7, 0.3, 0.95], [4, 0.2, 0.88], [16, 0.3, 0.95]],
  front: (O, C, L, front, o, seed) => porch(O, C, L, front, { skull: o.emblem * 1.15, bar: 1.0 }, seed),
  emblem: (O, _C, L, at, k, _deep, tIn) => greatSkull(O, L, at, [0, 0, 1], k * 1.15, tIn),
  foot: boulderHeap,
  cap: (O, _C, L, at, r, tIn) => poleHorns(O, L, at, r, tIn),
  rock: [0.62, 0.6, 0.6],
  hide: [0.36, 0.41, 0.5],
  roofRope,
  onRoof: roofHides,
};

/** The Bison Huts (small, annex, large) at every detail level. */
export function buildBisonHuts(seed = 6): HutModel[][] {
  return buildTribeHuts(BISON, seed);
}
