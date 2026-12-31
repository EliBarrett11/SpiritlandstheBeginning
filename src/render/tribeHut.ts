/**
 * Tribe identities proof: what the tribes' own Huts share (bisonHut.ts, lionHut.ts, serpentHut.ts, owlHut.ts): a shaggy roof with a dyed cloth round
 * the smoke hole or along the ridge, a painted band on the clay walls, a painted door hanging, a tall banner. A TribeLook
 * says what differs. The rooms, their plots, their build stages and the door's height are the plain Huts' (hutKit.ts): the
 * medium Hut is the small one with an annex, the large one a longhouse. Pure geometry (no GPU).
 */
import {
  add, addRoomBasics, buildAnnex, Builder, cross, DOOR_H, DOOR_W, flamesOn, gableEnd, gableOutline, groundDecals, KIND, KL, lashing, lerp3, lodOpts, LODS, logPile, mul,
  norm, pole, rng, roofNormal, roofPoint, SMALL, smokeHoleCollar, smooth, stone, sub, surface, thatchRoof, wall, wallPoint,
  MODEL_NAMES, type HutModel, type LodOpts, type PartInfo, type RoofSpec, type V3, type WallSpec,
} from './hutKit';

/** Their place in BuildingView's models: after hutKit's, each tribe's small, annex, large in MODEL's order. */
export const TRIBE_HUTS = MODEL_NAMES.length;

type Piece = { readonly id: number };
type LockName = `lock${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`;
/** What makes a tribe's Huts its own. */
export interface TribeLook {
  /** Its painted pieces (tribeArt.ts); ridge: the longhouse's roof cloth. */
  art: { readonly [K in 'door' | 'banner' | 'skirt' | 'ridge' | 'wall' | LockName]: Piece };
  /** Recolours thatch: the colour t at p. */
  thatch: (p: V3, t: V3, seed: number) => V3;
  /** Along the wall's foot, about n stones wide; at: the wall's angle (u 0..1). */
  footings: (O: Builder, W: WallSpec, L: LodOpts, n: number, at: (u: number) => number, seed: number, r: () => number, big?: number) => void;
  /** How far from the small Hut's door they start (radians round the wall). */
  footGap: number;
  /** The front (facing +z). front: the ground under the door; size: small or large Hut. */
  porch: (O: Builder, C: Builder, L: LodOpts, front: V3, large: boolean, seed: number) => void;
  /** The painted band on the small, annex and large Hut's wall: pieces round it, its foot and height (m). */
  band: readonly [Band, Band, Band];
  /** A rope down the roof at angle at(k), k 0..9, from height `top` (0..1). */
  roofRope?: (O: Builder, L: LodOpts, R: RoofSpec, at: (k: number) => number, top: number, seed: number) => void;
  /** Over the clay walls, before the painted band. at: the wall's angle (u 0..1); gabled: the longhouse's roof. */
  onWall?: (O: Builder, L: LodOpts, W: WallSpec, at: (u: number) => number, seed: number, gabled?: RoofSpec) => void;
  /** How far the painted band stands off the clay (m; 0.014). */
  bandOut?: number;
  /** Its own cloth on a dome, in place of the points round the smoke hole; and how far up a dome the locks then go (0..1). */
  dome?: (O: Builder, C: Builder, L: LodOpts, R: RoofSpec, seed: number) => void;
  domeReach?: number;
  /** How unevenly the locks lie (1). */
  loose?: number;
  /** How big a lock is for its place (1): bigger ones hide more of the thatch. */
  lockSize?: number;
  /** Which lock (0..7) hangs in row q (from the eave up); pick: 0..1 by chance. */
  lockOf?: (q: number, pick: number) => number;
  /** How long a lock rooted at p is on the Huts and lodges, for its place (1): shorter ones keep the front clear. */
  trim?: (p: V3) => number;
  /** How much higher the longhouse's roof cloth lies, clear of a loose thatch (m; 0). */
  clothUp?: number;
  /** How far up the longhouse's roof the locks go (0..1; 0.6). */
  reach?: number;
  /** Anything more on the longhouse's roof (eave: round its edge). */
  onRoof?: (O: Builder, L: LodOpts, R: RoofSpec, eave: Path, seed: number, r: () => number, C: Builder) => void;
}
type Band = readonly [n: number, foot: number, height: number];

/** What a tribe needs besides for its other buildings (tribeDress.ts). */
export interface LodgeLook extends TribeLook {
  art: TribeLook['art'] & { readonly post: Piece };
  /** A door's front (facing +z) of any size. emblem: the size of the skull or head over it; deep: how far back the roof lies. */
  front: (O: Builder, C: Builder, L: LodOpts, front: V3, o: { emblem: number; deep: number }, seed: number) => void;
  /** Its animal's skull or head, facing `out`: k metres to the unit; deep: the hood behind it (0: none). */
  emblem: (O: Builder, C: Builder, L: LodOpts, at: V3, k: number, deep: number, tIn: number, seed: number) => void;
  /** What a heavy post stands in, w wide and h high. */
  foot: (O: Builder, L: LodOpts, at: V3, w: number, h: number, tIn: number, seed: number) => void;
  /** The top of a carved pole of radius r. */
  cap: (O: Builder, C: Builder, L: LodOpts, at: V3, r: number, tIn: number, seed: number) => void;
  /** How it tints field stone and bare hides. */
  rock: V3;
  hide: V3;
  /** Its own dyed cloth on a round lodge's roof (from about height s0 to s1), in place of the points round the top. */
  roundCloth?: (O: Builder, C: Builder, L: LodOpts, S: Cover, s0: number, s1: number, seed: number) => void;
  /** What stands at each end of a gabled roof's ridge, pointing along dir. */
  ridgeEnd?: (O: Builder, L: LodOpts, at: V3, dir: V3, seed: number) => void;
}

/** A roof as the locks and the dyed cloth see it: a point at height s (0 eave .. 1 top) and a (an angle, or metres along a ridge). */
export interface Cover {
  cx: number;
  cz: number;
  pt: (s: number, a: number, out?: number) => V3;
  n: (s: number, a: number) => V3;
}
export const roofCover = (R: RoofSpec): Cover => ({ cx: R.cx, cz: R.cz, pt: (s, a, out) => roofPoint(R, s, a, out), n: (s, a) => roofNormal(R, s, a) });

export const CORD: V3 = [0.82, 0.8, 0.78];
export const BONE: V3 = [1.45, 1.62, 1.85];

/** A painted piece from the tribes' atlas: pt(x, y) for x, y 0..1 across and up it. wind: how much it moves at its foot. */
export function art(B: Builder, name: string, piece: Piece, tIn: number, cols: number, rows: number, wind: number, inside: (p: V3) => V3, pt: (x: number, y: number) => V3): void {
  B.begin(name, { layer: piece.id, kind: KIND.art, tIn });
  const pivot = pt(0.5, 1);
  surface(B, rows + 1, cols + 1, false, (ri, ci) => {
    const x = ci / cols, y = 1 - ri / rows;
    return { p: pt(x, y), u: x, v: y, ec: wind * (1 - y) * (1 - y) };
  }, inside, () => pivot);
}

/** Even steps (u 0..1) along a rounded-off rectangle (the longhouse's walls and eaves), as the kit's angles. */
export interface Path {
  a: (u: number) => number;
  /** Metres. */
  length: number;
}
export function evenPath(rx: number, rz: number, n: number, from: number, to: number): Path {
  // The kit's angle races round the corners' flat sides; the true direction does not, so step by that and measure.
  const N = 720, as: number[] = [], at: number[] = [0];
  let last: V3 | null = null;
  for (let k = 0; k <= N; k++) {
    const d = from + ((to - from) * k) / N, c = Math.cos(d), s = Math.sin(d);
    const r = (Math.abs(c / rx) ** n + Math.abs(s / rz) ** n) ** (-1 / n);
    const p: V3 = [r * c, 0, r * s];
    as.push(Math.atan2(Math.sign(s) * Math.abs(p[2] / rz) ** (n / 2), Math.sign(c) * Math.abs(p[0] / rx) ** (n / 2)));
    if (last) at.push(at[k - 1] + Math.hypot(p[0] - last[0], p[2] - last[2]));
    last = p;
  }
  const length = at[N];
  return {
    length,
    a: (u) => {
      const m = Math.min(1, Math.max(0, u)) * length;
      let lo = 0, hi = N;
      while (hi - lo > 1) {
        const q = (lo + hi) >> 1;
        if (at[q] <= m) lo = q;
        else hi = q;
      }
      const f = (m - at[lo]) / (at[hi] - at[lo]);
      return as[lo] + Math.atan2(Math.sin(as[hi] - as[lo]), Math.cos(as[hi] - as[lo])) * f;
    },
  };
}

/** Shaggy locks of fur over the roof, laid like shingles from the eave up, each hanging down the slope. path: a gabled
 *  roof's eave from verge to verge (without: all round a dome). reach: how far up the roof; slope: its length, m. */
export function locks(C: Builder, K: TribeLook, R: Cover, rows: number, spacing: number, seed: number, t0: number, t1: number, o: { path?: Path; from?: number; reach?: number; slope?: number } = {}): void {
  const slope = o.slope ?? 2.6;
  const r = rng(seed), reach = o.reach ?? K.domeReach ?? 0.66, loose = K.loose ?? 1;
  if (!o.path && K.domeReach) rows = Math.round(rows * 1.25);
  for (let q = 0; q < rows; q++) {
    const s = (o.from ?? 0.015) + (reach * q) / Math.max(1, rows - 1);
    const mid = R.pt(s, 0.8), n = Math.round((o.path?.length ?? Math.PI * 2 * Math.hypot(mid[0] - R.cx, mid[2] - R.cz)) / spacing);
    for (let k = 0; k < n; k++) {
      const u = (k + (q % 2) / 2 + (r() - 0.5) * 0.7 * loose) / n;
      const a = o.path ? o.path.a(u) : u * Math.PI * 2;
      const big = K.lockSize ?? 1, w = big * spacing * (1.35 + r() * 0.6), h0 = (q === 0 ? 0.4 : 0.62 * big) * (0.85 + r() * 0.4) * (spacing / 0.3), lean = (r() - 0.5) * 0.25 * loose, lift = 0.05 + r() * 0.07;
      const pick = r(), id = `lock${K.lockOf ? K.lockOf(q, pick) : Math.floor(pick * (q % 3 === 2 ? 8 : 4))}` as LockName;
      const at = s + (r() - 0.5) * 0.05 * loose;
      const root = R.pt(at, a, 0.1), h = h0 * (K.trim?.(root) ?? 1), nrm = R.n(Math.max(0, at), a);
      const down = norm(sub(root, R.pt(at + 0.04, a, 0.1)));
      const drop = norm(add(down, [0, s < 0.1 ? -0.5 : 0, 0]));
      const side = norm(cross(nrm, drop));
      C.begin('shaggy lock', { layer: K.art[id].id, kind: KIND.art, tIn: t0 + (t1 - t0) * s });
      surface(C, 4, 3, false, (ri, ci) => {
        const v = ri / 3, x = ci / 2 - 0.5;
        // It follows the roof's curve down and lifts at its tip.
        const on = R.pt(at - (v * h * 0.45) / slope, a, 0.11);
        const p0 = s < 0.1 ? add(root, mul(drop, v * h)) : lerp3(add(root, mul(drop, v * h)), on, 0.3 * v);
        return { p: add(p0, add(mul(side, x * w + lean * v * v * h), mul(nrm, lift * v + 0.035 * (1 - 4 * x * x)))), u: ci / 2, v: 1 - v, ec: s < 0.1 ? 0.35 * v * v : 0 };
      }, (p) => sub(p, nrm), () => root);
    }
  }
}

/** The dark doorway, the painted hanging in it and the threshold (front: the ground under the door; barY: how high the dark reaches). */
export function doorway(O: Builder, C: Builder, L: LodOpts, K: TribeLook, front: V3, barY: number, seed: number): void {
  const out: V3 = [0, 0, 1];
  O.begin('porch dark', { layer: KL.hide, kind: KIND.dark, tIn: 0.96 });
  surface(O, 2, 2, false, (ri, ci) => ({ p: add(front, [(ci - 0.5) * (DOOR_W + 0.1), ri * barY, -0.03]), u: ci, v: ri }), (p) => sub(p, out), () => front);
  art(C, 'door hanging', K.art.door, 1.0, [8, 5, 2, 1][L.lod], [10, 6, 3, 1][L.lod], 1, (p) => sub(p, out), (x, y) =>
    add(front, [(x - 0.5) * DOOR_W * 0.97, 0.07 + y * (DOOR_H + 0.13), 0.07 + 0.025 * Math.sin(x * 11) * (1.2 - y)]));
  O.begin('threshold', { layer: KL.stone, kind: KIND.solid, tIn: 0.1, grounded: true, sink: 0.1 });
  stone(O, add(front, [0, -0.035, 0.2]), 0.42, 0.1, 0.24, seed + 220, L.lod >= 2 ? 0 : 1, 0);
}

/** The painted band along the wall in n pieces. at: the wall's angle (u 0..1). */
export function paintedBand(C: Builder, W: WallSpec, L: LodOpts, K: TribeLook, [n, y0, h]: Band, at: (u: number) => number): void {
  if (L.lod > 2) return;
  for (let k = 0; k < n; k++) {
    art(C, 'wall paint', K.art.wall, 1.0, [10, 5, 3, 1][L.lod], [4, 2, 1, 1][L.lod], 0, (p) => [W.cx, p[1], W.cz], (x, y) => wallPoint(W, at((k + 1 - x) / n), y0 + y * h, -(K.bandOut ?? 0.014)));
  }
}

/** The tribe's thatch: recolours what was added since o0 and c0. */
export function dye(O: Builder, C: Builder, K: TribeLook, o0: number, c0: number, seed: number): void {
  const f = (p: V3, _n: V3, t: V3): V3 => K.thatch(p, t, seed);
  O.retint(o0, f);
  C.retint(c0, f);
}

/** Lifts a point near the longhouse's ridge onto the middle line (the two slopes stop just short of each other). */
export function overRidge(R: RoofSpec, p: V3, s: number, out: number): V3 {
  const k = smooth(0.88, 1, s);
  return [p[0] * (1 - k), p[1] + (R.top + out - p[1]) * k, p[2]];
}

/** The dyed cloth round a dome's smoke hole in `pts` points from s0 up to s1, and ropes over it at these angles. */
function domeCloth(O: Builder, C: Builder, L: LodOpts, K: TribeLook, R: RoofSpec, pts: number, [s0, s1]: [number, number], ropes: number[], seed: number): void {
  if (K.dome) return K.dome(O, C, L, R, seed);
  for (let k = 0; k < pts; k++) {
    art(C, 'dyed roof cloth', K.art.skirt, 1.0, [9, 5, 3, 1][L.lod], [7, 4, 2, 1][L.lod], 0, (p) => [R.cx, Math.min(p[1] - 1, 1), R.cz], (x, y) => {
      const a = ((k + 1 - x) / pts) * Math.PI * 2 + 0.2;
      return roofPoint(R, s0 + (s1 - s0) * y, a, 0.225 + 0.02 * Math.sin(a * 23) * (1 - y));
    });
  }
  if (L.lod <= 2 && K.roofRope) for (const a of ropes) K.roofRope(O, L, R, (k) => a + 0.03 * Math.sin(k * 1.7), 0.97, seed);
}

/** The tall banner on its pole, h high (foot: the height it is lashed on at). */
export function banner(O: Builder, C: Builder, L: LodOpts, K: TribeLook, at: V3, h: number, seed: number, foot = 0): void {
  const out: V3 = [0, 0, 1], side: V3 = [1, 0, 0];
  O.begin('banner pole', { layer: KL.wood, kind: KIND.solid, tIn: 1.01, grounded: foot === 0, sink: foot === 0 ? 0.28 : 0, tint: [0.95, 0.86, 0.74] });
  pole(O, add(at, [0, foot - 0.28, 0]), add(at, [0, h, 0]), 0.065, 0.048, seed, Math.max(3, L.sides), L.lod >= 2 ? 1 : 5, 0.02, true);
  O.begin('banner bar', { layer: KL.wood, kind: KIND.solid, tIn: 1.01, tint: [1.05, 0.95, 0.82] });
  const hang = add(at, [0.5, h - 0.45, 0.07]);
  pole(O, add(hang, [-0.72, 0, 0]), add(hang, [0.52, 0, 0]), 0.04, 0.036, seed + 1, Math.max(3, L.sides), 1, 0, true);
  if (L.lod <= 1) for (const x of [-0.5, -0.28, 0, 0.28]) {
    O.begin('banner lashing', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
    lashing(O, add(hang, [x, 0, 0]), side, x === -0.5 ? 0.07 : 0.045, x === -0.5 ? 0.13 : 0.05, 8);
  }
  art(C, 'banner', K.art.banner, 1.015, [6, 5, 2, 1][L.lod], [10, 8, 3, 2][L.lod], 1.6, (p) => sub(p, out), (x, y) =>
    add(hang, [(x - 0.5) * 0.76, -0.05 - (1 - y) * 2.02, 0.04 * Math.sin(x * 6 + 1) * (1.1 - y)]));
}

function buildSmall(L: LodOpts, K: TribeLook, seed: number): HutModel {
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
  K.footings(O, W, L, L.lod >= 3 ? 9 : 15, (u) => doorA + K.footGap + (Math.PI * 2 - 2 * K.footGap) * u, seed, r);
  wall(O, W, { sections: L.lod >= 2 ? 4 : 8, colsPer: L.lod >= 2 ? 2 : 5, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed, paint: 0 });

  const front = add(wallPoint(W, doorA, 0), [0, 0, 0.5]);
  K.porch(O, C, L, front, false, seed);

  const round = (u: number): number => doorA + 0.36 + (Math.PI * 2 - 0.72) * u;
  K.onWall?.(O, L, W, round, seed);
  paintedBand(C, W, L, K, K.band[0], round);

  // The roof: shaggy thatch, with loose locks all over.
  const ignite = -Math.PI / 2;
  const o0 = O.count, c0 = C.count;
  thatchRoof(O, C, R, { courses: [9, 6, 4, 0][L.lod], segs: L.seg(72), shellRows: [10, 7, 5, 4][L.lod], t0: 0.75, t1: 0.95, seed, rim: L.lod <= 2, ignite });
  dye(O, C, K, o0, c0, seed);
  if (L.lod < 3) locks(C, K, roofCover(R), [9, 6, 4][L.lod], [0.3, 0.42, 0.62][L.lod], seed + 60, 0.76, 0.97);
  const top = roofPoint(R, 1, 0);
  smokeHoleCollar(O, C, [cx, top[1] + 0.05, cz], 0.32, L, 0.98, seed);
  domeCloth(O, C, L, K, R, 9, [0.42, 0.97], [0.78, -0.78, 1.75, -1.75, 2.7, -2.7].map((d) => doorA + d), seed);
  // Leaning props under the eave.
  if (L.lod <= 2) for (const a of [doorA + 1.15, doorA - 1.15, doorA + 2.2, doorA - 2.2]) {
    const foot = wallPoint(W, a, 0, -0.42), head = roofPoint(R, 0.06, a, -0.12);
    O.begin('eave prop', { layer: KL.wood, kind: KIND.solid, tIn: 0.47, grounded: true, sink: 0.2 });
    pole(O, add(foot, [0, -0.2, 0]), head, 0.085, 0.07, seed + 300, [8, 6, 4, 3][L.lod], 3, 0.04);
  }
  banner(O, C, L, K, [-rx - 0.25, 0, cz + rz + 0.1], 4.2, seed);
  if (L.lod <= 2) groundDecals(D, W, 0.62, L, seed);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [[cx, top[1] + 0.12, cz]], flames: flamesOn(R, 60, seed, ignite), hearth: [cx, 0.4, cz] };
}

/** The medium Hut's annex: the same shaggy roof, cloth and painted walls on a smaller round room, with its own banner. */
function buildTribeAnnex(L: LodOpts, K: TribeLook, seed: number): HutModel {
  return buildAnnex(L, seed, {
    wallH: 1.12, roof: { ye: 1.16, top: 2.6, topX: 0.24, topZ: 0.24, round: 0.62, lumps: 0.06 }, passageTop: 2.1, potsOut: 0.4,
    thatched: (O, C, o0, c0) => dye(O, C, K, o0, c0, seed),
    dress: (O, C, W, R) => {
      const gap = 0.62, round = (u: number): number => W.doorA + gap + (Math.PI * 2 - 2 * gap) * u;
      K.footings(O, W, L, L.lod >= 3 ? 6 : 10, round, seed, rng(seed + 40));
      K.onWall?.(O, L, W, round, seed);
      paintedBand(C, W, L, K, K.band[1], round);
      if (L.lod < 3) locks(C, K, roofCover(R), [7, 5, 3][L.lod], [0.3, 0.42, 0.62][L.lod], seed + 60, 0.76, 0.97, { slope: 2.1 });
      domeCloth(O, C, L, K, R, 7, [0.46, 0.97], [1.5, -1.5, 2.5, -2.5].map((d) => W.doorA + d), seed);
      banner(O, C, L, K, [-2.75, 0, -3.3], 3.7, seed);
    },
  });
}

/** The large Hut: a longhouse under one long shaggy ridge with the dyed cloth all along it and two smoke holes. */
function buildLarge(L: LodOpts, K: TribeLook, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const doorA = Math.PI / 2, r = rng(seed + 40);
  const W: WallSpec = { cx: 0, cz: 0, rx: 2.45, rz: 5.4, n: 6, h: 1.5, hDoor: DOOR_H + 0.18, doorA, doorHalf: DOOR_W / 2 };
  // (Its middle lies towards the door, so the gable cuts it where its sides still run straight.)
  const R: RoofSpec = { cx: 0, cz: 1.2, ax: 3.05, az: 7.3, n: 4, ye: 1.6, top: 4.1, topX: 0.06, topZ: 4.9, doorLift: 0, doorA, doorW: 0.22, kp: 1, yp: 1, gableZ: 5.78, round: 0.7, lumps: 0.07, seed };
  addRoomBasics(O, C, L, W, R, seed, {
    stakes: [[-2.75, 0, -5.6], [-2.75, 0, 0], [-2.75, 0, 5.6], [2.75, 0, 5.6], [2.75, 0, 0], [2.75, 0, -5.6]],
    pileAt: [], pileAxis: [0, 0, 1], tribePaint: 0, doorPosts: 'plain', ownFront: true, ownFootings: true,
  });
  // Once round the walls from one side of the door to the other, and round the eave from verge to verge.
  const doorSide = Math.atan2(5.4, 0.95);
  const walls = evenPath(W.rx, W.rz, W.n, Math.PI - doorSide, Math.PI * 2 + doorSide);
  const vz = 5.66 - R.cz, verge = Math.atan2(vz, R.ax * (1 - (vz / R.az) ** R.n) ** (1 / R.n));
  const eave = evenPath(R.ax, R.az, R.n, Math.PI - verge, Math.PI * 2 + verge);
  K.footings(O, W, L, L.lod >= 3 ? 18 : 34, walls.a, seed, r, 1.25);
  wall(O, W, { sections: L.lod >= 2 ? 6 : 12, colsPer: L.lod >= 2 ? 3 : 6, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed, paint: 0 });
  K.porch(O, C, L, [0, 0, W.rz + 0.38], true, seed);
  K.onWall?.(O, L, W, walls.a, seed, R);
  paintedBand(C, W, L, K, K.band[2], walls.a);

  // The roof, open at the door's end: thatch, loose locks, the gable's clay wall and bound verges.
  const ignite = -Math.PI / 2;
  const o0 = O.count, c0 = C.count;
  thatchRoof(O, C, R, { courses: [11, 7, 4, 0][L.lod], segs: L.seg(110), shellRows: [11, 8, 5, 4][L.lod], t0: 0.75, t1: 0.95, seed, rim: L.lod <= 2, ignite });
  dye(O, C, K, o0, c0, seed);
  const g0 = O.count;
  gableEnd(O, W, R, L, seed, false);
  // (The verges are thatch, the wall behind them clay.)
  O.retint(g0, (p, _n, t) => (p[2] > 5.62 ? K.thatch(p, t, seed) : t));
  if (L.lod < 3) locks(C, K, roofCover(R), [9, 6, 4][L.lod], [0.34, 0.48, 0.7][L.lod], seed + 60, 0.76, 0.97, { path: eave, reach: K.reach ?? 0.6, slope: 3.9 });
  // Locks hanging over the front edge.
  if (L.lod < 3) {
    const edge = gableOutline(R, 40, 0.1), step = [2, 3, 5][L.lod], w = [0.42, 0.55, 0.8][L.lod];
    for (const sgn of [-1, 1]) for (let k = 2; k <= 40; k += step) {
      const root: V3 = [sgn * Math.abs(edge[k][0]) + (r() - 0.5) * 0.08, edge[k][1] + 0.06, 5.8], h = 0.42 + r() * 0.22, lean = sgn * (0.1 + r() * 0.12) * Math.min(1, Math.abs(root[0]));
      const id = `lock${Math.floor(r() * 8)}` as LockName;
      C.begin('verge lock', { layer: K.art[id].id, kind: KIND.art, tIn: 0.97 });
      surface(C, 4, 3, false, (ri, ci) => {
        const v = ri / 3, x = ci / 2 - 0.5;
        return { p: [root[0] + x * w + lean * v, root[1] - v * h, root[2] + 0.1 + 0.09 * Math.sin(v * 2.4) + 0.03 * (1 - 4 * x * x)], u: ci / 2, v: 1 - v, ec: 0.3 * v * v };
      }, (p) => add(p, [0, 0, -1]), () => root);
    }
  }
  if (L.lod <= 2) K.onRoof?.(O, L, R, eave, seed, r, C);
  // The dyed cloth along the whole ridge and round its far end.
  const N = 13, up = K.clothUp ?? 0;
  for (let k = 0; k < N; k++)
    art(C, 'dyed roof cloth', K.art.ridge, 1.0, [9, 5, 3, 1][L.lod], [8, 5, 3, 2][L.lod], 0, (p) => [0, Math.min(p[1] - 1, 1), p[2] * 0.8], (x, y) => {
      const u = (k + 1 - x) / N;
      const s = 0.58 + 0.42 * y;
      return overRidge(R, roofPoint(R, s, eave.a(u), 0.26 + up + 0.02 * Math.sin(u * 140) * (1 - y)), s, 0.29 + up);
    });
  // Ropes right over the roof, the same on both slopes.
  if (L.lod <= 2 && K.roofRope) for (const u of [0.035, 0.105, 0.18, 0.25, 0.32, 0.385]) for (const sgn of [-1, 1])
    K.roofRope(O, L, R, (k) => { const v = u + (0.05 * Math.sin(k * 1.7)) / eave.length; return eave.a(sgn > 0 ? v : 1 - v); }, 1, seed);
  // The smoke holes, each in a small raised ruff of the cloth.
  const smoke: V3[] = [];
  for (const z of [-2.0, 1.9]) {
    const y = roofPoint(R, 1, 0)[1] + 0.52;
    smokeHoleCollar(O, C, [0, y, z], 0.27, L, 0.985, seed);
    for (let k = 0; k < 5; k++) art(C, 'smoke hole ruff', K.art.skirt, 1.0, [6, 4, 2, 1][L.lod], 2, 0, (p) => [0, p[1] - 0.4, z], (x, q) => {
      const a = ((k + 1 - x) / 5) * Math.PI * 2, d = 0.34 + 0.5 * (1 - q);
      const px = Math.cos(a) * d;
      return [px, y + 0.03 - (0.22 + 0.55 * px * px) * (1 - q), z + Math.sin(a) * d];
    });
    smoke.push([0, y + 0.1, z]);
  }
  // Leaning props under the long eaves, bound where they meet it.
  if (L.lod <= 2) for (const z of [-4.3, -2.6, -0.9, 0.9, 2.6, 4.3]) for (const sgn of [-1, 1]) {
    const d = z - R.cz, t = Math.asin(Math.sign(d) * (Math.abs(d) / R.az) ** (R.n / 2));
    const head = roofPoint(R, 0.05, sgn > 0 ? t : Math.PI - t, -0.1), foot: V3 = [sgn * 3.12, 0, z + 0.12];
    O.begin('eave prop', { layer: KL.wood, kind: KIND.solid, tIn: 0.13, grounded: true, sink: 0.25 });
    pole(O, add(foot, [0, -0.25, 0]), head, 0.11, 0.09, seed + 300 + z, [8, 6, 4, 3][L.lod], 3, 0.04, true);
    if (L.lod <= 1) {
      O.begin('prop binding', { layer: KL.rope, kind: KIND.solid, tIn: 0.47, tint: CORD });
      lashing(O, lerp3(foot, head, 0.72), sub(head, foot), 0.1, 0.14, 9);
    }
  }
  if (L.lod <= 2) logPile(O, [2.86, 0, 0], [1, 0, 0], L.lod >= 1 ? [7, 6, 5] : [8, 7, 8, 7], 0.42, 0.095, seed + 1000, { tIn: 1.01, sides: L.sides, name: 'woodpile' });
  banner(O, C, L, K, [2.45, 0, 6.05], 5.4, seed);
  if (L.lod <= 2) groundDecals(D, W, 0.6, L, seed);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke, flames: flamesOn(R, 90, seed, ignite), hearth: [0, 0.4, 2.5] };
}

/** A tribe's Huts (small, annex, large) at every detail level. */
export function buildTribeHuts(K: TribeLook, seed: number): HutModel[][] {
  return [buildSmall, buildTribeAnnex, buildLarge].map((build, k) => Array.from({ length: LODS }, (_, lod) => build(lodOpts(lod), K, seed + k)));
}
