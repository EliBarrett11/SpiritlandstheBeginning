/**
 * The Storehouse of the Food web, built from the 6b kit (hutKit.ts). Pure geometry (no GPU).
 *
 * Local frame as the lodges' (door way +z), on a 15 x 15 m plot with the Food Source in the middle. An open thatched
 * gallery bends round the court; the home of its people is grown into its left end (the tribe's own Hut), a lookout
 * stands at the back, the logs lie in racks at the right (buildStoreLogs). What fills the court goes with the Source:
 * the berry plants themselves with their trellis (buildBerryYard), hide racks and a fire pit (buildHuntYard), or, for a
 * fishing place, a gallery open to the water with fish racks and two jetties (buildFishhouse). Every trade route puts up
 * a market stall by the way in (buildMarket). The gallery is made straight, then bent (bend).
 */
import {
  add, Builder, KIND, KL, lashing, lathe, lerp3, LODS, mul, norm, panel, pole, pot, rng, stone, surface, tribeBanner, tube,
  WOODPILE_STEP, type HutModel, type KitGeometry, type LodOpts, type PartInfo, type V3,
} from './hutKit';
import { buildTower, gablePoint, gableThatch, plotStakes, trample, type GableSpec } from './lodgeKit';
import type { Dress } from './tribeDress';

/** The gallery: its middle line's radius, half its roof, eaves and ridge; its posts' rows (m). */
const RING = { r: 5.55, hw: 1.7, ye: 2.0, top: 3.55, post: 1.3 } as const;
/** Half its plot (m). */
export const STORE_HALF = 7.4;
/** Where its lookout's platform stands (the view puts no one there but its own people). */
const HOME: V3 = [-5.0, 0, -0.35];

/** Bends everything in B from vertex `from` on: along z becomes along the ring from angle a0 (from +x towards +z), x stays across it. */
function bend(B: Builder, from: number, a0: number): void {
  for (let i = from; i < B.count; i++) {
    const a = a0 + B.pos[i * 3 + 2] / RING.r, c = Math.cos(a), s = Math.sin(a);
    const at = (arr: number[], k: number): void => { const r = RING.r + arr[k]; arr[k] = c * r; arr[k + 2] = s * r; };
    const turn = (arr: number[], k: number): void => { const x = arr[k], z = arr[k + 2]; arr[k] = x * c - z * s; arr[k + 2] = x * s + z * c; };
    at(B.pos, i * 3);
    turn(B.nrm, i * 3);
    turn(B.tan, i * 3);
    const pz = a0 + B.b[i * 4 + 2] / RING.r, pr = RING.r + B.b[i * 4];
    B.b[i * 4] = Math.cos(pz) * pr;
    B.b[i * 4 + 2] = Math.sin(pz) * pr;
  }
}
const bendAt = (p: V3, a0: number): V3 => { const a = a0 + p[2] / RING.r, r = RING.r + p[0]; return [Math.cos(a) * r, p[1], Math.sin(a) * r]; };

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

/** The open gallery from angle a0 over `long` metres of its middle line: posts, rails, a woven back wall, rafters, thatch. */
function gallery(O: Builder, C: Builder, L: LodOpts, seed: number, a0: number, long: number, T?: Dress): { p: V3; spread: number }[] {
  const o0 = O.count, c0 = C.count, parts0 = O.parts.length;
  const G: GableSpec = { cx: 0, z0: 0, z1: long, hw: RING.hw, ye: RING.ye, top: RING.top, lumps: 0.06, seed };
  const bays = Math.max(2, Math.round(long / 2.3)), post = RING.post, roofY = (x: number): number => RING.ye + (RING.top - RING.ye) * (1 - Math.abs(x) / RING.hw) - 0.16;
  for (let k = 0; k <= bays; k++) {
    const z = 0.2 + ((long - 0.4) * k) / bays;
    for (const s of [-1, 1]) {
      O.begin(`gallery post ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.2 + (0.12 * k) / bays, grounded: true, sink: 0.25, tint: [0.95, 0.9, 0.82] });
      pole(O, [s * post, -0.3, z], [s * post, roofY(post), z], 0.12, 0.095, seed + 20 + k * 2 + s, L.sides, L.lod >= 2 ? 1 : 3, 0.02);
      O.begin('gallery rafter', { layer: KL.wood, kind: KIND.solid, tIn: 0.42 + (0.05 * k) / bays, tint: [0.95, 0.9, 0.85] });
      const a = gablePoint(G, s, -0.02, z, -0.15), b = gablePoint(G, s, 1, z, -0.15);
      tube(O, [a, lerp3(a, b, 0.5), b], [0.055, 0.05, 0.045], Math.max(3, L.sides - 2), a);
      if (L.lod <= 1) {
        O.begin('gallery lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.46 });
        lashing(O, [s * post, roofY(post) - 0.1, z], [0, 1, 0], 0.1, 0.16, L.sides);
      }
    }
    O.begin('gallery tie', { layer: KL.wood, kind: KIND.solid, tIn: 0.38 });
    pole(O, [-post - 0.2, roofY(post) - 0.12, z], [post + 0.2, roofY(post) - 0.12, z], 0.07, 0.065, seed + 50 + k, Math.max(3, L.sides - 1), 2, 0.02, true);
  }
  // The plates along both rows and the ridge pole.
  const steps = L.lod >= 2 ? bays : bays * 2, along = (x: number, y: number): V3[] => Array.from({ length: steps + 1 }, (_, k): V3 => [x, y, (long * k) / steps]);
  for (const [x, y, r] of [[-post, roofY(post) + 0.02, 0.075], [post, roofY(post) + 0.02, 0.075], [0, RING.top - 0.14, 0.085]] as const) {
    O.begin('gallery plate', { layer: KL.wood, kind: KIND.solid, tIn: 0.36, tint: [0.92, 0.86, 0.78] });
    const pts = along(x, y);
    tube(O, pts, pts.map(() => r), Math.max(3, L.sides - 1), pts[0], true, 1, 0.05, seed + 7);
  }
  // The back wall, woven, to the height of a chest; a rail of planks along the court.
  O.begin('gallery wall', { layer: KL.wattle, kind: KIND.solid, tIn: 0.55, grounded: true, sink: 0.05 });
  const cols = L.seg(28), out = post + 0.02;
  surface(O, 3, cols + 1, false, (ri, ci) => {
    const z = (long * ci) / cols, y = [-0.1, 0.7, 1.35][ri];
    return { p: [out + 0.03 * Math.sin(z * 2.1 + y * 3), y, z], u: z, v: y, tint: ri ? [1, 0.96, 0.9] : [0.72, 0.68, 0.62] };
  }, (p) => [p[0] - 1, p[1], p[2]], (_r, ci) => [out, 0, (long * ci) / cols]);
  O.begin('gallery wall inside', { layer: KL.wattle, kind: KIND.solid, tIn: 0.55, tint: [0.7, 0.66, 0.6] });
  surface(O, 2, cols + 1, false, (ri, ci) => {
    const z = (long * ci) / cols;
    return { p: [out - 0.05, ri ? 1.35 : -0.1, z], u: z, v: ri * 1.4 };
  }, (p) => [p[0] + 1, p[1], p[2]], (_r, ci) => [out, 0, (long * ci) / cols]);
  O.begin('gallery floor', { layer: KL.planks, kind: KIND.solid, tIn: 0.5, tint: [0.9, 0.84, 0.76] });
  surface(O, 2, cols + 1, false, (ri, ci) => {
    const z = (long * ci) / cols;
    return { p: [ri ? out : -post - 0.15, 0.16, z], u: z, v: ri * 2.4 };
  }, (p) => [p[0], p[1] - 1, p[2]], (_r, ci) => [0, 0.1, (long * ci) / cols]);
  O.begin('gallery sill', { layer: KL.wood, kind: KIND.solid, tIn: 0.48, grounded: true, sink: 0.05 });
  const sill = along(-post - 0.15, 0.07);
  tube(O, sill, sill.map(() => 0.12), Math.max(4, L.sides - 1), sill[0], true, 1, 0.08, seed + 8);
  // Baskets and jars on the floor, against the wall.
  if (L.lod <= 2) {
    const r = rng(seed + 300), n = Math.round(long / (L.lod === 2 ? 1.6 : 0.75));
    for (let k = 0; k < n; k++) {
      const z = 0.7 + ((long - 1.4) * k) / Math.max(1, n - 1), x = 0.62 + r() * 0.35;
      if (r() < 0.24) {
        pot(O, [x, 0.16, z], 0.42 + r() * 0.16, 0.3 + r() * 0.08, seed + 310 + k, 1.0, L.seg(14));
        O.parts[O.parts.length - 1].grounded = false; // (It stands on the floor.)
      }
      else goods(O, L, [x, 0.16, z], 0.24 + r() * 0.08, 1.0, seed + 330 + k, r);
    }
  }
  const o1 = O.count, c1 = C.count;
  const flames = gableThatch(O, C, G, L, { t0: 0.62, t1: 0.95, igniteZ: 0, ridge: steps });
  if (T) {
    T.thatch(O, C, o1, c1, seed);
    T.gable(O, C, L, (side, s, z, up) => gablePoint(G, side, s, z, up), 0, long, 2.4, seed);
  }
  bend(O, o0, a0);
  bend(C, c0, a0);
  for (const p of O.parts.slice(parts0)) p.base = p.base.map((q) => bendAt(q, a0));
  return flames.map((f) => ({ p: bendAt(f.p, a0), spread: f.spread }));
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

/** A rack with hides or fish hung over it, from a to b. */
export function rack(O: Builder, C: Builder, L: LodOpts, seed: number, a: V3, b: V3, h: number, of: 'hide' | 'fish' | 'meat', tIn: number): void {
  const side = norm([b[2] - a[2], 0, a[0] - b[0]]), r = rng(seed);
  for (const p of [a, b]) for (const s of [-1, 1]) {
    O.begin('rack leg', { layer: KL.wood, kind: KIND.solid, tIn, grounded: true, sink: 0.12 });
    pole(O, add(add(p, mul(side, 0.42 * s)), [0, -0.15, 0]), add(add(p, mul(side, -0.05 * s)), [0, h + 0.16, 0]), 0.055, 0.045, seed + s + p[0], Math.max(3, L.sides - 1), 1, 0.02);
  }
  O.begin('rack pole', { layer: KL.wood, kind: KIND.solid, tIn: tIn + 0.03 });
  pole(O, lerp3(add(a, [0, h, 0]), add(b, [0, h, 0]), -0.12), lerp3(add(a, [0, h, 0]), add(b, [0, h, 0]), 1.12), 0.045, 0.04, seed + 4, Math.max(3, L.sides - 1), 2, 0.02, true);
  const m = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (of === 'hide') {
    const n = Math.max(1, Math.round(m / 1.15));
    for (let k = 0; k < n; k++) {
      C.begin('drying hide', { layer: KL.hide, kind: KIND.hide, tIn: tIn + 0.06, tint: k % 2 ? [0.86, 0.68, 0.5] : [1, 0.88, 0.72] });
      const tl = add(lerp3(a, b, (k + 0.08) / n), [0, h - 0.02, 0]), tr = add(lerp3(a, b, (k + 0.92) / n), [0, h - 0.02, 0]);
      panel(C, tl, tr, h * 0.62 + r() * 0.2, L.lod >= 2 ? 2 : 4, L.lod >= 2 ? 1 : 3, 0.05, 0.05, seed + k, side);
    }
    return;
  }
  const n = Math.round(m / (L.lod >= 2 ? 0.5 : 0.24));
  for (let k = 0; k < n; k++) {
    const p = add(lerp3(a, b, (k + 0.5) / n), [0, h - 0.03, 0]), len = of === 'fish' ? 0.42 + r() * 0.16 : 0.5 + r() * 0.3, w = of === 'fish' ? 0.075 : 0.06;
    const v = 0.85 + r() * 0.3;
    O.begin('drying food', { layer: KL.daub, kind: KIND.solid, tIn: tIn + 0.06, tint: of === 'fish' ? [0.62 * v, 0.66 * v, 0.68 * v] : [0.62 * v, 0.24 * v, 0.17 * v] });
    tube(O, [p, add(p, [0, -len * 0.4, 0]), add(p, [0, -len * 0.82, 0]), add(p, [0, -len, 0])], of === 'fish' ? [0.02, w, w * 0.45, w * 0.95] : [w * 0.7, w, w * 0.9, w * 0.4], Math.max(4, L.sides - 2), p, true);
  }
}

function smallHome(L: LodOpts, T?: Dress): HutModel { return (T?.home ?? plainHome)(L.lod); }
let plain: ((lod: number) => HutModel) | null = null;
const plainHome = (lod: number): HutModel => plain!(lod);
/** hutKit's own small Hut (it cannot be imported here: the two files need each other). */
export const setPlainHome = (f: (lod: number) => HutModel): void => { plain = f; };

const toCourt = (at: V3): number => Math.atan2(-at[0], -at[2]);

/** The Storehouse of a berry or hunting place: open to the front. */
export function buildStorehouse(L: LodOpts, seed: number, T?: Dress): HutModel {
  return storehouse(L, seed, T, { a0: Math.PI * 1.16, long: RING.r * Math.PI * 0.85, tower: [0, 0, -5.5], home: HOME });
}
/** The Storehouse of a fishing place: open to the front and, between lookout and gallery, to the water behind it. */
export function buildFishhouse(L: LodOpts, seed: number, T?: Dress): HutModel {
  return storehouse(L, seed, T, { a0: Math.PI * 1.68, long: RING.r * Math.PI * 0.36, tower: [-4.7, 0, -5.0], home: [-5.0, 0, 0.75] }, (O, C) => {
    const y = 0.12;
    for (const [x, far] of [[-0.95, -16.5], [1.55, -13.2]] as const) {
      const z0 = -3.1, n = Math.round((z0 - far) / (L.lod >= 2 ? 0.9 : 0.3)), w = L.lod >= 2 ? 0.42 : 0.14;
      for (let k = 0; k <= Math.round((z0 - far) / 2.4); k++) {
        const z = z0 - 0.3 - k * 2.4;
        if (z < far) break;
        for (const s of [-1, 1]) {
          O.begin('jetty post', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.5 + 0.01 * k, grounded: true, sink: 0.3, tint: [0.7, 0.64, 0.58] });
          pole(O, [x + s * 0.62, -4.2, z], [x + s * 0.62, y + (k % 2 ? 0.12 : 0.62), z], 0.1, 0.085, seed + 400 + k * 2 + s, L.sides, 2, 0.02, true);
        }
      }
      for (const s of [-1, 1]) {
        O.begin('jetty bearer', { layer: KL.wood, kind: KIND.solid, tIn: 0.56 });
        pole(O, [x + s * 0.5, y - 0.1, z0], [x + s * 0.5, y - 0.1, far], 0.08, 0.07, seed + 430 + s, Math.max(3, L.sides - 1), 4, 0.01);
      }
      const r = rng(seed + 440 + x);
      for (let k = 0; k < n; k++) {
        const z = z0 - ((z0 - far) * (k + 0.5)) / n, d = r() * 0.08;
        O.begin(`jetty plank ${k}`, { layer: KL.planks, kind: KIND.solid, tIn: 0.6 + (0.2 * k) / n, tint: [0.78 + r() * 0.2, 0.74 + r() * 0.14, 0.66] });
        tube(O, [[x - 0.72 - d, y, z], [x, y + 0.01, z], [x + 0.72 + d, y, z]], [w, w, w], 4, [x, y, z], true, 1, 0.05, seed + k);
      }
    }
    rack(O, C, L, seed + 460, [2.5, 0, -1.6], [2.5, 0, 1.0], 1.75, 'fish', 0.86);
    rack(O, C, L, seed + 470, [-1.9, 0, -2.4], [0.5, 0, -2.4], 1.75, 'fish', 0.86);
    rack(O, C, L, seed + 480, [0.9, 0, 0.9], [0.9, 0, -0.9], 1.5, 'fish', 0.86);
    if (L.lod <= 2) {
      const r = rng(seed + 490);
      for (const [x, z, w] of [[-1.7, 0.6, 0.34], [-2.2, 0.1, 0.27], [-1.5, 1.3, 0.25], [-0.95, -12.4, 0.26], [1.95, -11.6, 0.26]] as const) goods(O, L, [x, z < -5 ? y + 0.12 : 0, z], w, 0.99, seed + 495 + x, r, FRUIT[4] as V3);
    }
  });
}

function storehouse(L: LodOpts, seed: number, T: Dress | undefined, o: { a0: number; long: number; tower: V3; home: V3 }, more?: (O: Builder, C: Builder) => void): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const e = STORE_HALF - 0.1, end = o.a0 + o.long / RING.r;
  plotStakes(O, L, seed, [[-e, 0, -e], [-e, 0, e], [e, 0, e], [e, 0, -e]]);
  const flames = gallery(O, C, L, seed, o.a0, o.long, T);
  // The home: the tribe's own small Hut, its door to the court.
  const home = smallHome(L, T), yaw = toCourt([o.home[0], 0, o.home[2] * 0.3]), k = 1.02, s = Math.sin(yaw), c = Math.cos(yaw);
  const at: V3 = [o.home[0] - 1.55 * k * s, 0, o.home[2] - 1.55 * k * c];
  put(O, C, null, home, at, yaw, k, 0.05, 0.97);
  // The lookout.
  const tower = buildTower(L, seed + 5, T, { plot: 0, more: () => {} }), up = 1.12;
  put(O, C, null, tower, o.tower, o.tower[0] ? Math.PI / 2 : 0, up, 0.1, 1);
  // The rack's roofless racks stand at the right (buildStoreLogs); its banner by the way in.
  const b: V3 = [Math.cos(end) * 7.1 + 0.2, 0, 6.6];
  if (T) T.banner(O, C, L, [6.7, 0, b[2]], 5.2, seed + 70);
  else tribeBanner(O, C, L, seed + 70, [6.7, 0, b[2]], [0, 0, 1], { h: 5.2, w: 0.95, drop: 2.2 });
  more?.(O, C);
  trample(D, L, seed, 0, 1.2, 6.2, 6.2, 0.85);
  const turn = (p: V3): V3 => [(p[0] * c + p[2] * s) * k + at[0], p[1] * k, (-p[0] * s + p[2] * c) * k + at[2]];
  return {
    opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: home.smoke.map(turn),
    flames: [...flames, ...home.flames.slice(0, 30).map((f) => ({ p: turn(f.p), spread: f.spread }))], hearth: turn(home.hearth),
  };
}

const model = (f: (O: Builder, C: Builder, D: Builder) => void, fires?: { p: V3; fuel: number }[]): HutModel => {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  f(O, C, D);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0], ...(fires ? { fires } : {}) };
};

/** The court of a berry place: a trellis round its plants (groveView.ts draws them), baskets between them. */
export function buildBerryYard(L: LodOpts, seed: number): HutModel {
  return model((O) => {
    const r = rng(seed), n = 7, at = (k: number): V3 => { const a = Math.PI * (0.72 + (1.56 * k) / (n - 1)); return [Math.cos(a) * 3.45, 0, Math.sin(a) * 3.3]; };
    for (let k = 0; k < n; k++) {
      const p = at(k);
      O.begin('trellis post', { layer: KL.wood, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.2 });
      pole(O, add(p, [0, -0.25, 0]), add(p, [0, 1.85, 0]), 0.06, 0.05, seed + k, Math.max(3, L.sides - 1), 2, 0.03, true);
      if (!k) continue;
      const q = at(k - 1);
      for (const y of [0.95, 1.7]) {
        O.begin('trellis rail', { layer: KL.wood, kind: KIND.solid, tIn: 0.74 });
        pole(O, lerp3(add(q, [0, y, 0]), add(p, [0, y, 0]), -0.06), lerp3(add(q, [0, y, 0]), add(p, [0, y, 0]), 1.06), 0.035, 0.03, seed + 20 + k + y, Math.max(3, L.sides - 2), 2, 0.03);
      }
      if (L.lod <= 1) for (const y of [0.95, 1.7]) {
        O.begin('trellis lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.76 });
        lashing(O, add(p, [0, y, 0]), [0, 1, 0], 0.055, 0.1, L.sides);
      }
    }
    if (L.lod <= 2) for (let k = 0; k < 7; k++) {
      const a = 0.45 + k * 0.83, d = 2.1 + 0.9 * r();
      goods(O, L, [Math.cos(a) * d, 0, Math.sin(a) * d], 0.25 + r() * 0.09, 0.99, seed + 40 + k, r);
    }
  });
}

/** The court of a hunting place: hides on racks, meat drying, a butcher's block and a fire pit. */
export function buildHuntYard(L: LodOpts, seed: number): HutModel {
  return model((O, C) => {
    rack(O, C, L, seed, [-2.6, 0, -2.2], [0.1, 0, -2.75], 1.9, 'hide', 0.7);
    rack(O, C, L, seed + 10, [2.75, 0, -1.7], [2.75, 0, 1.0], 1.9, 'hide', 0.7);
    rack(O, C, L, seed + 20, [-2.0, 0, 1.6], [-0.2, 0, 2.3], 1.7, 'meat', 0.74);
    // The fire pit: a ring of stones, charred wood over its embers.
    for (let k = 0; k < (L.lod >= 2 ? 6 : 10); k++) {
      const a = (k / (L.lod >= 2 ? 6 : 10)) * Math.PI * 2;
      O.begin('pit stone', { layer: KL.stone, kind: KIND.solid, tIn: 0.8, grounded: true, sink: 0.08 });
      stone(O, [0.35 + Math.cos(a) * 0.72, 0, -0.1 + Math.sin(a) * 0.72], 0.19, 0.15, 0.17, seed + 30 + k, L.lod ? 0 : 1, a * 2);
    }
    for (let k = 0; k < 4; k++) {
      const a = k * 0.8 + 0.3;
      O.begin('pit wood', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.82, tint: [0.3, 0.26, 0.24] });
      pole(O, [0.35 + Math.cos(a) * 0.5, 0.06, -0.1 + Math.sin(a) * 0.5], [0.35 - Math.cos(a) * 0.4, 0.2, -0.1 - Math.sin(a) * 0.4], 0.055, 0.05, seed + 45 + k, Math.max(3, L.sides - 1), 1, 0.02, true);
    }
    O.begin('block', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.85, grounded: true, sink: 0.12 });
    tube(O, [[1.5, -0.12, 1.75], [1.5, 0.55, 1.75]], [0.36, 0.34], L.sides + 2, [1.5, 0, 1.75], true, 1, 0.12, seed + 50);
    if (L.lod <= 2) {
      const r = rng(seed + 60);
      goods(O, L, [2.0, 0, 2.3], 0.3, 0.99, seed + 61, r, [0.6, 0.24, 0.18]);
      goods(O, L, [-2.8, 0, 0.6], 0.28, 0.99, seed + 62, r, [0.6, 0.24, 0.18]);
    }
  }, [{ p: [0.35, 0.12, -0.1], fuel: 0.35 }]);
}

/** One market stall for each trade route, up to three, shown one after the other (marketProgress). */
export const MARKET_STALLS = 3;
export const marketProgress = (routes: number): number => (Math.min(MARKET_STALLS, routes) * 0.3) + 0.05;
const STALLS: readonly { at: V3; yaw: number }[] = [{ at: [-2.75, 0, 5.9], yaw: 0.15 }, { at: [4.55, 0, 5.35], yaw: -0.4 }, { at: [-5.75, 0, 4.7], yaw: 0.75 }];
export function buildMarket(L: LodOpts, seed: number): HutModel {
  return model((O, C) => {
    STALLS.forEach((S, n) => {
      const parts: PartInfo[] = [], o = new Builder(parts), c = new Builder(parts), t = 0.3 * n + 0.08, r = rng(seed + n * 31);
      const w = 1.15, d = 0.8;
      for (const [x, z, h] of [[-w, d, 2.05], [w, d, 2.05], [-w, -d, 2.6], [w, -d, 2.6]] as const) {
        o.begin('stall post', { layer: KL.wood, kind: KIND.solid, tIn: t, grounded: true, sink: 0.2 });
        pole(o, [x, -0.22, z], [x, h, z], 0.06, 0.05, seed + x + z, Math.max(3, L.sides - 1), 2, 0.02, true);
      }
      for (const [z, y] of [[d, 1.9], [-d, 2.47]] as const) {
        o.begin('stall bar', { layer: KL.wood, kind: KIND.solid, tIn: t + 0.02 });
        pole(o, [-w - 0.25, y, z], [w + 0.25, y, z], 0.045, 0.04, seed + 9 + z, Math.max(3, L.sides - 1), 2, 0.02, true);
      }
      // Its awning in the tribe's colour, a hem hanging over the front.
      c.begin('stall awning', { layer: KL.hide, kind: KIND.sign, tIn: t + 0.06, extraB: 0.9 });
      const rows = L.lod >= 2 ? 3 : 6, cols = L.lod >= 2 ? 3 : 8;
      surface(c, rows, cols, false, (ri, ci) => {
        const v = ri / (rows - 1), u = ci / (cols - 1), hang = Math.max(0, v - 0.84) / 0.16;
        return { p: [(u - 0.5) * 2 * (w + 0.18), 2.6 - 0.62 * v - 0.1 * Math.sin(Math.PI * v) - 0.05 * Math.sin(u * Math.PI * 3) * v - 0.22 * hang, -d - 0.05 + (2 * d + 0.24) * Math.min(1, v / 0.84)], u, v: 1 - v, eb: 0.9, ec: 0.25 * hang };
      }, (p) => [p[0], p[1] - 1, p[2] - 0.3], () => [0, 2.6, -d]);
      // The counter and what lies on it.
      for (const x of [-w + 0.12, w - 0.12]) {
        o.begin('counter leg', { layer: KL.pinebark, kind: KIND.solid, tIn: t + 0.03, grounded: true, sink: 0.1 });
        pole(o, [x, -0.12, 0.35], [x, 0.7, 0.35], 0.11, 0.1, seed + x, L.sides, 1, 0.02);
      }
      for (const z of [0.16, 0.35, 0.54]) {
        o.begin('counter plank', { layer: KL.planks, kind: KIND.solid, tIn: t + 0.04, tint: [0.95, 0.9, 0.82] });
        tube(o, [[-w, 0.74, z], [0, 0.735, z], [w, 0.74, z]], [0.1, 0.1, 0.1], 4, [0, 0.7, z], true);
      }
      if (L.lod <= 2) {
        for (let k = 0; k < 4; k++) goods(o, L, [-0.85 + 0.55 * k, 0.8, 0.33], 0.2, t + 0.08, seed + n * 50 + k, r, FRUIT[(k + n) % FRUIT.length] as V3);
        for (const [x, z] of [[-0.8, 1.15], [0.2, 1.25], [0.85, 1.05]] as const) goods(o, L, [x, 0, z], 0.3, t + 0.08, seed + n * 50 + 9 + x, r, FRUIT[(n + (x > 0 ? 1 : 3)) % FRUIT.length] as V3);
        pot(o, [-0.35, 0, -0.35], 0.6, 0.42, seed + 80 + n, t + 0.08, L.seg(14));
      }
      put(O, C, null, { opaque: o.build(), cutout: c.build(), decal: { position: new Float32Array(), normal: new Float32Array(), tangent: new Float32Array(), uv: new Float32Array(), a: new Float32Array(), b: new Float32Array(), c: new Float32Array(), index: new Uint32Array(), triangles: 0 }, parts, smoke: [], flames: [], hearth: [0, 0, 0] }, S.at, S.yaw, 1);
    });
  });
}

/** The logs in two racks at the right of the court, a layer on one and then on the other (120; WOODPILE_STEP each). */
const RACKS = [{ x: 5.75, z: 1.55 }, { x: 5.75, z: 3.55 }] as const;
export function buildStoreLogs(L: LodOpts, seed: number): HutModel {
  return model((O) => {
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
