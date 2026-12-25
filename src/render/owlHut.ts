/**
 * Tribe identities proof: the Owl Huts as in the approved picture (docs/reference/tribes/owl_huts.jpg): walls of upright
 * birch logs, a roof laid with rows of dark and bleached feathers under a torn yellow cloth, and an owl's face round the
 * door: a painted eye on each side, a beak under the beam, two great feathers standing over it like ear tufts. What every
 * tribe's Huts share is in tribeHut.ts. Pure geometry.
 */
import {
  add, cross, DOOR_H, DOOR_W, gableOutline, KIND, KL, lashing, mul, noise2, norm, pole, smooth, sub, surface, tube, wallPoint, wallTop,
  type Builder, type HutModel, type LodOpts, type RoofSpec, type V3, type WallSpec,
} from './hutKit';
import { boulderHeap, boulders } from './bisonHut';
import { OWL_ART } from './tribeArt';
import { art, BONE, buildTribeHuts, CORD, doorway, type LodgeLook } from './tribeHut';

/** Peeled, weathered poles. */
const PALE: V3 = [1.12, 1.02, 0.9];

/** Grey-brown thatch, what shows of it between the feathers. */
function dryTint(p: V3, t: V3, seed: number): V3 {
  const k = 0.6 + 0.2 * noise2(p[0] * 2.1 + p[1] * 1.7, p[2] * 2.1, seed) + 0.14 * noise2(p[0] * 8, p[2] * 8 + p[1] * 6, seed + 1);
  return [t[0] * k * 0.95, t[1] * k * 0.88, t[2] * k * 0.86];
}

/** One birch log standing from foot to top (its outer half), `half` thick, bulging along `out`. */
function birch(O: Builder, L: LodOpts, foot: V3, top: V3, half: number, out: V3, tIn: number, seed: number): void {
  const n = [6, 4, 2, 2][L.lod], side = norm(cross([0, 1, 0], out)), g = 0.62 + 0.6 * noise2(seed * 3.7, 1, 5), long = Math.hypot(...sub(top, foot)), turn = noise2(seed * 1.3, 4, 9) * 3;
  O.begin('birch log', { layer: KL.birchbark, kind: KIND.solid, tIn, grounded: true, sink: 0.1 });
  const ys = L.lod <= 1 ? [0, 0.2, 0.6, 1] : [0, 1];
  surface(O, ys.length, n + 1, false, (ri, ci) => {
    const a = (ci / n) * Math.PI, y = ys[ri], w = half * (1.1 - 0.16 * y), c = -Math.cos(a), s = Math.sin(a);
    const at: V3 = [foot[0] + (top[0] - foot[0]) * y, foot[1] + (top[1] - foot[1]) * y, foot[2] + (top[2] - foot[2]) * y];
    // Dark where it touches the next one and near the ground.
    const k = g * (0.42 + 0.58 * s) * (0.62 + 0.38 * smooth(0, 0.35, y * long)) * (1 - 0.35 * smooth(long - 0.4, long, y * long));
    return { p: add(at, add(mul(side, c * w), mul(out, s * w))), u: turn + a * half, v: turn + y * long, tint: [k * 1.12, k, k * (0.8 + 0.06 * g)] };
  }, (p) => sub(p, mul(out, half * 2)), () => foot);
}

/** Birch logs side by side over the clay, leaning in; under a gabled roof those at its open end reach up to it. */
function logWall(O: Builder, L: LodOpts, W: WallSpec, at: (u: number) => number, seed: number, gabled?: RoofSpec): void {
  const wide = [0.2, 0.26, 0.4, 0.62][L.lod], m = 240, run: number[] = [0];
  let last = wallPoint(W, at(0), 0);
  for (let k = 1; k <= m; k++) { const p = wallPoint(W, at(k / m), 0); run.push(run[k - 1] + Math.hypot(p[0] - last[0], p[2] - last[2])); last = p; }
  const n = Math.round(run[m] / wide), edge = gabled ? gableOutline({ ...gabled, gableZ: W.rz }, 24, -0.12).map((p) => [Math.abs(p[0]), p[1]]) : [];
  const under = (x: number): number => { for (let k = 1; k < edge.length; k++) if (edge[k][0] <= Math.abs(x)) { const [a, b] = [edge[k - 1], edge[k]], f = (Math.abs(x) - b[0]) / Math.max(1e-3, a[0] - b[0]); return b[1] + (a[1] - b[1]) * Math.min(1, f); } return edge[edge.length - 1][1]; };
  for (let k = 0, q = 0; k < n; k++) {
    const want = ((k + 0.5) / n) * run[m];
    while (q < m - 1 && run[q + 1] < want) q++;
    const a = at((q + (want - run[q]) / Math.max(1e-6, run[q + 1] - run[q])) / m), j = noise2(k * 2.3, seed, 3), j2 = noise2(k * 5.9, seed, 4);
    const c = wallPoint(W, a, 0), e = 0.02, t = sub(wallPoint(W, a + e, 0), wallPoint(W, a - e, 0)), out = norm([t[2], 0, -t[0]]);
    const face = norm([c[0] - W.cx, 0, c[2] - W.cz]), dir = out[0] * face[0] + out[2] * face[2] < 0 ? mul(out, -1) : out;
    const front = gabled && c[2] > W.rz * 0.86, high = front ? Math.max(W.h, under(c[0]) - 0.04) : wallTop(W, a) + 0.02;
    const lean = front ? 0.05 : 0.17 + 0.05 * j;
    birch(O, L, add(c, add(mul(dir, lean), [0, -0.15, 0])), add(c, add(mul(dir, 0.02), [0, high, 0])), (run[m] / n / 2) * (1.02 + 0.22 * j2), dir, 0.76 + 0.03 * j, seed + k);
  }
  if (gabled) for (let x = -0.84; x <= 0.85; x += Math.max(0.21, wide)) {
    const y0 = W.hDoor - 0.1, y1 = under(x) - 0.04;
    if (y1 > y0 + 0.1) {
      O.begin('gable log', { layer: KL.birchbark, kind: KIND.solid, tIn: 0.78, tint: [[0.98, 0.86, 0.68], [0.76, 0.65, 0.5], [1.08, 0.96, 0.77]][Math.abs(Math.round(x * 7)) % 3] as V3 });
      tube(O, [[x, y0, W.rz + 0.02], [x, y1, W.rz + 0.02]], [0.12, 0.11], [8, 6, 4, 3][L.lod], [x, y0, W.rz]);
    }
  }
  if (L.lod >= 2 || gabled) return;
  // A withy bound round them.
  for (const y of [W.h * 0.78]) {
    O.begin('log tie', { layer: KL.rope, kind: KIND.solid, tIn: 0.8, tint: CORD });
    const q = L.lod ? 26 : 48, pts = Array.from({ length: q + 1 }, (_, k) => wallPoint(W, at(0.05 + (0.9 * k) / q), y + 0.02 * Math.sin(k * 1.9), -0.15));
    tube(O, pts, pts.map(() => 0.022), [5, 4][L.lod], pts[0]);
  }
}

/** A round of painted hide laced in a hoop, r wide: an owl's eye looking along out. */
function eyeDisc(O: Builder, C: Builder, L: LodOpts, at: V3, out: V3, r: number, tIn: number): void {
  const side = norm(cross([0, 1, 0], out)), up = cross(out, side), n = [28, 16, 10, 6][L.lod];
  const ring = (a: number, d: number, z: number): V3 => add(at, add(add(mul(side, Math.cos(a) * d), mul(up, Math.sin(a) * d)), mul(out, z)));
  art(C, 'painted eye', OWL_ART.eye, tIn, [6, 4, 2, 1][L.lod], [6, 4, 2, 1][L.lod], 0, (p) => sub(p, out), (x, y) => {
    const a = x * 2 - 1, b = y * 2 - 1;
    return add(at, add(add(mul(side, a * r), mul(up, b * r)), mul(out, 0.035 + 0.05 * r * Math.max(0, 1 - a * a - b * b))));
  });
  // Its back, so it is never see-through.
  O.begin('eye back', { layer: KL.hide, kind: KIND.solid, tIn, tint: [0.7, 0.64, 0.56] });
  surface(O, 2, n, true, (ri, ci) => { const a = (ci / n) * Math.PI * 2; return { p: ring(a, ri ? r * 0.98 : 0.001, ri ? 0.01 : -0.05), u: ri * r, v: a * 0.1 }; }, (p) => add(p, out), () => at);
  if (L.lod >= 3) return;
  O.begin('eye hoop', { layer: KL.wood, kind: KIND.solid, tIn, tint: [0.8, 0.68, 0.54] });
  const pts = Array.from({ length: n + 1 }, (_, k) => ring((k / n) * Math.PI * 2, r, 0.02));
  tube(O, pts, pts.map(() => 0.03 + r * 0.02), [6, 5, 3][L.lod], at);
}

/** A hooked beak of old bone, k high, its root at `at`, looking along out. */
function beak(O: Builder, L: LodOpts, at: V3, out: V3, k: number, tIn: number): void {
  const side = norm(cross([0, 1, 0], out)), rows = [14, 8, 5, 3][L.lod], cols = [18, 12, 8, 5][L.lod];
  O.begin('owl beak', { layer: KL.daub, kind: KIND.solid, tIn, tint: BONE });
  surface(O, rows + 1, cols, true, (ri, ci) => {
    const t = ri / rows, a = (ci / cols) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    // A bird's skull: round behind, hollow eyes, then narrowing in a curve and hooking down to a point.
    const w = t < 0.26 ? 0.29 * Math.sqrt(Math.max(0, 1 - ((0.26 - t) / 0.27) ** 2)) : 0.29 * (1 - ((t - 0.26) / 0.74)) ** 0.85 * (1 - 0.3 * Math.sin(((t - 0.26) / 0.74) * Math.PI));
    const d = w * (t < 0.3 ? 0.95 : 1.15), z = 0.08 + 0.4 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.6) - 0.26 * smooth(0.6, 1, t);
    const fore = s > 0 ? 1 : 0, hollow = (ht: number, hc: number, rt: number, rc: number): number => fore * smooth(1, 0.6, Math.hypot((t - ht) / rt, (Math.abs(c) - hc) / rc));
    const eye = hollow(0.27, 0.74, 0.085, 0.26), nostril = hollow(0.52, 0.5, 0.045, 0.2), ridge = fore * 0.05 * Math.exp(-((c / 0.3) ** 2)) * smooth(0.25, 0.45, t) * (1 - t);
    // The horn of the beak is darker than the bone, and darkest at its tip.
    const horn = smooth(0.4, 0.52, t), age = (0.86 + 0.1 * noise2(c * 3 + 2, t * 5, 5)) * (1 - 0.88 * Math.max(eye, nostril)) * (1 - 0.3 * horn - 0.4 * smooth(0.72, 1, t));
    return { p: add(at, add(add(mul(side, c * w * (1 - 0.18 * eye) * k), [0, (0.08 - t) * k, 0]), mul(out, (z + s * d * (1 - 0.3 * eye) + ridge) * k * 0.8))), u: a * 0.02, v: t * k * 0.12, tint: [BONE[0] * age, BONE[1] * age * (1 - 0.1 * horn), BONE[2] * age * (0.9 - 0.3 * horn)] };
  }, (p) => [at[0] + out[0] * 0.2 * k, Math.min(at[1], Math.max(at[1] - 0.8 * k, p[1])), at[2] + out[2] * 0.2 * k], () => at);
}

/** Great barred feathers standing from `at` along dir, h high, fanned a little. face: the way their flat side looks. */
function plume(O: Builder, C: Builder, L: LodOpts, at: V3, dir: V3, face: V3, h: number, n: number, tIn: number, seed: number): void {
  const d = norm(dir), side = norm(cross(d, face)), f = cross(side, d);
  for (let k = 0; k < n; k++) {
    const u = n > 1 ? k / (n - 1) - 0.5 : 0, long = h * (1 - 0.34 * Math.abs(u) * 2 * (0.8 + 0.4 * noise2(k, seed, 2))), fan = u * 0.42, w = long * 0.27;
    const line = (t: number): V3 => add(at, add(add(mul(d, Math.cos(fan) * t * long), mul(side, Math.sin(fan) * t * long)), mul(f, 0.02 * k - 0.1 * h * t * t)));
    const across = norm(add(mul(side, Math.cos(fan)), mul(d, -Math.sin(fan))));
    art(C, 'great feather', OWL_ART.feather, tIn, [4, 2, 2, 1][L.lod], [8, 5, 3, 1][L.lod], 0, (p) => sub(p, f), (x, y) => add(line(y), add(mul(across, (x - 0.5) * w), mul(f, -0.3 * w * Math.abs(x - 0.5) + 0.02))));
    if (L.lod <= 1) {
      O.begin('quill', { layer: KL.wood, kind: KIND.solid, tIn, tint: PALE });
      tube(O, [line(-0.06), line(0.3), line(0.62)], [0.018 * h + 0.008, 0.012 * h + 0.005, 0.003], [5, 4][L.lod], at);
    }
  }
  if (L.lod <= 2) {
    O.begin('plume binding', { layer: KL.rope, kind: KIND.solid, tIn, tint: CORD });
    lashing(O, add(at, mul(d, 0.05 * h)), d, 0.05 * h, 0.13 * h, [9, 6, 4][L.lod]);
  }
}

/** The two ear tufts, from one root: a V, h high. */
function tufts(O: Builder, C: Builder, L: LodOpts, at: V3, h: number, tIn: number, seed: number, face: V3 = [0, 0, 1]): void {
  const side = norm(cross([0, 1, 0], face));
  for (const sgn of [-1, 1]) plume(O, C, L, add(at, mul(side, sgn * 0.09 * h)), add(mul(side, sgn * 0.36), [0, 1, 0]), norm(add(face, mul(side, sgn * 0.25))), h, L.lod >= 2 ? 2 : 3, tIn, seed + sgn);
}

/** The front (facing +z): birch logs on both sides of the door, a beam over it, the eyes, the beak. big: 1 on the small Hut. */
function porch(O: Builder, C: Builder, L: LodOpts, front: V3, big: number, face: boolean, seed: number): void {
  const ahead = 0.16, barY = DOOR_H + 0.2, r = 0.32 * big, half = DOOR_W / 2 + 0.05, n = L.lod >= 2 ? 2 : 4, thick = (2 * r + 0.1) / n / 2;
  for (const sgn of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const x = sgn * (half + thick * (2 * k + 1)), foot = add(front, [x + sgn * 0.05 * k, -0.25, 0.02 - 0.05 * k]), top = barY + (k === 0 ? 0.12 : 0.02 - 0.1 * k);
      O.begin(k ? 'front log' : `door post ${sgn}`, { layer: KL.birchbark, kind: KIND.solid, tIn: sgn > 0 ? 0.16 : 0.12, grounded: true, sink: 0.25, tint: k % 2 ? [0.84, 0.74, 0.6] : [1.06, 0.94, 0.77] });
      tube(O, [foot, add(front, [x, 0.9, 0.02 - 0.05 * k]), add(front, [x, top, -0.05 * k])], [thick * 1.16, thick * 1.05, thick * 0.98], [10, 7, 5, 4][L.lod], foot, true, 1, 0.08, seed + sgn * (k + 1));
    }
    O.begin('porch cheek', { layer: KL.birchbark, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.16, tint: [0.6, 0.56, 0.5] });
    surface(O, 2, 3, false, (ri, ci) => ({ p: [front[0] + sgn * (half + 0.08), front[1] + (ri === 0 ? -0.16 : barY), front[2] - ci * 0.32], u: ci * 0.32, v: ri * barY }), (p) => add(p, [-sgn, 0, 0]), () => front);
    eyeDisc(O, C, L, add(front, [sgn * (half + r + 0.03), DOOR_H - 0.12 * big, 0.17 + ahead]), norm([sgn * 0.1, 0.04, 1]), r, 1.0);
  }
  const bar = add(front, [0, barY, 0.13 + ahead]), wide = half + 2 * r * 0.8;
  O.begin('lintel', { layer: KL.wood, kind: KIND.solid, tIn: 0.19, tint: PALE });
  pole(O, add(bar, [-wide, 0.02, 0]), add(bar, [wide, 0.02, 0]), 0.055, 0.05, seed + 210, [9, 6, 5, 4][L.lod], 3, 0.02, true);
  if (L.lod <= 2) {
    O.begin('lintel pole', { layer: KL.wood, kind: KIND.solid, tIn: 0.19, tint: [0.98, 0.86, 0.72] });
    pole(O, add(bar, [-wide * 0.94, 0.13, -0.02]), add(bar, [wide * 0.97, 0.12, -0.02]), 0.05, 0.055, seed + 213, [9, 6, 5][L.lod], 3, 0.02, true);
  }
  if (L.lod <= 1) for (const x of [-half - 0.05, half + 0.05, -wide * 0.82, wide * 0.82]) {
    O.begin('lintel lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.46, tint: CORD });
    lashing(O, add(bar, [x, 0.07, 0]), [1, 0, 0], 0.115, 0.1, 9);
  }
  // Nothing gapes between the beam and the feathers.
  if (big <= 1) {
    O.begin('porch brow', { layer: KL.thatch, kind: KIND.solid, tIn: 0.77, tint: [0.5, 0.45, 0.4] });
    surface(O, 2, 9, false, (ri, ci) => { const x = (ci / 4 - 1) * (wide - 0.1); return { p: add(bar, [x, ri ? 0.5 * (1 - 0.5 * (ci / 4 - 1) ** 2) : -0.05, -0.08 - 0.2 * ri]), u: x, v: ri * 0.5 }; }, (p) => add(p, [0, 0, -1]), () => bar);
  }
  if (face) beak(O, L, add(bar, [0, 0.12, 0.03]), [0, 0, 1], 0.62 * big, 1.01);
  doorway(O, C, L, OWL, front, barY, seed);
}

/** An owl's face by itself, k metres to the unit: eyes, brow, beak and ear tufts. */
function owlFace(O: Builder, C: Builder, L: LodOpts, at: V3, k: number, tIn: number, seed: number): void {
  for (const sgn of [-1, 1]) eyeDisc(O, C, L, add(at, [sgn * 0.31 * k, 0, 0.05]), norm([sgn * 0.14, 0, 1]), 0.29 * k, tIn);
  O.begin('owl brow', { layer: KL.wood, kind: KIND.solid, tIn, tint: PALE });
  pole(O, add(at, [-0.62 * k, 0.34 * k, 0.06]), add(at, [0.62 * k, 0.34 * k, 0.06]), 0.05 * k, 0.045 * k, seed, [8, 6, 4, 3][L.lod], 2, 0.02, true);
  beak(O, L, add(at, [0, 0.22 * k, 0.08]), [0, 0, 1], 0.55 * k, tIn);
  tufts(O, C, L, add(at, [0, 0.3 * k, 0.02]), 0.95 * k, tIn, seed);
}

export const OWL: LodgeLook = {
  art: OWL_ART,
  thatch: dryTint,
  footings: (O, W, L, n, at, seed, r, big) => boulders(O, { ...W, rx: W.rx + 0.13, rz: W.rz + 0.13 }, L, Math.round(n * 1.5), at, seed, r, 0.68 * (big ?? 1)),
  footGap: 0.44,
  porch: (O, C, L, front, large, seed) => {
    porch(O, C, L, front, large ? 1.3 : 1, true, seed);
    if (!large) tufts(O, C, L, add(front, [0, 2.5, -0.2]), 1.75, 1.01, seed);
  },
  // (Bare logs: the tribe's colour is on the roof, the eyes, the door and the banner.)
  band: [[0, 0.4, 0.5], [0, 0.4, 0.5], [0, 0.5, 0.6]],
  onWall: logWall,
  // Rows of dark feathers and bleached ones, a few of the others among them.
  lockOf: (q, pick) => ((q % 4 === 0 || q % 4 === 3) !== pick > 0.95 ? 4 : 0) + Math.floor((pick * 97) % 4),
  // (Short ones over a door, so its face looks out.)
  trim: (p) => (Math.abs(p[0]) < 1.35 && p[2] > 2.3 && p[1] < 2.9 ? 0.42 : 1),
  loose: 0.55,
  lockSize: 1.3,
  reach: 0.7,
  clothUp: 0.1,
  // Ear tufts over the open end, and smaller ones looking out over the back.
  onRoof: (O, L, R, _eave, seed, _r, C) => {
    tufts(O, C, L, [0, R.top - 0.35, R.gableZ! + 0.32], 1.9, 1.01, seed);
    tufts(O, C, L, [0, R.top + 0.1, R.cz - R.topZ - 0.4], 1.2, 1.01, seed + 5, [0, 0, -1]);
  },
  front: (O, C, L, front, o, seed) => {
    // (The Shade Lodge's sunken door is narrow: smaller eyes.)
    porch(O, C, L, front, o.emblem > 0 && o.emblem < 1.2 ? 0.78 : 1, o.emblem > 0, seed);
    if (o.emblem > 0) tufts(O, C, L, add(front, [0, DOOR_H + 0.55, -0.02]), 1.15 * o.emblem, 1.01, seed);
  },
  emblem: (O, C, L, at, k, _deep, tIn, seed) => owlFace(O, C, L, at, k, tIn, seed),
  foot: boulderHeap,
  cap: (O, C, L, at, r, tIn, seed) => plume(O, C, L, add(at, [0, -r * 0.5, 0]), [0, 1, 0], [Math.sin(seed), 0, Math.cos(seed)], r * 7, L.lod >= 2 ? 2 : 3, tIn, seed),
  rock: [0.72, 0.7, 0.66],
  hide: [0.8, 1.15, 1.5],
};

/** The Owl Huts (small, annex, large) at every detail level. */
export function buildOwlHuts(seed = 36): HutModel[][] {
  return buildTribeHuts(OWL, seed);
}
