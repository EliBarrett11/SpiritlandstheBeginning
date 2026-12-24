/**
 * Tribe identities proof: the Lion Huts as in the approved picture (docs/reference/tribes/lion_huts.jpg): a tawny thatch
 * like a mane, a dyed cloth with a sharp cream zigzag; clay walls with a band of paws on a base of fitted stone; two
 * standing stones scored by claws, and over the door a roaring lion's head of carved stone with the thatch for its mane.
 * What every tribe's Huts share is in tribeHut.ts. Pure geometry.
 */
import {
  add, cross, DOOR_H, DOOR_W, KIND, KL, mul, noise2, norm, smooth, sub, surface, tube, wallPoint,
  type Builder, type HutModel, type LodOpts, type V3, type WallSpec,
} from './hutKit';
import { LION_ART } from './tribeArt';
import { art, BONE, buildTribeHuts, doorway, type LodgeLook } from './tribeHut';

/** Smooth grey-brown carving stone: the clay's fine grain, its colour taken out. */
const GREY: V3 = [0.8, 1.17, 2.15];
const stoneTint = (k: number, warm = 0): V3 => [GREY[0] * (k + warm), GREY[1] * k, GREY[2] * (k - warm)];

/** Sun-bleached straw, darker in patches. */
function straw(p: V3, t: V3, seed: number): V3 {
  const k = 0.95 + 0.22 * noise2(p[0] * 2.1 + p[1] * 1.7, p[2] * 2.1, seed) + 0.16 * noise2(p[0] * 8, p[2] * 8 + p[1] * 6, seed + 1);
  return [t[0] * k * 1.16, t[1] * k * 1.02, t[2] * k * 0.8];
}

/** Three courses of fitted stone blocks along the wall's foot, each block rounded off at its edges. */
function masonry(O: Builder, W: WallSpec, L: LodOpts, n: number, at: (u: number) => number, seed: number, r: () => number, big = 1): void {
  const grid = [[0, 0.06, 0.16, 0.84, 0.94, 1], [0, 0.1, 0.9, 1], [0, 0.5, 1], [0, 1]][L.lod], end = L.lod >= 3 ? 1 : 0;
  const courses = L.lod >= 3 ? [0.62] : [0.24, 0.21, 0.18];
  let y0 = -0.16;
  courses.forEach((high, q) => {
    const y1 = (q === 0 ? 0 : y0) + high * big;
    // Uneven widths, the joints of one course over the blocks of the last.
    const edges = [0];
    while (edges[edges.length - 1] < 1) edges.push(edges[edges.length - 1] + ((0.42 + r() * 0.5) * (q % 2 && edges.length === 1 ? 0.5 : 1)) / n);
    const last = edges[edges.length - 1];
    for (let k = 0; k + 1 < edges.length; k++) {
      const a = edges[k] / last, b = edges[k + 1] / last, gap = 0.035 / n, deep = 0.12 + r() * 0.045 - q * 0.01, lift = q === courses.length - 1 ? (r() - 0.5) * 0.05 : 0;
      const g = 0.72 + r() * 0.24, warm = r() * 0.06, ph = r() * 50;
      O.begin(`footing stone ${q}-${k}`, { layer: KL.daub, kind: KIND.solid, tIn: 0.01 + (0.11 * (q + k / edges.length)) / courses.length, grounded: q === 0, sink: q === 0 ? 0.16 : 0, tint: stoneTint(g, warm) });
      const mid = wallPoint(W, at((a + b) / 2), y0, 0), ends = sub(wallPoint(W, at(a), 0), wallPoint(W, at(b), 0)), wide = Math.hypot(ends[0], ends[2]);
      surface(O, grid.length, grid.length, false, (ri, ci) => {
        const v = grid[ri], u = grid[ci], y = y0 + 0.012 + (y1 + lift - y0 - 0.012) * v;
        const edge = end ? 1 : ((1 - Math.abs(2 * u - 1) ** 9) * (1 - Math.abs(2 * v - 1) ** 9)) ** 0.5;
        const d = deep * edge * (0.9 + 0.2 * noise2(u * 3 + ph, v * 3, seed));
        return { p: wallPoint(W, at(a + gap + (b - a - 2 * gap) * u), y, -d), u: u * wide + ph, v: y };
      }, (p) => [mid[0] - (mid[0] - W.cx) * 0.3, p[1], mid[2] - (mid[2] - W.cz) * 0.3], () => mid);
    }
    y0 = y1;
  });
}

/** A standing stone or block: a rounded-off square column from y0 to y1, w wide and d deep, rough like dressed rock. */
function block(O: Builder, L: LodOpts, foot: V3, y0: number, y1: number, w: number, d: number, seed: number): void {
  const ys = L.lod >= 2 ? [0, 0.06, 0.94, 1] : [0, 0.03, 0.12, 0.3, 0.5, 0.7, 0.88, 0.97, 1], n = [20, 12, 8, 5][L.lod];
  surface(O, ys.length + 1, n, true, (ri, ci) => {
    const top = ri === ys.length, v = top ? 1 : ys[ri], a = (ci / n) * Math.PI * 2 + 0.1, c = Math.cos(a), s = Math.sin(a);
    const y = y0 + (y1 - y0) * v, k = (Math.abs(c) ** 5 + Math.abs(s) ** 5) ** (-1 / 5);
    const g = top ? 0 : (v === 0 || v === 1 ? 0.86 : 1) * (1 + 0.1 * (noise2(c * 2 + y * 2.4, s * 2 + y, seed) - 0.5));
    return { p: [foot[0] + c * k * g * w * 0.5, y, foot[2] + s * k * g * d * 0.5], u: a * 0.16, v: y };
  }, (p) => [foot[0], Math.min(Math.max(p[1], y0 + 0.05), y1 - 0.05), foot[2]], () => foot);
}

/** The roaring lion's head seen from the front, k metres to the unit: brow, muzzle, open mouth with fangs, ears, a carved mane. */
function lionHead(O: Builder, L: LodOpts, at: V3, out: V3, k: number, tIn: number): void {
  const side = norm(cross([0, 1, 0], out));
  const P = (x: number, y: number, z: number): V3 => add(at, add(add(mul(side, x * k), [0, y * k, 0]), mul(out, z * k)));
  const g2 = (x: number, y: number, rx: number, ry: number): number => Math.exp(-((x / rx) ** 2) - (y / ry) ** 2);
  const RX = 0.62, RY = 0.6;
  /** How deep the carved strands lie at angle t, q (0..1) of the way out: they sweep out and down. */
  const strand = (x: number, y: number, q: number): number => {
    const t = Math.atan2(y, Math.abs(x));
    return 0.5 + 0.5 * Math.sin(t * 19 + 5 * q + 6 * noise2(t * 1.9 + 9, q * 2.4, 4));
  };
  /** How far the stone stands out at (x, y), and how dark it lies there. */
  const relief = (x: number, y: number): [number, number] => {
    const q = Math.hypot(x / RX, y / RY), ax = Math.abs(x), f = Math.hypot(x / 0.35, (y + 0.04) / 0.41);
    const mane = smooth(0.95, 1.1, f), curl = strand(x, y, q);
    const muzzle = smooth(1.2, 0.55, (Math.abs(ax / 0.165) ** 3 + Math.abs((y + 0.115) / 0.105) ** 3) ** (1 / 3));
    const mouth = smooth(1.12, 0.8, Math.hypot(x / (0.15 - 0.1 * (y + 0.27)), (y + 0.28) / 0.095));
    const ex = ax - 0.15, ey = y - 0.085 - ex * 0.4, eyeR = Math.hypot(ex / 0.058, ey / 0.03), eye = smooth(1.15, 0.8, eyeR), rim = smooth(1.9, 1.3, eyeR) * (1 - eye);
    const brow = Math.exp(-(((ax - 0.14) / 0.13) ** 2) - ((y - 0.155 - (ax - 0.12) * 0.5) / 0.034) ** 2), frown = g2(x, y - 0.2, 0.02, 0.07);
    const nose = smooth(1.15, 0.75, Math.hypot(x / (0.075 + 0.5 * (y + 0.04)), (y + 0.035) / 0.036)), split = g2(x, y + 0.12, 0.012, 0.07);
    let z = 0.1 + 0.25 * Math.sqrt(Math.max(0, 1 - Math.min(1, f) ** 2)) * (1 - mane);
    z += 0.19 * muzzle + 0.075 * Math.exp(-((x / 0.055) ** 2)) * smooth(-0.1, 0.0, y) * smooth(0.3, 0.12, y) + 0.05 * nose - 0.035 * split;
    z += 0.1 * brow - 0.03 * frown + 0.05 * g2(ax - 0.23, y + 0.04, 0.06, 0.08) + 0.19 * g2(x, y + 0.41, 0.13, 0.05);
    z += 0.03 * eye - 0.05 * rim - 0.27 * mouth;
    // Snarling folds beside the nose.
    z += 0.013 * Math.sin((y + ax * 0.9) * 105) * g2(ax - 0.12, y - 0.0, 0.05, 0.07);
    z += mane * (0.12 * curl * (1 - 0.7 * smooth(0.8, 1, q)) + 0.03 * smooth(1.3, 1, q));
    const pupil = smooth(1, 0.5, Math.hypot(ex / 0.018, ey / 0.026));
    return [Math.max(z, 0.17 * smooth(1, 0.7, q)), Math.min(1, 0.97 * mouth + 0.85 * rim + 1.1 * pupil - 0.25 * eye + 0.72 * nose + 0.6 * split + 0.4 * frown + 0.65 * mane * (1 - curl) ** 1.5 + 0.35 * mane * (1 - mane) * 4)];
  };
  const rows = [36, 18, 8, 4][L.lod], cols = [68, 36, 16, 9][L.lod];
  O.begin('lion head', { layer: KL.daub, kind: KIND.solid, tIn });
  surface(O, rows + 2, cols, true, (ri, ci) => {
    const back = ri === rows + 1, q = Math.min(1, ri / rows), a = (ci / cols) * Math.PI * 2;
    const rough = 1 + (0.09 * (strand(Math.cos(a), Math.sin(a), 1) - 0.4) + 0.16 * (noise2(a * 3.1, 7, 5) - 0.5)) * smooth(0.7, 1, q);
    const x = Math.cos(a) * RX * q * rough, y = Math.sin(a) * RY * q * rough, [z, dark] = relief(x, y);
    const age = (0.9 + 0.16 * noise2(x * 14 + 3, y * 14, 5)) * (1 - 0.86 * dark);
    return { p: back ? P(x * 0.8, y * 0.8, -0.3) : P(x, y, z), u: x * k, v: (y + (back ? 0.4 : 0)) * k, tint: stoneTint(1.12 * age, 0.05 * age) };
  }, () => P(0, -0.05, -0.35), () => at);
  if (L.lod >= 3) return;
  for (const sgn of [-1, 1]) {
    // Round ears, hollow in front.
    const rn = [6, 4, 2][L.lod], cn = [14, 9, 6][L.lod];
    O.begin('lion ear', { layer: KL.daub, kind: KIND.solid, tIn });
    surface(O, rn + 1, cn, true, (ri, ci) => {
      const q = ri / rn, a = (ci / cn) * Math.PI * 2, hollow = smooth(0.75, 0.2, q), dark = 1 - 0.65 * hollow;
      return { p: P(sgn * (0.285 + Math.cos(a) * 0.1 * q), 0.325 + Math.sin(a) * 0.105 * q, 0.24 - 0.07 * hollow - 0.2 * smooth(0.8, 1.2, ri > rn - 1 && ri <= rn ? 1 : q)), u: q * 0.1, v: a * 0.05, tint: stoneTint(1.1 * dark, 0.05 * dark) };
    }, () => P(sgn * 0.3, 0.34, -0.2), () => at);
    // Fangs: long ones above, short ones below.
    for (const [x, y, z, h, w] of [[0.085, -0.19, 0.42, -0.125, 0.026], [0.065, -0.375, 0.37, 0.09, 0.02]]) {
      O.begin('lion fang', { layer: KL.daub, kind: KIND.solid, tIn, tint: BONE });
      tube(O, [P(sgn * x, y, z - 0.02), P(sgn * x, y + h * 0.5, z + 0.006), P(sgn * x * 0.94, y + h, z - 0.008)], [w * k, w * 0.75 * k, 0.003], [8, 6, 4][L.lod], at);
    }
  }
}

/** The head's mane. deep: how far back the hood of thatch reaches (to the roof); big: how long the locks are. */
function mane(O: Builder, C: Builder, L: LodOpts, head: V3, k: number, deep: number, big: number, tIn: number, seed: number): void {
  // A hood of thatch from the roof to the back of the head, and locks combed back over it like the lion's mane.
  if (L.lod <= 2) {
    const n = [16, 10, 6][L.lod], rows = [4, 3, 2][L.lod];
    O.begin('mane hood', { layer: KL.thatch, kind: KIND.solid, tIn: tIn - 0.02 });
    surface(O, rows, n + 1, false, (ri, ci) => {
      const v = ri / (rows - 1), t = -0.45 + (ci / n) * (Math.PI + 0.9), wide = 0.53 + 0.12 * v, y = head[1] + Math.sin(t) * wide * k * (1 - 0.12 * v);
      const p: V3 = [head[0] + Math.cos(t) * wide * k * 1.08, y, head[2] - 0.05 - deep * v];
      return { p, u: t * 0.6, v: v * deep, tint: straw(p, [0.8, 0.8, 0.8], seed) };
    }, (p) => [head[0], head[1] - 0.1, p[2]], () => head);
  }
  if (L.lod <= 2) {
    const rows: [number, number, number][] = [[0.5, 0, 0.7], [0.53, 0.5, 0.95], [0.57, 0.25, 1.1], [0.6, 0.7, 1.25]], n = [21, 13, 7][L.lod];
    rows.forEach(([d, half, long], q) => {
      for (let i = 0; i < n; i++) {
        const t = -0.28 + ((i + half) / (n - 1 + half)) * (Math.PI + 0.56), c = Math.cos(t), s = Math.sin(t), j = noise2(i * 3.1, q * 7 + 1, seed);
        const id = LION_ART[`lock${((i * 3 + q) % 4) as 0 | 1 | 2 | 3}`], h = long * k * big * (0.72 + 0.3 * j) * 0.6, wd = [0.3, 0.42, 0.62][L.lod] * k * 0.62;
        const root = add(head, [c * d * k * 1.12, s * d * k * 0.92, 0.1 * k - (q * deep) / 4.2]), across: V3 = [-s, c, 0];
        C.begin('mane lock', { layer: id.id, kind: KIND.art, tIn });
        surface(C, 4, 3, false, (ri, ci) => {
          const v = ri / 3, x = ci / 2 - 0.5;
          // Out from the head, forward a little, then hanging down.
          const o = v * h, fall = 0.42 * v * v * h * (1 + 0.5 * Math.abs(c));
          return { p: add(root, add(mul(across, x * wd), [c * o, s * o * 0.7 - fall, (0.1 * Math.sin(v * 2.6) + 0.02 * (1 - 4 * x * x)) * k - o * Math.max(0.6 * deep, 0.75 * s)])), u: ci / 2, v: 1 - v, ec: 0.2 * v * v };
        }, (p) => add(p, [0, 0, -1]), () => root);
      }
    });
  }
}

/** The front (facing +z): two standing stones scored by claws, a block on each, a lintel, and the lion's head on it. */
function porch(O: Builder, C: Builder, L: LodOpts, front: V3, o: { k: number; wide: number; deep: number; long: number }, seed: number): void {
  const out: V3 = [0, 0, 1], side: V3 = [1, 0, 0];
  const w = o.wide, px = DOOR_W / 2 + w / 2 - 0.03, stoneY = DOOR_H - 0.12, barY = DOOR_H + 0.3, k = o.k;
  for (const sgn of [-1, 1]) {
    const foot = add(front, mul(side, sgn * px)), g = 0.96 + 0.05 * sgn;
    O.begin(`door stone ${sgn}`, { layer: KL.daub, kind: KIND.solid, tIn: sgn > 0 ? 0.16 : 0.12, grounded: true, sink: 0.25, tint: stoneTint(g * 0.95, 0.03) });
    block(O, L, foot, front[1] - 0.25, front[1] + stoneY, w, 0.42, seed + sgn);
    O.begin('door stone cap', { layer: KL.daub, kind: KIND.solid, tIn: 0.18, tint: stoneTint(0.98, 0.02) });
    block(O, L, add(foot, [sgn * 0.02, 0, 0.01]), front[1] + stoneY + 0.012, front[1] + barY, w * 1.1, 0.48, seed + 3 * sgn + 8);
    if (L.lod <= 2) art(C, 'claw marks', LION_ART.post, 1.0, [4, 2, 1][L.lod], [6, 3, 1][L.lod], 0, (p) => sub(p, out), (x, y) =>
      add(foot, [(x - 0.5) * w * 0.8, 0.42 + y * 1.1, 0.227]));
    O.begin('porch cheek', { layer: KL.daub, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.16, tint: stoneTint(0.8) });
    surface(O, 2, 3, false, (ri, ci) => ({ p: [foot[0] + sgn * 0.05 * ci, front[1] + (ri === 0 ? -0.16 : barY), foot[2] - ci * 0.32], u: ci * 0.32, v: ri * barY }), (p) => add(p, [-sgn, 0, 0]), () => foot);
  }
  O.begin('lintel', { layer: KL.daub, kind: KIND.solid, tIn: 0.19, tint: stoneTint(0.85) });
  surface(O, 5, 2, true, (ri, ci) => {
    const [y, z] = [[0, 0.17], [0.3, 0.17], [0.3, -0.17], [0, -0.17], [0, 0.17]][ri];
    return { p: add(front, [(ci - 0.5) * (DOOR_W + 0.3), DOOR_H + 0.02 + y, z]), u: ci, v: y + z };
  }, () => add(front, [0, DOOR_H + 0.17, 0]), () => front);
  const head = add(front, [0, DOOR_H + 0.12 + 0.52 * k, 0.2]);
  if (k) {
    lionHead(O, L, head, out, k, 1.02);
    mane(O, C, L, head, k, o.deep, o.long, 1.02, seed);
  }
  doorway(O, C, L, LION, front, barY, seed);
}

/** A tuft of mane round a carved pole's top. */
function poleMane(C: Builder, L: LodOpts, at: V3, r: number, tIn: number, seed: number): void {
  if (L.lod > 2) return;
  const n = [9, 6, 4][L.lod];
  for (const q of [0, 1]) for (let k = 0; k < n; k++) {
    const a = ((k + q / 2) / n) * Math.PI * 2, out: V3 = [Math.cos(a), 0, Math.sin(a)], across: V3 = [-out[2], 0, out[0]], h = r * (2.6 + noise2(k * 3, q, seed));
    C.begin('pole mane', { layer: LION_ART[`lock${((k + q) % 4) as 0 | 1 | 2 | 3}`].id, kind: KIND.art, tIn });
    surface(C, 3, 2, false, (ri, ci) => {
      const v = ri / 2;
      return { p: add(at, add(mul(out, r * (0.3 + 1.3 * Math.sin(v * 2.2))), add(mul(across, (ci - 0.5) * r * (9 / n) * 1.5), [0, r * (0.5 + 0.35 * q) - v * v * h, 0]))), u: ci, v: 1 - v, ec: 0.2 * v * v };
    }, (p) => sub(p, out), () => at);
  }
}

export const LION: LodgeLook = {
  art: LION_ART,
  thatch: straw,
  footings: masonry,
  footGap: 0.36,
  lockSize: 1.4,
  reach: 0.7,
  clothUp: 0.12,
  porch: (O, C, L, front, large, seed) => porch(O, C, L, front, large ? { k: 1.75, wide: 0.48, deep: 0.55, long: 1.2 } : { k: 1.32, wide: 0.42, deep: 1.25, long: 1 }, seed),
  front: (O, C, L, front, o, seed) => porch(O, C, L, front, { k: o.emblem, wide: 0.42, deep: o.deep, long: 1 }, seed),
  emblem: (O, C, L, at, k, deep, tIn, seed) => { lionHead(O, L, at, [0, 0, 1], k * 0.88, tIn); mane(O, C, L, at, k * 0.88, deep, 1, tIn, seed); },
  foot: (O, L, at, w, h, tIn, seed) => {
    O.begin('footing block', { layer: KL.daub, kind: KIND.solid, tIn, grounded: true, sink: 0.2, tint: stoneTint(0.82, 0.03) });
    block(O, L, at, -0.2, h * 0.62, w * 1.15, w * 1.15, seed);
    O.begin('footing block', { layer: KL.daub, kind: KIND.solid, tIn, tint: stoneTint(0.95, 0.04) });
    block(O, L, at, h * 0.62, h * 1.15, w * 0.88, w * 0.88, seed + 5);
  },
  cap: (_O, C, L, at, r, tIn, seed) => poleMane(C, L, at, r, tIn, seed),
  rock: [1.0, 0.92, 0.78],
  hide: [0.86, 0.95, 0.98],
  band: [[6, 0.7, 0.4], [4, 0.62, 0.36], [15, 0.8, 0.44]],
};

/** The Lion Huts (small, annex, large) at every detail level. */
export function buildLionHuts(seed = 16): HutModel[][] {
  return buildTribeHuts(LION, seed);
}
