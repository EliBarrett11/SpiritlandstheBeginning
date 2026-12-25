/**
 * Step 16a: the Dock, the Balloon Hut, the canoe and the balloon, built from the 6b kit (hutKit.ts) like the lodges and
 * the tower, and decorated with Elliott's T8 art: the canoe hull, wicker, stitched-hide and pier-plank textures, and the
 * painted pieces (the canoe's paint band, the balloon's sun sign, pennants, the heron prow, charms) from the decal atlas.
 * Pure geometry (no GPU), so tests can measure it.
 *
 * Local frames (y up, +z the way the building looks; x = y x z):
 *  - Dock (2 x 4 cells, about 6 x 12 m): the origin is the middle of the plot at the water's edge; the shore half
 *    (z < 0, levelled) holds an open boat shed with a turf roof and a canoe being hewn on trestles; the pier runs out
 *    over the water (z > 0) on piles. The sea is below y = 0 by the plot's height, so piles reach 4 m down.
 *  - Balloon Hut (3 x 3 cells, about 9 m): a round launch deck of planks on short posts with a ramp to the front, under
 *    a tall gantry of lashed poles that holds a balloon ready to fly, and a lean-to store with rope coils and hides.
 *  - Canoe: a dugout 6.4 m long, its five thwarts (seats) 1.05 m apart along z, seat 0 at the front (+z). y = 0 is the
 *    waterline. Paint band on both sides, a carved heron at the prow.
 *  - Balloon: a square wicker basket for two (Elliott) under a stitched-hide envelope about 8 m tall, its gores
 *    alternately dyed in the tribe's colour, with the tribe's sun sign on both sides, a rope net, a clay fire pot burning under its mouth. y = 0 is the
 *    basket's bottom (it stands on the ground when landed).
 */
import {
  add, Builder, cross, DECAL, KIND, KL, lashing, lathe, len, lerp3, mul, norm, panel, pole, ridgeRunner, rng, skull, stone, sub, surface, tribeBanner, tube,
  type HutModel, type LodOpts, type PartInfo, type V3,
} from './hutKit';
import type { Dress } from './tribeDress';
import { clothBand, feathers, plotStakes, trample } from './lodgeKit';

/** Seat heights (m above the vessel's origin) and spacing (m), shared with the renderer's seated people. */
export const VK = {
  /** Where seated people kneel (m above the vessel's origin): the canoe's raised inner floor, the basket's floor. */
  canoeSeatY: 0.1, balloonSeatY: 0.08,
  /** Seat spacing: the canoe's five in a row; the square basket's two, front and back. */
  seatGap: 1.05, basketSeatGap: 0.6,
  canoeLen: 6.4, basket: 1.6, basketH: 1.05, envelopeY: 8.2,
} as const;

// ---------------------------------------------------------------- shared parts

/** A flat art card (KIND.art) centred at c, spanning w along `right` and h along `up`; uv 0..1 over the piece (or sub). */
function artCard(C: Builder, name: string, decal: number, c: V3, right: V3, up: V3, w: number, h: number, tIn: number, o: { sub?: [number, number, number, number]; wind?: number; cols?: number; rows?: number; sag?: number } = {}): void {
  const [u0, v0, u1, v1] = o.sub ?? [0, 0, 1, 1];
  const r = norm(right), u = norm(up);
  const n = norm(cross(r, u));
  C.begin(name, { layer: decal, kind: KIND.art, tIn });
  const cols = o.cols ?? 1, rows = o.rows ?? 1;
  surface(C, rows + 1, cols + 1, false, (ri, ci) => {
    const s = ci / cols, t = ri / rows;
    const sag = (o.sag ?? 0) * Math.sin(s * Math.PI) * (1 - t);
    const p = add(add(c, mul(r, (s - 0.5) * w)), add(mul(u, (t - 0.5) * h), mul(n, sag)));
    return { p, u: u0 + (u1 - u0) * s, v: v0 + (v1 - v0) * t, ec: (o.wind ?? 0) * s * s };
  }, (p) => sub(p, n), () => c);
}

/**
 * A hull (canoe or gondola): rows along z, columns round the section from the left gunwale under the keel to the right.
 * halfW(t), depth(t) by t = z / (length / 2). Returns the point function for decoration.
 */
interface HullSpec { len: number; beam: number; depth: number; top: number; sheer: number; flat: number }
function hullPoint(H: HullSpec, t: number, th: number, inset = 0): V3 {
  // t -1 (stern) .. 1 (bow); th -pi/2 (left gunwale) .. pi/2 (right gunwale).
  const a = Math.abs(t);
  const w = Math.max(0.012, (H.beam / 2) * Math.pow(Math.max(0, 1 - Math.pow(a, 2.6)), 0.55)) - inset;
  const top = H.top + H.sheer * Math.pow(a, 3.2);
  const d = H.depth * Math.pow(Math.max(0, 1 - Math.pow(a, 3)), 0.35) * (1 - 0.15 * a) - inset;
  const c = Math.cos(th), s = Math.sin(th);
  // A flatter bottom (flat 0 round .. 1 box-like).
  const cs = Math.sign(c) * Math.pow(Math.abs(c), 1 - 0.6 * H.flat);
  return [w * s, top - d * cs, t * (H.len / 2)];
}
function hull(O: Builder, H: HullSpec, L: LodOpts, layer: number, name: string, tIn: number, tint: V3, inside = false, floorY = -Infinity): void {
  const rows = L.lod >= 2 ? 10 : 22, cols = L.lod >= 2 ? 7 : 13;
  O.begin(name, { layer, kind: KIND.solid, tIn, tint });
  const inset = inside ? 0.045 : 0;
  surface(O, rows + 1, cols + 1, false, (ri, ci) => {
    const t = -0.985 + (1.97 * ri) / rows;
    const th = -Math.PI / 2 + (Math.PI * ci) / cols;
    const p = hullPoint(H, t, th, inset);
    // The hollow's floor is raised above the waterline (a solid bottom), so the sea never shows inside the canoe.
    if (p[1] < floorY) p[1] = floorY;
    // u along the hull (the texture's grain runs left to right), v round it.
    return { p, u: p[2], v: th * (H.beam / 2 + H.depth) * 0.6 };
  }, (p) => (inside ? [p[0] * 3, H.top + 3, p[2]] : [0, H.top + 0.1, p[2]]), (_r, _c, p) => [0, 0, p[2]]);
}
/** The gunwale rim (a rounded rail joining the hull's outside and inside) on both sides, and the end posts. */
function gunwales(O: Builder, H: HullSpec, L: LodOpts, layer: number, tIn: number, tint: V3): void {
  const n = L.lod >= 2 ? 8 : 18;
  for (const side of [-1, 1]) {
    const pts: V3[] = [];
    for (let k = 0; k <= n; k++) {
      const t = -0.985 + (1.97 * k) / n;
      const p = hullPoint(H, t, (side * Math.PI) / 2, 0.022);
      pts.push(p);
    }
    O.begin('gunwale', { layer, kind: KIND.solid, tIn, tint });
    tube(O, pts, pts.map(() => 0.03), Math.max(3, L.sides - 1), [0, 0, 0]);
  }
}
/** Thwarts: the five seats across the hull at y, 1.05 m apart (seat 0 at the front). */
function thwarts(O: Builder, H: HullSpec, _L: LodOpts, y: number, tIn: number): void {
  for (let k = 0; k < 5; k++) {
    // Step 16a fix: the middle thwart gives way to the mast step.
    if (k === 1) continue;
    const z = (2 - k) * VK.seatGap;
    const t = z / (H.len / 2);
    const w = Math.abs(hullPoint(H, t, Math.PI / 2, 0.03)[0]);
    O.begin(`seat ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: tIn + 0.01 * k, tint: [1.0, 0.9, 0.78] });
    tube(O, [[-w, y, z], [0, y + 0.01, z], [w, y, z]], [0.06, 0.065, 0.06], 4, [0, y, z], true);
  }
}
/** A paddle lying along the hull (shaft and blade). */
function paddle(O: Builder, a: V3, b: V3, seed: number, L: LodOpts, tIn: number): void {
  const d = norm(sub(b, a));
  O.begin('paddle', { layer: KL.wood, kind: KIND.solid, tIn, tint: [1.1, 0.95, 0.78] });
  const bladeAt = lerp3(a, b, 0.62);
  pole(O, a, bladeAt, 0.02, 0.022, seed, Math.max(3, L.sides - 2), 2, 0.005);
  const side = norm(cross(d, [0, 1, 0]));
  const pts: V3[] = [bladeAt, lerp3(bladeAt, b, 0.3), lerp3(bladeAt, b, 0.75), b];
  tube(O, pts, [0.03, 0.075, 0.08, 0.03], 4, bladeAt);
  void side;
}

/**
 * Step 16a fix (Elliott): a triangular sail in the tribe's dye on a short mast between the first two seats, its boom
 * above the heads of those sitting; it fills a little and moves in the wind.
 */
function sail(O: Builder, C: Builder, L: LodOpts, seed: number, tIn: number): void {
  const mz = 1.58, top = 3.7, boomY = 1.5, clew = -1.55;
  O.begin('mast', { layer: KL.pinebark, kind: KIND.solid, tIn, tint: [0.95, 0.88, 0.78] });
  pole(O, [0, VK.canoeSeatY - 0.02, mz], [0, top + 0.12, mz], 0.055, 0.04, seed + 61, Math.max(4, L.sides - 1), 3, 0.01);
  O.begin('boom', { layer: KL.wood, kind: KIND.solid, tIn: tIn + 0.01, tint: [0.95, 0.88, 0.78] });
  pole(O, [0, boomY - 0.04, mz + 0.05], [0.12, boomY - 0.06, clew], 0.035, 0.03, seed + 62, Math.max(3, L.sides - 2), 2, 0.01);
  if (L.lod <= 1) {
    O.begin('mast lashing', { layer: KL.rope, kind: KIND.solid, tIn: tIn + 0.02 });
    lashing(O, [0, boomY, mz], [0, 1, 0], 0.055, 0.12, L.sides + 1);
  }
  // The sail: rows up the mast, columns from the mast aft; it narrows to a point at the masthead.
  C.begin('sail', { layer: KL.hide, kind: KIND.cloth, tIn: tIn + 0.02 });
  const rows = L.lod >= 2 ? 4 : 8, cols = L.lod >= 2 ? 4 : 8;
  surface(C, rows + 1, cols + 1, false, (ri, ci) => {
    const t = ri / rows, s = ci / cols;
    const y = boomY + (top - boomY) * t;
    const aft = (clew - mz) * (1 - t) * s;
    const belly = 0.22 * Math.sin(s * Math.PI) * Math.sin((1 - t) * Math.PI * 0.85 + 0.15) + 0.12 * s * (1 - t);
    return { p: [belly, y, mz + aft], u: (mz + aft) * 0.9, v: y * 0.9, ec: s * (1 - 0.5 * t) };
  }, (p) => [p[0] - 1, p[1], p[2]], () => [0, boomY, mz]);
}

/** The canoe (also drawn half-hewn in the Dock's shed with fewer parts). */
function canoeParts(O: Builder, C: Builder, L: LodOpts, seed: number, at: V3, full: boolean, tIn0: number): { spec: HullSpec } {
  const H: HullSpec = { len: VK.canoeLen, beam: 0.92, depth: 0.42, top: 0.3, sheer: 0.28, flat: 0.25 };
  const shift = (B: Builder, from: number): void => {
    for (let i = from; i < B.count; i++) {
      B.pos[i * 3] += at[0]; B.pos[i * 3 + 1] += at[1]; B.pos[i * 3 + 2] += at[2];
      B.b[i * 4] += at[0]; B.b[i * 4 + 1] += at[1]; B.b[i * 4 + 2] += at[2];
    }
  };
  const o0 = O.count, c0 = C.count;
  hull(O, H, L, KL.canoe, 'canoe hull', tIn0, [1, 1, 1]);
  hull(O, H, L, KL.canoe, 'canoe hollow', tIn0 + 0.02, full ? [0.62, 0.52, 0.44] : [1.05, 0.95, 0.85], true, full ? VK.canoeSeatY - 0.01 : -Infinity);
  gunwales(O, H, L, KL.canoe, tIn0 + 0.03, [0.8, 0.7, 0.6]);
  if (full) {
    thwarts(O, H, L, VK.canoeSeatY + 0.16, tIn0 + 0.04);
    sail(O, C, L, seed, tIn0 + 0.05);
    // The paint band down both sides, the eyes at the bow.
    if (L.lod <= 2)
      for (const side of [-1, 1]) {
        C.begin('canoe paint', { layer: DECAL.canoePaint, kind: KIND.art, tIn: tIn0 + 0.05 });
        const cols = L.lod >= 1 ? 10 : 20;
        surface(C, 3, cols + 1, false, (ri, ci) => {
          const s = ci / cols;
          const t = 0.8 - 1.55 * s;
          const th = side * (Math.PI / 2 - 0.12 - 0.42 * (1 - ri / 2));
          const p = hullPoint(H, t, th, -0.006);
          return { p, u: s, v: ri / 2 };
        }, (p) => [0, p[1], p[2]], (_r, _c, p) => [0, 0, p[2]]);
      }
    // The heron prow on the bow's stem, two paddles, feather charms.
    const bow = hullPoint(H, 0.985, 0, 0);
    const stemTop: V3 = [0, H.top + H.sheer + 0.18, H.len / 2 - 0.05];
    O.begin('stem', { layer: KL.canoe, kind: KIND.solid, tIn: tIn0 + 0.04, tint: [0.9, 0.8, 0.7] });
    tube(O, [[0, bow[1] + 0.1, H.len / 2 - 0.12], [0, H.top + H.sheer, H.len / 2 - 0.02], stemTop], [0.05, 0.055, 0.045], 5, stemTop);
    artCard(C, 'heron prow', DECAL.prow, add(stemTop, [0, 0.2, 0.16]), [0, 0, 1], [0, 1, 0], 0.6, 0.6 / 1.216, tIn0 + 0.06);
    paddle(O, [0.24, VK.canoeSeatY + 0.06, -2.1], [0.26, VK.canoeSeatY + 0.08, -0.3], seed + 3, L, tIn0 + 0.06);
    paddle(O, [-0.26, VK.canoeSeatY + 0.06, 2.4], [-0.24, VK.canoeSeatY + 0.08, 0.7], seed + 4, L, tIn0 + 0.06);
    if (L.lod <= 1) artCard(C, 'prow feathers', DECAL.charms, add(stemTop, [0.07, -0.12, -0.05]), [1, 0, 0], [0, 1, 0], 0.16, 0.24, tIn0 + 0.07, { sub: [0, 0.5, 0.5, 1], wind: 0.6 });
  }
  shift(O, o0);
  shift(C, c0);
  return { spec: H };
}

/** The balloon's envelope: a stitched-hide egg with a throat, a rope net, a sun sign each side. Centre at cy, scaled. */
function envelope(O: Builder, C: Builder, L: LodOpts, seed: number, cx: number, cy: number, cz: number, k: number, tIn: number, slack = 0, dyed = false): void {
  const rx = 3.3 * k, ry = 3.9 * k, rz = 4.0 * k, throat = 0.75 * k;
  const rows = L.lod >= 2 ? 9 : 18, cols = L.lod >= 2 ? 12 : 26;
  const pt = (phi: number, a: number, out = 0): V3 => {
    // phi 0 at the mouth (bottom) .. pi at the crown. Above phi0 it is round; below, it tapers in a gentle cone to the
    // throat (the classic teardrop). slack: a half-filled sag (the hut's resting envelope).
    const phi0 = 1.25, t0 = throat / Math.max(0.001, rx), s0 = Math.sin(phi0);
    const s = Math.sin(phi);
    const r = phi >= phi0 ? s : t0 + (s0 - t0) * Math.pow(phi / phi0, 0.85);
    const sag = 1 - slack * 0.25 * (1 + Math.cos(a * 3 + seed)) * s;
    const bulge = 1 + 0.035 * Math.cos(a * 12) * s; // the panels between the ropes puff out a little
    const rr = r * bulge * sag;
    return [cx + (rx + out) * rr * Math.cos(a), cy - (ry + out) * Math.cos(phi) * (1 - slack * 0.12), cz + (rz + out) * rr * Math.sin(a)];
  };
  // Step 16a fix (Elliott: the owner must be clear): the gores alternate plain hide and hide dyed in the tribe's
  // colour (the hut's resting envelope, slack > 0, keeps it plain).
  const gores = dyed ? 8 : 1;
  const per = Math.max(2, Math.round(cols / gores));
  for (let gi = 0; gi < gores; gi++) {
    const dye = dyed && gi % 2 === 1;
    O.begin(dye ? 'envelope dyed gore' : 'envelope', { layer: KL.envelope, kind: dye ? KIND.cloth : KIND.solid, tIn, tint: [1.04, 1.0, 0.95], extraC: 0 });
    const n = gores === 1 ? cols : per + 1;
    surface(O, rows + 1, n, gores === 1, (ri, ci) => {
      const phi = 0.05 + ((Math.PI - 0.08) * ri) / rows;
      const a = gores === 1 ? (ci / cols) * Math.PI * 2 : ((gi + ci / per) / gores) * Math.PI * 2;
      const p = pt(phi, a);
      return { p, u: a * rx * 0.9, v: phi * ry, ec: 0 };
    }, () => [cx, cy, cz], () => [cx, cy - ry, cz]);
  }
  // The rope net: meridians and a band round the middle.
  if (L.lod <= 2) {
    const nm = L.lod >= 1 ? 8 : 12;
    for (let m = 0; m < nm; m++) {
      const a = (m / nm) * Math.PI * 2;
      const pts: V3[] = [];
      for (let q = 0; q <= 8; q++) pts.push(pt(0.15 + ((Math.PI - 0.25) * q) / 8, a, 0.03));
      O.begin('net rope', { layer: KL.rope, kind: KIND.solid, tIn: tIn + 0.01 });
      tube(O, pts, pts.map(() => 0.025 * Math.max(0.7, k)), 3, [cx, cy, cz]);
    }
    for (const phi of [Math.PI / 2, 1.05]) {
      const pts: V3[] = [];
      for (let q = 0; q <= 24; q++) pts.push(pt(phi, (q / 24) * Math.PI * 2, 0.03));
      O.begin('net band', { layer: KL.rope, kind: KIND.solid, tIn: tIn + 0.01 });
      tube(O, pts, pts.map(() => 0.03 * Math.max(0.7, k)), 3, [cx, cy, cz]);
    }
  }
  // The sun sign stitched on both sides (it follows the envelope's curve).
  for (const side of [0, Math.PI]) {
    C.begin('sun sign', { layer: DECAL.balloonSign, kind: KIND.art, tIn: tIn + 0.02 });
    const n = L.lod >= 2 ? 4 : 8;
    surface(C, n + 1, n + 1, false, (ri, ci) => {
      const s = ci / n, t = ri / n;
      const a = side + (side === 0 ? -1 : 1) * (s - 0.5) * 0.95;
      const phi = Math.PI / 2 - 0.12 + (t - 0.5) * 0.95;
      return { p: pt(phi, a, 0.02), u: s, v: t };
    }, () => [cx, cy, cz], () => [cx, cy, cz]);
  }
}

/**
 * The balloon's basket (step 16a fix, Elliott): a square wicker basket for two, a bound rim and corner posts, a plank
 * floor; its ropes run from the corners up to the envelope; the fire pot hangs under the mouth.
 */
function basket(O: Builder, C: Builder, L: LodOpts, seed: number, base: V3, envY: number, tIn: number): { fire: V3 } {
  const h = VK.basket / 2, top = VK.basketH;
  const ring = (inset: number, y: number, k: number, n: number): V3 => {
    // k / n round the square (corners slightly rounded), from the front-left corner.
    const q = ((k / n) * 4) % 4, side = Math.floor(q), f = q - side;
    const e = h - inset;
    const c: V3[] = [[-e, y, e], [e, y, e], [e, y, -e], [-e, y, -e]];
    const p0 = c[side], p1 = c[(side + 1) % 4];
    const bulge = 0.04 * Math.sin(f * Math.PI) * (1 - Math.abs(y / top - 0.55));
    const p = lerp3(p0, p1, f);
    const out = norm([p[0], 0, p[2]]);
    return add(add(p, mul(out, bulge)), base);
  };
  const per = L.lod >= 2 ? 2 : 5, n = per * 4, rows = L.lod >= 2 ? 3 : 6;
  for (const inside of [false, true]) {
    O.begin(inside ? 'basket inside' : 'basket', { layer: KL.basket, kind: KIND.solid, tIn: tIn + (inside ? 0.01 : 0), tint: inside ? [0.72, 0.64, 0.56] : [1, 1, 1] });
    surface(O, rows + 1, n, true, (ri, ci) => {
      const y = 0.02 + ((top - 0.02) * ri) / rows;
      const p = ring(inside ? 0.05 : 0, y, ci, n);
      return { p, u: (ci / n) * VK.basket * 4, v: y };
    }, (p) => (inside ? [p[0] * 3 - base[0] * 2, p[1], p[2] * 3 - base[2] * 2] : [base[0], p[1], base[2]]), () => base);
  }
  O.begin('basket bottom', { layer: KL.basket, kind: KIND.solid, tIn, tint: [0.8, 0.72, 0.62] });
  surface(O, 2, 2, false, (ri, ci) => ({ p: add(base, [(ci - 0.5) * 2 * h, 0.02, (ri - 0.5) * 2 * h]), u: ci * 2 * h, v: ri * 2 * h }), (p) => [p[0], p[1] + 1, p[2]], () => base);
  O.begin('basket floor', { layer: KL.planks, kind: KIND.solid, tIn: tIn + 0.02, tint: [0.85, 0.78, 0.68] });
  surface(O, 2, 2, false, (ri, ci) => ({ p: add(base, [(ci - 0.5) * 2 * (h - 0.05), VK.balloonSeatY, (ri - 0.5) * 2 * (h - 0.05)]), u: ci * 2 * h, v: ri * 2 * h }), (p) => [p[0], p[1] - 1, p[2]], () => base);
  const rim: V3[] = [];
  for (let k = 0; k <= 16; k++) rim.push(ring(0.025, top, k % 16, 16));
  O.begin('basket rim', { layer: KL.wood, kind: KIND.solid, tIn: tIn + 0.02, tint: [0.85, 0.75, 0.62] });
  tube(O, rim, rim.map(() => 0.035), Math.max(3, L.sides - 1), base);
  const corners: V3[] = [[-h, 0, h], [h, 0, h], [h, 0, -h], [-h, 0, -h]].map((c) => add(base, c as V3));
  corners.forEach((c, k) => {
    O.begin('basket post', { layer: KL.wood, kind: KIND.solid, tIn: tIn + 0.02, tint: [0.85, 0.75, 0.62] });
    pole(O, add(c, [0, 0.0, 0]), add(c, [0, top + 0.06, 0]), 0.04, 0.035, seed + 70 + k, Math.max(3, L.sides - 2), 2, 0.005);
  });
  // Ropes from the corners to the envelope's lower band (two to each corner).
  const ropes: [V3, V3][] = [];
  for (const c of corners)
    for (const sp of [0.85, 1.15]) {
      const a = add(c, [0, top + 0.04, 0]);
      const dx = c[0] - base[0], dz = c[2] - base[2];
      ropes.push([a, [base[0] + dx * 2.6 * sp, envY - 2.4, base[2] + dz * 2.6 * (2 - sp)]]);
    }
  for (const [a, b] of ropes) {
    O.begin('basket rope', { layer: KL.rope, kind: KIND.solid, tIn: tIn + 0.04 });
    tube(O, [a, lerp3(a, b, 0.5), b], [0.018, 0.018, 0.018], 3, a);
  }
  // The fire pot under the mouth, on a cradle of cords; its flames lift the balloon.
  const fire: V3 = [base[0], envY - 4.1, base[2]];
  O.begin('fire pot', { layer: KL.daub, kind: KIND.solid, tIn: tIn + 0.05, tint: [0.7, 0.5, 0.38] });
  lathe(O, fire, [[0.02, -0.28], [0.22, -0.26], [0.32, -0.1], [0.3, 0.02], [0.26, 0.04]], L.lod >= 2 ? 6 : 10, fire);
  O.begin('fire embers', { layer: KL.stone, kind: KIND.ember, tIn: tIn + 0.05 });
  lathe(O, fire, [[0.001, -0.01], [0.24, 0.0]], L.lod >= 2 ? 6 : 10, fire);
  for (const [dx, dz] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) {
    O.begin('pot cord', { layer: KL.rope, kind: KIND.solid, tIn: tIn + 0.05 });
    tube(O, [[fire[0] + dx, fire[1] - 0.05, fire[2] + dz], [fire[0] + dx * 2.4, envY - 3.3, fire[2] + dz * 2.4]], [0.012, 0.012], 3, fire);
  }
  // Pennants on two ropes, and a string of charms.
  if (L.lod <= 1) {
    for (const [a, b] of [ropes[1], ropes[6]]) {
      const at = lerp3(a, b, 0.45);
      artCard(C, 'rope pennant', DECAL.pennant, add(at, [0, -0.15, 0.3]), [0, 0, 1], [0, 1, 0], 0.62, 0.36, tIn + 0.06, { wind: 1, cols: 4, rows: 1 });
    }
    artCard(C, 'net float charm', DECAL.charms, add(corners[0], [0, top - 0.25, 0.04]), [0, 0, 1], [0, 1, 0], 0.16, 0.24, tIn + 0.06, { sub: [0, 0, 0.5, 0.5], wind: 0.5 });
    artCard(C, 'hook charm', DECAL.charms, add(corners[2], [0, top - 0.25, -0.04]), [0, 0, 1], [0, 1, 0], 0.16, 0.24, tIn + 0.06, { sub: [0.5, 0, 1, 0.5], wind: 0.5 });
  }
  return { fire };
}

// ---------------------------------------------------------------- the vessels

/** Step 16a: the canoe (a vessel; always finished). */
export function buildCanoe(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  canoeParts(O, C, L, seed, [0, 0, 0], true, 0.02);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0] };
}

/** Step 16a: the balloon (a vessel; always finished). */
export function buildBalloon(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  envelope(O, C, L, seed, 0, VK.envelopeY, 0, 1, 0.02, 0, true);
  const { fire } = basket(O, C, L, seed, [0, 0, 0], VK.envelopeY, 0.02);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: fire, fires: [{ p: add(fire, [0, 0.04, 0]), fuel: 0.55 }] };
}

// ---------------------------------------------------------------- the buildings

/** Step 16a: the Dock (R3-7): a boat shed on the shore and a pier on piles over the water. */
export function buildDock(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  plotStakes(O, L, seed, [[-3, 0, -6], [-3, 0, 0], [3, 0, 0], [3, 0, -6]]);
  // ---- Footings (0 - 20 %): stones under the shed posts.
  const shedZ = [-5.5, -3.2, -0.9];
  const postAt: V3[] = [];
  for (const z of shedZ) for (const x of [-2.45, 2.45]) postAt.push([x, 0, z]);
  postAt.forEach((p, k) => {
    if (T) return T.foot(O, L, p, 0.62, 0.42, 0.02 + 0.025 * k, seed + 10 + k * 7);
    O.begin(`footing ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.02 + 0.025 * k, grounded: true, sink: 0.12 });
    stone(O, [p[0], 0.02, p[2]], 0.26 + r() * 0.06, 0.18, 0.26 + r() * 0.05, seed + 10 + k, L.lod >= 2 ? 0 : 1, r() * 3);
  });
  // ---- Frame (20 - 50 %): shed posts, beams; the pier's piles and stringers.
  const eaveY = 2.0, ridgeY = 3.35;
  postAt.forEach((p, k) => {
    O.begin(`shed post ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.21 + 0.02 * k, grounded: true, sink: 0.25, tint: [0.92, 0.85, 0.76] });
    pole(O, [p[0], -0.25, p[2]], [p[0] * 0.98, eaveY + 0.1, p[2]], 0.13, 0.11, seed + 20 + k, L.sides, L.lod >= 2 ? 2 : 4, 0.03);
  });
  for (const x of [-2.45, 2.45]) {
    O.begin('eave beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.33 });
    pole(O, [x, eaveY, -5.8], [x, eaveY, -0.6], 0.1, 0.09, seed + 30 + x, L.sides, 3, 0.02);
  }
  for (const z of [-5.5, -0.9]) {
    O.begin('gable post', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.35, grounded: true, sink: 0.2 });
    pole(O, [0, -0.2, z], [0, ridgeY, z], 0.12, 0.1, seed + 33 + z, L.sides, 3, 0.02);
    O.begin('tie beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.36 });
    pole(O, [-2.6, eaveY - 0.08, z], [2.6, eaveY - 0.08, z], 0.08, 0.08, seed + 35 + z, L.sides, 3, 0.02);
  }
  O.begin('ridge beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.38 });
  pole(O, [0, ridgeY, -6.0], [0, ridgeY, -0.3], 0.11, 0.1, seed + 37, L.sides, 4, 0.02);
  // Piles: pairs along the pier, from 4 m down to above the deck, lashed to the stringers.
  const deckY = 0.42;
  const pileZ = [0.2, 2.0, 3.8, 5.6];
  pileZ.forEach((z, k) => {
    for (const x of [-1.25, 1.25]) {
      O.begin(`pile ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.24 + 0.03 * k, tint: [0.62, 0.6, 0.52] });
      pole(O, [x, -4.0, z], [x * 1.02, deckY + 0.55 + r() * 0.25, z], 0.13, 0.11, seed + 40 + k * 2 + x, L.sides, L.lod >= 2 ? 2 : 4, 0.015, true);
      if (L.lod <= 1) {
        O.begin('pile lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.45 });
        lashing(O, [x, deckY - 0.12, z], [0, 1, 0], 0.13, 0.16, L.sides + 1);
      }
    }
  });
  for (const x of [-1.1, 1.1]) {
    O.begin('stringer', { layer: KL.wood, kind: KIND.solid, tIn: 0.44, tint: [0.8, 0.74, 0.66] });
    pole(O, [x, deckY - 0.13, -1.0], [x, deckY - 0.13, 6.0], 0.1, 0.09, seed + 50 + x, L.sides, 4, 0.01);
  }
  // ---- Walls (50 - 75 %): the deck, the shed's back wall of hides, its floor of planks.
  O.begin('pier deck', { layer: KL.planks, kind: KIND.solid, tIn: 0.52 });
  surface(O, L.lod >= 2 ? 6 : 14, 2, false, (ri, ci) => {
    const z = -1.1 + (7.3 * ri) / (L.lod >= 2 ? 5 : 13);
    const x = -1.3 + 2.6 * ci;
    return { p: [x, deckY + 0.01 * Math.sin(z * 3.1), z], u: z, v: x };
  }, (p) => [p[0], p[1] - 1, p[2]], (_ri, _ci, p) => [p[0], deckY, -1.1]);
  O.begin('pier deck edge', { layer: KL.planks, kind: KIND.solid, tIn: 0.53, tint: [0.7, 0.68, 0.62] });
  for (const x of [-1.3, 1.3]) tube(O, [[x, deckY - 0.04, -1.1], [x, deckY - 0.04, 6.2]], [0.05, 0.05], 4, [x, deckY, -1.1]);
  O.begin('shed floor', { layer: KL.planks, kind: KIND.solid, tIn: 0.55, tint: [0.92, 0.85, 0.74] });
  surface(O, 4, 2, false, (ri, ci) => {
    const z = -5.6 + (4.8 * ri) / 3;
    const x = -2.3 + 4.6 * ci;
    return { p: [x, 0.06, z], u: z, v: x };
  }, (p) => [p[0], p[1] - 1, p[2]], (_ri, _ci, p) => [p[0], 0, -5.6]);
  if (L.lod <= 2) {
    C.begin('back wall hides', { layer: KL.hide, kind: KIND.hide, tIn: 0.62, tint: T ? T.hide : [0.95, 0.86, 0.72] });
    panel(C, [-2.45, eaveY - 0.1, -5.62], [2.45, eaveY - 0.1, -5.62], eaveY - 0.15, L.lod >= 1 ? 3 : 6, L.lod >= 1 ? 2 : 4, 0.04, 0.02, seed + 60, [0, 0, -1]);
    C.begin('gable hide', { layer: KL.hide, kind: KIND.hide, tIn: 0.64 });
    panel(C, [-1.2, ridgeY - 0.5, -5.62], [1.2, ridgeY - 0.5, -5.62], 0.9, 2, 1, 0.02, 0.0, seed + 61, [0, 0, -1]);
  }
  // ---- Roof (75 - 100 %): rafters and a turf roof (two slopes, gable ends open).
  const nR = L.lod >= 2 ? 3 : 6;
  for (let k = 0; k <= nR; k++) {
    const z = -6.0 + (5.7 * k) / nR;
    for (const s of [-1, 1]) {
      O.begin('rafter', { layer: KL.wood, kind: KIND.solid, tIn: 0.76 + 0.01 * k });
      pole(O, [s * 2.85, eaveY - 0.2, z], [0, ridgeY + 0.12, z], 0.06, 0.055, seed + 70 + k * 2 + s, Math.max(3, L.sides - 1), 2, 0.02);
    }
  }
  const o0 = O.count;
  for (const s of [-1, 1]) {
    O.begin('turf roof', { layer: T ? KL.thatch : KL.turf, kind: KIND.solid, tIn: 0.84 + (s > 0 ? 0.04 : 0) });
    const rows = L.lod >= 2 ? 3 : 6, cols = L.lod >= 2 ? 6 : 14;
    surface(O, rows + 1, cols + 1, false, (ri, ci) => {
      const t = ri / rows, z = -6.15 + (6.0 * ci) / cols;
      const x = s * (3.0 - 3.0 * t), y = eaveY - 0.12 + (ridgeY + 0.2 - (eaveY - 0.12)) * t + 0.12 * Math.sin(t * Math.PI) + 0.05 * Math.sin(z * 1.7 + s);
      return { p: [x, y, z], u: z, v: t * 3.2 };
    }, (p) => [0, p[1] - 2, p[2]], (_ri, _ci, p) => [0, ridgeY, p[2]]);
  }
  // Step 108: a dyed runner over the ridge with the tribe's sign on both slopes.
  if (T) {
    const at = (side: number, s: number, z: number, out: number): V3 => {
      const n = norm([side * (ridgeY - eaveY), 3.0, 0]);
      return add([side * 3.0 * (1 - s), eaveY - 0.12 + (ridgeY + 0.32 - eaveY) * s + 0.12 * Math.sin(Math.max(0, s) * Math.PI) + 0.05 * Math.sin(z * 1.7 + side), z], mul(n, out));
    };
    T.thatch(O, C, o0, C.count, seed);
    T.gable(O, C, L, at, -6.15, -0.15, 3.4, seed, 0.12);
    O.begin('gable bar', { layer: KL.wood, kind: KIND.solid, tIn: 0.99 });
    pole(O, [-1.5, 2.42, 0.02], [1.5, 2.42, 0.02], 0.08, 0.075, seed + 38, L.sides, 3, 0.02, true);
    T.emblem(O, C, L, [0, 2.8, 0.16], 1.25, 0.3, 1.02, seed);
    T.banner(O, C, L, [2.95, 0, -0.35], 5.2, seed + 90);
  } else ridgeRunner(O, L, 1.0, -5.9, -0.4, -3.1, 1.5, (side, d, z) => {
    if (d === 0) return [0, ridgeY + 0.56, z];
    const t = 1 - d * 0.22;
    return [side * (3.0 - 3.0 * t), eaveY - 0.12 + (ridgeY + 0.2 - (eaveY - 0.12)) * t + 0.12 * Math.sin(t * Math.PI) + 0.05 * Math.sin(z * 1.7 + side) + 0.12 + 0.24 * Math.max(0, 1 - d * 1.4), z];
  });
  O.begin('ridge turf', { layer: T ? KL.thatch : KL.turf, kind: KIND.solid, tIn: 0.95 });
  tube(O, [[0, ridgeY + 0.22, -6.2], [0, ridgeY + 0.28, -3.1], [0, ridgeY + 0.22, -0.1]], T ? [0.1, 0.1, 0.1] : [0.2, 0.22, 0.2], 5, [0, ridgeY, -3]);
  // The canoe being hewn in the shed, on trestles.
  for (const z of [-4.4, -1.8]) {
    O.begin('trestle', { layer: KL.wood, kind: KIND.solid, tIn: 0.66, grounded: true, sink: 0.05 });
    for (const x of [-0.45, 0.45]) pole(O, [x, 0.0, z], [x * 0.3, 0.62, z], 0.045, 0.04, seed + 80 + z + x, Math.max(3, L.sides - 2), 2, 0.01);
  }
  canoeParts(O, C, { ...L, lod: Math.max(L.lod, 1) }, seed + 5, [0, 0.65, -3.1], false, 0.68);
  // ---- Finishing touches (1.0 - 1.04): the heron prow on the gable, the pennant pole, charms, paddles, rope coils.
  if (!T) artCard(C, 'gable heron', DECAL.prow, [0, ridgeY + 0.15, -0.2], [0, 0, 1], [0, 1, 0], 0.9, 0.9 / 1.216, 1.01);
  if (!T) {
    O.begin('pennant pole', { layer: KL.wood, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.3 });
    pole(O, [2.75, -0.3, -0.5], [2.8, 5.4, -0.5], 0.05, 0.035, seed + 90, Math.max(3, L.sides - 2), 3, 0.01);
    artCard(C, 'pennant', DECAL.pennant, [2.84, 4.95, 0.12], [0, 0, 1], [0, 1, 0], 1.3, 0.76, 1.01, { wind: 1, cols: L.lod >= 2 ? 2 : 6, rows: 2 });
  }
  if (L.lod <= 1) {
    if (!T) clothBand(C, [2.8, 4.4, -0.5], [0, 1, 0], 0.05, 0.12, L.sides + 1, 1.01);
    const charms: [number, number, number, number][] = [[0, 0.5, 0.5, 1], [0.5, 0.5, 1, 1], [0, 0, 0.5, 0.5], [0.5, 0, 1, 0.5]];
    charms.forEach((sb, k) => {
      artCard(C, 'eave charm', DECAL.charms, [-2.2 + k * 1.45, eaveY - 0.32, -0.5], [1, 0, 0], [0, 1, 0], 0.22, 0.34, 1.02, { sub: sb, wind: 0.5 });
    });
    for (const z of [-5.2, -4.6]) {
      O.begin('rope coil', { layer: KL.rope, kind: KIND.solid, tIn: 1.02 });
      lathe(O, [2.1, 0.06, z], [[0.12, 0], [0.26, 0.02], [0.27, 0.1], [0.24, 0.15], [0.12, 0.14]], 10, [2.1, 0, z]);
    }
    paddle(O, [-2.2, 0.08, -5.3], [-2.0, 1.55, -5.35], seed + 91, L, 1.02);
    paddle(O, [-1.9, 0.08, -5.35], [-1.75, 1.5, -5.4], seed + 92, L, 1.02);
    feathers(C, [1.25, deckY + 0.78, 5.6], 2, 0.22, seed + 93, L, 1.02);
    // A mooring rope from the last pile into the water.
    O.begin('mooring rope', { layer: KL.rope, kind: KIND.solid, tIn: 1.02 });
    tube(O, [[1.25, deckY + 0.5, 5.6], [1.6, deckY - 0.3, 5.9], [1.9, -0.9, 6.1]], [0.018, 0.018, 0.018], 3, [1.25, deckY, 5.6]);
  }
  // Ground: trampled earth with wood chips in and before the shed.
  trample(D, L, seed, 0, -3.0, 2.8, 3.2, 0.85);
  const flames: { p: V3; spread: number }[] = [];
  for (let k = 0; k < 24; k++) {
    const t = r(), s = r() < 0.5 ? -1 : 1;
    flames.push({ p: [s * 3 * (1 - t), eaveY + (ridgeY - eaveY) * t + 0.2, -6 + r() * 5.8], spread: Math.min(1, t * 0.5 + r() * 0.5) });
  }
  void len;
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames, hearth: [0, 1.2, -3] };
}

/** Step 16a: the Balloon Hut (R3-8): a round launch deck under a gantry holding a balloon ready to fly; a lean-to store. */
export function buildBalloonHut(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  plotStakes(O, L, seed, [[-4.3, 0, -4.3], [-4.3, 0, 4.3], [4.3, 0, 4.3], [4.3, 0, -4.3]]);
  const deckY = 0.62, deckR = 3.3;
  // ---- Footings (0 - 20 %): stones under the deck's ring of posts and the gantry's legs.
  const nPost = L.lod >= 2 ? 8 : 12;
  if (T) T.footings(O, L, { cx: 0, cz: 0, rx: deckR - 0.1, rz: deckR - 0.1, n: 2, h: deckY, hDoor: deckY, doorA: Math.PI / 2, doorHalf: 0.7 }, 17, seed, 1.1);
  else for (let k = 0; k < nPost; k++) {
    const a = (k / nPost) * Math.PI * 2;
    O.begin(`deck footing ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.02 + (0.12 * k) / nPost, grounded: true, sink: 0.1 });
    stone(O, [Math.cos(a) * (deckR - 0.2), 0.02, Math.sin(a) * (deckR - 0.2)], 0.22 + r() * 0.06, 0.15, 0.22, seed + 10 + k, L.lod >= 2 ? 0 : 1, a);
  }
  const legs: V3[] = [[-3.95, 0, -1.3], [-3.95, 0, 1.3], [3.95, 0, -1.3], [3.95, 0, 1.3]];
  legs.forEach((p, k) => {
    if (T) return T.foot(O, L, p, 0.8, 0.5, 0.15 + 0.01 * k, seed + 30 + k * 7);
    O.begin(`gantry footing ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.15 + 0.01 * k, grounded: true, sink: 0.12 });
    stone(O, [p[0], 0.03, p[2]], 0.32, 0.2, 0.32, seed + 30 + k, L.lod >= 2 ? 0 : 1, r() * 3);
  });
  // ---- Frame (20 - 50 %): deck posts and bearers; the gantry legs and crossbeam.
  for (let k = 0; k < nPost; k++) {
    const a = (k / nPost) * Math.PI * 2;
    const p: V3 = [Math.cos(a) * (deckR - 0.2), 0, Math.sin(a) * (deckR - 0.2)];
    O.begin(`deck post ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.21 + (0.1 * k) / nPost, grounded: true, sink: 0.2 });
    pole(O, [p[0], -0.2, p[2]], [p[0], deckY - 0.05, p[2]], 0.12, 0.11, seed + 40 + k, L.sides, 2, 0.01, true);
  }
  for (const z of [-1.6, 0, 1.6]) {
    O.begin('deck bearer', { layer: KL.wood, kind: KIND.solid, tIn: 0.33 });
    const hw = Math.sqrt(Math.max(0.1, deckR * deckR - z * z)) - 0.15;
    pole(O, [-hw, deckY - 0.12, z], [hw, deckY - 0.12, z], 0.09, 0.09, seed + 50 + z, L.sides, 3, 0.01);
  }
  const beamY = 9.7;
  legs.forEach((p, k) => {
    const top: V3 = [p[0] * 0.92, beamY, 0];
    O.begin(`gantry leg ${k}`, { layer: KL.pinebark, kind: KIND.carved, tIn: 0.36 + 0.02 * k, grounded: true, sink: 0.3, tint: [0.95, 0.88, 0.8] });
    pole(O, [p[0], -0.3, p[2]], top, 0.17, 0.13, seed + 60 + k, L.sides, L.lod >= 2 ? 3 : 6, 0.02);
    if (L.lod <= 1) {
      O.begin('leg lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.48 });
      lashing(O, lerp3([p[0], 0, p[2]], top, 0.35), norm(sub(top, p)), 0.16, 0.22, L.sides + 1);
    }
  });
  for (const s of [-1, 1]) {
    O.begin('gantry brace', { layer: KL.wood, kind: KIND.solid, tIn: 0.44 });
    pole(O, [s * 3.85, 3.0, -1.0], [s * 3.85, 3.0, 1.0], 0.08, 0.08, seed + 66 + s, L.sides, 2, 0.01);
  }
  O.begin('crossbeam', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.46, tint: [0.9, 0.84, 0.76] });
  pole(O, [-4.4, beamY, 0], [4.4, beamY + 0.05, 0], 0.17, 0.16, seed + 70, L.sides, 5, 0.01, true);
  if (L.lod <= 1)
    for (const s of [-1, 1]) {
      O.begin('beam lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.49 });
      lashing(O, [s * 3.63, beamY, 0], [1, 0, 0], 0.17, 0.3, L.sides + 1);
    }
  // ---- Walls (50 - 75 %): the round deck of radial planks, the ramp, the lean-to store.
  O.begin('launch deck', { layer: KL.planks, kind: KIND.solid, tIn: 0.52 });
  const segs = L.seg(36);
  surface(O, 3, segs, true, (ri, ci) => {
    const a = (ci / segs) * Math.PI * 2;
    const rr = [0.05, deckR * 0.6, deckR][ri];
    return { p: [Math.cos(a) * rr, deckY, Math.sin(a) * rr], u: a * 1.2, v: rr };
  }, (p) => [p[0], p[1] - 1, p[2]], () => [0, deckY, 0]);
  O.begin('deck rim', { layer: KL.wood, kind: KIND.solid, tIn: 0.56, tint: [0.75, 0.68, 0.6] });
  const rim: V3[] = [];
  for (let k = 0; k <= segs; k++) rim.push([Math.cos((k / segs) * Math.PI * 2) * deckR, deckY - 0.05, Math.sin((k / segs) * Math.PI * 2) * deckR]);
  tube(O, rim, rim.map(() => 0.07), 4, [0, deckY, 0]);
  // Ramp down to the front (+z).
  for (const x of [-0.55, 0.55]) {
    O.begin('ramp stringer', { layer: KL.wood, kind: KIND.solid, tIn: 0.6, grounded: true, sink: 0.05 });
    pole(O, [x, deckY - 0.05, deckR - 0.2], [x, -0.05, deckR + 1.3], 0.06, 0.06, seed + 80 + x, Math.max(3, L.sides - 1), 2, 0.01);
  }
  const nRung = L.lod >= 2 ? 4 : 8;
  for (let k = 0; k < nRung; k++) {
    const t = (k + 0.5) / nRung;
    O.begin('ramp plank', { layer: KL.planks, kind: KIND.solid, tIn: 0.62 + 0.01 * k });
    tube(O, [[-0.7, deckY - 0.02 - (deckY - 0.02) * t, deckR - 0.2 + 1.5 * t], [0.7, deckY - 0.02 - (deckY - 0.02) * t, deckR - 0.2 + 1.5 * t]], [0.05, 0.05], 4, [0, 0, deckR]);
  }
  // Lean-to store at the back left: posts, a hide roof, rolled hides and rope coils.
  const sx = -3.0, sz = -3.4;
  for (const [dx, dz, h] of [[-0.9, -0.6, 1.9], [0.9, -0.6, 1.9], [-0.9, 0.6, 1.3], [0.9, 0.6, 1.3]] as const) {
    O.begin('store post', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.64, grounded: true, sink: 0.2 });
    pole(O, [sx + dx, -0.2, sz + dz], [sx + dx, h, sz + dz], 0.06, 0.05, seed + 90 + dx + dz, Math.max(3, L.sides - 1), 2, 0.02);
  }
  C.begin('store roof', { layer: KL.hide, kind: KIND.hide, tIn: 0.7, tint: T ? T.hide : [0.9, 0.8, 0.66] });
  panel(C, [sx - 1.1, 1.95, sz - 0.7], [sx + 1.1, 1.95, sz - 0.7], 1.5, 3, 2, 0.04, 0.0, seed + 95, norm([0, 1, 0.9]));
  for (let k = 0; k < 3; k++) {
    O.begin('rolled hide', { layer: KL.envelope, kind: KIND.solid, tIn: 0.72, grounded: k === 0, tint: [1, 0.95, 0.88] });
    tube(O, [[sx - 0.7, 0.12 + k * 0.27, sz - 0.25], [sx + 0.7, 0.12 + k * 0.27, sz - 0.25]], [0.14, 0.14], L.lod >= 2 ? 5 : 8, [sx, 0, sz], true);
  }
  for (const dx of [-0.5, 0.4]) {
    O.begin('rope coil', { layer: KL.rope, kind: KIND.solid, tIn: 0.74, grounded: true });
    lathe(O, [sx + dx, -0.03, sz + 0.4], [[0.12, 0], [0.28, 0.02], [0.29, 0.12], [0.26, 0.18], [0.12, 0.17]], 10, [sx + dx, 0, sz + 0.4]);
  }
  // ---- Roof stage (75 - 100 %): the balloon itself, held by ropes from the crossbeam, its gondola on the deck.
  envelope(O, C, L, seed + 7, 0, 5.85, 0, 0.82, 0.78, 0.25, true); // step 108: dyed gores here too
  basket(O, C, L, seed + 7, [0, deckY, 0], 5.85 / 0.82 * 0.82 + 0.3, 0.86);
  for (const x of [-1.6, 1.6]) {
    O.begin('holding rope', { layer: KL.rope, kind: KIND.solid, tIn: 0.8 });
    tube(O, [[x * 1.6, beamY - 0.1, 0], [x, 8.6, 0], [x * 0.5, 8.95, 0]], [0.022, 0.022, 0.022], 3, [x, beamY, 0]);
  }
  // ---- Finishing touches: the skull on the crossbeam, dyed streamers, charms.
  if (T) {
    T.emblem(O, C, L, [0, beamY + 0.5, 0.26], 1.5, 0.25, 1.01, seed);
    // Its cloths over the crossbeam either side, and locks along it.
    for (const s of [-1, 1]) {
      for (const x of [1.75, 2.85]) T.hang(C, L, 'skirt', [s * x, beamY + 0.17, 0.2], [0, 0, 1], 1.1, 1.15, 0.6);
      T.fringe(C, L, (u) => [(u - 0.5) * 6.8, beamY + 0.16, s * 0.18], 6.8, [0, 0, s], 0.5, seed + s);
    }
  } else skull(O, [0, beamY + 0.12, 0.18], [0, 0, 1], 1.3, 1.01, L.lod >= 2 ? 0 : 1);
  if (L.lod <= 1) {
    for (const s of [-1, 1]) {
      C.begin('streamer', { layer: KL.hide, kind: KIND.cloth, tIn: 1.01 });
      panel(C, [s * 3.95, beamY - 0.2, 0.18], [s * 3.95 + 0.22, beamY - 0.25, 0.18], 2.6, 1, 4, 0.05, 0.25, seed + 100 + s, [0, 0, 1]);
      clothBand(C, [s * 3.62, 4.5, 0.75], norm([0, 1, -0.12]), 0.17, 0.22, L.sides + 1, 1.01);
    }
    if (!T) artCard(C, 'gantry pennant', DECAL.pennant, [-4.0, 6.3, 1.4], [0, 0, 1], [0, 1, 0], 1.1, 0.64, 1.02, { wind: 1, cols: 4, rows: 2 });
    feathers(C, [3.9, 7.2, 0.9], 3, 0.25, seed + 110, L, 1.02);
  }
  if (T) T.banner(O, C, L, [3.3, 0, 3.75], 5.6, seed + 120);
  else tribeBanner(O, C, L, seed + 120, [3.6, 0, 3.7], [0, 0, 1], { h: 5.6, w: 1.0, drop: 2.4 });
  trample(D, L, seed, 0, 0.6, 4.2, 4.4, 0.9);
  const flames: { p: V3; spread: number }[] = [];
  for (let k = 0; k < 24; k++) {
    const a = r() * Math.PI * 2, s = r();
    flames.push({ p: [Math.cos(a) * 2.6 * s, 5.85 - 2.4 + r() * 5, Math.sin(a) * 3.0 * s], spread: Math.min(1, s * 0.5 + r() * 0.5) });
  }
  void cross;
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames, hearth: [0, deckY + 0.5, 0] };
}
