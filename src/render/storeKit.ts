/**
 * The Storehouse of the Food web, built from the 6b kit (hutKit.ts). Pure geometry (no GPU).
 *
 * Step 270 (Elliott's choice): a courtyard longhouse. Local frame as the lodges' (the way in at +z), on a 15 x 15 m plot
 * with the Food Source in the middle: a tall thatched hall across the back with a lower wing (a fishing one's hall stands
 * at the left, so that the court lies open to the water behind it), the tribe's own Hut as its home, a lookout. What fills
 * the court goes with the Source: the grove under an arbour (buildBerryYard), hides, meat and a fire under a gate of
 * tusks (buildHuntYard), or fish racks and two jetties (buildFishhouse).
 *
 * The market is a hall built on to its right side, one bay further for each trade route (buildMarket). In each bay its own
 * food lies on the left, going out, and what comes in on that route on the right (buildOwnWares, buildInWares).
 */
import {
  add, Builder, KIND, KL, lashing, lathe, len, lerp3, LODS, mul, norm, panel, pole, pot, rng, stone, sub, surface, tribeBanner, tube,
  WOODPILE_STEP, type HutModel, type KitGeometry, type LodOpts, type PartInfo, type V3,
} from './hutKit';
import { buildTower, gablePoint, gableThatch, plotStakes, trample, type GableSpec } from './lodgeKit';
import { STORE_HALF_CM, STORE_TOWER } from '../sim/buildings';
import type { Dress } from './tribeDress';

/** Half its plot (m). */
export const STORE_HALF = STORE_HALF_CM / 100;
/** The kinds of food, as web.ts has them: berries, meat, fish. */
type Food = 0 | 1 | 2;

/** Puts a finished model into these builders, turned by yaw (its +z then points along it), k times as large, revealed over t0..t1. */
export function put(O: Builder, C: Builder, D: Builder | null, m: HutModel, at: V3, yaw: number, k: number, t0 = 0, t1 = 1): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), P = (x: number, y: number, z: number): V3 => [(x * c + z * s) * k + at[0], y * k + at[1], (-x * s + z * c) * k + at[2]], N = (x: number, y: number, z: number): V3 => [x * c + z * s, y, -x * s + z * c];
  const copy = (B: Builder, g: KitGeometry): void => {
    const base = B.count, n = g.position.length / 3;
    for (let i = 0; i < n; i++) {
      B.pos.push(...P(g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2]));
      B.nrm.push(...N(g.normal[i * 3], g.normal[i * 3 + 1], g.normal[i * 3 + 2]));
      B.tan.push(...N(g.tangent[i * 3], g.tangent[i * 3 + 1], g.tangent[i * 3 + 2]));
      B.uv.push(g.uv[i * 2], g.uv[i * 2 + 1]);
      const t = g.a[i * 4 + 2];
      B.a.push(g.a[i * 4], g.a[i * 4 + 1], t < 0 ? t : t0 + t * (t1 - t0), g.a[i * 4 + 3]);
      B.b.push(...P(g.b[i * 4], g.b[i * 4 + 1], g.b[i * 4 + 2]), g.b[i * 4 + 3]);
      for (let q = 0; q < 4; q++) B.c.push(g.c[i * 4 + q]);
    }
    for (const q of g.index) B.idx.push(base + q);
  };
  copy(O, m.opaque);
  copy(C, m.cutout);
  if (D) copy(D, m.decal);
  for (const p of m.parts) O.parts.push({ ...p, base: p.base.map((q) => P(q[0], q[1], q[2])), minY: p.minY * k + at[1] });
}

const FRUIT: readonly V3[] = [[0.95, 0.2, 0.14], [0.62, 0.14, 0.26], [1.1, 0.72, 0.2], [0.5, 0.3, 0.2], [0.72, 0.78, 0.82]];
/** A basket heaped with what its place gives (or, `tone` given, always that). */
export function goods(O: Builder, L: LodOpts, at: V3, w: number, tIn: number, seed: number, r: () => number, tone?: V3): void {
  const segs = [12, 8, 6, 5][L.lod], h = w * 1.25, c = tone ?? FRUIT[Math.floor(r() * 3)], loose = [8, 4, 0, 0][L.lod];
  O.begin('basket', { layer: KL.basket, kind: KIND.solid, tIn, tint: [0.9 + r() * 0.2, 0.86 + r() * 0.2, 0.8 + r() * 0.2] });
  lathe(O, at, [[w * 0.66, 0], [w * 0.92, h * 0.45], [w, h], [w * 0.86, h - 0.01], [w * 0.8, h - 0.06]], segs, at);
  O.begin('basket heap', { layer: KL.daub, kind: KIND.solid, tIn, tint: c });
  lathe(O, [at[0], at[1] + h - 0.05, at[2]], [[w * 0.84, 0], [w * 0.62, 0.07], [w * 0.3, 0.11], [0.005, 0.12]], segs, at);
  for (let f = 0; f < loose; f++) {
    const a = f * 2.4 + seed, d = w * 0.68 * Math.sqrt((f + 0.3) / loose), v = 0.8 + 0.4 * ((f * 0.618) % 1);
    O.begin('fruit', { layer: KL.daub, kind: KIND.solid, tIn, tint: [c[0] * v, c[1] * v, c[2] * v] });
    stone(O, [at[0] + Math.cos(a) * d, at[1] + h + 0.07 - d * d * 2, at[2] + Math.sin(a) * d], w * 0.24, w * 0.24, w * 0.24, seed + f, 0, a);
  }
}

function smallHome(L: LodOpts, T?: Dress): HutModel { return (T?.home ?? plainHome)(L.lod); }
let plain: ((lod: number) => HutModel) | null = null;
const plainHome = (lod: number): HutModel => plain!(lod);
/** hutKit's own small Hut (it cannot be imported here: the two files need each other). */
export const setPlainHome = (f: (lod: number) => HutModel): void => { plain = f; };

const RED: V3 = [0.95, 0.12, 0.1], BLUE: V3 = [0.3, 0.12, 0.42], GOLD: V3 = [1.1, 0.6, 0.12], BONE: V3 = [1.7, 1.55, 1.25];
type Smoke = V3[];
interface Piece { /** When its goods appear (0.99). */ tIn?: number; O: Builder; C: Builder; D: Builder; L: LodOpts; T?: Dress; smoke: Smoke; flames: { p: V3; spread: number }[]; fires: { p: V3; fuel: number }[] }
const make = (L: LodOpts, T: Dress | undefined, f: (P: Piece) => void): HutModel => {
  const parts: PartInfo[] = [], P: Piece = { O: new Builder(parts), C: new Builder(parts), D: new Builder(parts), L, T, smoke: [], flames: [], fires: [] };
  f(P);
  return { opaque: P.O.build(), cutout: P.C.build(), decal: P.D.build(), parts, smoke: P.smoke, flames: P.flames, hearth: [0, 0.5, 0], ...(P.fires.length ? { fires: P.fires } : {}) };
};
/** Built in its own frame, then set down at `at`, its +z turned to yaw. */
function sub2(P: Piece, at: V3, yaw: number, k: number, f: (Q: Piece) => void, t0 = 0, t1 = 1): void {
  const m = make(P.L, P.T, f), c = Math.cos(yaw), s = Math.sin(yaw), turn = (p: V3): V3 => [(p[0] * c + p[2] * s) * k + at[0], p[1] * k + at[1], (-p[0] * s + p[2] * c) * k + at[2]];
  put(P.O, P.C, P.D, m, at, yaw, k, t0, t1);
  P.flames.push(...m.flames.map((q) => ({ ...q, p: turn(q.p) })));
  P.smoke.push(...m.smoke.map(turn));
  P.fires.push(...(m.fires ?? []).map((q) => ({ ...q, p: turn(q.p) })));
}
const side = (L: LodOpts): number => Math.max(3, L.sides - 1);
const post = (P: Piece, a: V3, b: V3, r = 0.11, bark = true): void => { P.O.begin('post', { layer: bark ? KL.pinebark : KL.wood, kind: KIND.solid, tIn: 0.3, grounded: true, sink: 0.25, tint: [0.95, 0.88, 0.8] }); pole(P.O, a, b, r, r * 0.85, 7 + a[0] * 3 + a[2] * 5, P.L.sides, 3, 0.02, true); };
const beam = (P: Piece, a: V3, b: V3, r = 0.07): void => { P.O.begin('beam', { layer: KL.wood, kind: KIND.solid, tIn: P.tIn ?? 0.4, tint: [0.95, 0.88, 0.8] }); pole(P.O, a, b, r, r * 0.9, 3 + a[0] * 5 + a[1] * 7 + a[2], side(P.L), 3, 0.015, true); };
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
  const { O, C, L } = P, K = P.T, o0 = O.count, c0 = C.count, px = o.hw - 0.42, f = o.floor ?? 0;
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
  const flames = gableThatch(O, C, S, L, { t0: 0.62, t1: 0.95, igniteZ: 0, ridge: Math.max(2, bays) });
  P.flames.push(...flames);
  K?.thatch(O, C, o0, c0, seed);
  K?.gable(O, C, L, (sd, s, z, up) => gablePoint(S, sd, s, z, up), 0, o.long, len([o.hw, o.top - o.ye, 0]), seed);
}
/** Fish laid in a basket or on a board: silver, a dark back. */
function fishAt(O: Builder, L: LodOpts, at: V3, yaw: number, long: number, seed: number, hang = false, tIn = 0.99): void {
  const s = Math.sin(yaw), c = Math.cos(yaw), v = 0.9 + 0.3 * ((seed * 0.618) % 1), red = seed % 3 === 0, w = long * 0.15;
  const p = (t: number): V3 => (hang ? [at[0], at[1] - long * t, at[2]] : [at[0] + s * long * (t - 0.5), at[1] + 0.03 * Math.sin(t * 6), at[2] + c * long * (t - 0.5)]);
  O.begin('fish', { layer: KL.daub, kind: KIND.solid, tIn, tint: red ? [1.15 * v, 0.55 * v, 0.4 * v] : [0.72 * v, 0.88 * v, 0.98 * v] });
  const f0 = O.count;
  tube(O, [p(0), p(0.18), p(0.45), p(0.78), p(0.88), p(1)], [w * 0.25, w * 0.8, w, w * 0.35, w * 0.25, w * 1.05], Math.max(4, L.sides - 1), at, true);
  O.retint(f0, (_q, n, t) => (n[1] > 0.5 && !hang ? [t[0] * 0.5, t[1] * 0.55, t[2] * 0.6] : t));
}
/** A basket of this food: berries heaped, fish standing out of it, or joints of meat with a rolled hide. */
function wares(P: Piece, food: Food, at: V3, w: number, seed: number): void {
  const { O, L } = P, r = rng(seed);
  if (food === 0) return goods(O, L, at, w, P.tIn ?? 0.99, seed, r, [RED, BLUE, GOLD][seed % 3]);
  const h = w * 1.05, segs = [12, 8, 6, 5][L.lod];
  O.begin('basket', { layer: KL.basket, kind: KIND.solid, tIn: P.tIn ?? 0.99, tint: food === 2 ? [0.78, 0.86, 0.9] : [0.9, 0.72, 0.55] });
  lathe(O, at, [[w * 0.7, 0], [w * 0.95, h * 0.45], [w, h], [w * 0.86, h - 0.01], [w * 0.8, h - 0.06], [0.01, h - 0.08]], segs, at);
  const n = [7, 5, 3, 2][L.lod];
  for (let k = 0; k < n; k++) {
    const a = k * 2.4 + seed, d = w * 0.5 * Math.sqrt(k / n), b: V3 = [at[0] + Math.cos(a) * d, at[1] + h + 0.02 + 0.03 * k, at[2] + Math.sin(a) * d];
    if (food === 2) fishAt(O, L, b, a, w * 2.1, seed * 7 + k, false, P.tIn);
    else {
      O.begin('joint', { layer: KL.daub, kind: KIND.solid, tIn: P.tIn ?? 0.99, tint: [0.72, 0.2, 0.14] });
      stone(O, b, w * 0.5, w * 0.32, w * 0.34, seed + k, 1, a);
      O.begin('joint bone', { layer: KL.daub, kind: KIND.solid, tIn: P.tIn ?? 0.99, tint: BONE });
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
    if (food === 2) fishAt(O, L, p, 0, 0.62 + 0.14 * ((k * 0.618) % 1), seed + k, true, P.tIn);
    else if (food === 1) {
      if (k % 3 === 2) { C.begin('hide', { layer: KL.hide, kind: KIND.hide, tIn: P.tIn ?? 0.98, tint: k % 2 ? [0.9, 0.66, 0.46] : [1.05, 0.9, 0.7] }); panel(C, add(p, mul(norm(sub(a, b)), 0.3)), add(p, mul(norm(sub(b, a)), 0.3)), 1.0, 3, 3, 0.05, 0.05, seed + k, out); } else { O.begin('meat', { layer: KL.daub, kind: KIND.solid, tIn: P.tIn ?? 0.98, tint: [0.7, 0.19, 0.13] }); tube(O, [p, add(p, [0, -0.2, 0]), add(p, [0, -0.48, 0]), add(p, [0, -0.6, 0])], [0.03, 0.08, 0.1, 0.03], Math.max(4, L.sides - 1), p, true); }
    } else {
      const c = [RED, BLUE, GOLD][k % 3];
      for (let q = 0; q < (L.lod ? 4 : 8); q++) { O.begin('bunch', { layer: KL.daub, kind: KIND.solid, tIn: P.tIn ?? 0.98, tint: c }); const j = 0.055 * (1 - q / 14); stone(O, add(p, [0.06 * Math.cos(q * 2.4), -0.08 - q * 0.05, 0.06 * Math.sin(q * 2.4)]), j + 0.02, j + 0.02, j + 0.02, q + k, 0, q); }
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
    P.O.begin('antler', { layer: KL.daub, kind: KIND.solid, tIn: P.tIn ?? 0.98, tint: BONE });
    tube(P.O, p, [0.15, 0.13, 0.1, 0.03], 7, at, true);
    for (const [b, t] of [[1, [0.22, 0.5]], [2, [0.32, 0.5]], [2, [0.05, 0.62]], [3, [0.2, 0.15]]] as const) tube(P.O, [p[b], add(p[b], [s * w * t[0] * 0.8, w * t[1] * 0.8, 0.08])], [0.09, 0.025], 5, at, true);
  }
}
/** The fire pit under the drying racks. */
function pit(P: Piece, at: V3): void {
  for (let k = 0; k < 10; k++) { const a = (k / 10) * 6.283; P.O.begin('pit stone', { layer: KL.stone, kind: KIND.solid, tIn: 0.8, grounded: true, sink: 0.08 }); stone(P.O, add(at, [Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75]), 0.2, 0.16, 0.18, k, 0, a); }
  for (let k = 0; k < 4; k++) { const a = k * 0.8; P.O.begin('pit wood', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.8, tint: [0.3, 0.26, 0.24] }); pole(P.O, add(at, [Math.cos(a) * 0.5, 0.06, Math.sin(a) * 0.5]), add(at, [-Math.cos(a) * 0.4, 0.2, -Math.sin(a) * 0.4]), 0.06, 0.05, k, 4, 1); }
  P.fires.push({ p: add(at, [0, 0.12, 0]), fuel: 0.4 });
}
function home(P: Piece, at: V3, yaw: number, k = 1): V3 {
  const h = smallHome(P.L, P.T), c = Math.cos(yaw), s = Math.sin(yaw), w: V3 = [at[0] - 1.55 * k * s, at[1], at[2] - 1.55 * k * c];
  const turn = (p: V3): V3 => [(p[0] * c + p[2] * s) * k + w[0], p[1] * k + w[1], (-p[0] * s + p[2] * c) * k + w[2]];
  put(P.O, P.C, null, h, w, yaw, k, 0.05, 0.97);
  P.smoke.push(...h.smoke.map(turn));
  P.flames.push(...h.flames.slice(0, 30).map((f) => ({ p: turn(f.p), spread: f.spread })));
  return turn(h.hearth);
}
/** Its tower, where the rules have people stand on it (STORE_TOWER). */
const tower = (P: Piece, seed: number, t: { x: number; z: number; pct: number }, yaw: number): void => put(P.O, P.C, null, buildTower(P.L, seed + 5, P.T, { plot: 0, more: () => {} }), [t.x / 100, 0, t.z / 100], yaw, t.pct / 100, 0.1, 1);
const poles = (P: Piece, pts: V3[], h: number): void => { for (const p of pts) post(P, add(p, [0, -0.3, 0]), add(p, [0, h, 0]), 0.09); };
function storehouse(L: LodOpts, seed: number, T: Dress | undefined, flag: V3, f: (P: Piece) => V3): HutModel {
  let hearth: V3 = [0, 0.5, 0];
  const m = make(L, T, (P) => {
    const e = STORE_HALF - 0.1;
    plotStakes(P.O, L, seed, [[-e, 0, -e], [-e, 0, e], [e, 0, e], [e, 0, -e]]);
    hearth = f(P);
    pot(P.O, [-3.0, 0, 3.0], 0.7, 0.4, seed + 4, 1, L.seg(14));
    if (T) T.banner(P.O, P.C, L, flag, 5.2, seed + 70);
    else tribeBanner(P.O, P.C, L, seed + 70, flag, [0, 0, 1], { h: 5.2, w: 0.95, drop: 2.2 });
    trample(P.D, L, seed, 0, 1.2, 6.2, 6.2, 0.85);
  });
  return { ...m, hearth };
}

/** The Storehouse of a berry or hunting place: a tall hall across the back, a lower wing down the left side, the home at its end. */
export function buildStorehouse(L: LodOpts, seed: number, T?: Dress): HutModel {
  return storehouse(L, seed, T, [-6.9, 0, 6.95], (P) => {
    sub2(P, [-6.6, 0, -5.0], Math.PI / 2, 1, (Q) => hall(Q, seed + 11, { long: 13.2, hw: 2.15, ye: 2.3, top: 4.9, walls: { r: 1.9 } }));
    sub2(P, [-5.2, 0, -3.4], 0, 1, (Q) => hall(Q, seed + 12, { long: 6.4, hw: 1.7, ye: 2.0, top: 3.8, walls: { l: 1.7 } }));
    tower(P, seed, STORE_TOWER.court, 0);
    return home(P, [-4.6, 0, 5.0], Math.PI / 2 + 0.2);
  });
}
/** The Storehouse of a fishing place: its hall down the left side, the court open to the water, racks of fish and two jetties. */
export function buildFishhouse(L: LodOpts, seed: number, T?: Dress): HutModel {
  return storehouse(L, seed, T, [-1.7, 0, 6.95], (P) => {
    sub2(P, [-4.9, 0, -7.4], 0, 1, (Q) => hall(Q, seed + 11, { long: 11.6, hw: 2.15, ye: 2.3, top: 4.9, walls: { l: 1.9 } }));
    tower(P, seed, STORE_TOWER.fish, -Math.PI / 2);
    for (const [x, far, n] of [[-0.6, -23, 31], [2.6, -19.5, 32]] as const) deck(P, x - 0.8, x + 0.8, far, -3.2, JETTY_Y, seed + n);
    for (const z of [-1.8, 0.4, 2.6]) { poles(P, [[-1.4, 0, z], [2.9, 0, z]], 2.3); hung(P, 2, [-1.6, 2.2, z], [3.15, 2.2, z], seed + 7 + z, 0.27); }
    for (let k = 0; k < 7; k++) wares(P, 2, [-4.6, 0.02, -6.4 + k * 1.5], 0.4, 20 + k);
    return home(P, [-4.4, 0, 6.1], Math.PI / 2 + 0.5);
  });
}
/** How high the jetties lie over the plot, and the top of their boards (foodWork.ts). */
const JETTY_Y = 0.3;
export const JETTY_TOP = JETTY_Y + 0.135;

/** The court of a berry place: an arbour over its bushes (groveView.ts draws them), berries hung from its rails, baskets under the thatch. */
export function buildBerryYard(L: LodOpts, seed: number): HutModel {
  return make(L, undefined, (P) => {
    const xs = [-2.8, 0.1, 3.0], zs = [-2.4, 0.5, 3.4];
    for (const x of xs) for (const z of zs) poles(P, [[x, 0, z]], 2.45);
    for (const z of zs) hung(P, 0, [xs[0] - 0.3, 2.5, z], [xs[2] + 0.2, 2.5, z], seed + 3 + z, 0.42);
    for (const x of xs) beam(P, [x, 2.58, zs[0] - 0.4], [x, 2.58, zs[2] + 0.4], 0.06);
    if (L.lod > 2) return;
    for (let k = 0; k < 9; k++) wares(P, 0, [-5.6 + k * 1.35, 0.02, -4.4 + (k % 2) * 0.5], 0.36, 40 + k);
    for (let k = 0; k < 4; k++) wares(P, 0, [-4.9, 0.02, -2.2 + k * 1.3], 0.34, 60 + k);
  });
}
/** The court of a hunting place: antlers over the hall, a fire pit between racks of hides and meat, a gate of two great tusks. */
export function buildHuntYard(L: LodOpts, seed: number): HutModel {
  return make(L, undefined, (P) => {
    antlers(P, [0, 5.0, -2.95], 1.5, [0, 0, 1]);
    pit(P, [0.4, 0, 0.4]);
    for (const z of [-1.5, 2.2]) { poles(P, [[-2.4, 0, z], [2.8, 0, z]], 2.35); hung(P, 1, [-2.6, 2.2, z], [3.05, 2.2, z], seed + 5 + z, 0.42); }
    for (const s of [-1, 1]) tusk(P, [s * 2.2 + 0.2, -0.2, 6.6], [s * 0.3 + 0.2, 4.2, 6.6], [s * 0.8, 0.4, 0], 0.27, seed);
    if (L.lod <= 2) for (let k = 0; k < 6; k++) wares(P, 1, [-5.4 + k * 1.7, 0.02, -4.4], 0.4, 20 + k);
  });
}

/** One bay of the market for each trade route, up to three, put up one after the other (marketProgress). */
export const MARKET_STALLS = 3;
export const marketProgress = (routes: number): number => (Math.min(MARKET_STALLS, routes) * 0.3) + 0.05;
const BAY = { x: 4.9, front: 0.6, long: 3.1 } as const;
/** When a bay is begun, and when its goods lie in it. */
const bayAt = (k: number): number => 0.3 * k + 0.06;
const waresAt = (k: number): number => 0.3 * k + 0.31;
/** In a bay's own frame: z runs back along the house, x towards it; its open side is at -x. */
const inBay = (P: Piece, k: number, f: (Q: Piece) => void, t0 = 0, t1 = 1): void => sub2(P, [BAY.x, 0, BAY.front + BAY.long * k], Math.PI, 1, f, t0, t1);
export function buildMarket(L: LodOpts, seed: number, T?: Dress): HutModel {
  return make(L, T, (P) => {
    for (let k = 0; k < MARKET_STALLS; k++) inBay(P, k, (Q) => {
      // (Each later bay a little lower, its roof tucked in under the last one's.)
      const less = 0.16 * k;
      hall(Q, seed + 71 + k, { long: BAY.long + (k ? 0.15 : 0), hw: 1.65 - 0.05 * k, ye: 2.6 - less, top: 4.0 - less, floor: 0.25, walls: { r: 1.5 } });
      deck(Q, -1.35, 1.3, 0.05, BAY.long - 0.05, 0.22, seed + 72 + k, false);
      deck(Q, -1.3, -0.65, 0.2, 2.9, 0.95, seed + 73 + k, false);
      for (const q of [0.4, 2.7]) post(Q, [-0.98, -0.3, q], [-0.98, 0.9, q], 0.09);
      deck(Q, -2.15, -1.5, 0.2, 2.9, 0.62, seed + 76 + k);
      deck(Q, -2.75, -2.2, 0.2, 2.9, 0.3, seed + 79 + k);
    }, bayAt(k), waresAt(k) - 0.01);
  });
}
/** What lies in one half of a bay (side 0: the front one, going out; 1: come in on its route). */
function halfBay(P: Piece, k: number, side: 0 | 1, food: Food): void {
  inBay(P, k, (Q) => {
    Q.tIn = waresAt(k);
    const z = 0.35 + side * 1.4;
    for (let q = 0; q < 2; q++) {
      wares(Q, food, [-0.98, 1.08, z + 0.2 + q * 0.62], 0.27, 80 + k * 9 + q * 3 + side * 4);
      wares(Q, food, [-1.82, 0.75, z + 0.2 + q * 0.64], 0.29, 60 + q * 3 + k * 5 + side * 7);
      wares(Q, food, [-2.48, 0.43, z + 0.2 + q * 0.64], 0.28, 40 + q * 3 + k * 5 + side * 8);
    }
    hung(Q, food, [-1.42, 2.3 - 0.16 * k, z - 0.05], [-1.42, 2.3 - 0.16 * k, z + 1.15], 3 + side, 0.27);
  });
}
/** A Storehouse's own food in every bay of its market. */
export const buildOwnWares = (food: Food) => (L: LodOpts): HutModel => make(L, undefined, (P) => { for (let k = 0; k < MARKET_STALLS; k++) halfBay(P, k, 0, food); });
/** What the route of bay k brings. */
export const buildInWares = (k: number, food: Food) => (L: LodOpts): HutModel => make(L, undefined, (P) => halfBay(P, k, 1, food));

/** The logs in two racks beside the way in, a layer on one and then on the other (120; WOODPILE_STEP each). */
const RACKS = [{ x: 0.95, z: 5.3 }, { x: 2.35, z: 5.3 }] as const;
export function buildStoreLogs(L: LodOpts, seed: number): HutModel {
  return make(L, undefined, ({ O }) => {
    const r = rng(seed), rows = [10, 10, 10, 10, 10, 10], R = 0.085;
    for (const k of RACKS) {
      O.begin('store rack sleepers', { layer: KL.wood, kind: KIND.solid, grounded: true, sink: 0.04, tint: [0.7, 0.62, 0.55] });
      for (const dx of [-0.36, 0.36]) tube(O, [[k.x + dx, 0.05, k.z - 0.95], [k.x + dx, 0.06, k.z], [k.x + dx, 0.05, k.z + 0.95]], [0.06, 0.065, 0.06], L.sides, [k.x, 0, k.z], true, 1, 0.1, seed + 3);
      O.begin('store rack stakes', { layer: KL.wood, kind: KIND.solid, grounded: true, sink: 0.12, tint: [0.75, 0.68, 0.6] });
      for (const e of [-0.95, 0.95]) for (const dx of [-0.36, 0.36]) tube(O, [[k.x + dx, -0.12, k.z + e], [k.x + dx, 1.15, k.z + e]], [0.045, 0.035], L.sides, [k.x, 0, k.z + e], true);
    }
    let n = 0, y = 0.11 + R;
    for (const count of rows) {
      for (const q of RACKS)
        for (let k = 0; k < count; k++) {
          const x = q.x + (r() - 0.5) * 0.08, z = q.z + (k - (count - 1) / 2) * R * 2.08, half = 0.62 * (0.92 + r() * 0.14), rr = R * (0.88 + r() * 0.24);
          O.begin(`store log ${n}`, { layer: r() < 0.35 ? KL.birchbark : KL.pinebark, kind: KIND.solid, tIn: n * WOODPILE_STEP, tint: [0.85 + r() * 0.2, 0.85 + r() * 0.2, 0.85 + r() * 0.2] });
          tube(O, [[x - half, y, z], [x, y, z], [x + half, y, z]], [rr, rr * 1.02, rr * 0.97], L.sides, [x, y - rr, z], true, 1, 0.1, seed + 100 + n);
          n++;
        }
      y += R * 1.78;
    }
  });
}

/** Every level of one of a tribe's Huts, as Dress.home wants it. */
export const homeOf = (levels: readonly HutModel[]) => (lod: number): HutModel => levels[Math.min(LODS - 1, lod)];
