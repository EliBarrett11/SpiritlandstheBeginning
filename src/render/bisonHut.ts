/**
 * Tribe identities proof: the small Bison Hut as in the approved picture (docs/reference/tribes/bison_huts.jpg): a
 * shaggy dark roof with a dyed cloth in cream steps round the smoke hole, tied down with ropes; painted clay walls on
 * big boulders; two thick log posts with a crossbar and a great bison skull over the door; a tall banner. The room, its
 * plot, its build stages and the door's height are the small Hut's (hutKit.ts). Pure geometry (no GPU).
 */
import {
  add, addRoomBasics, Builder, cross, DOOR_H, DOOR_W, flamesOn, groundDecals, KIND, KL, lashing, lerp3, lodOpts, LODS, mul,
  noise2, norm, pole, rng, roofNormal, roofPoint, SMALL, smokeHoleCollar, smooth, stone, sub, surface, thatchRoof, tube, wall, wallPoint,
  type HutModel, type LodOpts, type PartInfo, type RoofSpec, type V3, type WallSpec,
} from './hutKit';
import { BISON_ART } from './bisonArt';

/** Its place in BuildingView's models: after hutKit's (only there with ?proof=1). */
export const BISON_SMALL = 16;

const CORD: V3 = [0.82, 0.8, 0.78];
const BONE: V3 = [1.45, 1.62, 1.85];

/** A painted piece from the Bison atlas: pt(x, y) for x, y 0..1 across and up it. wind: how much it moves at its foot. */
function art(B: Builder, name: string, piece: keyof typeof BISON_ART, tIn: number, cols: number, rows: number, wind: number, inside: (p: V3) => V3, pt: (x: number, y: number) => V3): void {
  B.begin(name, { layer: BISON_ART[piece].id, kind: KIND.art, tIn });
  const pivot = pt(0.5, 1);
  surface(B, rows + 1, cols + 1, false, (ri, ci) => {
    const x = ci / cols, y = 1 - ri / rows;
    return { p: pt(x, y), u: x, v: y, ec: wind * (1 - y) * (1 - y) };
  }, inside, () => pivot);
}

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

/** Shaggy locks of fur over the roof, laid like shingles from the eave up, each hanging down the slope. */
function locks(C: Builder, R: RoofSpec, rows: number, spacing: number, seed: number, t0: number, t1: number): void {
  const r = rng(seed);
  for (let q = 0; q < rows; q++) {
    const s = 0.015 + (0.66 * q) / Math.max(1, rows - 1);
    const mid = roofPoint(R, s, 0.8), n = Math.round((Math.PI * 2 * Math.hypot(mid[0] - R.cx, mid[2] - R.cz)) / spacing);
    for (let k = 0; k < n; k++) {
      const a = ((k + (q % 2) / 2 + (r() - 0.5) * 0.7) / n) * Math.PI * 2;
      const w = spacing * (1.35 + r() * 0.6), h = (q === 0 ? 0.4 : 0.62) * (0.85 + r() * 0.4) * (spacing / 0.3), lean = (r() - 0.5) * 0.25, lift = 0.05 + r() * 0.07;
      const id = `lock${Math.floor(r() * (q % 3 === 2 ? 8 : 4))}` as keyof typeof BISON_ART;
      const at = s + (r() - 0.5) * 0.05;
      const root = roofPoint(R, at, a, 0.1), nrm = roofNormal(R, Math.max(0, at), a);
      const down = norm(sub(root, roofPoint(R, at + 0.04, a, 0.1)));
      const drop = norm(add(down, [0, s < 0.1 ? -0.5 : 0, 0]));
      const side = norm(cross(nrm, drop));
      C.begin('shaggy lock', { layer: BISON_ART[id].id, kind: KIND.art, tIn: t0 + (t1 - t0) * s });
      surface(C, 4, 3, false, (ri, ci) => {
        const v = ri / 3, x = ci / 2 - 0.5;
        // It follows the roof's curve down and lifts at its tip.
        const on = roofPoint(R, at - (v * h * 0.45) / 2.6, a, 0.11);
        const p0 = s < 0.1 ? add(root, mul(drop, v * h)) : lerp3(add(root, mul(drop, v * h)), on, 0.3 * v);
        return { p: add(p0, add(mul(side, x * w + lean * v * v * h), mul(nrm, lift * v + 0.035 * (1 - 4 * x * x)))), u: ci / 2, v: 1 - v, ec: s < 0.1 ? 0.35 * v * v : 0 };
      }, (p) => sub(p, nrm), () => root);
    }
  }
}

function build(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const { cx, cz, rx, rz } = SMALL;
  const doorA = Math.PI / 2;
  const W: WallSpec = { cx, cz, rx, rz, n: 2, h: 1.32, hDoor: DOOR_H + 0.15, doorA, doorHalf: DOOR_W / 2 };
  const R: RoofSpec = { cx, cz, ax: rx + 0.5, az: rz + 0.5, n: 2, ye: 1.38, top: 3.45, topX: 0.34, topZ: 0.34, doorLift: 0.92, doorA, doorW: 0.44, kp: 1, yp: 1, round: 0.62, lumps: 0.07, seed };
  const r = rng(seed + 40);
  addRoomBasics(O, C, L, W, R, seed, {
    stakes: [[-rx - 0.3, 0, cz], [-rx * 0.7, 0, cz + rz + 0.2], [rx * 0.7, 0, cz + rz + 0.2], [rx + 0.3, 0, cz], [rx * 0.7, 0, cz - rz - 0.2], [-rx * 0.7, 0, cz - rz - 0.2]],
    pileAt: [], pileAxis: [0, 0, 1], tribePaint: 0, doorPosts: 'plain', ownFront: true, ownFootings: true,
  });
  // Big boulders round the wall's foot.
  const boulders = L.lod >= 3 ? 9 : 15;
  for (let k = 0; k < boulders; k++) {
    const a = doorA + 0.52 + ((Math.PI * 2 - 1.04) * k) / (boulders - 1);
    const p = wallPoint(W, a, 0, -0.16 - r() * 0.08);
    const size = 0.27 + r() * 0.16, sink = 0.14 + r() * 0.1;
    O.begin(`footing stone ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.01 + (0.11 * k) / boulders, grounded: true, sink, tint: [0.62 + r() * 0.2, 0.62 + r() * 0.18, 0.62 + r() * 0.18] });
    stone(O, [p[0], size * 0.62 - sink, p[2]], size, size * 0.84, size * 0.86, seed + 100 + k, L.lod >= 2 ? 1 : 2, a + r());
  }
  wall(O, W, { sections: L.lod >= 2 ? 4 : 8, colsPer: L.lod >= 2 ? 2 : 5, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed, paint: 0 });

  // The front: thick posts a step out from the wall, clay cheeks between, the crossbar, the skull and the door cloth.
  const out: V3 = [0, 0, 1], side: V3 = [1, 0, 0];
  const front = add(wallPoint(W, doorA, 0), mul(out, 0.5));
  const px = DOOR_W / 2 + 0.17, barY = DOOR_H + 0.34;
  for (const sgn of [-1, 1]) {
    const foot = add(front, mul(side, sgn * px));
    O.begin(`door post ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: sgn > 0 ? 0.16 : 0.12, grounded: true, sink: 0.25, tint: [0.98, 0.9, 0.8] });
    tube(O, [add(foot, [0, -0.25, 0]), add(foot, [0, 0.25, 0]), add(foot, [0, 1.2, 0]), add(foot, [0, barY + 0.2, 0])], [0.2, 0.18, 0.165, 0.16], [14, 9, 6, 4][L.lod], foot, true, 1, 0.1, seed + sgn);
    if (L.lod <= 2) art(C, 'post paint', 'post', 1.0, [12, 8, 4, 2][L.lod], 1, 0, (p) => [foot[0], p[1], foot[2]], (x, y) => {
      const a = (x - 0.5) * Math.PI * 1.35;
      const rr = 0.186;
      return add(foot, [Math.sin(a) * rr, 0.62 + y * 0.95, Math.cos(a) * rr]);
    });
    O.begin('porch cheek', { layer: KL.daub, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.16, tint: [0.72, 0.64, 0.56] });
    surface(O, 2, 3, false, (ri, ci) => ({ p: [foot[0] + sgn * 0.05 * ci, ri === 0 ? -0.16 : barY, foot[2] - ci * 0.32], u: ci * 0.32, v: ri * barY }), (p) => add(p, [-sgn, 0, 0]), () => foot);
    if (L.lod <= 1) for (const [y, h, rr] of [[0.33, 0.06, 0.182], [0.42, 0.05, 0.18], [barY - 0.02, 0.2, 0.172]]) {
      O.begin('post binding', { layer: KL.rope, kind: KIND.solid, tIn: 0.46, tint: CORD });
      lashing(O, add(foot, [0, y, 0]), [0, 1, 0], rr, h, 12);
    }
  }
  const bar = add(front, [0, barY, 0.2]);
  O.begin('crossbar', { layer: KL.wood, kind: KIND.solid, tIn: 0.19, tint: [1.1, 1.0, 0.88] });
  pole(O, add(bar, mul(side, -1.0)), add(bar, mul(side, 1.0)), 0.085, 0.08, seed + 210, [10, 7, 5, 4][L.lod], 3, 0.02, true);
  if (L.lod <= 1) for (const sgn of [-1, 1]) {
    // Crossed cords over the joint.
    for (const d of [-1, 1]) {
      O.begin('crossbar lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.46, tint: CORD });
      const c = add(bar, mul(side, sgn * px));
      tube(O, [-1, -0.5, 0, 0.5, 1].map((t) => add(c, [t * 0.17, t * d * 0.13, 0.1 - 0.07 * t * t])), [0.02, 0.024, 0.026, 0.024, 0.02], 5, c);
    }
    toggles(O, add(bar, [sgn * 0.3, -0.06, 0.09]), side, 0.11, 1.02, 1.15);
  }
  greatSkull(O, L, add(bar, [0, 0.4, 0.07]), out, 1.45, 1.02);
  O.begin('porch dark', { layer: KL.hide, kind: KIND.dark, tIn: 0.96 });
  surface(O, 2, 2, false, (ri, ci) => ({ p: add(front, [(ci - 0.5) * (DOOR_W + 0.1), ri * barY, -0.03]), u: ci, v: ri }), (p) => sub(p, out), () => front);
  art(C, 'door hanging', 'door', 1.0, [8, 5, 2, 1][L.lod], [10, 6, 3, 1][L.lod], 1, (p) => sub(p, out), (x, y) =>
    add(front, [(x - 0.5) * DOOR_W * 0.97, 0.07 + y * (DOOR_H + 0.13), 0.07 + 0.025 * Math.sin(x * 11) * (1.2 - y)]));
  O.begin('threshold', { layer: KL.stone, kind: KIND.solid, tIn: 0.1, grounded: true, sink: 0.1 });
  stone(O, add(front, [0, -0.035, 0.2]), 0.42, 0.1, 0.24, seed + 220, L.lod >= 2 ? 0 : 1, 0);

  // The painted band round the wall, piece by piece.
  if (L.lod <= 2) {
    const N = 7, gap = 0.36;
    for (let k = 0; k < N; k++) {
      const a0 = doorA + gap + ((Math.PI * 2 - 2 * gap) * k) / N, a1 = doorA + gap + ((Math.PI * 2 - 2 * gap) * (k + 1)) / N;
      art(C, 'wall paint', 'wall', 1.0, [10, 5, 3, 1][L.lod], [4, 2, 1, 1][L.lod], 0, (p) => [cx, p[1], cz], (x, y) => wallPoint(W, a1 + (a0 - a1) * x, 0.3 + y * 0.95, -0.014));
    }
  }

  // The roof: thatch as dark and shaggy as a bison's back, with loose locks all over.
  const ignite = -Math.PI / 2;
  const o0 = O.count, c0 = C.count;
  thatchRoof(O, C, R, { courses: [9, 6, 4, 0][L.lod], segs: L.seg(72), shellRows: [10, 7, 5, 4][L.lod], t0: 0.75, t1: 0.95, seed, rim: L.lod <= 2, ignite });
  const dark = (p: V3, _n: V3, t: V3): V3 => { const f = furTint(p, seed); return [t[0] * f[0] * 0.5, t[1] * f[1] * 0.46, t[2] * f[2] * 0.46]; };
  O.retint(o0, dark);
  C.retint(c0, dark);
  if (L.lod < 3) locks(C, R, [9, 6, 4][L.lod], [0.3, 0.42, 0.62][L.lod], seed + 60, 0.76, 0.97);
  const top = roofPoint(R, 1, 0);
  smokeHoleCollar(O, C, [cx, top[1] + 0.05, cz], 0.32, L, 0.98, seed);
  // The dyed cloth round the smoke hole, its foot cut in cream steps.
  const pts = 9;
  for (let k = 0; k < pts; k++) {
    art(C, 'dyed roof cloth', 'skirt', 1.0, [9, 5, 3, 1][L.lod], [7, 4, 2, 1][L.lod], 0, (p) => [cx, Math.min(p[1] - 1, 1), cz], (x, y) => {
      const a = ((k + 1 - x) / pts) * Math.PI * 2 + 0.2;
      return roofPoint(R, 0.42 + 0.55 * y, a, 0.225 + 0.02 * Math.sin(a * 23) * (1 - y));
    });
  }
  // Ropes over the roof, knotted below the cloth, with bone toggles at their ends.
  if (L.lod <= 2) for (const a of [doorA + 0.78, doorA - 0.78, doorA + 1.75, doorA - 1.75, doorA + 2.7, doorA - 2.7]) {
    const line: V3[] = [];
    for (let k = 0; k <= 9; k++) line.push(roofPoint(R, 0.97 - (0.8 * k) / 9, a + 0.03 * Math.sin(k * 1.7), 0.265));
    O.begin('roof rope', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
    tube(O, line, line.map(() => 0.026), Math.max(4, L.sides - 1), line[0]);
    if (L.lod <= 1) {
      O.begin('roof rope knot', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
      stone(O, line[6], 0.075, 0.06, 0.075, seed + 9, 1, a);
      const end = line[9];
      toggles(O, add(end, mul(roofNormal(R, 0.17, a), 0.04)), norm([-Math.sin(a), 0, Math.cos(a)]), 0.06, 1.01, 1.9);
    }
  }
  // Leaning props under the eave.
  if (L.lod <= 2) for (const a of [doorA + 1.15, doorA - 1.15, doorA + 2.2, doorA - 2.2]) {
    const foot = wallPoint(W, a, 0, -0.42), head = roofPoint(R, 0.06, a, -0.12);
    O.begin('eave prop', { layer: KL.wood, kind: KIND.solid, tIn: 0.47, grounded: true, sink: 0.2 });
    pole(O, add(foot, [0, -0.2, 0]), head, 0.085, 0.07, seed + 300, [8, 6, 4, 3][L.lod], 3, 0.04);
  }
  // The tall banner beside the Hut.
  const at: V3 = [-rx - 0.25, 0, cz + rz + 0.1], h = 4.2;
  O.begin('banner pole', { layer: KL.wood, kind: KIND.solid, tIn: 1.01, grounded: true, sink: 0.28, tint: [0.95, 0.86, 0.74] });
  pole(O, add(at, [0, -0.28, 0]), add(at, [0, h, 0]), 0.065, 0.048, seed, Math.max(3, L.sides), L.lod >= 2 ? 1 : 5, 0.02, true);
  O.begin('banner bar', { layer: KL.wood, kind: KIND.solid, tIn: 1.01, tint: [1.05, 0.95, 0.82] });
  const hang = add(at, [0.5, h - 0.45, 0.07]);
  pole(O, add(hang, [-0.72, 0, 0]), add(hang, [0.52, 0, 0]), 0.04, 0.036, seed + 1, Math.max(3, L.sides), 1, 0, true);
  if (L.lod <= 1) for (const x of [-0.5, -0.28, 0, 0.28]) {
    O.begin('banner lashing', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
    lashing(O, add(hang, [x, 0, 0]), side, x === -0.5 ? 0.07 : 0.045, x === -0.5 ? 0.13 : 0.05, 8);
  }
  art(C, 'banner', 'banner', 1.015, [6, 5, 2, 1][L.lod], [10, 8, 3, 2][L.lod], 1.6, (p) => sub(p, out), (x, y) =>
    add(hang, [(x - 0.5) * 0.76, -0.05 - (1 - y) * 2.02, 0.04 * Math.sin(x * 6 + 1) * (1.1 - y)]));
  if (L.lod <= 2) groundDecals(D, W, 0.62, L, seed);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [[cx, top[1] + 0.12, cz]], flames: flamesOn(R, 60, seed, ignite), hearth: [cx, 0.4, cz] };
}

/** The small Bison Hut at every detail level. */
export function buildBisonSmall(seed = 6): HutModel[] {
  return Array.from({ length: LODS }, (_, lod) => build(lodOpts(lod), seed));
}
