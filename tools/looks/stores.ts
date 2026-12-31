/* eslint-disable @typescript-eslint/no-explicit-any */
// Three directions for the Storehouse (a: courtyard longhouse, b: raised stores, c: shaped by its food), each for berries (0), hunting (1)
// and fishing (2); and three markets. Local frame as storeKit.ts: 15 x 15 m, the way in at +z, a fishing one's water at -z.
import { add, Builder, KIND, KL, lashing, lathe, len, lerp3, lodOpts, mul, norm, panel, pole, pot, rng, stone, sub, surface, thatchRoof, tube, type HutModel, type LodOpts, type PartInfo, type RoofSpec, type V3 } from '../../src/render/hutKit';
import { buildTower, gablePoint, gableThatch, trample, type GableSpec } from '../../src/render/lodgeKit';
import { goods, put } from '../../src/render/storeKit';
import { dress, type Dress } from '../../src/render/tribeDress';
import { BISON, buildBisonHuts } from '../../src/render/bisonHut';

export type Food = 0 | 1 | 2;
let T: Dress | null = null;
export const bison = (): Dress => { if (!T) { T = dress(BISON); const h = buildBisonHuts()[0]; T.home = (l) => h[Math.min(3, l)]; } return T; };
const RED: V3 = [0.95, 0.12, 0.1], BLUE: V3 = [0.3, 0.12, 0.42], GOLD: V3 = [1.1, 0.6, 0.12], BONE: V3 = [1.7, 1.55, 1.25];
type Smoke = V3[];
interface Piece { O: Builder; C: Builder; D: Builder; L: LodOpts; smoke: Smoke; fires: { p: V3; fuel: number }[] }
const make = (L: LodOpts, f: (P: Piece) => void): HutModel => {
  const parts: PartInfo[] = [], P: Piece = { O: new Builder(parts), C: new Builder(parts), D: new Builder(parts), L, smoke: [], fires: [] };
  f(P);
  return { opaque: P.O.build(), cutout: P.C.build(), decal: P.D.build(), parts, smoke: P.smoke, flames: [], hearth: [0, 0.5, 0], fires: P.fires };
};
/** Built in its own frame, then set down at `at`, its +z turned to yaw. */
function sub2(P: Piece, at: V3, yaw: number, k: number, f: (Q: Piece) => void): void {
  const m = make(P.L, f), c = Math.cos(yaw), s = Math.sin(yaw), turn = (p: V3): V3 => [(p[0] * c + p[2] * s) * k + at[0], p[1] * k + at[1], (-p[0] * s + p[2] * c) * k + at[2]];
  put(P.O, P.C, P.D, m, at, yaw, k);
  P.smoke.push(...m.smoke.map(turn));
  P.fires.push(...(m.fires ?? []).map((q) => ({ ...q, p: turn(q.p) })));
}
const side = (L: LodOpts): number => Math.max(3, L.sides - 1);
const post = (P: Piece, a: V3, b: V3, r = 0.11, bark = true): void => { P.O.begin('post', { layer: bark ? KL.pinebark : KL.wood, kind: KIND.solid, tIn: 0.3, grounded: true, sink: 0.25, tint: [0.95, 0.88, 0.8] }); pole(P.O, a, b, r, r * 0.85, 7 + a[0] * 3 + a[2] * 5, P.L.sides, 3, 0.02, true); };
const beam = (P: Piece, a: V3, b: V3, r = 0.07): void => { P.O.begin('beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.4, tint: [0.95, 0.88, 0.8] }); pole(P.O, a, b, r, r * 0.9, 3 + a[0] * 5 + a[1] * 7 + a[2], side(P.L), 3, 0.015, true); };
/** Boards side by side over a rectangle (x0..x1, z0..z1) at y, laid across x. */
function deck(P: Piece, x0: number, x1: number, z0: number, z1: number, y: number, seed: number, legs = true): void {
  const { O, L } = P, r = rng(seed), w = L.lod >= 2 ? 0.5 : 0.27, n = Math.round((z1 - z0) / w);
  for (let k = 0; k < n; k++) {
    const z = z0 + ((z1 - z0) * (k + 0.5)) / n, d = r() * 0.1, v = 0.8 + r() * 0.3;
    O.begin('deck board', { layer: KL.planks, kind: KIND.solid, tIn: 0.5, tint: [v, v * 0.93, v * 0.84] });
    tube(O, [[x0 - d, y, z], [(x0 + x1) / 2, y + 0.01, z], [x1 + d, y, z]], [w / 2, w / 2, w / 2], 4, [x0, y, z], true, 1, 0.05, seed + k);
  }
  for (const x of [x0 + 0.25, x1 - 0.25]) beam(P, [x, y - 0.15, z0 - 0.1], [x, y - 0.15, z1 + 0.1], 0.1);
  if (legs) for (const x of [x0 + 0.25, x1 - 0.25]) for (let z = z0 + 0.3; z <= z1; z += Math.max(1.2, (z1 - z0 - 0.6) / Math.max(1, Math.round((z1 - z0) / 2.3)))) post(P, [x, z < -7 ? -3.6 : -0.3, z], [x, y - 0.05, z], 0.12);
}
/** A straight gabled hall along +z from 0 to `long`: posts, thatch in the tribe's colours, walls of woven panels up to `wall` high on the sides asked for. */
function hall(P: Piece, seed: number, o: { long: number; hw: number; ye: number; top: number; floor?: number; walls?: { l?: number; r?: number; back?: boolean }; from?: number }): void {
  const { O, C, L } = P, K = bison(), o0 = O.count, c0 = C.count, px = o.hw - 0.42, f = o.floor ?? 0;
  const S: GableSpec = { cx: 0, z0: 0, z1: o.long, hw: o.hw, ye: o.ye, top: o.top, lumps: 0.06, seed }, roof = (x: number): number => o.ye + (o.top - o.ye) * (1 - Math.abs(x) / o.hw) - 0.16;
  const bays = Math.max(2, Math.round(o.long / 2.3));
  for (let k = 0; k <= bays; k++) {
    const z = 0.25 + ((o.long - 0.5) * k) / bays;
    for (const s of [-1, 1]) {
      post(P, [s * px, o.from ?? -0.3, z], [s * px, roof(px), z], 0.13);
      const a = gablePoint(S, s, -0.02, z, -0.15), b = gablePoint(S, s, 1, z, -0.15);
      beam(P, a, b, 0.05);
      if (L.lod <= 1) { O.begin('lash', { layer: KL.rope, kind: KIND.solid, tIn: 0.45 }); lashing(O, [s * px, roof(px) - 0.1, z], [0, 1, 0], 0.12, 0.18, L.sides); }
    }
    beam(P, [-px - 0.25, roof(px) - 0.1, z], [px + 0.25, roof(px) - 0.1, z], 0.08);
    if (k === 0 || k === bays) beam(P, [0, roof(px) - 0.1, z], [0, o.top - 0.12, z], 0.06);
  }
  for (const s of [-1, 1]) beam(P, [s * px, roof(px) + 0.02, 0.05], [s * px, roof(px) + 0.02, o.long - 0.05], 0.08);
  beam(P, [0, o.top - 0.12, -0.45], [0, o.top - 0.12, o.long + 0.45], 0.09);
  const cols = L.seg(Math.round(o.long * 4)), wall = (h: number, at: (u: number, y: number, out: number) => V3, m: number, out: V3): void => {
    for (const q of [0.05, -0.02]) {
      O.begin('woven wall', { layer: KL.wattle, kind: KIND.solid, tIn: 0.55, tint: q > 0 ? [1, 0.94, 0.86] : [0.62, 0.58, 0.52] });
      surface(O, 3, cols + 1, false, (ri, ci) => { const u = ci / cols, y = f + [-0.1, h / 2, h][ri]; return { p: at(u, y, q + 0.03 * Math.sin(u * m * 2 + y * 3)), u: u * m, v: y, tint: ri || q < 0 ? undefined : [0.74, 0.7, 0.63] }; }, (p) => sub(p, mul(out, q > 0 ? 1 : -1)), () => at(0.5, f, 0));
    }
  };
  if (o.walls?.l) wall(o.walls.l, (u, y, q) => [-px - q, y, u * o.long], o.long, [-1, 0, 0]);
  if (o.walls?.r) wall(o.walls.r, (u, y, q) => [px + q, y, u * o.long], o.long, [1, 0, 0]);
  if (o.walls?.back) {
    wall(roof(px) - 0.1 - f, (u, y, q) => [(u - 0.5) * 2 * px, y, 0.25 - q], 2 * px, [0, 0, -1]);
    O.begin('gable weave', { layer: KL.wattle, kind: KIND.solid, tIn: 0.6, tint: [0.92, 0.86, 0.78] });
    surface(O, 2, 9, false, (ri, ci) => { const x = (ci / 8 - 0.5) * 2 * px; return { p: [x, ri ? Math.max(roof(px) - 0.2, roof(x)) : roof(px) - 0.2, 0.22], u: x, v: ri }; }, (p) => [p[0], p[1], p[2] + 1], () => [0, o.ye, 0.2]);
  }
  gableThatch(O, C, S, L, { t0: 0.62, t1: 0.95, igniteZ: 0, ridge: Math.max(2, bays) });
  K.thatch(O, C, o0, c0, seed);
  K.gable(O, C, L, (sd, s, z, up) => gablePoint(S, sd, s, z, up), 0, o.long, len([o.hw, o.top - o.ye, 0]), seed);
}
/** A small round roof on posts or a store's wall. */
function hat(P: Piece, at: V3, r: number, ye: number, top: number, seed: number, cloth = true): void {
  const { O, C, L } = P, o0 = O.count, c0 = C.count, K = bison();
  const S: RoofSpec = { cx: at[0], cz: at[2], ax: r, az: r, n: 2, ye: at[1] + ye, top: at[1] + top, topX: 0.06, topZ: 0.06, doorLift: 0, doorA: 0, doorW: 1, kp: 1, yp: 1, round: 0.18, lumps: 0.04, seed };
  thatchRoof(O, C, S, { courses: [8, 5, 3, 0][L.lod], segs: L.seg(44), shellRows: [7, 5, 4, 3][L.lod], t0: 0.7, t1: 0.95, seed, rim: L.lod <= 2, ignite: 0 });
  K.thatch(O, C, o0, c0, seed);
  if (cloth) K.cloth(O, C, L, { cx: at[0], cz: at[2], pt: (s: number, a: number, out = 0) => { const q = r * (1 - s), y = at[1] + ye + (top - ye) * s; return [at[0] + Math.cos(a) * (q + out * 0.8), y + out * 0.6, at[2] + Math.sin(a) * (q + out * 0.8)]; }, n: (_s: number, a: number) => norm([Math.cos(a) * (top - ye), r, Math.sin(a) * (top - ye)]) } as any, 7, 0.56, 0.97, seed);
  O.begin('finial', { layer: KL.wood, kind: KIND.solid, tIn: 0.97 });
  pole(O, [at[0], at[1] + top - 0.25, at[2]], [at[0], at[1] + top + 0.5, at[2]], 0.05, 0.03, seed, side(L), 1);
}
function home(P: Piece, at: V3, yaw: number, k = 1): void {
  const h = bison().home!(P.L.lod), c = Math.cos(yaw), s = Math.sin(yaw), w: V3 = [at[0] - 1.55 * k * s, at[1], at[2] - 1.55 * k * c];
  put(P.O, P.C, null, h, w, yaw, k);
  P.smoke.push(...h.smoke.map((p): V3 => [(p[0] * c + p[2] * s) * k + w[0], p[1] * k + w[1], (-p[0] * s + p[2] * c) * k + w[2]]));
}
const tower = (P: Piece, at: V3, yaw: number, k = 1.1): void => put(P.O, P.C, null, buildTower(P.L, 21, bison(), { plot: 0, more: () => {} }), at, yaw, k);
/** Fish laid in a basket or on a board: silver, a dark back. */
export function fishAt(O: Builder, L: LodOpts, at: V3, yaw: number, long: number, seed: number, hang = false): void {
  const s = Math.sin(yaw), c = Math.cos(yaw), v = 0.9 + 0.3 * ((seed * 0.618) % 1), red = seed % 3 === 0, w = long * 0.15;
  const p = (t: number): V3 => (hang ? [at[0], at[1] - long * t, at[2]] : [at[0] + s * long * (t - 0.5), at[1] + 0.03 * Math.sin(t * 6), at[2] + c * long * (t - 0.5)]);
  O.begin('fish', { layer: KL.daub, kind: KIND.solid, tIn: 1, tint: red ? [1.15 * v, 0.55 * v, 0.4 * v] : [0.72 * v, 0.88 * v, 0.98 * v] });
  const f0 = O.count;
  tube(O, [p(0), p(0.18), p(0.45), p(0.78), p(0.88), p(1)], [w * 0.25, w * 0.8, w, w * 0.35, w * 0.25, w * 1.05], Math.max(4, L.sides - 1), at, true);
  O.retint(f0, (_q, n, t) => (n[1] > 0.5 && !hang ? [t[0] * 0.5, t[1] * 0.55, t[2] * 0.6] : t));
}
/** A basket of this food: berries heaped, fish standing out of it, or joints of meat with a rolled hide. */
export function wares(P: Piece, food: Food, at: V3, w: number, seed: number): void {
  const { O, L } = P, r = rng(seed);
  if (food === 0) return goods(O, L, at, w, 0.99, seed, r, [RED, BLUE, GOLD][seed % 3]);
  const h = w * 1.05, segs = [12, 8, 6, 5][L.lod];
  O.begin('basket', { layer: KL.basket, kind: KIND.solid, tIn: 0.99, tint: food === 2 ? [0.78, 0.86, 0.9] : [0.9, 0.72, 0.55] });
  lathe(O, at, [[w * 0.7, 0], [w * 0.95, h * 0.45], [w, h], [w * 0.86, h - 0.01], [w * 0.8, h - 0.06], [0.01, h - 0.08]], segs, at);
  const n = [7, 5, 3, 2][L.lod];
  for (let k = 0; k < n; k++) {
    const a = k * 2.4 + seed, d = w * 0.5 * Math.sqrt(k / n), b: V3 = [at[0] + Math.cos(a) * d, at[1] + h + 0.02 + 0.03 * k, at[2] + Math.sin(a) * d];
    if (food === 2) fishAt(O, L, b, a, w * 2.1, seed * 7 + k);
    else {
      O.begin('joint', { layer: KL.daub, kind: KIND.solid, tIn: 0.99, tint: [0.72, 0.2, 0.14] });
      stone(O, b, w * 0.5, w * 0.32, w * 0.34, seed + k, 1, a);
      O.begin('joint bone', { layer: KL.daub, kind: KIND.solid, tIn: 0.99, tint: BONE });
      tube(O, [b, add(b, [Math.cos(a) * w * 0.75, 0.05, Math.sin(a) * w * 0.75])], [0.03, 0.04], 5, b, true);
    }
  }
}
/** A line of fish, hides or meat, or bunches of berries, hung from a rail. */
function hung(P: Piece, food: Food, a: V3, b: V3, seed: number, gap = 0.3): void {
  const { O, C, L } = P, m = len(sub(b, a)), n = Math.max(1, Math.round(m / (gap * (L.lod >= 2 ? 2 : 1)))), out = norm([b[2] - a[2], 0, a[0] - b[0]]);
  beam(P, a, b, 0.04);
  for (let k = 0; k < n; k++) {
    const p = add(lerp3(a, b, (k + 0.5) / n), [0, -0.03, 0]);
    if (food === 2) fishAt(O, L, p, 0, 0.62 + 0.14 * ((k * 0.618) % 1), seed + k, true);
    else if (food === 1) {
      if (k % 3 === 2) { C.begin('hide', { layer: KL.hide, kind: KIND.hide, tIn: 0.98, tint: k % 2 ? [0.9, 0.66, 0.46] : [1.05, 0.9, 0.7] }); panel(C, add(p, mul(norm(sub(a, b)), 0.3)), add(p, mul(norm(sub(b, a)), 0.3)), 1.0, 3, 3, 0.05, 0.05, seed + k, out); } else { O.begin('meat', { layer: KL.daub, kind: KIND.solid, tIn: 0.98, tint: [0.7, 0.19, 0.13] }); tube(O, [p, add(p, [0, -0.2, 0]), add(p, [0, -0.48, 0]), add(p, [0, -0.6, 0])], [0.03, 0.08, 0.1, 0.03], Math.max(4, L.sides - 1), p, true); }
    } else {
      const c = [RED, BLUE, GOLD][k % 3];
      for (let q = 0; q < (L.lod ? 4 : 8); q++) { O.begin('bunch', { layer: KL.daub, kind: KIND.solid, tIn: 0.98, tint: c }); const j = 0.055 * (1 - q / 14); stone(O, add(p, [0.06 * Math.cos(q * 2.4), -0.08 - q * 0.05, 0.06 * Math.sin(q * 2.4)]), j + 0.02, j + 0.02, j + 0.02, q + k, 0, q); }
    }
  }
}
/** One great curved tusk or horn. */
function tusk(P: Piece, foot: V3, top: V3, bulge: V3, r: number, seed: number): void {
  const n = P.L.lod >= 2 ? 5 : 10, pts: V3[] = [];
  for (let k = 0; k <= n; k++) { const t = k / n; pts.push(add(lerp3(foot, top, t), mul(bulge, Math.sin(Math.PI * t * 0.92)))); }
  P.O.begin('tusk', { layer: KL.daub, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.2, tint: BONE });
  const f = P.O.count;
  tube(P.O, pts, pts.map((_, k) => r * (1 - 0.86 * (k / n) ** 1.6)), P.L.sides + 1, foot, true, 1, 0.08, seed);
  P.O.retint(f, (p, _n, t) => { const k = 0.72 + 0.28 * Math.min(1, p[1] / 1.4); return [t[0] * k, t[1] * k * 0.98, t[2] * k * 0.94]; });
}
/** Wide antlers on a beam end. */
function antlers(P: Piece, at: V3, w: number, out: V3): void {
  for (const s of [-1, 1]) {
    const p: V3[] = [at, add(at, [s * w * 0.35, w * 0.12, out[2] * 0.12]), add(at, [s * w * 0.75, w * 0.42, out[2] * 0.2]), add(at, [s * w * 0.85, w * 0.95, out[2] * 0.1])];
    P.O.begin('antler', { layer: KL.daub, kind: KIND.solid, tIn: 0.98, tint: BONE });
    tube(P.O, p, [0.15, 0.13, 0.1, 0.03], 7, at, true);
    for (const [b, t] of [[1, [0.22, 0.5]], [2, [0.32, 0.5]], [2, [0.05, 0.62]], [3, [0.2, 0.15]]] as const) tube(P.O, [p[b], add(p[b], [s * w * t[0] * 0.8, w * t[1] * 0.8, 0.08])], [0.09, 0.025], 5, at, true);
  }
}
/** A boat's hull turned over as a roof: `long` m along z, its keel up; both ends drawn up to a prow. */
function hullRoof(P: Piece, at: V3, long: number, hw: number, ye: number, top: number, seed: number): void {
  const { O, C, L } = P, n = L.lod >= 2 ? 10 : 26, m = L.lod >= 2 ? 6 : 16, w = (t: number): number => hw * Math.pow(Math.max(0, 1 - Math.abs(t) ** 2.6), 0.62), lift = (t: number): number => 0.8 * Math.abs(t) ** 4;
  for (const inner of [0, 1]) {
    O.begin('hull', { layer: KL.planks, kind: KIND.solid, tIn: 0.75, tint: inner ? [0.42, 0.36, 0.3] : [0.82, 0.66, 0.5] });
    surface(O, n + 1, m + 1, false, (ri, ci) => {
      const t = (ri / n) * 2 - 1, a = (ci / m) * Math.PI, q = Math.cos(a), h = Math.sin(a) ** 0.75, g = inner ? 0.07 : 0, clink = inner ? 0 : 0.045 * ((ci * 0.5) % 1 ? 1 : 0);
      return { p: [at[0] + q * (w(t) - g + clink), at[1] + ye + lift(t) + (top - ye - g + clink) * h, at[2] + t * long / 2], u: (ci / m) * hw * 2.6, v: (t * long) / 2, tint: inner ? undefined : (ci % 4 < 2 ? [0.9, 0.7, 0.52] : [0.72, 0.56, 0.42]) };
    }, (p) => (inner ? [p[0] * 2 - at[0], p[1] + 4, p[2]] : [at[0], at[1] + ye - 1, p[2]]), () => at);
  }
  // Its keel, running up into two prows, and ribs showing at the edge.
  const keel: V3[] = Array.from({ length: 17 }, (_, k) => { const t = (k / 16) * 2.16 - 1.08; return [at[0], at[1] + (Math.abs(t) > 1 ? ye + lift(1) + (Math.abs(t) - 1) * 12 : ye + lift(t) + (top - ye) + 0.05), at[2] + (t * long) / 2]; });
  O.begin('keel', { layer: KL.wood, kind: KIND.solid, tIn: 0.8, tint: [0.7, 0.5, 0.36] });
  tube(O, keel, keel.map(() => 0.12), L.sides, at, true);
  for (const s of [-1, 1]) { const rim: V3[] = Array.from({ length: 15 }, (_, k) => { const t = (k / 14) * 1.96 - 0.98; return [at[0] + s * w(t), at[1] + ye + lift(t), at[2] + (t * long) / 2]; }); O.begin('gunwale', { layer: KL.wood, kind: KIND.solid, tIn: 0.8, tint: [0.62, 0.42, 0.3] }); tube(O, rim, rim.map(() => 0.085), side(L), at, true); }
  // The laps of its planks, and the ropes that bind them.
  if (L.lod <= 1) for (const s of [-1, 1]) for (const a0 of [0.32, 0.66, 1.0]) { const q: V3[] = Array.from({ length: 17 }, (_, k) => { const t = ((k / 16) * 2 - 1) * 0.97, a = a0; return [at[0] + s * Math.cos(a) * (w(t) + 0.05), at[1] + ye + lift(t) + (top - ye + 0.03) * Math.sin(a) ** 0.75, at[2] + (t * long) / 2]; }); O.begin('strake', { layer: KL.wood, kind: KIND.solid, tIn: 0.8, tint: [0.6, 0.42, 0.3] }); tube(O, q, q.map(() => 0.05), 4, at, true); }
  void C; void seed;
}
/** A tall woven store on legs under a thatched hat, its top open and heaped with berries. */
function granary(P: Piece, at: V3, k: number, tone: V3, seed: number): void {
  const { O, L } = P, f = 1.15 * k, r = 1.12 * k, h = 2.0 * k;
  for (let q = 0; q < 6; q++) { const a = (q / 6) * 6.283 + 0.3; post(P, [at[0] + Math.cos(a) * r * 0.86, at[1] - 0.3, at[2] + Math.sin(a) * r * 0.86], [at[0] + Math.cos(a) * r * 1.02, at[1] + f + h + 0.62 * k, at[2] + Math.sin(a) * r * 1.02], 0.075); }
  O.begin('store floor', { layer: KL.planks, kind: KIND.solid, tIn: 0.5, tint: [0.8, 0.72, 0.62] });
  lathe(O, [at[0], at[1] + f, at[2]], [[0.01, -0.12], [r * 1.12, -0.12], [r * 1.12, 0], [r * 0.9, 0.02]], L.seg(20), at);
  O.begin('store basket', { layer: KL.basket, kind: KIND.solid, tIn: 0.6, tint: [1.12, 0.95, 0.74] });
  lathe(O, [at[0], at[1] + f, at[2]], [[r * 0.78, 0], [r * 0.98, h * 0.3], [r, h * 0.6], [r * 0.93, h], [r * 0.84, h], [r * 0.82, h - 0.12]], L.seg(26), at, (y) => (Math.abs(y - h * 0.62) < 0.02 || Math.abs(y - h * 0.3) < 0.02 ? [0.95, 0.42, 0.3] : [1.1, 0.95, 0.75]));
  for (const y of [0.3, 0.62, 0.94]) { O.begin('hoop', { layer: KL.rope, kind: KIND.solid, tIn: 0.62 }); const ring: V3[] = Array.from({ length: 25 }, (_, q) => [at[0] + Math.cos((q / 24) * 6.283) * r * 1.0, at[1] + f + h * y, at[2] + Math.sin((q / 24) * 6.283) * r * 1.0]); tube(O, ring, ring.map(() => 0.045), 5, at); }
  O.begin('store heap', { layer: KL.daub, kind: KIND.solid, tIn: 0.99, tint: tone });
  const f0 = O.count;
  lathe(O, [at[0], at[1] + f + h - 0.08, at[2]], [[r * 0.9, 0], [r * 0.6, 0.24 * k], [r * 0.25, 0.36 * k], [0.01, 0.38 * k]], L.seg(18), at);
  O.retint(f0, (p, _n, t) => { const v = 0.75 + 0.5 * Math.abs(Math.sin(p[0] * 21) * Math.sin(p[2] * 19)); return [t[0] * v, t[1] * v, t[2] * v]; });
  if (L.lod <= 1) for (let q = 0; q < 34; q++) { const a = q * 2.4, d = r * 0.86 * Math.sqrt(q / 34); O.begin('berry', { layer: KL.daub, kind: KIND.solid, tIn: 0.99, tint: mul(tone, 0.8 + 0.5 * ((q * 0.618) % 1)) }); stone(O, [at[0] + Math.cos(a) * d, at[1] + f + h + 0.32 * k - d * d * 0.24, at[2] + Math.sin(a) * d], 0.1, 0.1, 0.1, q, 0, a); }
  hat(P, [at[0], at[1] + f + h, at[2]], r * 1.62, 0.5 * k, 1.75 * k, seed);
}
/** A tall cone of smoked hides on poles: a smokehouse. */
function smoker(P: Piece, at: V3, k: number, seed: number): void {
  const { O, C, L } = P, H = 4.6 * k, r = 1.75 * k, n = 11;
  for (let q = 0; q < n; q++) { const a = (q / n) * 6.283, x = Math.cos(a), z = Math.sin(a); O.begin('cone pole', { layer: KL.wood, kind: KIND.solid, tIn: 0.3, grounded: true, sink: 0.1, tint: [0.7, 0.6, 0.5] }); pole(O, [at[0] + x * r * 1.04, at[1] - 0.1, at[2] + z * r * 1.04], [at[0] - x * 0.32, at[1] + H + 0.75 * k, at[2] - z * 0.32], 0.06, 0.035, seed + q, side(L), 2, 0.01); }
  for (const inner of [0, 1]) {
    C.begin('cone hide', { layer: KL.hide, kind: KIND.painted, tIn: 0.7, tint: inner ? [0.3, 0.25, 0.2] : [1.05, 0.86, 0.66] });
    lathe(C, at, [[r - inner * 0.04, 0.02], [r * 0.74 - inner * 0.04, H * 0.27], [r * 0.47 - inner * 0.04, H * 0.55], [r * 0.2, H * 0.86], [r * 0.13, H * 0.95]], L.seg(30), at, (y) => { const s = Math.max(0, (y / H - 0.55) * 2.2), v = 1.05 - 0.8 * Math.min(1, s); return inner ? [0.3, 0.25, 0.2] : [v, v * 0.84, v * 0.66]; });
  }
  for (let q = 0; q < 16; q++) { const a = (q / 16) * 6.283; O.begin('peg', { layer: KL.stone, kind: KIND.solid, tIn: 0.8, grounded: true, sink: 0.05 }); stone(O, [at[0] + Math.cos(a) * r * 1.06, at[1], at[2] + Math.sin(a) * r * 1.06], 0.16, 0.13, 0.15, seed + q, 0, a); }
  P.smoke.push([at[0], at[1] + H + 0.3, at[2]]);
}
/** The fire pit under the drying racks. */
function pit(P: Piece, at: V3): void {
  for (let k = 0; k < 10; k++) { const a = (k / 10) * 6.283; P.O.begin('pit stone', { layer: KL.stone, kind: KIND.solid, tIn: 0.8, grounded: true, sink: 0.08 }); stone(P.O, add(at, [Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75]), 0.2, 0.16, 0.18, k, 0, a); }
  for (let k = 0; k < 4; k++) { const a = k * 0.8; P.O.begin('pit wood', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.8, tint: [0.3, 0.26, 0.24] }); pole(P.O, add(at, [Math.cos(a) * 0.5, 0.06, Math.sin(a) * 0.5]), add(at, [-Math.cos(a) * 0.4, 0.2, -Math.sin(a) * 0.4]), 0.06, 0.05, k, 4, 1); }
  P.fires.push({ p: add(at, [0, 0.12, 0]), fuel: 0.4 });
}
function jetty(P: Piece, x: number, z0: number, z1: number, w: number, y: number, seed: number): void { deck(P, x - w / 2, x + w / 2, z1, z0, y, seed); }
const banner = (P: Piece, at: V3): void => bison().banner(P.O, P.C, P.L, at, 5.4, 91);
const poles = (P: Piece, pts: V3[], h: number): void => { for (const p of pts) post(P, add(p, [0, -0.3, 0]), add(p, [0, h, 0]), 0.09); };

// ---------------------------------------------------------------- a: the courtyard longhouse
function courtyard(P: Piece, food: Food, sold = false): void {
  const fish = food === 2;
  // A tall hall across the back (on the left, for a fishing one, so that the water stays open) and a lower wing.
  if (!fish) {
    sub2(P, [-6.6, 0, -5.0], Math.PI / 2, 1, (Q) => hall(Q, 11, { long: 13.2, hw: 2.15, ye: 2.3, top: 4.9, walls: { r: 1.9 } }));
    sub2(P, [-5.2, 0, -3.4], 0, 1, (Q) => hall(Q, 12, { long: 6.4, hw: 1.7, ye: 2.0, top: 3.8, walls: { l: 1.7 } }));
    home(P, [-4.6, 0, 5.0], Math.PI / 2 + 0.2, 0.95);
    tower(P, [4.6, 0, -4.9], 0, 1.18);
  } else {
    sub2(P, [-4.9, 0, -7.4], 0, 1, (Q) => hall(Q, 11, { long: 11.6, hw: 2.15, ye: 2.3, top: 4.9, walls: { l: 1.9 } }));
    home(P, [-4.4, 0, 6.1], Math.PI / 2 + 0.5, 0.92);
    tower(P, [4.9, 0, -4.6], -Math.PI / 2, 1.15);
  }
  const O = P.O, L = P.L;
  if (food === 0) {
    // The grove itself under an arbour, berries hanging from its rails.
    const xs = [-2.6, 0.4, 3.4], zs = [-2.4, 0.5, 3.4];
    for (const x of xs) for (const z of zs) poles(P, [[x, 0, z]], 2.45);
    for (const z of zs) hung(P, 0, [xs[0] - 0.4, 2.5, z], [xs[2] + 0.4, 2.5, z], 3 + z, 0.42);
    for (const x of xs) beam(P, [x, 2.58, zs[0] - 0.4], [x, 2.58, zs[2] + 0.4], 0.06);
    for (let k = 0; k < 9; k++) wares(P, 0, [-5.6 + k * 1.35, 0.02, -4.4 + (k % 2) * 0.5], 0.36, 40 + k);
    for (let k = 0; k < 4; k++) wares(P, 0, [-4.9, 0.02, -2.2 + k * 1.3], 0.34, 60 + k);
  } else if (food === 1) {
    antlers(P, [0, 5.0, -2.95], 1.5, [0, 0, 1]);
    pit(P, [0.4, 0, 0.4]);
    for (const z of [-1.5, 2.2]) { poles(P, [[-2.4, 0, z], [3.2, 0, z]], 2.35); hung(P, 1, [-2.6, 2.2, z], [3.4, 2.2, z], 5 + z, 0.42); }
    for (let k = 0; k < 6; k++) wares(P, 1, [-5.4 + k * 1.7, 0.02, -4.4], 0.4, 20 + k);
    for (const s of [-1, 1]) tusk(P, [s * 2.7 + 0.6, -0.2, 6.6], [s * 0.35 + 0.6, 4.2, 6.6], [s * 0.95, 0.4, 0], 0.27, 5);
  } else {
    jetty(P, -0.6, -3.2, -17, 1.6, 0.3, 31); jetty(P, 2.6, -3.2, -13, 1.6, 0.3, 32);
    for (const z of [-1.8, 0.4, 2.6]) { poles(P, [[-1.4, 0, z], [3.8, 0, z]], 2.3); hung(P, 2, [-1.6, 2.2, z], [4, 2.2, z], 7 + z, 0.27); }
    for (let k = 0; k < 7; k++) wares(P, 2, [-4.6, 0.02, -6.4 + k * 1.5], 0.4, 20 + k);
  }
  pot(O, [-3.0, 0, 3.0], 0.7, 0.4, 4, 1, L.seg(14));
  if (!sold) banner(P, [6.6, 0, 6.6]);
}
// ---------------------------------------------------------------- b: raised stores
function raised(P: Piece, food: Food, sold = false): void {
  if (food === 0) {
    granary(P, [-4.9, 0, -4.3], 1.2, RED, 3); granary(P, [-0.6, 0, -5.4], 1.34, BLUE, 4); granary(P, [-6.0, 0, 0.2], 1.05, GOLD, 5);
    home(P, [-4.7, 0, 5.1], Math.PI / 2 + 0.3, 0.98); tower(P, [4.6, 0, -4.7], 0, 1.2);
    for (let k = 0; k < 7; k++) wares(P, 0, [-3.4 + k * 1.05, 0.02, -2.6 + 0.5 * Math.sin(k * 2)], 0.34, 40 + k);
    for (const s of [0, 1]) { poles(P, [[1.4 + s * 2.6, 0, -2.2]], 2.0); } hung(P, 0, [1.2, 1.95, -2.2], [4.2, 1.95, -2.2], 9, 0.4);
  } else if (food === 1) {
    smoker(P, [-4.7, 0, -4.4], 1.22, 3); smoker(P, [-0.3, 0, -5.2], 1.42, 4); smoker(P, [-6.0, 0, 0.0], 0.95, 5);
    home(P, [-4.7, 0, 5.1], Math.PI / 2 + 0.3, 0.98); tower(P, [4.6, 0, -4.7], 0, 1.2);
    pit(P, [0.4, 0, 0.8]);
    for (const z of [-1.5, 3.0]) { poles(P, [[-1.9, 0, z], [3.4, 0, z]], 2.35); hung(P, 1, [-2.1, 2.2, z], [3.6, 2.2, z], 5 + z, 0.42); }
    antlers(P, [0.75, 2.35, 3.0], 0.9, [0, 0, 1]);
  } else {
    // Boat-roofed houses on stilts over the water, joined by boardwalks.
    deck(P, -6.4, 5.4, -4.4, -1.6, 0.75, 41);
    for (const [x, z, w, l] of [[-4.6, -9.0, 2.0, 7.4], [1.0, -10.4, 1.75, 6.4]] as const) {
      deck(P, x - w - 0.2, x + w + 0.2, z - l / 2 + 0.5, -4.4, 0.75, 43 + x);
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) post(P, [x + s * (w - 0.3), 0.5, z - l / 2 + 1.1 + (k * (l - 2.2)) / 3], [x + s * (w - 0.3), 3.1, z - l / 2 + 1.1 + (k * (l - 2.2)) / 3], 0.11);
      hullRoof(P, [x, 0, z], l + 1.2, w + 0.35, 2.75, 4.5, 3);
      hung(P, 2, [x - w + 0.3, 2.55, z + l / 2 - 1.2], [x + w - 0.3, 2.55, z + l / 2 - 1.2], 4, 0.26); hung(P, 2, [x - w + 0.35, 2.55, z - l / 2 + 1.2], [x - w + 0.35, 2.55, z + l / 2 - 1.2], 9, 0.3);
      for (let k = 0; k < 4; k++) wares(P, 2, [x + 0.7 * (k % 2 ? 1 : -1), 0.9, z - 1.8 + k * 1.1], 0.36, 50 + k);
    }
    jetty(P, 4.6, -4.4, -15.5, 1.5, 0.75, 47);
    home(P, [-4.7, 0, 3.6], Math.PI / 2 + 0.3, 0.98); tower(P, [4.7, 0, -0.2], 0, 1.1);
    poles(P, [[-0.8, 0, 2.6], [2.6, 0, 2.6]], 2.2); hung(P, 2, [-1, 2.1, 2.6], [2.8, 2.1, 2.6], 3, 0.27);
  }
  if (!sold) banner(P, [6.6, 0, 6.6]);
}
// ---------------------------------------------------------------- c: shaped by its food
function shaped(P: Piece, food: Food, sold = false): void {
  const { O, C, L } = P;
  if (food === 0) {
    // A great living bower: bent poles over the grove (its leaves and berries are drawn by the grove), a woven basket wall round its foot.
    const r = 5.3, h = 5.2, n = 14, c: V3 = [-0.4, 0, -1.2];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + 0.224, pts: V3[] = Array.from({ length: 9 }, (_, q) => { const t = (q / 8) * Math.PI * 0.5; return [c[0] + Math.cos(a) * r * Math.cos(t), h * Math.sin(t) * 1.0 - (q ? 0 : 0.25), c[2] + Math.sin(a) * r * Math.cos(t)]; });
      O.begin('bower rib', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.3, grounded: true, sink: 0.2, tint: [0.9, 0.82, 0.72] });
      tube(O, pts, pts.map((_, q) => 0.12 - 0.007 * q), L.sides, pts[0], true, 1, 0.1, k);
    }
    for (const y of [0.45, 0.72, 0.9]) { const ring: V3[] = Array.from({ length: 37 }, (_, q) => { const a = (q / 36) * 6.283, t = Math.asin(y); return [c[0] + Math.cos(a) * r * Math.cos(t), h * y, c[2] + Math.sin(a) * r * Math.cos(t)]; }); O.begin('bower ring', { layer: KL.wood, kind: KIND.solid, tIn: 0.4 }); tube(O, ring, ring.map(() => 0.055), side(L), c); }
    const m = L.seg(60), gap = 0.36;
    for (const inner of [0, 1]) {
      O.begin('bower basket', { layer: KL.basket, kind: KIND.solid, tIn: 0.6, tint: inner ? [0.55, 0.45, 0.35] : [1.15, 0.95, 0.72] });
      surface(O, 4, m + 1, false, (ri, ci) => { const a = Math.PI / 2 + gap + ((Math.PI * 2 - 2 * gap) * ci) / m, y = [-0.1, 0.5, 1.0, 1.45][ri], q = r + [0.02, 0.2, 0.24, 0.12][ri] - inner * 0.08; return { p: [c[0] + Math.cos(a) * q, y + 0.04 * Math.sin(ci), c[2] + Math.sin(a) * q], u: a * r * 0.3, v: y }; }, (p) => (inner ? add(p, sub(p, c)) : [c[0], p[1], c[2]]), () => c);
    }
    for (const s of [-1, 1]) { const x = c[0] + s * Math.sin(gap) * r * 1.08, z = c[2] + Math.cos(gap) * r * 1.06; post(P, [x, -0.3, z], [x, 3.1, z], 0.17); } beam(P, [c[0] - 2.4, 3.05, c[2] + r], [c[0] + 2.4, 3.05, c[2] + r], 0.12); hung(P, 0, [c[0] - 1.7, 2.95, c[2] + r + 0.05], [c[0] + 1.7, 2.95, c[2] + r + 0.05], 3, 0.4);
    for (let k = 0; k < 9; k++) { const a = 0.6 + k * 0.52; wares(P, 0, [c[0] + Math.cos(a) * (r + 0.75), 0.02, c[2] + Math.sin(a) * (r + 0.75)], 0.36, 70 + k); }
    home(P, [-4.9, 0, 5.4], Math.PI / 2 + 0.7, 0.92); tower(P, [5.2, 0, -5.2], 0, 1.08);
  } else if (food === 1) {
    // A long hide hall under seven pairs of great tusks, the horns of the hunt over its mouth.
    const c: V3 = [-1.0, 0, -6.4], long = 9.6, hw = 2.9, H = 4.7, n = 7;
    sub2(P, c, 0, 1, (Q) => {
      const out = (z: number): number => 1 - 0.16 * Math.abs(z / long - 0.5);
      for (const inner of [0, 1]) {
        Q.C.begin('hall hide', { layer: KL.hide, kind: KIND.painted, tIn: 0.7, tint: inner ? [0.35, 0.28, 0.22] : [1.0, 0.8, 0.6] });
        surface(Q.C, L.lod >= 2 ? 9 : 29, L.lod >= 2 ? 9 : 25, false, (ri, ci) => {
          const v = ri / (L.lod >= 2 ? 8 : 28), z = v * long, a = Math.PI * (0.03 + 0.94 * (ci / (L.lod >= 2 ? 8 : 24))), sag = 0.16 * Math.sin(v * (n - 1) * Math.PI) ** 2, k = out(z) - sag * 0.35 - inner * 0.02;
          return { p: [Math.cos(a) * hw * k * (1 - 0.12 * Math.sin(a)), Math.max(0.02, Math.sin(a) ** 0.85 * H * 0.9 * k), z], u: z, v: a * 3.4, tint: inner ? undefined : mul([1.0, 0.8, 0.6], (Math.floor(v * (n - 1)) % 2 ? 0.8 : 1.08) * (0.8 + 0.2 * Math.min(1, Math.sin(a) * 2))) };
        }, (p) => (inner ? [p[0] * 3, p[1] * 3, p[2]] : [0, 0.5, p[2]]), () => [0, 0, 0]);
      }
      for (let k = 0; k < n; k++) for (const s of [-1, 1]) { const z = (k * long) / (n - 1), q = out(z); tusk(Q, [s * (hw * 0.98 * q), -0.2, z], [s * 0.18, H * q + 0.75, z], [s * 0.95 * q, 0.7, 0], 0.24, k); }
      beam(Q, [0, H * 0.93, -0.3], [0, H * 0.93, long + 0.6], 0.12);
      hung(Q, 1, [-1.9, 2.5, long - 0.5], [1.9, 2.5, long - 0.5], 3, 0.45);
      for (let k = 0; k < 5; k++) wares(Q, 1, [(k % 2 ? 1 : -1) * 1.5, 0.02, long - 1.2 - k * 1.0], 0.42, k + 3);
      antlers(Q, [0, H + 0.55, long + 0.55], 1.75, [0, 0, 1]);
    });
    P.smoke.push([-1.0, 4.9, -3.0]);
    pit(P, [1.4, 0, 5.1]); poles(P, [[2.9, 0, -3.4], [2.9, 0, 0.2]], 2.3); hung(P, 1, [2.9, 2.2, -3.6], [2.9, 2.2, 0.4], 5, 0.42);
    home(P, [-5.0, 0, 5.4], Math.PI / 2 + 0.6, 0.92); tower(P, [5.1, 0, -5.2], 0, 1.12);
  } else {
    // The great upturned boat: a hall across the waterline, its prow out over the shallows, a launching deck under it.
    deck(P, -4.3, 2.3, -14.2, 1.6, 0.6, 61);
    const x = -1.0;
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const z = -11.8 + k * 2.4, q = 2.7 - (k === 0 || k === 5 ? 0.5 : 0); post(P, [x + s * q, z < -7 ? -3.6 : -0.3, z], [x + s * q, 3.2, z], 0.15); }
    hullRoof(P, [x, 0, -5.8], 17.5, 3.45, 2.75, 6.1, 5);
    for (const z of [-11, -8, -3.4, -0.4]) hung(P, 2, [x - 2.5, 2.75, z], [x + 2.5, 2.75, z], 3 + z, 0.27);
    for (const s of [-1, 1]) hung(P, 2, [x + s * 2.95, 2.6, -11.6], [x + s * 2.95, 2.6, 0], 8 + s, 0.3);
    for (let k = 0; k < 8; k++) wares(P, 2, [x + (k % 2 ? 1.9 : -1.9), 0.75, -11 + k * 1.6], 0.42, 30 + k);
    jetty(P, 4.0, -3.4, -15.5, 1.6, 0.6, 63); deck(P, 2.3, 4.8, -5, -3.4, 0.6, 64);
    home(P, [-5.0, 0, 5.2], Math.PI / 2 + 0.6, 0.95); tower(P, [5.0, 0, -0.6], 0, 1.12);
    C.begin('x', { tIn: 9 });
  }
  if (!sold) banner(P, [6.7, 0, 6.7]);
}
export const STORES = { a: courtyard, b: raised, c: shaped } as const;
export const storeModel = (way: keyof typeof STORES, food: Food, m?: Market): HutModel[] => [0, 1, 2, 3].map((lod) => make(lodOpts(lod), (P) => { STORES[way](P, food, !!m); if (m) attach(P, m, food, food === 2 ? (way === 'a' ? -2.2 : 2.2) : -2.2); trample(P.D, P.L, 5, 0, 1.2, 6.2, 6.2, 0.85); }));

// ---------------------------------------------------------------- markets
/** own: what is made here; others: what comes from each linked Storehouse. Attached along the right of the front (x 2..8, z 5..9). */
export type Market = { way: 'a' | 'b' | 'c'; others: Food[] };
/** Grown on to the right side of the house, from the lookout forward, its goods to the outside. zMin: where it starts. */
function attach(P: Piece, m: Market, own: Food, zMin: number): void {
  const n = m.others.length, k = m.way === 'c' ? 0.82 : 1, x0 = m.way === 'c' ? -4.3 : -3, long = m.way === 'c' ? 1.4 + 4.1 * n : m.way === 'a' ? 3.1 * n + 0.8 : 3.3 * n;
  sub2(P, [m.way === 'c' ? 0.2 : -0.7, 0, zMin + (x0 + long) * k], Math.PI / 2, k, (Q) => market(Q, m.way, own, [...m.others].reverse()));
}
function market(P: Piece, way: 'a' | 'b' | 'c', own: Food, others: Food[]): void {
  const lod = P.L.lod;
    const n = others.length, K = bison(), O = P.O;
    if (way === 'a') {
      // A covered arcade built on to the house: one bay for each road, its own goods on the left of the counter, theirs on the right.
      const long = 3.1 * n + 0.5;
      sub2(P, [4.2 - 6.6, 0, 6.3], Math.PI / 2, 1, (Q) => {
        hall(Q, 71, { long, hw: 1.65, ye: 2.6, top: 4.0, floor: 0.25, walls: { r: 1.5 } });
        deck(Q, -1.35, 1.35, 0.1, long - 0.1, 0.22, 72, false);
        others.forEach((f, k) => {
          const z = 0.4 + 3.1 * k, c = z + 1.45;
          for (const y of [0.75]) { deck(Q, -1.3, -0.65, z + 0.1, z + 2.7, y + 0.2, 73 + k, false); for (const q of [z + 0.3, z + 2.5]) post(Q, [-0.98, 0.1, q], [-0.98, 0.9, q], 0.09); }
          for (let q = 0; q < 2; q++) { wares(Q, own, [-0.98, 1.08, z + 0.5 + q * 0.62], 0.27, 80 + k * 9 + q * 3); wares(Q, f, [-0.98, 1.08, c + 0.35 + q * 0.62], 0.27, 90 + k * 7 + q * 3); }
          hung(Q, own, [-1.45, 2.42, z + 0.15], [-1.45, 2.42, c - 0.15], 3, 0.27); hung(Q, f, [-1.45, 2.42, c + 0.1], [-1.45, 2.42, z + 2.75], 5, 0.27);
          // Out in front, on two steps: what goes out on the left, what came in on the right.
          deck(Q, -2.15, -1.5, z + 0.1, z + 2.7, 0.62, 76 + k); deck(Q, -2.75, -2.2, z + 0.1, z + 2.7, 0.3, 77 + k);
          for (let q = 0; q < 4; q++) { const g = q < 2 ? own : f; wares(Q, g, [-1.82, 0.74, z + 0.42 + q * 0.66], 0.29, 60 + q * 3 + k * 5); wares(Q, g, [-2.48, 0.42, z + 0.42 + q * 0.66], 0.28, 40 + q * 3 + k * 5); }
        });
      });
    } else if (way === 'b') {
      // An open loading deck grown on to the front, dyed awnings over it, a hoist; piles of goods in and out.
      const w = 3.3 * n;
      deck(P, -3.0, -3.0 + w, 4.9, 8.1, 0.8, 75);
      others.forEach((f, k) => {
        const x0 = -3.0 + 3.3 * k, x1 = x0 + 3.3, m = (x0 + x1) / 2;
        for (const x of [x0 + 0.2, x1 - 0.2]) { post(P, [x, 0.6, 5.1], [x, 3.9, 5.1], 0.1); post(P, [x, 0.6, 7.9], [x, 3.1, 7.9], 0.1); }
        beam(P, [x0 + 0.1, 3.8, 5.1], [x1 - 0.1, 3.8, 5.1]); beam(P, [x0 + 0.1, 3.0, 7.9], [x1 - 0.1, 3.0, 7.9]);
        const cols = lod >= 2 ? 4 : 10;
        P.C.begin('awning', { layer: KL.hide, kind: KIND.sign, tIn: 0.9, extraB: 1 });
        surface(P.C, 7, cols + 1, false, (ri, ci) => { const v = ri / 6, u = ci / cols; return { p: [x0 + 0.1 + (x1 - x0 - 0.2) * u, 3.88 - 0.82 * v - 0.28 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u) - (v > 0.95 ? 0.3 : 0), 5.0 + 3.05 * v], u, v: 1 - v, eb: 1, ec: 0.1 * v }; }, (p) => [p[0], p[1] - 1, p[2]], () => [m, 3.8, 5]);
        for (let q = 0; q < 4; q++) { wares(P, own, [x0 + 0.55 + (q % 2) * 0.72, 0.95 + (q > 1 ? 0 : 0), 5.75 + (q >> 1) * 0.85], 0.35, 20 + q + k * 11); wares(P, f, [m + 0.35 + (q % 2) * 0.72, 0.95, 5.75 + (q >> 1) * 0.85], 0.35, 30 + q + k * 13); }
        hung(P, own, [x0 + 0.3, 2.88, 7.95], [m - 0.1, 2.88, 7.95], 3, 0.28); hung(P, f, [m + 0.1, 2.88, 7.95], [x1 - 0.3, 2.88, 7.95], 5, 0.28);
        for (let q = 0; q < 3; q++) { O.begin('step', { layer: KL.planks, kind: KIND.solid, tIn: 0.9 }); tube(O, [[m - 0.8, 0.18 + q * 0.2, 8.95 - q * 0.28], [m + 0.8, 0.18 + q * 0.2, 8.95 - q * 0.28]], [0.16, 0.16], 4, [m, 0, 8.9], true); }
      });
      post(P, [-3.6, -0.3, 7.6], [-3.6, 4.6, 7.6], 0.15); beam(P, [-4.0, 4.4, 7.7], [-1.7, 5.0, 8.9], 0.1);
      O.begin('hoist rope', { layer: KL.rope, kind: KIND.solid, tIn: 0.95 }); tube(O, [[-1.8, 4.9, 8.85], [-1.8, 2.4, 8.85]], [0.03, 0.03], 5, [0, 4, 8]); wares(P, others[0] ?? own, [-1.8, 1.75, 8.85], 0.42, 5);
    } else {
      // A tall carved gate for each road, joined to the house by a roofed walk: this side's goods hang left, theirs right.
      others.forEach((f, k) => {
        const x = -1.5 + k * 4.1;
        sub2(P, [x, 0, 7.4], [0.0, 0.22, 0.45][k], 1, (Q) => {
          for (const s of [-1, 1]) {
            Q.O.begin('gate post', { layer: KL.carved, kind: KIND.carved, tIn: 0.5, grounded: true, sink: 0.3 });
            tube(Q.O, [[s * 1.5, -0.3, 0], [s * 1.5, 2, 0], [s * 1.46, 4.1, 0]], [0.27, 0.25, 0.22], Q.L.sides + 2, [s * 1.5, 0, 0], true, 1, 0.06, k + s);
            const g: Food = s < 0 ? own : f;
            hung(Q, g, [s * 1.62, 2.75, 0.32], [s * 2.75, 2.75, 0.32], 7 + s, 0.27);
            post(Q, [s * 2.75, -0.3, 0.3], [s * 2.75, 2.95, 0.3], 0.09);
            deck(Q, s < 0 ? -2.75 : 1.75, s < 0 ? -1.75 : 2.75, -0.35, 0.75, 0.75, 5 + s, true);
            for (let q = 0; q < 2; q++) wares(Q, g, [s * (2.0 + q * 0.52), 0.92, 0.2], 0.27, 9 + q * 3 + k * 5);
            wares(Q, g, [s * 2.3, 0, 1.25], 0.36, 33 + k * 5); wares(Q, g, [s * 1.7, 0, 1.45], 0.3, 34 + k * 5);
          }
          // A small roof of thatch across the gate, and rails back to the house behind it.
          sub2(Q, [-2.3, 0, 0], Math.PI / 2, 1, (W) => { const S: GableSpec = { cx: 0, z0: 0, z1: 4.6, hw: 0.95, ye: 3.75, top: 4.75, lumps: 0.05, seed: 77 + k }, o0 = W.O.count, c0 = W.C.count; gableThatch(W.O, W.C, S, W.L, { t0: 0.62, t1: 0.95, igniteZ: 0, ridge: 3 }); K.thatch(W.O, W.C, o0, c0, 77 + k); K.gable(W.O, W.C, W.L, (sd, s, z, up) => gablePoint(S, sd, s, z, up), 0, 4.6, 1.4, 77 + k); });
          beam(Q, [-2.4, 3.72, 0], [2.4, 3.72, 0], 0.14);
          for (const s of [-1, 1]) { beam(Q, [s * 1.45, 3.4, 0], [s * 1.45, 3.2, -3.2], 0.09); post(Q, [s * 1.45, -0.3, -3.1], [s * 1.45, 3.2, -3.1], 0.1); }
          Q.C.begin('gate cloth', { layer: KL.hide, kind: KIND.sign, tIn: 0.9, extraB: 1 });
          surface(Q.C, 6, 7, false, (ri, ci) => { const v = ri / 5, u = ci / 6; return { p: [-1.45 + 2.9 * u, 3.38 - 0.18 * v - 0.4 * Math.sin(Math.PI * v), -3.1 * v], u, v: 1 - v, eb: 1, ec: 0.1 * v }; }, (p) => [p[0], p[1] - 1, p[2]], () => [0, 3.4, 0]);
          antlers(Q, [0, 4.7, 0.35], 0.6, [0, 0, 1]);
        });
      });
    }
}
export const marketModel = (way: 'a' | 'b' | 'c', own: Food, others: Food[]): HutModel[] => [0, 1, 2, 3].map((lod) => make(lodOpts(lod), (P) => market(P, way, own, others)));
export const nothing = (): HutModel[] => [0, 1, 2, 3].map((l) => make(lodOpts(l), (P) => { P.O.begin('peg', { layer: KL.wood, kind: KIND.solid, tIn: 9 }); pole(P.O, [0, 0.1, 0], [0, 0.2, 0], 0.01, 0.01, 1, 3, 1); }));
