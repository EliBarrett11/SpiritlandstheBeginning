/**
 * The building kit (step 6b): parts built in code with seeded variation, and the Hut assembled from them in its
 * three sizes. Pure geometry (no GPU, no three.js), so tests can measure it.
 *
 * Local frame of a building: y up, +z the way the door looks, x = y x z (to the right, looking out of the door).
 * The origin is the middle of the footprint on the levelled plot (2 x 4 cells: x -3..3 m, z -6..6 m).
 *
 * Every vertex carries when it appears and goes in build progress (0..1; finished buildings draw at 1.06, so the
 * finishing touches with tIn 1.0..1.04 come last), a pivot it grows from (a short settle, never a pop), a kind
 * the shader uses (thatch, wall, cloth...), a texture layer and a tint (baked decals: soot, mud splash, wear).
 */

import { CAMPFIRE_LAYOUT, CIRCLE_LAYOUT, circleStones } from '../sim/gathering';
import type { Dress } from './tribeDress';
import { buildEmberLodge, buildShadeLodge, buildShieldLodge, buildTower, buildTruthLodge } from './lodgeKit';
import { buildBalloon, buildBalloonHut, buildCanoe, buildDock } from './vesselKit';
import { buildBerryYard, buildFishhouse, buildHuntYard, buildInWares, buildMarket, buildOwnWares, buildStorehouse, buildStoreLogs, setPlainHome } from './storeKit';

/** Texture layers of public/textures/kit-*.bc* (tools/textures.mjs kit writes them in this order). */
export const KL = { thatch: 0, hide: 1, wattle: 2, daub: 3, wood: 4, rope: 5, carved: 6, turf: 7, pinebark: 8, birchbark: 9, stone: 10, basket: 11, canoe: 12, envelope: 13, planks: 14 } as const;
export const KIT_LAYER_NAMES = ['thatch', 'hide', 'wattle', 'daub', 'wood', 'rope', 'carved', 'turf', 'pinebark', 'birchbark', 'boulder', 'basket', 'canoe', 'envelope', 'planks'] as const;
/** Step 16a: the painted and carved pieces of art batch T8 in public/textures/kit-decals.png (KIND.art parts name one by
 *  their layer). Their uv runs 0..1 over the piece (u left to right, v bottom to top as painted). */
export const DECAL = { canoePaint: 0, balloonSign: 1, pennant: 2, prow: 3, charms: 4 } as const;

/** What the shader does with a vertex. */
export const KIND = {
  /** Plain textured part (wood, stone, rope, bark, clay). */
  solid: 0,
  /** The thatch core shell (scorches and chars). */
  shell: 1,
  /** A thatch course: strand card band with a ragged lower edge (cut-out). b.w = metres from the ragged edge. */
  card: 2,
  /** Daub over wattle: patches fall off showing the wattle (more with damage). b.w = when the daub goes on. */
  wall: 3,
  /** Dyed cloth (door hanging, banner): moves in the wind, tears with damage (cut-out). */
  cloth: 4,
  /** Carved wood with tribe dye in the recesses. */
  carved: 5,
  /** Firelight seen through the door and smoke hole (glows at night). */
  glow: 6,
  /** The dark inside (floor, behind the door). */
  dark: 7,
  /** Ash on the ground: only after the building is destroyed (cut-out, fades). */
  ash: 8,
  /** Undyed hide on racks: moves a little in the wind, tears with damage (cut-out). */
  hide: 9,
  /** Embers in the hearth. */
  ember: 10,
  /** Soft contact shadow on the ground round the wall foot (transparent decal). b.w = darkness 0..1. */
  contact: 11,
  /** Step 8: carved grooves that glow turquoise at dusk and night, pulsing slowly (the Spirit Circle only). b.w = strength. */
  spirit: 12,
  /** Step 8: the ash bed under a fire (decal, always there; glowing specks near the middle). b.w = cover 0..1. */
  ashBed: 13,
  /** Step 8: packed, trampled earth with footprints (decal). b.w = cover 0..1. */
  trample: 14,
  /** Step 10a: hide painted with spirals and a wave band in the tribe dye (the Truthsinger lodge, its drum). */
  painted: 15,
  /** Step 16a: a T8 art piece from the decal atlas (its layer is the DECAL id; uv 0..1 over the piece; alpha-cut;
   *  red paint takes the tribe dye; c.w = wind weight, for the pennant). */
  art: 16,
  /** Step 108: dyed cloth painted with the tribe's sign and a border (uv 0..1 over the piece, b.w = height / width). */
  sign: 17,
} as const;

export const DOOR_H = 1.8;
export const DOOR_W = 0.9;
/** Finished buildings draw at this progress (finishing touches appear between 1.0 and 1.04). */
export const FINISHED_P = 1.06;

export type V3 = [number, number, number];

/** Seeded random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Small smooth 1D/2D value noise for shapes (deterministic). */
function hashN(i: number, j: number, s: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x: number, y: number, s = 0): number {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hashN(i, j, s), b = hashN(i + 1, j, s), c = hashN(i, j + 1, s), d = hashN(i + 1, j + 1, s);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

/** One part: what tests check (grounded parts must sink into the ground) and where effects attach. */
export interface PartInfo {
  name: string;
  /** Stands on the ground (footings, posts, stakes, walls, props): its base must be below the ground. */
  grounded: boolean;
  /** For footing stones and structural posts: how deep the design sinks it (m). */
  sink: number;
  /** Lowest vertices (local), for the floating test. */
  base: V3[];
  minY: number;
}

/** Vertex streams of one draw. */
export interface KitGeometry {
  position: Float32Array;
  normal: Float32Array;
  tangent: Float32Array;
  uv: Float32Array;
  /** layer, kind, tIn, tOut */
  a: Float32Array;
  /** pivot x, y, z, extra (card: metres from the ragged edge; wall: when the daub goes on; else 1) */
  b: Float32Array;
  /** tint r, g, b, extra (cloth/hide: wind weight; wall: paint weight; thatch: fire spread 0..1) */
  c: Float32Array;
  index: Uint32Array;
  triangles: number;
}

interface PartState {
  layer: number;
  kind: number;
  tIn: number;
  tOut: number;
  tint: V3;
  extraB: number;
  extraC: number;
}

/** Accumulates the vertices of one draw. */
export class Builder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly tan: number[] = [];
  readonly uv: number[] = [];
  readonly a: number[] = [];
  readonly b: number[] = [];
  readonly c: number[] = [];
  readonly idx: number[] = [];
  s: PartState = { layer: 0, kind: 0, tIn: -1, tOut: 9, tint: [1, 1, 1], extraB: 1, extraC: 0 };
  private part: PartInfo | null = null;
  constructor(readonly parts: PartInfo[]) {}

  /** Starts a part. Following vertices use these settings. */
  begin(name: string, o: Partial<PartState> & { grounded?: boolean; sink?: number } = {}): void {
    this.s = { layer: o.layer ?? 0, kind: o.kind ?? KIND.solid, tIn: o.tIn ?? -1, tOut: o.tOut ?? 9, tint: o.tint ?? [1, 1, 1], extraB: o.extraB ?? 1, extraC: o.extraC ?? 0 };
    this.part = { name, grounded: o.grounded ?? false, sink: o.sink ?? 0, base: [], minY: Infinity };
    this.parts.push(this.part);
  }

  get count(): number {
    return this.pos.length / 3;
  }

  /** Adds a vertex; tint and extras may be overridden per vertex. */
  v(p: V3, n: V3, t: V3, u: number, w: number, pivot: V3, eb?: number, ec?: number, tint?: V3): number {
    const s = this.s;
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.tan.push(t[0], t[1], t[2]);
    this.uv.push(u, w);
    this.a.push(s.layer, s.kind, s.tIn, s.tOut);
    this.b.push(pivot[0], pivot[1], pivot[2], eb ?? s.extraB);
    const tt = tint ?? s.tint;
    this.c.push(tt[0], tt[1], tt[2], ec ?? s.extraC);
    const part = this.part;
    if (part) {
      // Base: the vertices within 1.5 cm of the part's lowest point (the floating test checks each of them).
      if (p[1] < part.minY) {
        part.minY = p[1];
        part.base = part.base.filter((q) => q[1] < p[1] + 0.015);
      }
      if (p[1] < part.minY + 0.015 && part.base.length < 64) part.base.push([p[0], p[1], p[2]]);
    }
    return this.count - 1;
  }

  /** Triangle, wound so its face normal agrees with its vertices' normals. */
  tri(i: number, j: number, k: number): void {
    const P = this.pos, N = this.nrm;
    const ax = P[j * 3] - P[i * 3], ay = P[j * 3 + 1] - P[i * 3 + 1], az = P[j * 3 + 2] - P[i * 3 + 2];
    const bx = P[k * 3] - P[i * 3], by = P[k * 3 + 1] - P[i * 3 + 1], bz = P[k * 3 + 2] - P[i * 3 + 2];
    const fx = ay * bz - az * by, fy = az * bx - ax * bz, fz = ax * by - ay * bx;
    const nx = N[i * 3] + N[j * 3] + N[k * 3], ny = N[i * 3 + 1] + N[j * 3 + 1] + N[k * 3 + 1], nz = N[i * 3 + 2] + N[j * 3 + 2] + N[k * 3 + 2];
    if (fx * nx + fy * ny + fz * nz < 0) this.idx.push(i, k, j);
    else this.idx.push(i, j, k);
  }

  /** Re-tints vertices from index `from` on: f(position, normal, tint) returns the new tint. */
  retint(from: number, f: (p: V3, n: V3, t: V3) => V3): void {
    for (let i = from; i < this.count; i++) {
      const t = f([this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]], [this.nrm[i * 3], this.nrm[i * 3 + 1], this.nrm[i * 3 + 2]], [this.c[i * 4], this.c[i * 4 + 1], this.c[i * 4 + 2]]);
      this.c[i * 4] = t[0];
      this.c[i * 4 + 1] = t[1];
      this.c[i * 4 + 2] = t[2];
    }
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  build(): KitGeometry {
    return {
      position: new Float32Array(this.pos),
      normal: new Float32Array(this.nrm),
      tangent: new Float32Array(this.tan),
      uv: new Float32Array(this.uv),
      a: new Float32Array(this.a),
      b: new Float32Array(this.b),
      c: new Float32Array(this.c),
      index: new Uint32Array(this.idx),
      triangles: this.idx.length / 3,
    };
  }
}

// ---------------------------------------------------------------- primitives

/**
 * A grid surface: rows x cols points from fn(r, c). Normals from neighbours, oriented away from `inside(p)`;
 * tangent along the columns (u). closed: the last column joins the first. pivot(r, c) for the settle animation.
 */
export function surface(
  B: Builder, rows: number, cols: number, closed: boolean,
  fn: (r: number, c: number) => { p: V3; u: number; v: number; eb?: number; ec?: number; tint?: V3 },
  inside: (p: V3) => V3,
  pivot: (r: number, c: number, p: V3) => V3,
): void {
  const P: { p: V3; u: number; v: number; eb?: number; ec?: number; tint?: V3 }[][] = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push(fn(r, c));
    P.push(row);
  }
  const ids: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      const cp = closed ? (c + 1) % cols : Math.min(cols - 1, c + 1);
      const cm = closed ? (c - 1 + cols) % cols : Math.max(0, c - 1);
      const rp = Math.min(rows - 1, r + 1), rm = Math.max(0, r - 1);
      const du = sub(P[r][cp].p, P[r][cm].p);
      const dv = sub(P[rp][c].p, P[rm][c].p);
      let n = norm(cross(du, dv));
      const out = sub(P[r][c].p, inside(P[r][c].p));
      // (The middle of a disc, where a whole row is one point, faces out: it had no normal and drew black.)
      const flat = len(du) < 1e-9;
      if (flat) n = norm(out);
      if (dot(n, out) < 0) n = mul(n, -1);
      const q = P[r][c];
      row.push(B.v(q.p, n, flat ? perp(n)[0] : norm(du), q.u, q.v, pivot(r, c, q.p), q.eb, q.ec, q.tint));
    }
    ids.push(row);
  }
  const cEnd = closed ? cols : cols - 1;
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cEnd; c++) {
      const c1 = (c + 1) % cols;
      B.quad(ids[r][c], ids[r][c1], ids[r + 1][c1], ids[r + 1][c]);
    }
}

/** A frame (two unit vectors) perpendicular to direction d. */
export function perp(d: V3): [V3, V3] {
  const ref: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e1 = norm(cross(ref, d));
  return [e1, cross(d, e1)];
}

/**
 * A tube along a polyline (posts, poles, logs, ropes): radius per point, `sides` around. u = around (metres),
 * v = along (metres): wood grain and bark run along the tube. caps: flat end caps (log ends).
 */
export function tube(B: Builder, pts: V3[], radii: number[], sides: number, pivot: V3, caps = false, uScale = 1, roughen = 0, seed = 0): void {
  const n = pts.length;
  let along = 0;
  const rings: number[][] = [];
  let [e1, e2] = perp(norm(sub(pts[1], pts[0])));
  for (let k = 0; k < n; k++) {
    const d = norm(sub(pts[Math.min(n - 1, k + 1)], pts[Math.max(0, k - 1)]));
    // Parallel transport of the frame.
    e1 = norm(sub(e1, mul(d, dot(e1, d))));
    e2 = cross(d, e1);
    if (k > 0) along += len(sub(pts[k], pts[k - 1]));
    const ring: number[] = [];
    for (let s = 0; s <= sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const cs = Math.cos(ang), sn = Math.sin(ang);
      const dirOut = add(mul(e1, cs), mul(e2, sn));
      // Axe marks and knots: a little bumpiness on worked logs.
      const bump = roughen ? 1 + roughen * (noise2(ang * 1.3 + seed, along * 3.1, seed) - 0.5) : 1;
      const p = add(pts[k], mul(dirOut, radii[k] * bump));
      ring.push(B.v(p, dirOut, cross(d, dirOut), (ang * radii[k] * uScale), along, pivot));
    }
    rings.push(ring);
  }
  for (let k = 0; k < n - 1; k++) for (let s = 0; s < sides; s++) B.quad(rings[k][s], rings[k][s + 1], rings[k + 1][s + 1], rings[k + 1][s]);
  if (caps) {
    for (const end of [0, n - 1]) {
      const d = norm(sub(pts[end === 0 ? 0 : n - 1], pts[end === 0 ? 1 : n - 2]));
      const [c1] = perp(d);
      const centre = B.v(pts[end], d, c1, 0, 0, pivot);
      const ring: number[] = [];
      for (let s = 0; s <= sides; s++) {
        const ang = (s / sides) * Math.PI * 2;
        const [f1, f2] = perp(d);
        const p = add(pts[end], mul(add(mul(f1, Math.cos(ang)), mul(f2, Math.sin(ang))), radii[end] * 0.97));
        ring.push(B.v(p, d, c1, Math.cos(ang) * radii[end], Math.sin(ang) * radii[end], pivot));
      }
      for (let s = 0; s < sides; s++) B.tri(centre, ring[s], ring[s + 1]);
    }
  }
}

/** A slightly crooked log from a to b (posts, poles, rafters): bends and taper from the seed. */
export function crookedPoints(a: V3, b: V3, seed: number, bend: number, segs: number): V3[] {
  const r = rng(seed);
  const d = sub(b, a);
  const [e1, e2] = perp(norm(d));
  const k1 = (r() - 0.5) * 2 * bend, k2 = (r() - 0.5) * 2 * bend, k3 = (r() - 0.5) * bend;
  const out: V3[] = [];
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const w = Math.sin(t * Math.PI);
    const w2 = Math.sin(t * Math.PI * 2);
    out.push(add(add(a, mul(d, t)), add(mul(e1, k1 * w + k3 * w2), mul(e2, k2 * w))));
  }
  return out;
}

/** A pole: crooked log with taper. */
export function pole(B: Builder, a: V3, b: V3, r0: number, r1: number, seed: number, sides: number, segs: number, bend = 0.04, caps = false): void {
  const pts = crookedPoints(a, b, seed, bend * len(sub(b, a)) * 0.5, segs);
  tube(B, pts, pts.map((_, k) => r0 + (r1 - r0) * (k / (pts.length - 1))), sides, a, caps, 1, 0.18, seed);
}

/** A rope lashing: a short sleeve of wraps round a pole at p along direction d (rope strands wrap round it). */
export function lashing(B: Builder, p: V3, d: V3, poleR: number, height: number, sides: number): void {
  const dn = norm(d);
  const a = sub(p, mul(dn, height / 2)), b = add(p, mul(dn, height / 2));
  const r = poleR + 0.012;
  tube(B, [a, lerp3(a, b, 0.5), b], [r * 0.96, r * 1.04, r * 0.96], sides, p);
}

/** A surface of revolution about the y axis at `at`: profile [r, y] from bottom to top. u around, v along. */
export function lathe(B: Builder, at: V3, profile: [number, number][], segs: number, pivot: V3, tintFn?: (y: number) => V3): void {
  surface(
    B, profile.length, segs, true,
    (r, c) => {
      const ang = (c / segs) * Math.PI * 2;
      const [rad, y] = profile[r];
      let v = 0;
      for (let k = 1; k <= r; k++) v += Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]);
      return { p: [at[0] + Math.cos(ang) * rad, at[1] + y, at[2] + Math.sin(ang) * rad], u: ang * 0.15, v, tint: tintFn ? tintFn(y) : undefined };
    },
    (p) => [at[0], p[1], at[2]],
    () => pivot,
  );
}

/** Icosphere-based rough stone: centre, radii (x, y, z), sunk into the ground. Detail 0 (20 faces) or 1 (80). */
export function stone(B: Builder, c: V3, rx: number, ry: number, rz: number, seed: number, detail: number, yaw: number): void {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts: V3[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((v) => norm(v as V3));
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) {
    const mid = new Map<string, number>();
    const m = (a: number, b: number): number => {
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      let i = mid.get(k);
      if (i === undefined) {
        i = verts.length;
        verts.push(norm(lerp3(verts[a], verts[b], 0.5)));
        mid.set(k, i);
      }
      return i;
    };
    const nf: number[][] = [];
    for (const [a, b, cc] of faces) {
      const ab = m(a, b), bc = m(b, cc), ca = m(cc, a);
      nf.push([a, ab, ca], [b, bc, ab], [cc, ca, bc], [ab, bc, ca]);
    }
    faces = nf;
  }
  const r = rng(seed);
  const o1 = r() * 10, o2 = r() * 10;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  verts = verts.map((v) => {
    const k = 0.78 + 0.3 * noise2(v[0] * 1.7 + o1, v[2] * 1.7 + v[1] * 0.9 + o2, seed);
    // Flattish base and top (river and field stones).
    const flat = v[1] < -0.35 ? 0.75 : v[1] > 0.6 ? 0.88 : 1;
    const x = v[0] * rx * k, z = v[2] * rz * k;
    return [c[0] + x * cy - z * sy, c[1] + v[1] * ry * k * flat, c[2] + x * sy + z * cy] as V3;
  });
  const ids = verts.map((p) => {
    const n = norm(sub(p, c));
    return B.v(p, n, perp(n)[0], (p[0] + p[2]) * 1.1, p[1] * 1.1, c);
  });
  for (const [a, b, cc] of faces) B.tri(ids[a], ids[b], ids[cc]);
}

/** A hanging panel (cloth, hide): top edge from tl to tr, hanging `drop` m down. Wind weight grows downwards. */
export function panel(B: Builder, tl: V3, tr: V3, drop: number, cols: number, rows: number, sag: number, flare: number, seed: number, normalOut: V3): void {
  const r = rng(seed);
  const ph = r() * 6;
  surface(
    B, rows + 1, cols + 1, false,
    (ri, c) => {
      const t = c / cols, v = ri / rows;
      const top = lerp3(tl, tr, t);
      const bottomShift = (Math.sin(t * Math.PI) * sag + (r() - 0.5) * 0.01) * v;
      const p: V3 = [top[0] + normalOut[0] * (bottomShift + flare * v * v), top[1] - drop * v + Math.sin(t * 3 + ph) * 0.015 * v, top[2] + normalOut[2] * (bottomShift + flare * v * v)];
      return { p, u: t * len(sub(tr, tl)), v: v * drop, ec: v * v };
    },
    (p) => sub(p, normalOut),
    (_r, c) => lerp3(tl, tr, c / cols),
  );
}

// ---------------------------------------------------------------- step 108: the tribe's colours, where the camera looks

/** A cloth painted with the tribe's sign: pt(x, y) for x, y 0..1 across (left to right as seen) and up it. */
export function signCloth(B: Builder, name: string, tIn: number, aspect: number, cols: number, rows: number, wind: number, inside: (p: V3) => V3, pt: (x: number, y: number) => V3): void {
  B.begin(name, { layer: KL.hide, kind: KIND.sign, tIn, extraB: aspect });
  const pivot = pt(0.5, 1);
  surface(B, rows + 1, cols + 1, false, (ri, ci) => {
    const x = ci / cols, y = 1 - ri / rows;
    return { p: pt(x, y), u: x, v: y, eb: aspect, ec: wind * (1 - y) * (1 - y) };
  }, inside, () => pivot);
}

/** A tall banner: a pole with a crossbar and a long dyed cloth with the tribe's sign, facing `out`. at: its foot. */
export function tribeBanner(O: Builder, C: Builder, L: LodOpts, seed: number, at: V3, out: V3, o: { h: number; w: number; drop: number; tIn?: number; foot?: number }): void {
  const tIn = o.tIn ?? 1.01;
  const n = norm(out), side = norm(cross([0, 1, 0], n));
  const foot = o.foot ?? 0;
  O.begin('banner pole', { layer: KL.wood, kind: KIND.solid, tIn, grounded: foot === 0, sink: foot === 0 ? 0.28 : 0, tint: [0.92, 0.86, 0.78] });
  pole(O, add(at, [0, foot - 0.28, 0]), add(at, [0, o.h, 0]), 0.065, 0.045, seed, Math.max(3, L.sides), L.lod >= 2 ? 1 : 4, 0.01, true);
  const barY = o.h - 0.22;
  O.begin('banner bar', { layer: KL.wood, kind: KIND.solid, tIn });
  const bar = add(at, add(mul(n, 0.07), [0, barY, 0]));
  pole(O, add(bar, mul(side, -o.w * 0.58)), add(bar, mul(side, o.w * 0.58)), 0.035, 0.035, seed + 1, Math.max(3, L.sides - 2), 1, 0);
  if (L.lod <= 1) {
    O.begin('banner lashing', { layer: KL.rope, kind: KIND.solid, tIn });
    lashing(O, add(at, [0, barY, 0]), [0, 1, 0], 0.065, 0.12, L.sides);
  }
  const top = add(at, add(mul(n, 0.12), [0, barY - 0.02, 0]));
  signCloth(C, 'banner', tIn + 0.005, o.drop / o.w, L.lod >= 2 ? 2 : 5, L.lod >= 2 ? 3 : 8, 0.8, (p) => sub(p, n),
    (x, y) => add(add(top, mul(side, (x - 0.5) * o.w)), add([0, -(1 - y) * o.drop, 0], mul(n, 0.05 * Math.sin(x * 5 + seed) * (1 - y)))));
}

/** A dyed skirt round a roof's top, its lower edge cut in points: pt(s, a) on the roof, s from the edge s0 to the top s1. */
export function roofSkirt(B: Builder, L: LodOpts, tIn: number, circ: number, s0: number, s1: number, points: number, inside: V3, pt: (s: number, a: number) => V3): void {
  B.begin('dyed roof skirt', { layer: KL.hide, kind: KIND.cloth, tIn });
  const per = L.lod >= 2 ? 2 : 4;
  const n = points * per;
  const rows = L.lod >= 2 ? 2 : 3;
  surface(B, rows + 1, n + 1, false, (ri, ci) => {
    const a = (ci / n) * Math.PI * 2;
    const saw = 1 - Math.abs(((ci % per) / per) * 2 - 1);
    const t = ri / rows;
    const s = s1 + (s0 + (s1 - s0) * 0.34 * saw - s1) * t;
    return { p: pt(s, a), u: (ci / n) * circ, v: t * 0.7 };
  }, (p) => [inside[0], Math.min(p[1] - 1, inside[1]), inside[2]], () => inside);
}

/** A dyed runner laid over a ridge along z from z0 to z1, both long edges cut in points: pt(side, d, z), d = 0 on the
 *  ridge .. 1 at the runner's edge. With the tribe's sign on a longer cloth down each slope at zSign. */
export function ridgeRunner(B: Builder, L: LodOpts, tIn: number, z0: number, z1: number, zSign: number, signW: number, pt: (side: number, d: number, z: number) => V3): void {
  B.begin('dyed ridge runner', { layer: KL.hide, kind: KIND.cloth, tIn });
  const per = L.lod >= 2 ? 2 : 4;
  const n = Math.max(2, Math.round((z1 - z0) / 0.8)) * per;
  const half = L.lod >= 2 ? 1 : 3;
  surface(B, half * 2 + 1, n + 1, false, (ri, ci) => {
    const q = ri / half - 1;
    const saw = Math.abs(((ci % per) / per) * 2 - 1);
    const z = z0 + ((z1 - z0) * ci) / n;
    return { p: pt(Math.sign(q) || 1, Math.abs(q) * (0.68 + 0.32 * saw), z), u: z, v: 0.35 + Math.abs(q) * 0.6 };
  }, (p) => [0, p[1] - 3, p[2]], (_ri, ci) => pt(1, 0, z0 + ((z1 - z0) * ci) / n));
  for (const side of [-1, 1]) {
    signCloth(B, 'roof sign', tIn + 0.005, 1, L.lod >= 2 ? 2 : 6, L.lod >= 2 ? 2 : 6, 0, (p) => [0, p[1] - 3, p[2]],
      // (Seen from outside, the slope's top up: to the right is -z on the +x side.)
      (x, y) => { const p = pt(side, 0.35 + (1 - y) * 1.9, zSign - side * (x - 0.5) * signW); return [p[0] + side * 0.02, p[1] + 0.03, p[2]]; });
  }
}

/** The skirt and two signs (over the door and at the back) for a round thatched roof. */
export function roundRoofColours(B: Builder, L: LodOpts, R: RoofSpec, tIn: number, o: { s0: number; s1: number; out: number; sign: number; signS: number; signAt?: readonly number[] }): void {
  const inside: V3 = [R.cx, R.ye, R.cz];
  roofSkirt(B, L, tIn, 6, o.s0, o.s1, 12, inside, (s, a) => roofPoint(R, s, a, o.out));
  for (const at of o.signAt ?? [R.doorA, R.doorA + Math.PI]) {
    // Its height along the slope and its width round the roof, both o.sign metres.
    const mid = roofPoint(R, o.signS, at), up = roofPoint(R, o.signS + 0.05, at);
    const ds = (o.sign / Math.max(0.1, len(sub(up, mid)))) * 0.05;
    signCloth(B, 'roof sign', tIn + 0.005, 1, L.lod >= 2 ? 2 : 6, L.lod >= 2 ? 2 : 6, 0, (p) => [inside[0], p[1] - 2, inside[2]], (x, y) => {
      const s = o.signS + (y - 0.5) * ds;
      const c = roofPoint(R, s, at), rr = Math.max(0.3, Math.hypot(c[0] - R.cx, c[2] - R.cz));
      return roofPoint(R, s, at - ((x - 0.5) * o.sign) / rr, o.out + 0.03);
    });
  }
}

// ---------------------------------------------------------------- thatch roofs

/**
 * A thatched roof over an oval or a long room, as closed contour rings (no card has a side edge).
 * The roof surface P(s, a): s = 0 at the eave .. 1 at the top, a = angle round (0 = +x, pi/2 = +z, the door).
 */
export interface RoofSpec {
  cx: number;
  cz: number;
  /** Eave semi-axes (m) across (x) and along (z). */
  ax: number;
  az: number;
  /** Superellipse exponent of the contours (2 = oval, higher = squarer). */
  n: number;
  /** Eave height and top height. */
  ye: number;
  top: number;
  /** Size of the top (smoke hole radius for a dome; for a ridge: half length along z, and ~0 across). */
  topX: number;
  topZ: number;
  /** Lift of the eave over the door (m), at angle doorA, angular half-width doorW. */
  doorLift: number;
  doorA: number;
  doorW: number;
  /** Profile powers: horizontal shrink (cos^kp) and rise (sin^yp). */
  kp: number;
  yp: number;
  /** Longhouse: the ridge runs right to the door end (front half keeps its full length), cut off by a gable at z. */
  gableZ?: number;
  /** 0 = straight slopes (a cone or a pitched roof) .. 1 = a round dome; thatch sits in between. */
  round: number;
  /** Lumps over the whole roof (m): thatch is never a perfect shell. */
  lumps: number;
  seed: number;
}

export function angDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

export function roofPoint(R: RoofSpec, s: number, a: number, out = 0): V3 {
  const sc = Math.min(1, Math.max(-0.2, s));
  const phi = sc * (Math.PI / 2);
  const c0 = Math.cos(phi), s0 = Math.sin(phi);
  // Blend a straight slope with the round profile.
  const c = (1 - R.round) * (1 - sc) + R.round * c0, sn = (1 - R.round) * sc + R.round * s0;
  const kc = Math.sign(c) * Math.pow(Math.abs(c), R.kp);
  const kx = R.topX / R.ax + (1 - R.topX / R.ax) * kc;
  const ca = Math.cos(a), sa = Math.sin(a);
  const kz = R.gableZ !== undefined && sa > 0 ? 1 : R.topZ / R.az + (1 - R.topZ / R.az) * kc;
  const e = 2 / R.n;
  const sx = Math.sign(ca) * Math.pow(Math.abs(ca), e), sz = Math.sign(sa) * Math.pow(Math.abs(sa), e);
  const lift = R.doorLift === 0 ? 0 : R.doorLift * Math.exp(-((angDiff(a, R.doorA) / R.doorW) ** 2)) * (1 - Math.max(0, s)) ** 2;
  const rise = Math.sign(sn) * Math.pow(Math.abs(sn), R.yp);
  let p: V3 = [R.cx + R.ax * kx * sx, R.ye + lift + (R.top - R.ye) * rise, R.cz + R.az * kz * sz];
  if (s < 0) {
    // Below the eave: carry on down the eave's slope (the hanging straw ends).
    const p0 = roofPoint(R, 0, a), p1 = roofPoint(R, 0.02, a);
    p = add(p0, mul(sub(p0, p1), -s / 0.02));
  }
  const lump = R.lumps === 0 ? 0 : R.lumps * (noise2(p[0] * 0.9 + R.seed, p[2] * 0.9 + p[1] * 0.6, R.seed) - 0.5) * 2 * (1 - 0.6 * Math.max(0, sc));
  const o = out + lump;
  if (o !== 0 && s >= -0.2) p = add(p, mul(roofNormalFlat(R, s, a), o));
  if (R.gableZ !== undefined && p[2] > R.gableZ) p[2] = R.gableZ;
  return p;
}

/**
 * Angle round the roof of column c of a contour ring at height s. Closed rings go all the way round; a gable roof's
 * rings are open, running from one side of the gable cut round the back to the other.
 */
function ringA(R: RoofSpec, s: number, c: number, segs: number): number {
  if (R.gableZ === undefined) return (c / segs) * Math.PI * 2;
  const tau = gableTau(R, Math.max(-0.1, s));
  return R.doorA + tau + ((Math.PI * 2 - 2 * tau) * c) / segs;
}

/** Step 107: answers per roof, by height: whole rings of the thatch ask for the same height again and again. (A roof
 *  whose numbers have changed since starts afresh.) */
function perHeight(f: (R: RoofSpec, s: number) => number): (R: RoofSpec, s: number) => number {
  const known = new WeakMap<RoofSpec, { of: RoofSpec; at: Map<number, number> }>();
  return (R, s) => {
    let k = known.get(R);
    if (!k || (Object.keys(R) as (keyof RoofSpec)[]).some((n) => k!.of[n] !== R[n])) known.set(R, (k = { of: { ...R }, at: new Map() }));
    let v = k.at.get(s);
    if (v === undefined) k.at.set(s, (v = f(R, s)));
    return v;
  };
}

/** Half-angle (round the contour from the door direction) cut away by the gable at height s. */
const gableTau = perHeight((R, s) => {
  // Bisection on the angle from the side (a = 0) to the door (pi/2): where the uncut contour meets the gable plane.
  const z = (a: number): number => {
    const g = R.gableZ;
    R.gableZ = Infinity;
    const v = roofPoint(R, s, a)[2];
    R.gableZ = g;
    return v;
  };
  const zg = R.gableZ!;
  if (z(R.doorA) <= zg) return 0;
  let lo = R.doorA - Math.PI / 2, hi = R.doorA;
  if (z(lo) >= zg) return Math.PI / 2;
  for (let k = 0; k < 30; k++) {
    const m = (lo + hi) / 2;
    if (z(m) < zg) lo = m;
    else hi = m;
  }
  return R.doorA - lo;
});

/** The gable's outline: points (x, y) of the roof's cut at the gable plane from the eave (s = 0) to the ridge. */
export function gableOutline(R: RoofSpec, n: number, out = 0): V3[] {
  const pts: V3[] = [];
  for (let k = 0; k <= n; k++) {
    const s = -0.06 + (1.06 * k) / n;
    pts.push(roofPoint(R, s, R.doorA - gableTau(R, s), out));
  }
  return pts;
}

/** Roof normal without the lumps (the lumps push along it). */
function roofNormalFlat(R: RoofSpec, s: number, a: number): V3 {
  const l = R.lumps;
  R.lumps = 0;
  const n = roofNormal(R, s, a);
  R.lumps = l;
  return n;
}

export function roofNormal(R: RoofSpec, s: number, a: number): V3 {
  const ds = 0.01, da = 0.01;
  const ps = sub(roofPoint(R, Math.min(1, s + ds), a), roofPoint(R, Math.max(-0.2, s - ds), a));
  const pa = sub(roofPoint(R, s, a + da), roofPoint(R, s, a - da));
  let n = norm(cross(pa, ps));
  let turn = n[1] < -0.2;
  if (!turn) {
    const p = roofPoint(R, s, a);
    turn = dot(n, [p[0] - R.cx, 0, p[2] - R.cz]) < 0;
  }
  if (turn) n = mul(n, -1);
  return n;
}

/** Arc length round a contour (metres per radian, roughly): for texture u. */
const contourScale = perHeight((R, s) => {
  const p0 = roofPoint(R, s, 0), p1 = roofPoint(R, s, Math.PI / 2);
  return (Math.hypot(p0[0] - R.cx, p0[2] - R.cz) + Math.hypot(p1[0] - R.cx, p1[2] - R.cz)) / 2;
});

/** Soot near the top (smoke hole) and over the door, and greyer weathering low on the roof: baked into the tint. */
export function thatchTint(R: RoofSpec, s: number, a: number, seed: number): V3 {
  const soot = smooth(0.78, 1, s) * 0.55;
  const weather = 0.88 + 0.22 * noise2(a * 3 + seed, s * 4, seed) - 0.12 * smooth(0.4, 0, s);
  const k = weather * (1 - soot);
  const door = Math.exp(-((angDiff(a, R.doorA) / 0.35) ** 2)) * smooth(0.3, 0, s) * 0.25;
  return [k * (1 - door), k * (1 - door) * 0.98, k * (1 - door) * 0.95];
}

/**
 * The thatch: a solid core shell plus overlapping courses of strand cards (closed rings) laid from the eave up,
 * the lowest hanging below the eave as a ragged, thick edge, and a thick rim (the eave's underside). tIn spreads
 * the shell and courses over [t0, t1] of build progress, eave first.
 */
export function thatchRoof(O: Builder, C: Builder, R: RoofSpec, o: { courses: number; segs: number; shellRows: number; t0: number; t1: number; seed: number; rim: boolean; ignite: number; layer?: number }): void {
  const lay = o.layer ?? KL.thatch;
  const segs = o.segs;
  const closed = R.gableZ === undefined;
  const cols = closed ? segs : segs + 1;
  const spread = (s: number, a: number): number => {
    // Fire spread (0..1): distance over the roof from the ignition side.
    const d = Math.abs(angDiff(a, o.ignite)) / Math.PI;
    return Math.min(1, d * 0.75 + (1 - s) * 0.25);
  };
  const tOf = (s: number): number => o.t0 + (o.t1 - o.t0) * Math.min(1, Math.max(0, s));
  // Core shell, row by row (each row unrolls from the one below).
  const rows = o.shellRows;
  O.begin('thatch shell', { layer: lay, kind: KIND.shell, tIn: o.t0 });
  for (let r = 0; r < rows; r++) {
    // Each band of the shell appears with its course.
    const s0 = r / rows, s1 = (r + 1) / rows;
    O.s.tIn = tOf(s0);
    surface(
      O, 2, cols, closed,
      (ri, c) => {
        const s = ri === 0 ? s0 : s1;
        const a = ringA(R, s, c, segs);
        const k = contourScale(R, s);
        return { p: roofPoint(R, s, a, -0.02), u: a * k, v: (1 - s) * (R.top - R.ye + 1.2), tint: mul(thatchTint(R, s, a, o.seed), 0.8), ec: spread(s, a) };
      },
      (p) => [R.cx, p[1] - 3, R.cz],
      (_ri, c) => roofPoint(R, s0, ringA(R, s0, c, segs), -0.02),
    );
  }
  if (o.rim) {
    // The eave's thick rim: from the outer eave edge in under the roof (20-30 cm of thatch, seen from below/side).
    O.begin('thatch eave rim', { layer: lay, kind: KIND.shell, tIn: o.t0 });
    surface(
      O, 3, cols, closed,
      (ri, c) => {
        const a = ringA(R, -0.05, c, segs);
        const outer = roofPoint(R, -0.05, a, 0.02);
        const n = roofNormal(R, 0, a);
        const inward: V3 = norm([-(outer[0] - R.cx), 0, -(outer[2] - R.cz)]);
        const th = 0.26 + 0.05 * noise2(a * 5, 0, o.seed);
        const p = ri === 0 ? outer : ri === 1 ? add(add(outer, mul(n, -th * 0.6)), [0, 0.04, 0]) : add(add(outer, mul(inward, th + 0.25)), [0, 0.12 + th * 0.4, 0]);
        return { p, u: a * contourScale(R, 0), v: ri * 0.12, tint: [0.62, 0.58, 0.5], ec: spread(0, a) };
      },
      (p) => [R.cx, p[1] + 2, R.cz],
      (_ri, c) => roofPoint(R, 0, ringA(R, -0.05, c, segs)),
    );
  }
  // Courses (cut-out strand cards), eave first; each overlaps the next and flares out at its ragged lower edge.
  const K = o.courses;
  const r = rng(o.seed + 7);
  for (let k = 0; k < K; k++) {
    const s0 = k === 0 ? -0.045 : k / K - 0.03 - r() * 0.02;
    const s1 = Math.min(1.0, (k + 1) / K + 0.12);
    const bandRows = 3;
    C.begin(`thatch course ${k}`, { layer: lay, kind: KIND.card, tIn: tOf(Math.max(0, k / K)) + 0.005 });
    const ph = r() * 10;
    surface(
      C, bandRows, cols, closed,
      (ri, c) => {
        const v = ri / (bandRows - 1);
        const a0 = ringA(R, s0 + (s1 - s0) * v, c, segs);
        // The course's lower edge wanders up and down (bundles laid by hand), most at the eave.
        const jag = (noise2(a0 * 9 + ph, k * 3.1, o.seed) - 0.5) * 0.05 * (1 - v) * (k === 0 ? 1.6 : 1);
        const s = s0 + (s1 - s0) * v + jag;
        const a = ringA(R, s, c, segs);
        // Flare: the lower edge stands out (shingle depth); a little waviness along the course.
        const out = 0.035 + (1 - v) * (0.07 + 0.03 * noise2(a * 4 + ph, k, o.seed)) + (k === 0 ? (1 - v) * 0.05 : 0);
        const p = roofPoint(R, s, a, out);
        const k2 = contourScale(R, Math.max(0, s));
        const slopeLen = len(sub(roofPoint(R, s1, a), roofPoint(R, s0, a)));
        return { p, u: a * k2 + ph, v: (1 - v) * slopeLen + k * 0.37, eb: v * slopeLen, tint: thatchTint(R, Math.max(0, s), a, o.seed), ec: spread(Math.max(0, s), a) };
      },
      (p) => [R.cx, p[1] - 3, R.cz],
      (_ri, c) => roofPoint(R, s1, ringA(R, s1, c, segs), 0.03),
    );
  }
}

// ---------------------------------------------------------------- walls

export interface WallSpec {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  n: number;
  /** Wall height away from the door, and at the door (the door is 1.8 m plus its lintel). */
  h: number;
  hDoor: number;
  doorA: number;
  /** Door opening half-width (m); 0 = no door in this wall. */
  doorHalf: number;
}

export function wallPoint(W: WallSpec, a: number, y: number, inset = 0): V3 {
  const ca = Math.cos(a), sa = Math.sin(a);
  const e = 2 / W.n;
  const sx = Math.sign(ca) * Math.pow(Math.abs(ca), e), sz = Math.sign(sa) * Math.pow(Math.abs(sa), e);
  const k = 1 - inset / Math.min(W.rx, W.rz);
  return [W.cx + W.rx * sx * k, y, W.cz + W.rz * sz * k];
}

export function wallTop(W: WallSpec, a: number): number {
  return W.h + (W.hDoor - W.h) * Math.exp(-((angDiff(a, W.doorA) / 0.5) ** 2));
}

/** Angle half-width of the door opening. */
export function doorGap(W: WallSpec): number {
  if (W.doorHalf <= 0) return 0;
  // Metres of wall per radian at the door.
  const r = len(sub(wallPoint(W, W.doorA + 0.01, 0), wallPoint(W, W.doorA - 0.01, 0))) / 0.02;
  return W.doorHalf / r;
}

/**
 * Wattle-and-daub wall in sections (built round the room one after another): outer face, top and inner face.
 * Each section's wattle appears over [t0, t1]; its daub goes on over [d0, d1]. Tint: mud splash low down,
 * damp streaks under the eave; paint weight near the door.
 */
export function wall(O: Builder, W: WallSpec, o: { sections: number; colsPer: number; t0: number; t1: number; d0: number; d1: number; seed: number; paint: number }): void {
  const gap = doorGap(W);
  const start = W.doorA + gap, span = Math.PI * 2 - 2 * gap;
  const S = o.sections;
  const ys = (a: number): number[] => {
    const top = wallTop(W, a);
    return [-0.16, 0.1, 0.32, 0.6, top * 0.75, top];
  };
  for (let sct = 0; sct < S; sct++) {
    const tIn = o.t0 + ((o.t1 - o.t0) * sct) / S;
    const tDaub = o.d0 + ((o.d1 - o.d0) * sct) / S;
    O.begin(`wall section ${sct}`, { layer: KL.daub, kind: KIND.wall, tIn, extraB: tDaub, grounded: true, sink: 0.16 });
    const a0 = start + (span * sct) / S, a1 = start + (span * (sct + 1)) / S;
    const cols = o.colsPer + 1;
    for (const face of [0, 1, 2]) {
      // 0 outer, 1 inner (darker, seen only during building and through the door), 2 top.
      const rows = face === 2 ? 2 : 6;
      surface(
        O, rows, cols, false,
        (ri, c) => {
          const a = a0 + ((a1 - a0) * c) / (cols - 1);
          const top = wallTop(W, a);
          const arc = a * (W.rx + W.rz) * 0.5;
          if (face === 2) {
            const p = wallPoint(W, a, top, ri === 0 ? 0 : 0.16);
            return { p, u: arc, v: ri * 0.16, tint: [0.8, 0.78, 0.74] };
          }
          const y = ys(a)[ri];
          const p = wallPoint(W, a, y, face === 1 ? 0.16 : 0);
          const mud = smooth(0.45, 0.02, y);
          const damp = smooth(top - 0.5, top, y) * (0.5 + 0.5 * noise2(arc * 2.1, 0, o.seed));
          const t: V3 = face === 1 ? [0.45, 0.42, 0.38] : [1 - 0.3 * mud - 0.12 * damp, 1 - 0.36 * mud - 0.12 * damp, 1 - 0.44 * mud - 0.1 * damp];
          const paint = face === 0 ? o.paint * Math.exp(-((angDiff(a, W.doorA) / 0.9) ** 2)) : 0;
          return { p, u: arc, v: y, tint: t, ec: paint };
        },
        (p) => (face === 1 ? add(p, [W.cx - p[0], 0, W.cz - p[2]].map((v) => v * -10) as V3) : [W.cx, p[1], W.cz]),
        (_ri, c) => wallPoint(W, a0 + ((a1 - a0) * c) / (cols - 1), -0.16, face === 1 ? 0.16 : 0),
      );
    }
  }
}

// ---------------------------------------------------------------- props

/** A stack of logs: rows of logs lying along `axis`, bark from T2, end caps showing the cut wood. */
export function logPile(O: Builder, at: V3, axis: V3, rows: number[], length: number, r0: number, seed: number, o: { tIn: number; tOutFrom?: number; tOutTo?: number; sides: number; name: string }): void {
  const ax = norm(axis);
  const side = norm(cross([0, 1, 0], ax));
  const r = rng(seed);
  const total = rows.reduce((a, b) => a + b, 0);
  let n = 0;
  let y = 0;
  for (let row = 0; row < rows.length; row++) {
    const count = rows[row];
    const rad = r0 * (0.85 + r() * 0.3);
    // Build piles are dumped on the plot and bed into the dirt a little more than a stacked woodpile.
    const yc = row === 0 ? rad * (o.name.startsWith('build') || o.name.startsWith('annex build') ? 0.3 : 0.42) : y + rad * 1.75;
    for (let k = 0; k < count; k++) {
      const off = (k - (count - 1) / 2) * rad * 2.05 + (r() - 0.5) * 0.02;
      const c = add(add(at, mul(side, off)), [0, yc, 0]);
      const l = length * (0.85 + r() * 0.3);
      const shift = (r() - 0.5) * 0.12;
      const a = add(c, mul(ax, -l / 2 + shift)), b = add(c, mul(ax, l / 2 + shift));
      // Top logs go first when the pile is used.
      const tOut = o.tOutFrom !== undefined ? o.tOutFrom + ((o.tOutTo! - o.tOutFrom) * (total - 1 - n)) / Math.max(1, total - 1) : 9;
      O.begin(`${o.name} log ${n}`, { layer: r() < 0.35 ? KL.birchbark : KL.pinebark, kind: KIND.solid, tIn: o.tIn, tOut, grounded: row === 0, tint: [0.85 + r() * 0.2, 0.85 + r() * 0.2, 0.85 + r() * 0.2] });
      const rr = rad * (0.9 + r() * 0.2);
      tube(O, [a, lerp3(a, b, 0.5), b], [rr, rr * 1.02, rr * 0.98], o.sides, [c[0], at[1], c[2]], true, 1, 0.1, seed + n);
      n++;
    }
    y = yc;
  }
}

/** A clay pot (lathe), tinted terracotta or dark. */
export function pot(O: Builder, at: V3, h: number, w: number, seed: number, tIn: number, segs: number): void {
  const r = rng(seed);
  const dark = r() < 0.4;
  O.begin('pot', { layer: KL.daub, kind: KIND.solid, tIn, grounded: true, tint: dark ? [0.55, 0.42, 0.34] : [1.05, 0.72, 0.52] });
  const prof: [number, number][] = [[0.001, -0.02], [w * 0.55, -0.02], [w * 0.92, h * 0.3], [w, h * 0.52], [w * 0.78, h * 0.82], [w * 0.55, h * 0.93], [w * 0.62, h], [w * 0.5, h * 0.97]];
  lathe(O, at, prof, segs, at);
}

/** Bison skull with horns (bone, dark horn). */
export function skull(O: Builder, at: V3, facing: V3, size: number, tIn: number, detail: number): void {
  const f = norm(facing);
  const side = norm(cross([0, 1, 0], f));
  O.begin('bison skull', { layer: KL.daub, kind: KIND.solid, tIn, tint: [1.35, 1.3, 1.18] });
  stone(O, add(at, mul(f, 0.06 * size)), 0.16 * size, 0.13 * size, 0.2 * size, 91, detail, Math.atan2(f[0], f[2]));
  stone(O, add(add(at, mul(f, 0.2 * size)), [0, -0.1 * size, 0]), 0.09 * size, 0.08 * size, 0.13 * size, 92, detail, Math.atan2(f[0], f[2]));
  O.begin('bison horns', { layer: KL.wood, kind: KIND.solid, tIn, tint: [0.35, 0.3, 0.26] });
  for (const sgn of [-1, 1]) {
    const pts: V3[] = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      pts.push(add(at, add(mul(side, sgn * (0.13 + 0.3 * t) * size), [0, (0.04 + 0.22 * t * t) * size, 0]).map((v, i) => v + f[i] * 0.05 * size * t) as V3));
    }
    tube(O, pts, pts.map((_, k) => (0.05 - 0.04 * (k / 5)) * size), 6, at);
  }
}

// ---------------------------------------------------------------- ground decals

/**
 * Ground decals round a room: a soft dark band at the wall foot under the eave (contact shadow; appears with the
 * walls), and ash over the floor and a little beyond (only once the building is destroyed).
 */
export function groundDecals(D: Builder, W: WallSpec, eave: number, L: LodOpts, seed: number): void {
  const segs = L.seg(40);
  D.begin('contact shadow', { layer: KL.turf, kind: KIND.contact, tIn: 0.52 });
  surface(
    D, 4, segs, true,
    (ri, c) => {
      const a = (c / segs) * Math.PI * 2;
      const inset = [0.12, -0.12, -eave * 0.55, -eave - 0.25][ri];
      const p = wallPoint(W, a, 0.03, inset);
      return { p, u: p[0], v: p[2], eb: [0.55, 0.75, 0.32, 0][ri] * (0.85 + 0.3 * noise2(a * 3, ri, seed)) };
    },
    (p) => [p[0], p[1] - 1, p[2]],
    (_r, c) => wallPoint(W, (c / segs) * Math.PI * 2, 0.03),
  );
  D.begin('ash', { layer: KL.stone, kind: KIND.ash, tIn: -1 });
  surface(
    D, 4, segs, true,
    (ri, c) => {
      const a = (c / segs) * Math.PI * 2;
      const wob = 0.25 * noise2(a * 2.5, 0, seed + 5);
      const p = ri === 0 ? [W.cx, 0.04, W.cz] as V3 : wallPoint(W, a, 0.04, [0, 0.5, -0.4 - wob, -1.4 - wob * 2][ri]);
      return { p, u: p[0], v: p[2], eb: [1, 1, 0.75, 0][ri] };
    },
    (p) => [p[0], p[1] - 1, p[2]],
    () => [W.cx, 0, W.cz],
  );
}

// ---------------------------------------------------------------- the Hut

export const MODEL = { small: 0, annex: 1, large: 2, campfire: 3, circle: 4, woodpile: 5, sitepile: 6, shield: 7, ember: 8, truth: 9, shade: 10, tower: 11, dock: 12, balloonHut: 13, canoe: 14, balloon: 15, storehouse: 16, storelogs: 17, market: 18, fishhouse: 19, huntyard: 20, berryyard: 21, /** The market's goods: + the food (0-2), and + 3 for each bay + the food. */ ownwares: 22, inwares: 25 } as const;
export const MODEL_NAMES = ['small', 'annex', 'large', 'campfire', 'circle', 'woodpile', 'sitepile', 'shieldbearer', 'emberthrower', 'truthsinger', 'shade', 'tower', 'dock', 'balloonHut', 'canoe', 'balloon', 'storehouse', 'storelogs', 'market', 'fishhouse', 'huntyard', 'berryyard',
  'berries out', 'meat out', 'fish out', 'berries in', 'meat in', 'fish in', 'berries in 2', 'meat in 2', 'fish in 2', 'berries in 3', 'meat in 3', 'fish in 3'] as const;
/** Detail levels: 0 close, 1 near, 2 mid, 3 far (planet zoom). */
export const LODS = 4;

export interface HutModel {
  opaque: KitGeometry;
  cutout: KitGeometry;
  /** Transparent ground decals: contact shadow (with the walls) and ash (after destruction). */
  decal: KitGeometry;
  parts: PartInfo[];
  /** Smoke hole tops (local) where smoke rises. */
  smoke: V3[];
  /** Points on the roof for flames (local, with their fire spread 0..1). */
  flames: { p: V3; spread: number }[];
  /** Local light point for the night glow (inside the door). */
  hearth: V3;
  /** Step 10a: each smoke point's column size (1 = a Hut's; incense is thin). Missing = 1. */
  smokeK?: number[];
  /** Step 10a: small fires (local base, strength as the Campfire's fuel): flames, sparks and a little light when finished. */
  fires?: { p: V3; fuel: number }[];
}

export interface LodOpts {
  lod: number;
  seg: (n: number) => number;
  sides: number;
}

export const lodOpts = (lod: number): LodOpts => ({
  lod,
  seg: (n: number) => Math.max(8, Math.round(n * [0.9, 0.5, 0.3, 0.16][lod])),
  sides: [7, 5, 4, 3][lod],
});

/** Small Hut geometry: the oval room, dome, door, hearth, props. Its centre sits in the front half of the plot. */
export const SMALL = { cx: 0, cz: 1.55, rx: 2.25, rz: 1.75 };
export const ANNEX = { cx: -0.55, cz: -2.75, r: 1.35 };

export function addRoomBasics(O: Builder, C: Builder, L: LodOpts, W: WallSpec, R: RoofSpec, seed: number, o: { stakes: V3[]; pileAt: V3[]; pileAxis: V3; tribePaint: number; skull?: boolean; doorPosts: 'plain' | 'carved'; wallStakes?: boolean; ownFront?: boolean; ownFootings?: boolean }): void {
  const r = rng(seed);
  const doorP = wallPoint(W, W.doorA, 0);
  const out: V3 = norm([doorP[0] - W.cx, 0, doorP[2] - W.cz]);
  const side = norm(cross([0, 1, 0], out));
  // Plot: marking stakes with cord between them (removed once the frame is up).
  for (let k = 0; k < o.stakes.length; k++) {
    O.begin(`stake ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: -1, tOut: 0.25, grounded: true, sink: 0.2, tint: [1.1, 1.05, 0.95] });
    const s = o.stakes[k];
    pole(O, add(s, [0, -0.2, 0]), add(s, [0.02, 0.55, 0.01]), 0.03, 0.022, seed + k, Math.max(3, L.sides - 2), 2, 0.05);
  }
  if (L.lod < 3) {
    for (let k = 0; k < o.stakes.length; k++) {
      const a = o.stakes[k], b = o.stakes[(k + 1) % o.stakes.length];
      O.begin(`cord ${k}`, { layer: KL.rope, kind: KIND.solid, tIn: -1, tOut: 0.25 });
      const mid = add(lerp3(a, b, 0.5), [0, 0.38, 0]);
      tube(O, [add(a, [0, 0.45, 0]), mid, add(b, [0, 0.45, 0])], [0.008, 0.008, 0.008], 3, a);
    }
  }
  // Step 9b: the build log piles are drawn on their own now (MODEL.sitepile), from the rules' logs on the site.
  void o.pileAt;

  // Footings (0 - 12 %): stones round the wall foot, half buried.
  const gap = doorGap(W);
  // (ownFootings, ownFront: the tribe's own Hut brings its boulders, door posts and door cloth itself.)
  const footN = o.ownFootings ? 0 : Math.round(((W.rx + W.rz) * Math.PI) / (L.lod >= 2 ? 0.75 : 0.42));
  for (let k = 0; k < footN; k++) {
    const a = W.doorA + gap * 1.15 + ((Math.PI * 2 - gap * 2.3) * k) / Math.max(1, footN - 1);
    const p = wallPoint(W, a, 0, -0.08);
    const size = 0.19 + r() * 0.09;
    const sink = 0.1 + r() * 0.12;
    O.begin(`footing stone ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.01 + (0.11 * k) / footN, grounded: true, sink, tint: [0.95 + r() * 0.15, 0.95 + r() * 0.12, 0.92 + r() * 0.1] });
    stone(O, [p[0], size * 0.3 - sink * 0.5, p[2]], size, size * 0.7, size * 0.85, seed + 100 + k, L.lod >= 2 ? 0 : 1, a);
  }
  // Door posts and lintel (the first posts, 12 - 20 %).
  const postH = W.hDoor + 0.1;
  if (!o.ownFront) for (const sgn of [-1, 1]) {
    const base = add(add(doorP, mul(side, sgn * (DOOR_W / 2 + 0.07))), mul(out, 0.04));
    if (o.doorPosts === 'carved') {
      O.begin(`door post ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.12 + (sgn > 0 ? 0.04 : 0), grounded: true, sink: 0.25, tint: [1.08, 1.02, 0.95] });
    } else O.begin(`door post ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.12 + (sgn > 0 ? 0.04 : 0), grounded: true, sink: 0.25, tint: [1.05, 1.0, 0.94] });
    const from = O.count;
    pole(O, add(base, [0, -0.25, 0]), add(base, [0, postH, 0]), 0.085, 0.07, seed + 200 + sgn, L.sides, L.lod >= 2 ? 2 : 4, 0.02);
    // Door-frame wear: rubbed pale and smooth at hand and shoulder height on the doorway side, scuffed dark low down.
    O.retint(from, (q, n, t) => {
      const inward = Math.max(0, -(n[0] * side[0] + n[2] * side[2]) * sgn);
      const hand = smooth(0.7, 1.0, q[1]) * smooth(1.65, 1.3, q[1]) * inward;
      const scuff = smooth(0.35, 0.0, q[1]) * 0.25;
      return [t[0] * (1 + 0.32 * hand) * (1 - scuff), t[1] * (1 + 0.28 * hand) * (1 - scuff), t[2] * (1 + 0.2 * hand) * (1 - scuff)];
    });
  }
  const lt = add(add(doorP, mul(out, 0.05)), [0, DOOR_H + 0.08, 0]);
  if (!o.ownFront) {
    O.begin('lintel', { layer: KL.wood, kind: KIND.solid, tIn: 0.19 });
    pole(O, add(lt, mul(side, -0.78)), add(lt, mul(side, 0.78)), 0.07, 0.065, seed + 210, L.sides, 2, 0.03);
  }
  if (L.lod <= 1 && !o.ownFront) {
    for (const sgn of [-1, 1]) {
      O.begin('lintel lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.46 });
      lashing(O, add(lt, mul(side, sgn * (DOOR_W / 2 + 0.07))), side, 0.075, 0.12, L.sides + 1);
    }
  }
  // Threshold stone.
  O.begin('threshold', { layer: KL.stone, kind: KIND.solid, tIn: 0.1, grounded: true, sink: 0.1 });
  stone(O, add(add(doorP, mul(out, 0.18)), [0, -0.035, 0]), 0.42, 0.1, 0.22, seed + 220, L.lod >= 2 ? 0 : 1, Math.atan2(side[0], side[2]));

  // Inside: a hearth (seen while building, and through the door). Step 10a: no floor of its own any more: the
  // planet's ground (the levelled plot, its trampled earth) is the floor, lit like the ground outside and shaded by
  // the walls and roof (their shadows and the ambient occlusion), with no seam at the walls.
  if (L.lod <= 1) {
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      O.begin(`hearth stone ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.05, grounded: true, sink: 0.06, tint: [0.6, 0.57, 0.53] });
      stone(O, [W.cx + Math.cos(a) * 0.38, 0.04, W.cz + Math.sin(a) * 0.38], 0.11, 0.08, 0.1, seed + 300 + k, 0, a);
    }
    O.begin('embers', { layer: KL.stone, kind: KIND.ember, tIn: 0.99 });
    surface(O, 2, 8, true, (ri, c) => {
      const a = (c / 8) * Math.PI * 2;
      return { p: [W.cx + Math.cos(a) * 0.3 * ri, 0.05 - ri * 0.02, W.cz + Math.sin(a) * 0.3 * ri], u: a, v: ri };
    }, (p) => [p[0], p[1] - 1, p[2]], () => [W.cx, 0, W.cz]);
  }

  // Frame (20 - 50 %): wall stakes, ring beam, rafters, apex ring, lashings.
  const stakeN = o.wallStakes === false ? 0 : Math.round(((W.rx + W.rz) * Math.PI) / (L.lod >= 2 ? 1.2 : 0.6));
  for (let k = 0; k < stakeN; k++) {
    const a = W.doorA + gap * 1.3 + ((Math.PI * 2 - gap * 2.6) * k) / Math.max(1, stakeN - 1);
    const p = wallPoint(W, a, 0, 0.08);
    O.begin(`wall stake ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.2 + (0.1 * k) / stakeN, grounded: true, sink: 0.2 });
    pole(O, add(p, [0, -0.2, 0]), add(p, [0, wallTop(W, a) + 0.05, 0]), 0.035, 0.03, seed + 400 + k, Math.max(3, L.sides - 2), 2, 0.06);
  }
  const ringPts: V3[] = [];
  const ringN = L.seg(28);
  for (let k = 0; k <= ringN; k++) {
    const a = W.doorA + gap + ((Math.PI * 2 - gap * 2) * k) / ringN;
    ringPts.push(wallPoint(W, a, wallTop(W, a) + 0.02, 0.08));
  }
  O.begin('ring beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.31 });
  tube(O, ringPts, ringPts.map(() => 0.05), Math.max(3, L.sides - 1), ringPts[0]);
  const rafN = L.lod >= 2 ? 8 : 14;
  for (let k = 0; k < rafN; k++) {
    const a = (k / rafN) * Math.PI * 2 + 0.2;
    const pts: V3[] = [];
    for (let q = 0; q <= 5; q++) pts.push(roofPoint(R, -0.02 + (1.0 * q) / 5, a, -0.17));
    // (None outside its own gable wall, where an open front would show them hanging.)
    if (o.ownFront && R.gableZ !== undefined && pts[2][2] > W.cz + W.rz - 0.1) continue;
    O.begin(`rafter ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.33 + (0.12 * k) / rafN, tint: [0.95, 0.9, 0.85] });
    tube(O, pts, pts.map((_, q) => 0.045 - 0.012 * (q / 5)), Math.max(3, L.sides - 2), pts[0]);
    if (L.lod <= 1) {
      O.begin(`rafter lashing ${k}`, { layer: KL.rope, kind: KIND.solid, tIn: 0.42 + (0.07 * k) / rafN });
      lashing(O, pts[0], sub(pts[1], pts[0]), 0.05, 0.1, L.sides);
    }
  }
  if (R.topX < 0.5) {
    // Apex ring round the smoke hole.
    const ap: V3[] = [];
    for (let k = 0; k <= 12; k++) ap.push(roofPoint(R, 1, (k / 12) * Math.PI * 2, -0.12));
    O.begin('apex ring', { layer: KL.wood, kind: KIND.solid, tIn: 0.44 });
    tube(O, ap, ap.map(() => 0.04), 3, ap[0]);
  }

  // Door hanging (finished; dyed) and what is behind it: dark inside, firelight in the gap. Step 10a: the dark goes in
  // only under the finished roof (before that the doorway shows the inside, lit like the outside).
  O.begin('doorway dark', { layer: KL.hide, kind: KIND.dark, tIn: 0.96 });
  const dIn = add(doorP, mul(out, -0.1));
  surface(O, 2, 2, false, (ri, c) => ({ p: add(add(dIn, mul(side, (c - 0.5) * (DOOR_W + 0.1))), [0, ri * (DOOR_H + 0.05), 0]), u: c, v: ri }), (p) => add(p, mul(out, 1)), () => dIn);
  O.begin('doorway glow', { layer: KL.hide, kind: KIND.glow, tIn: 1.0 });
  const gIn = add(doorP, mul(out, -0.06));
  surface(O, 2, 2, false, (ri, c) => ({ p: add(add(gIn, mul(side, 0.2 + c * 0.25)), [0, 0.05 + ri * 1.5, 0]), u: c, v: ri }), (p) => add(p, mul(out, 1)), () => gIn);
  if (!o.ownFront) {
    C.begin('door hanging', { layer: KL.hide, kind: KIND.cloth, tIn: 1.0, tint: [1, 1, 1] });
    const top = add(add(doorP, mul(out, 0.13)), [0, DOOR_H + 0.02, 0]);
    panel(C, add(top, mul(side, -0.5)), add(top, mul(side, 0.36)), DOOR_H - 0.12, L.lod >= 2 ? 2 : 5, L.lod >= 2 ? 2 : 6, 0.02, 0.04, seed + 500, out);
  }

  if (o.skull && L.lod <= 2) skull(O, add(add(doorP, mul(out, 0.2)), [0, DOOR_H + 0.42, 0]), out, 1, 1.02, L.lod >= 1 ? 0 : 1);
  void o.tribePaint;
}

export function smokeHoleCollar(O: Builder, C: Builder, at: V3, rad: number, L: LodOpts, t: number, seed: number): void {
  // Rope-bound collar of thatch round the hole, the dark hole, and firelight deep inside it.
  O.begin('smoke hole collar', { layer: KL.rope, kind: KIND.solid, tIn: t, tint: [0.75, 0.7, 0.62] });
  lathe(O, at, [[rad + 0.06, -0.08], [rad + 0.09, 0.0], [rad + 0.07, 0.07], [rad + 0.01, 0.08]], L.seg(16), at);
  O.begin('smoke hole dark', { layer: KL.thatch, kind: KIND.dark, tIn: t });
  surface(O, 2, L.seg(12), true, (ri, c) => {
    const a = (c / L.seg(12)) * Math.PI * 2;
    return { p: [at[0] + Math.cos(a) * (rad + 0.02) * ri, at[1] - 0.25 + ri * 0.2, at[2] + Math.sin(a) * (rad + 0.02) * ri], u: a, v: ri };
  }, (p) => [p[0], p[1] - 1, p[2]], () => at);
  O.begin('smoke hole glow', { layer: KL.thatch, kind: KIND.glow, tIn: 1.0 });
  surface(O, 2, 8, true, (ri, c) => {
    const a = (c / 8) * Math.PI * 2;
    return { p: [at[0] + Math.cos(a) * rad * 0.7 * ri, at[1] - 0.22, at[2] + Math.sin(a) * rad * 0.7 * ri], u: a, v: ri };
  }, (p) => [p[0], p[1] - 1, p[2]], () => at);
  void C;
  void seed;
}

export function flamesOn(R: RoofSpec, n: number, seed: number, ignite: number): { p: V3; spread: number }[] {
  const r = rng(seed);
  const out: { p: V3; spread: number }[] = [];
  for (let k = 0; k < n; k++) {
    const s = 0.1 + r() * 0.85, a = r() * Math.PI * 2;
    const d = Math.abs(angDiff(a, ignite)) / Math.PI;
    out.push({ p: roofPoint(R, s, a, 0.05), spread: Math.min(1, d * 0.75 + (1 - s) * 0.25) });
  }
  return out;
}

/** The small Hut: oval room 4.5 x 3.5 m on footing stones under a thick thatch dome down to ~1 m. */
function buildSmall(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const { cx, cz, rx, rz } = SMALL;
  const doorA = Math.PI / 2;
  const W: WallSpec = { cx, cz, rx, rz, n: 2, h: 0.92, hDoor: DOOR_H + 0.15, doorA, doorHalf: DOOR_W / 2 };
  const R: RoofSpec = { cx, cz, ax: rx + 0.62, az: rz + 0.62, n: 2, ye: 1.0, top: 3.05, topX: 0.32, topZ: 0.32, doorLift: 1.05, doorA, doorW: 0.42, kp: 1, yp: 1, round: 0.45, lumps: 0.06, seed };
  addRoomBasics(O, C, L, W, R, seed, {
    stakes: [[-rx - 0.3, 0, cz], [-rx * 0.7, 0, cz + rz + 0.2], [rx * 0.7, 0, cz + rz + 0.2], [rx + 0.3, 0, cz], [rx * 0.7, 0, cz - rz - 0.2], [-rx * 0.7, 0, cz - rz - 0.2]],
    pileAt: [[-1.6, 0, -3.6], [1.5, 0, -3.9]],
    pileAxis: [0, 0, 1],
    tribePaint: 1,
    doorPosts: 'plain',
  });
  wall(O, W, { sections: L.lod >= 2 ? 4 : 8, colsPer: L.lod >= 2 ? 2 : 5, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed, paint: 1 });
  const ignite = -Math.PI / 2;
  thatchRoof(O, C, R, { courses: [11, 7, 4, 0][L.lod], segs: L.seg(72), shellRows: [10, 7, 5, 4][L.lod], t0: 0.75, t1: 0.97, seed, rim: L.lod <= 2, ignite });
  const top = roofPoint(R, 1, 0);
  const hole: V3 = [cx, top[1], cz];
  smokeHoleCollar(O, C, hole, 0.32, L, 0.98, seed);
  roundRoofColours(O, L, R, 1.0, { s0: 0.7, s1: 0.96, out: 0.13, sign: 1.15, signS: 0.5 });
  // Finished: a log pile by the door.
  if (L.lod <= 2) logPile(O, [cx + 1.75, 0, cz + 1.45], [Math.cos(-0.5), 0, Math.sin(-0.5)], L.lod >= 1 ? [3, 2] : [4, 3, 2], 0.8, 0.09, seed + 600, { tIn: 1.01, sides: L.sides, name: 'log pile' });
  if (L.lod <= 2) groundDecals(D, W, 0.62, L, seed);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [[cx, top[1] + 0.1, cz]], flames: flamesOn(R, 60, seed, ignite), hearth: [cx, 0.4, cz] };
}

/** A tribe's own look for the annex (tribeHut.ts): its measures, what it does to the thatch, and what it adds. */
export interface AnnexLook {
  wallH: number;
  roof: Partial<RoofSpec>;
  /** The passage roof's ridge height. */
  passageTop: number;
  /** How much further out the pots stand (m). */
  potsOut: number;
  /** After each thatched roof: the first vertices it added to O and C. */
  thatched: (O: Builder, C: Builder, o0: number, c0: number) => void;
  /** Its own footings, paint and roof cloth, in place of the plain ones. */
  dress: (O: Builder, C: Builder, W: WallSpec, R: RoofSpec) => void;
}

/** The annex the medium Hut adds: a smaller round room behind, joined by a short covered passage; rack and pots. */
export function buildAnnex(L: LodOpts, seed: number, own?: AnnexLook): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const { cx, cz, r } = ANNEX;
  // The annex's own door faces the main room (the passage).
  const toMain = Math.atan2(SMALL.cz - cz, SMALL.cx - cx);
  const W: WallSpec = { cx, cz, rx: r, rz: r, n: 2, h: own?.wallH ?? 0.85, hDoor: 1.5, doorA: toMain, doorHalf: 0.45 };
  const R: RoofSpec = { cx, cz, ax: r + 0.5, az: r + 0.5, n: 2, ye: 0.92, top: 2.35, topX: 0.2, topZ: 0.2, doorLift: 0.55, doorA: toMain, doorW: 0.4, kp: 1, yp: 1, round: 0.45, lumps: 0.05, seed, ...own?.roof };
  // Stakes and build pile for the annex.
  const r0 = rng(seed);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.3;
    O.begin(`annex stake ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: -1, tOut: 0.25, grounded: true, sink: 0.2 });
    const p: V3 = [cx + Math.cos(a) * (r + 0.4), 0, cz + Math.sin(a) * (r + 0.4)];
    pole(O, add(p, [0, -0.2, 0]), add(p, [0, 0.5, 0]), 0.03, 0.022, seed + k, 3, 2, 0.05);
  }

  const gap = doorGap(W);
  const footN = own ? 0 : Math.round((r * 2 * Math.PI) / (L.lod >= 2 ? 0.75 : 0.42));
  for (let k = 0; k < footN; k++) {
    const a = toMain + gap * 1.15 + ((Math.PI * 2 - gap * 2.3) * k) / Math.max(1, footN - 1);
    const p = wallPoint(W, a, 0, -0.08);
    const size = 0.17 + r0() * 0.08, sink = 0.1 + r0() * 0.1;
    O.begin(`annex footing ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.01 + (0.11 * k) / footN, grounded: true, sink });
    stone(O, [p[0], size * 0.3 - sink * 0.5, p[2]], size, size * 0.7, size * 0.85, seed + 100 + k, L.lod >= 2 ? 0 : 1, a);
  }
  const stakeN = Math.round((r * 2 * Math.PI) / (L.lod >= 2 ? 1.2 : 0.6));
  for (let k = 0; k < stakeN; k++) {
    const a = toMain + gap * 1.3 + ((Math.PI * 2 - gap * 2.6) * k) / Math.max(1, stakeN - 1);
    const p = wallPoint(W, a, 0, 0.08);
    O.begin(`annex wall stake ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.2 + (0.1 * k) / stakeN, grounded: true, sink: 0.2 });
    pole(O, add(p, [0, -0.2, 0]), add(p, [0, wallTop(W, a) + 0.05, 0]), 0.035, 0.03, seed + 400 + k, 3, 2, 0.06);
  }
  const rafN = L.lod >= 2 ? 6 : 10;
  for (let k = 0; k < rafN; k++) {
    const a = (k / rafN) * Math.PI * 2;
    const pts: V3[] = [];
    for (let q = 0; q <= 4; q++) pts.push(roofPoint(R, -0.02 + q / 4, a, -0.15));
    O.begin(`annex rafter ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.33 + (0.12 * k) / rafN });
    tube(O, pts, pts.map(() => 0.04), Math.max(3, L.sides - 2), pts[0]);
  }
  wall(O, W, { sections: L.lod >= 2 ? 3 : 6, colsPer: L.lod >= 2 ? 2 : 4, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed: seed + 1, paint: 0 });
  // Passage: two short walls between the rooms under a small ridge roof.
  const pa = wallPoint({ ...W }, toMain, 0);
  const pb: V3 = [SMALL.cx - 0.35, 0, SMALL.cz - SMALL.rz + 0.1];
  const dir = norm(sub(pb, pa));
  const sd = norm(cross([0, 1, 0], dir));
  for (const sgn of [-1, 1]) {
    O.begin(`passage wall ${sgn}`, { layer: KL.daub, kind: KIND.wall, tIn: 0.55, extraB: 0.68, grounded: true, sink: 0.16 });
    const a = add(pa, mul(sd, sgn * 0.6)), b = add(pb, mul(sd, sgn * 0.6));
    surface(O, 3, 3, false, (ri, c) => {
      const p = lerp3(a, b, c / 2);
      const y = [-0.16, 0.5, 1.2][ri];
      return { p: [p[0], y, p[2]], u: (c / 2) * len(sub(b, a)), v: y, tint: ri === 0 ? [0.75, 0.68, 0.6] : [1, 1, 1] };
    }, (p) => sub(p, mul(sd, sgn)), (_ri, c) => lerp3(a, b, c / 2));
  }
  const mid = lerp3(pa, pb, 0.5);
  const PR: RoofSpec = { cx: mid[0], cz: mid[2], ax: 1.0, az: len(sub(pb, pa)) / 2 + 0.7, n: 3, ye: 1.05, top: own?.passageTop ?? 1.95, topX: 0.03, topZ: len(sub(pb, pa)) / 2 + 0.35, doorLift: 0, doorA: 0, doorW: 1, kp: 1, yp: 1, round: 0.3, lumps: 0.03, seed };
  // Rotate the passage roof onto the passage axis: build it in its own frame by mapping x/z after the fact.
  const passage = new Builder(parts);
  thatchRoof(passage, passage, PR, { courses: [4, 3, 2, 0][L.lod], segs: L.seg(28), shellRows: [4, 3, 2, 2][L.lod], t0: 0.8, t1: 0.95, seed: seed + 3, rim: false, ignite: 0 });
  const yaw = Math.atan2(dir[0], dir[2]);
  let o0 = O.count, c0 = C.count;
  mergeRotated(O, C, passage, mid, yaw);
  own?.thatched(O, C, o0, c0);

  const ignite = Math.PI / 2 + 0.6;
  o0 = O.count;
  c0 = C.count;
  thatchRoof(O, C, R, { courses: [8, 5, 3, 0][L.lod], segs: L.seg(48), shellRows: [8, 6, 4, 3][L.lod], t0: 0.75, t1: 0.97, seed: seed + 2, rim: L.lod <= 2, ignite });
  own?.thatched(O, C, o0, c0);
  const top = roofPoint(R, 1, 0);
  smokeHoleCollar(O, C, [cx, top[1], cz], 0.2, L, 0.98, seed);
  if (own) own.dress(O, C, W, R);
  else roofSkirt(O, L, 1.0, 4, 0.68, 0.95, 10, [cx, R.ye, cz], (s, a) => roofPoint(R, s, a, 0.13));

  // Finished: drying rack with hides beside the annex; pots by the main door.
  if (L.lod <= 2) {
    const rk: V3 = [1.65, 0, -2.6];
    const ax: V3 = norm([0.25, 0, 1]);
    const sdr = norm(cross([0, 1, 0], ax));
    const ends = [add(rk, mul(ax, -0.95)), add(rk, mul(ax, 0.95))];
    for (const [k, e] of ends.entries()) {
      for (const sgn of [-1, 1]) {
        O.begin(`rack leg ${k} ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: 1.0 + k * 0.004, grounded: true, sink: 0.12 });
        pole(O, add(add(e, mul(sdr, sgn * 0.45)), [0, -0.12, 0]), add(e, [0, 1.75, 0]), 0.035, 0.028, seed + 700 + k * 2 + sgn, Math.max(3, L.sides - 2), 2, 0.04);
      }
    }
    O.begin('rack bar', { layer: KL.wood, kind: KIND.solid, tIn: 1.01 });
    pole(O, add(ends[0], [0, 1.62, 0]), add(ends[1], [0, 1.62, 0]), 0.03, 0.028, seed + 710, Math.max(3, L.sides - 2), 2, 0.03);
    if (L.lod <= 1) {
      for (const e of ends) {
        O.begin('rack lashing', { layer: KL.rope, kind: KIND.solid, tIn: 1.012 });
        lashing(O, add(e, [0, 1.62, 0]), ax, 0.03, 0.08, L.sides);
      }
    }
    for (let k = 0; k < 2; k++) {
      C.begin(`rack hide ${k}`, { layer: KL.hide, kind: KIND.hide, tIn: 1.02 + k * 0.006, tint: k ? [0.82, 0.74, 0.66] : [1.0, 0.92, 0.82] });
      const t0 = add(add(ends[0], mul(ax, 0.2 + k * 0.85)), [0, 1.6, 0]);
      panel(C, t0, add(t0, mul(ax, 0.7)), 1.0 - k * 0.15, L.lod >= 1 ? 2 : 4, L.lod >= 1 ? 2 : 5, 0.04, 0.0, seed + 720 + k, sdr);
    }
    const potAt: V3[] = [[-1.2, 0, SMALL.cz + SMALL.rz + 0.35], [-0.95, 0, SMALL.cz + SMALL.rz + 0.62], [-1.48, 0, SMALL.cz + SMALL.rz + 0.12]];
    potAt.forEach((p, k) => pot(O, [p[0], -0.03, p[2] + (own?.potsOut ?? 0)], [0.42, 0.3, 0.26][k], [0.17, 0.14, 0.13][k], seed + 800 + k, 1.02 + k * 0.004, L.seg(14)));
  }
  if (L.lod <= 2) groundDecals(D, W, 0.5, L, seed);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [[cx, top[1] + 0.08, cz]], flames: flamesOn(R, 32, seed + 1, ignite), hearth: [cx, 0.4, cz] };
}

/** Copies a builder's vertices into O (opaque kinds) and C (cards), turned by yaw about y and moved to `at`. */
export function mergeRotated(O: Builder, C: Builder, src: Builder, at: V3, yaw: number): void {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const rot = (x: number, y: number, z: number, move: boolean): V3 => {
    // Map local (x across, z along) so +z points along yaw.
    const rx = x * cy + z * sy, rz = -x * sy + z * cy;
    return move ? [rx + at[0] - 0, y, rz + at[2]] : [rx, y, rz];
  };
  const map = new Map<number, number>();
  const n = src.count;
  for (let i = 0; i < n; i++) {
    const kind = src.a[i * 4 + 1];
    const dst = kind === KIND.card ? C : O;
    const P = rot(src.pos[i * 3] - at[0], src.pos[i * 3 + 1], src.pos[i * 3 + 2] - at[2], true);
    const Nn = rot(src.nrm[i * 3], src.nrm[i * 3 + 1], src.nrm[i * 3 + 2], false);
    const T = rot(src.tan[i * 3], src.tan[i * 3 + 1], src.tan[i * 3 + 2], false);
    const Pv = rot(src.b[i * 4] - at[0], src.b[i * 4 + 1], src.b[i * 4 + 2] - at[2], true);
    dst.pos.push(...P);
    dst.nrm.push(...Nn);
    dst.tan.push(...T);
    dst.uv.push(src.uv[i * 2], src.uv[i * 2 + 1]);
    dst.a.push(src.a[i * 4], src.a[i * 4 + 1], src.a[i * 4 + 2], src.a[i * 4 + 3]);
    dst.b.push(Pv[0], Pv[1], Pv[2], src.b[i * 4 + 3]);
    dst.c.push(src.c[i * 4], src.c[i * 4 + 1], src.c[i * 4 + 2], src.c[i * 4 + 3]);
    map.set(i, dst.count - 1);
  }
  for (let k = 0; k < src.idx.length; k += 3) {
    const a = src.idx[k], b = src.idx[k + 1], c = src.idx[k + 2];
    const da = src.a[a * 4 + 1] === KIND.card ? C : O;
    da.idx.push(map.get(a)!, map.get(b)!, map.get(c)!);
  }
}

/**
 * The longhouse's gable end: the daub wall filling the arch under the roof above the front wall, thick rope-bound
 * rolls of thatch along both verges (they hide the courses' cut ends), and crossed barge poles at the apex.
 */
export function gableEnd(O: Builder, W: WallSpec, R: RoofSpec, L: LodOpts, seed: number, barge = true): void {
  const zWall = (x: number): number => W.rz * Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x) / W.rx), W.n)), 1 / W.n);
  // Wall top over a front point x: the wall's parameter angle there (front half) gives its height.
  const topAt = (x: number): number => wallTop(W, Math.acos(Math.sign(x) * Math.pow(Math.min(1, Math.abs(x) / W.rx), W.n / 2)));
  // The roof's underside where it crosses the front wall.
  const Rw: RoofSpec = { ...R, gableZ: W.rz };
  const out = gableOutline(Rw, L.lod >= 2 ? 6 : 14, -0.1);
  // (Only as wide as the wall: a wider roof overhangs it.)
  const half = out.filter((p) => p[0] > 0.02 && p[0] < W.rx * 0.98);
  const xs = [...half.map((p) => -p[0]), 0, ...half.map((p) => p[0]).reverse()];
  const ys = [...half.map((p) => p[1]), R.top - 0.12, ...half.map((p) => p[1]).reverse()];
  O.begin('gable wall', { layer: KL.daub, kind: KIND.wall, tIn: 0.56, extraB: 0.7, extraC: 0.6 });
  surface(
    O, 3, xs.length, false,
    (ri, c) => {
      const x = xs[c];
      const bottom = topAt(x) - 0.04;
      const top = Math.max(bottom, ys[c] - 0.04);
      const y = bottom + (top - bottom) * (ri / 2);
      return { p: [x, y, zWall(x) - 0.005], u: x, v: y, tint: ri === 2 ? [0.62, 0.58, 0.52] : [1, 0.98, 0.95], ec: 0.6 };
    },
    (p) => [p[0], p[1], p[2] - 1],
    (_r, c) => [xs[c], topAt(xs[c]), zWall(xs[c])],
  );
  // Verge rolls along both sides of the gable cut.
  const verge = gableOutline(R, L.lod >= 2 ? 5 : 12, 0.06);
  for (const sgn of [-1, 1]) {
    const pts = verge.map((p) => [sgn * Math.abs(p[0]), p[1], p[2] + 0.02] as V3);
    O.begin(`verge roll ${sgn}`, { layer: KL.thatch, kind: KIND.shell, tIn: 0.955, tint: [0.92, 0.88, 0.8], extraC: 0.4 });
    tube(O, pts, pts.map((_, k) => 0.12 - 0.03 * (k / pts.length)), Math.max(4, L.sides), pts[0], false, 1, 0.25, seed + 30 + sgn);
    if (L.lod <= 1) {
      for (let k = 1; k < pts.length - 1; k += 2) {
        O.begin('verge binding', { layer: KL.rope, kind: KIND.solid, tIn: 0.965 });
        lashing(O, pts[k], sub(pts[k + 1], pts[k - 1]), 0.12, 0.07, L.sides + 1);
      }
    }
  }
  // Crossed barge poles at the apex.
  if (barge && L.lod <= 2) {
    const apex = verge[verge.length - 1];
    const low = verge[Math.floor(verge.length * 0.45)];
    for (const sgn of [-1, 1]) {
      const a: V3 = [sgn * Math.abs(low[0]), low[1] + 0.12, R.gableZ! + 0.16];
      const d = norm(sub([0, apex[1] + 0.12, a[2]], a));
      O.begin(`barge pole ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.99, tint: [0.9, 0.85, 0.78] });
      pole(O, a, add([0, apex[1] + 0.12, a[2]], mul(d, 0.75)), 0.06, 0.04, seed + 40 + sgn, L.sides, 3, 0.03);
    }
  }
}

/**
 * The large Hut: a longhouse about 11 x 5 m and 4 m tall under one long thatched ridge, two smoke holes, carved
 * door posts at the gable end (the door end), a banner pole and a woodpile along one wall.
 */
function buildLarge(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const doorA = Math.PI / 2;
  const W: WallSpec = { cx: 0, cz: 0, rx: 2.45, rz: 5.4, n: 6, h: 1.3, hDoor: DOOR_H + 0.18, doorA, doorHalf: DOOR_W / 2 };
  const R: RoofSpec = { cx: 0, cz: 0, ax: 3.1, az: 6.1, n: 4, ye: 1.42, top: 4.0, topX: 0.06, topZ: 3.6, doorLift: 0, doorA, doorW: 0.22, kp: 1, yp: 1, gableZ: 5.78, round: 0.22, lumps: 0.07, seed };
  addRoomBasics(O, C, L, W, R, seed, {
    stakes: [[-2.75, 0, -5.6], [-2.75, 0, 0], [-2.75, 0, 5.6], [2.75, 0, 5.6], [2.75, 0, 0], [2.75, 0, -5.6]],
    pileAt: [[2.45, 0, -3.8], [-2.45, 0, -3.8]],
    pileAxis: [0, 0, 1],
    tribePaint: 1,
    skull: true,
    doorPosts: 'carved',
  });
  // Main posts along the walls (footings 12 - 20 %, the rest in the frame stage), outside the daub.
  const postZ = [-4.2, -2.8, -1.4, 0, 1.4, 2.8, 4.2];
  let pk = 0;
  for (const sgn of [-1, 1])
    for (const z of postZ) {
      const x = sgn * 2.5 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z) / 5.4, 6)), 1 / 6) + sgn * 0.04;
      O.begin(`wall post ${pk}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.13 + (0.12 * pk) / 14, grounded: true, sink: 0.25, tint: [1, 0.96, 0.9] });
      pole(O, [x, -0.25, z], [x, 1.5, z], 0.1, 0.085, seed + 900 + pk, L.sides, L.lod >= 2 ? 2 : 3, 0.03);
      if (L.lod <= 1) {
        O.begin(`wall post lashing ${pk}`, { layer: KL.rope, kind: KIND.solid, tIn: 0.47 });
        lashing(O, [x, 1.3, z], [0, 1, 0], 0.09, 0.12, L.sides + 1);
      }
      pk++;
    }
  wall(O, W, { sections: L.lod >= 2 ? 6 : 12, colsPer: L.lod >= 2 ? 3 : 6, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed, paint: 1 });
  const ignite = -Math.PI / 2;
  thatchRoof(O, C, R, { courses: [12, 8, 4, 0][L.lod], segs: L.seg(110), shellRows: [11, 8, 5, 4][L.lod], t0: 0.75, t1: 0.96, seed, rim: L.lod <= 2, ignite });
  gableEnd(O, W, R, L, seed);
  // Ridge: a pole bound with rope, with pegged cross sticks; it runs out past the gable.
  O.begin('ridge pole', { layer: KL.wood, kind: KIND.solid, tIn: 0.965, tint: [0.85, 0.8, 0.74] });
  pole(O, [0, R.top + 0.07, -R.topZ - 0.3], [0, R.top + 0.06, R.gableZ! + 0.45], 0.09, 0.08, seed + 950, L.sides, 6, 0.02);
  if (L.lod <= 2) {
    const cross = L.lod >= 2 ? 4 : 8;
    for (let k = 0; k <= cross; k++) {
      const z = -R.topZ + ((R.topZ + R.gableZ! - 0.3) * k) / cross;
      O.begin(`ridge peg ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.975 + (0.02 * k) / cross });
      for (const sgn of [-1, 1]) pole(O, [-sgn * 0.45, R.top - 0.25, z], [sgn * 0.3, R.top + 0.35, z], 0.035, 0.03, seed + 960 + k * 2 + sgn, 3, 2, 0.04);
      if (L.lod <= 1) {
        O.begin(`ridge binding ${k}`, { layer: KL.rope, kind: KIND.solid, tIn: 0.98 + (0.015 * k) / cross });
        lashing(O, [0, R.top + 0.09, z], [0, 0, 1], 0.09, 0.16, L.sides + 1);
      }
    }
  }
  const smoke: V3[] = [];
  for (const z of [-1.9, 1.9]) {
    const at: V3 = [0, R.top + 0.02, z];
    smokeHoleCollar(O, C, at, 0.28, L, 0.985, seed);
    smoke.push([0, R.top + 0.2, z]);
  }
  // Step 108: a runner in the tribe's dye along the ridge, its sign on both slopes.
  ridgeRunner(O, L, 1.0, -3.3, 5.5, 0, 1.6, (side, d, z) => {
    // The point of the roof's contour at this height that lies at z (its angle from the side, by halving).
    const s = 1 - d * 0.2;
    let lo = z < 0 ? -Math.PI / 2 : 0, hi = z < 0 ? 0 : Math.PI / 2;
    const at = (a: number): number => (side > 0 ? a : Math.PI - a);
    const free = { ...R, gableZ: R.gableZ };
    for (let k = 0; k < 24; k++) {
      const m = (lo + hi) / 2;
      if (roofPoint(free, s, at(m))[2] < z) lo = m;
      else hi = m;
    }
    const p = roofPoint(free, s, at((lo + hi) / 2), 0.14);
    return [d === 0 ? 0 : p[0], d === 0 ? R.top + 0.2 : p[1], z];
  });
  // Carved door posts at the gable end, painted in tribe dye, with a bison skull above the door.
  if (L.lod <= 2) {
    const doorP = wallPoint(W, doorA, 0);
    for (const sgn of [-1, 1]) {
      const base: V3 = [sgn * 0.82, 0, doorP[2] + 0.35];
      O.begin(`carved post ${sgn}`, { layer: KL.carved, kind: KIND.carved, tIn: 1.0 + (sgn > 0 ? 0.008 : 0), grounded: true, sink: 0.25 });
      pole(O, add(base, [0, -0.25, 0]), add(base, [0, 2.55, 0]), 0.16, 0.13, seed + 980 + sgn, L.sides + 2, 4, 0.0, true);
      O.begin(`carved post cap ${sgn}`, { layer: KL.carved, kind: KIND.carved, tIn: 1.01 });
      lathe(O, add(base, [0, 2.5, 0]), [[0.13, 0], [0.17, 0.1], [0.12, 0.22], [0.02, 0.3]], L.seg(12), base);
    }
    // A tall banner beside the door (step 108: taller, with the tribe's sign), horns on its top.
    const bp: V3 = [2.62, 0, 5.15];
    tribeBanner(O, C, L, seed + 990, bp, [0, 0, 1], { h: 5.6, w: 0.95, drop: 2.3, tIn: 1.015 });
    if (L.lod <= 1) {
      O.begin('banner horns', { layer: KL.wood, kind: KIND.solid, tIn: 1.03, tint: [1.3, 1.25, 1.1] });
      for (const sgn of [-1, 1]) {
        const pts: V3[] = [];
        for (let k = 0; k <= 4; k++) {
          const t = k / 4;
          pts.push(add(bp, [sgn * (0.05 + 0.25 * t), 5.55 + 0.25 * t * t, 0]));
        }
        tube(O, pts, pts.map((_, k) => 0.035 - 0.025 * (k / 4)), 4, bp);
      }
    }
    // Woodpile along the right wall (split logs end-out).
    logPile(O, [2.83, 0, -1.2], [1, 0, 0], L.lod >= 1 ? [9, 8, 7] : [16, 15, 14, 12], 0.4, 0.085, seed + 1000, { tIn: 1.01, sides: L.sides, name: 'woodpile' });
  }
  if (L.lod <= 2) groundDecals(D, W, 0.57, L, seed);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke, flames: flamesOn(R, 90, seed, ignite), hearth: [0, 0.4, 2.5] };
}

// ---------------------------------------------------------------- step 8: the Campfire and the Spirit Circle

/** Antlers (a shed pair, bone): a curved beam with three tines each, lying on the ground. */
function antlers(O: Builder, at: V3, yaw: number, size: number, sides: number): void {
  O.begin('antlers', { layer: KL.daub, kind: KIND.solid, tint: [1.3, 1.22, 1.08], grounded: true });
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const rot = (x: number, y: number, z: number): V3 => [at[0] + x * cy - z * sy, at[1] + y, at[2] + x * sy + z * cy];
  for (const side of [-1, 1]) {
    const beam: V3[] = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      beam.push(rot(side * (0.05 + 0.32 * t) * size, (0.03 + 0.1 * Math.sin(t * Math.PI)) * size, (0.5 * t - 0.12 * t * t) * size));
    }
    tube(O, beam, beam.map((_, k) => (0.032 - 0.018 * (k / 6)) * size), sides, at);
    for (const [k, len] of [[2, 0.18], [3, 0.22], [5, 0.16]] as const) {
      const b = beam[k];
      const tip: V3 = [b[0] + side * 0.03 * size, b[1] + len * size, b[2] + 0.04 * size];
      tube(O, [b, lerp3(b, tip, 0.5), tip], [0.018 * size, 0.013 * size, 0.006 * size], Math.max(3, sides - 1), at);
    }
  }
}

/** A log seat: a split log on two stub legs, lying across at its place (angle a, radians from +z), at radius r. */
function logSeat(O: Builder, C: Builder, r: number, a: number, seed: number, L: LodOpts, hide: boolean): void {
  const rr = rng(seed);
  const c: V3 = [Math.sin(a) * r, 0, Math.cos(a) * r];
  const t: V3 = [Math.cos(a), 0, -Math.sin(a)];
  const half = 0.7 + rr() * 0.12;
  const yLog = 0.36;
  O.begin('seat log', { layer: KL.pinebark, kind: KIND.solid, tint: [0.92, 0.88, 0.82] });
  const a0 = add(c, add(mul(t, -half), [0, yLog, 0])), a1 = add(c, add(mul(t, half), [0, yLog + (rr() - 0.5) * 0.03, 0]));
  tube(O, [a0, lerp3(a0, a1, 0.5), a1], [0.16, 0.17, 0.155], L.sides + 2, c, true, 1, 0.12, seed);
  // The sitting face: an adzed flat top (lighter wood), worn smooth.
  O.begin('seat top', { layer: KL.wood, kind: KIND.solid, tint: [1.08, 1.0, 0.9] });
  const n: V3 = [0, 1, 0];
  const out: V3 = [Math.sin(a), 0, Math.cos(a)];
  const q = [add(a0, add(mul(out, -0.12), [0, 0.13, 0])), add(a1, add(mul(out, -0.12), [0, 0.13, 0])), add(a1, add(mul(out, 0.12), [0, 0.13, 0])), add(a0, add(mul(out, 0.12), [0, 0.13, 0]))];
  const ids = q.map((p, k) => O.v(p, n, t, k === 1 || k === 2 ? half * 2 : 0, k >= 2 ? 0.24 : 0, c));
  O.quad(ids[0], ids[1], ids[2], ids[3]);
  for (const s of [-1, 1]) {
    O.begin('seat leg', { layer: KL.pinebark, kind: KIND.solid, grounded: true, sink: 0.12, tint: [0.8, 0.76, 0.7] });
    const lp = add(c, mul(t, s * (half - 0.2)));
    tube(O, [add(lp, [0, -0.12, 0]), add(lp, [0, yLog - 0.05, 0])], [0.11, 0.1], L.sides + 1, lp, false);
  }
  if (hide && L.lod <= 1) {
    // A hide thrown over the seat, hanging down at the back.
    C.begin('seat hide', { layer: KL.hide, kind: KIND.hide, tint: [1.05, 0.95, 0.85] });
    const h0 = add(add(c, mul(t, -0.38)), [0, yLog + 0.17, 0]), h1 = add(add(c, mul(t, 0.38)), [0, yLog + 0.17, 0]);
    panel(C, add(h0, mul(out, -0.12)), add(h1, mul(out, -0.12)), 0.5, 4, 4, 0.04, 0.05, seed + 3, out);
  }
}

/** The Campfire (2 x 2 cells): fire ring, coals and a burning lean-to of logs, log seats, dance ground, offerings, banner. */
export function buildCampfire(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const CL = CAMPFIRE_LAYOUT;
  const step = Math.PI / 30;
  // Fire ring: rounded field stones, sooted on the inside and the top.
  const ringN = [13, 11, 9, 7][L.lod];
  for (let k = 0; k < ringN; k++) {
    const a = (k / ringN) * Math.PI * 2 + r() * 0.15;
    const rad = CL.ringR / 100 + (r() - 0.5) * 0.05;
    const c: V3 = [Math.sin(a) * rad, 0.04, Math.cos(a) * rad];
    const from = O.count;
    O.begin('fire ring stone', { layer: KL.stone, kind: KIND.solid, grounded: true, sink: 0.05, tint: [0.95, 0.93, 0.9] });
    stone(O, c, 0.15 + r() * 0.06, 0.12 + r() * 0.05, 0.12 + r() * 0.05, seed + 50 + k, L.lod <= 1 ? 1 : 0, a);
    // Soot: dark towards the fire and over the top.
    O.retint(from, (p, nn, tt) => {
      const inward = -(p[0] * Math.sin(a) + p[2] * Math.cos(a)) + rad;
      const k2 = Math.min(1, Math.max(0, inward * 6 + 0.25 + nn[1] * 0.35));
      return [tt[0] * (1 - 0.82 * k2), tt[1] * (1 - 0.84 * k2), tt[2] * (1 - 0.85 * k2)];
    });
  }
  // The ember bed: a low mound of glowing coals and ash in the ring.
  O.begin('coals', { layer: KL.stone, kind: KIND.ember, tint: [0.25, 0.22, 0.2] });
  const segs = L.seg(20);
  surface(O, 4, segs, true, (ri, ci) => {
    const a = (ci / segs) * Math.PI * 2;
    const rad = [0.02, 0.22, 0.42, 0.62][ri];
    const y = [0.1, 0.085, 0.05, 0.0][ri] + 0.02 * noise2(a * 3, ri, seed);
    return { p: [Math.sin(a) * rad, y, Math.cos(a) * rad], u: Math.sin(a) * rad * 2, v: Math.cos(a) * rad * 2 };
  }, (p) => [p[0], -1, p[2]], () => [0, 0, 0]);
  // Logs: a lean-to of half-burnt logs, charred towards the fire, glowing where they burn; two more fallen in.
  const logs = L.lod >= 2 ? 4 : 6;
  for (let k = 0; k < logs; k++) {
    const a = (k / logs) * Math.PI * 2 + r() * 0.3;
    const foot: V3 = [Math.sin(a) * 0.55, 0.05, Math.cos(a) * 0.55];
    const top: V3 = [Math.sin(a) * 0.06 + (r() - 0.5) * 0.05, 0.62 + r() * 0.12, Math.cos(a) * 0.06 + (r() - 0.5) * 0.05];
    const from = O.count;
    O.begin('fire log', { layer: KL.pinebark, kind: KIND.solid, tint: [0.5, 0.45, 0.4] });
    tube(O, [foot, lerp3(foot, top, 0.5), top], [0.06 + r() * 0.015, 0.055, 0.04], L.sides, foot, true, 1, 0.15, seed + 70 + k);
    // Charred: black higher up (the fire's end), bark lower down.
    O.retint(from, (p, _n, tt) => {
      const ch = Math.min(1, Math.max(0, (p[1] - 0.18) * 2.2));
      return [tt[0] * (1 - 0.88 * ch), tt[1] * (1 - 0.9 * ch), tt[2] * (1 - 0.9 * ch)];
    });
    // Glowing ember patches on the burning part.
    if (L.lod <= 1) {
      O.begin('log embers', { layer: KL.stone, kind: KIND.ember, tint: [0.2, 0.18, 0.16] });
      const e0 = lerp3(foot, top, 0.45), e1 = lerp3(foot, top, 0.9);
      tube(O, [e0, e1], [0.062, 0.045], L.sides, e0);
    }
  }
  for (let k = 0; k < 2; k++) {
    const a = r() * Math.PI * 2;
    const c: V3 = [Math.sin(a) * 0.28, 0.08, Math.cos(a) * 0.28];
    const d: V3 = [Math.cos(a + 0.7), 0, -Math.sin(a + 0.7)];
    O.begin('fallen log', { layer: KL.pinebark, kind: KIND.solid, tint: [0.12, 0.1, 0.09] });
    tube(O, [add(c, mul(d, -0.28)), add(c, mul(d, 0.28))], [0.055, 0.05], L.sides, c, true);
  }
  // Log seats round the fire, two with a hide thrown over.
  CL.benchA.forEach((a, k) => logSeat(O, C, CL.benchR / 100, a * step, seed + 200 + k, L, k === 1 || k === 4));
  // Offerings at the ring: antlers, pots and a bowl.
  if (L.lod <= 2) {
    antlers(O, [Math.sin(1.25) * 1.15, -0.012, Math.cos(1.25) * 1.15], 2.4, 1, Math.max(3, L.sides - 1));
    pot(O, [Math.sin(1.9) * 1.25, 0, Math.cos(1.9) * 1.25], 0.34, 0.15, seed + 31, -1, L.seg(16));
    pot(O, [Math.sin(2.15) * 1.3, 0, Math.cos(2.15) * 1.3], 0.24, 0.11, seed + 32, -1, L.seg(14));
    pot(O, [Math.sin(-1.4) * 1.2, 0, Math.cos(-1.4) * 1.2], 0.12, 0.17, seed + 33, -1, L.seg(14));
    // A stack of firewood for the evening behind one seat.
    logPile(O, [Math.sin(-2.2) * 3.12, 0, Math.cos(-2.2) * 3.12], [Math.cos(-2.2), 0, -Math.sin(-2.2)], L.lod >= 1 ? [3, 2] : [4, 3, 2], 0.9, 0.07, seed + 40, { tIn: -1, sides: L.sides, name: 'firewood' });
  }
  // The banner pole at the back: a crossbar, the tribe's banner and feathers.
  const bp: V3 = [Math.sin(CL.bannerA * step) * (CL.bannerR / 100), 0, Math.cos(CL.bannerA * step) * (CL.bannerR / 100)];
  if (T) {
    T.banner(O, C, L, bp, 4.6, seed + 9);
    T.foot(O, L, bp, 0.62, 0.45, -1, seed + 12);
    T.emblem(O, C, L, add(bp, [0, 1.45, 0.16]), 0.85, 0.12, -1, seed);
  } else tribeBanner(O, C, L, seed + 9, bp, [0, 0, 1], { h: 4.6, w: 1.0, drop: 2.3, tIn: -1 });
  // Decals: the burnt ash bed under the fire, packed earth with worn footprints round the fire and on the ring they dance on.
  if (L.lod <= 2) {
    D.begin('ash bed', { layer: KL.stone, kind: KIND.ashBed });
    surface(D, 4, segs, true, (ri, ci) => {
      const a = (ci / segs) * Math.PI * 2;
      const wob = 0.12 * noise2(a * 2.3, 0, seed + 8);
      const rad = [0, 0.7, 1.05 + wob, 1.55 + wob * 2][ri];
      return { p: [Math.sin(a) * rad, 0.025, Math.cos(a) * rad], u: Math.sin(a) * rad, v: Math.cos(a) * rad, eb: [1, 1, 0.8, 0][ri] };
    }, (p) => [p[0], p[1] - 1, p[2]], () => [0, 0, 0]);
    const ground = (name: string, cz: number, r0: number, r1: number, strength: number): void => {
      D.begin(name, { layer: KL.turf, kind: KIND.trample });
      surface(D, 3, segs, true, (ri, ci) => {
        const a = (ci / segs) * Math.PI * 2;
        const wob = 0.25 * noise2(a * 1.7, cz, seed + 4);
        const rad = [r0, (r0 + r1) / 2, r1 + wob][ri];
        return { p: [Math.sin(a) * rad, 0.02, cz + Math.cos(a) * rad], u: Math.sin(a) * rad, v: cz + Math.cos(a) * rad, eb: [strength, strength, 0][ri] };
      }, (p) => [p[0], p[1] - 1, p[2]], () => [0, 0, cz]);
    };
    ground('fire ground', 0, 1.45, 3.3, 0.75);
    // The ring they dance on, round the seats.
    D.begin('dance ground', { layer: KL.turf, kind: KIND.trample });
    surface(D, 4, segs, true, (ri, ci) => {
      const a = (ci / segs) * Math.PI * 2, wob = 0.25 * noise2(a * 1.7, 3, seed + 6), rad = CL.danceR / 100 + [-0.95, -0.35, 0.35, 0.95][ri] + wob;
      return { p: [Math.sin(a) * rad, 0.022, Math.cos(a) * rad], u: Math.sin(a) * rad, v: Math.cos(a) * rad, eb: [0, 0.9, 0.9, 0][ri] };
    }, (p) => [p[0], p[1] - 1, p[2]], () => [0, 0, 0]);
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.4, 0] };
}

/** How wide a standing stone h high still is at y (1 at its foot, rounded off at the top). */
function stoneWidth(h: number, y: number): number {
  const k = y / h;
  const top = k > 0.8 ? Math.sqrt(Math.max(0, 1 - ((k - 0.8) / 0.2) ** 2)) : 1;
  return (1 - 0.22 * k) * (0.15 + 0.85 * top);
}

/** A standing stone's outline: the point round it at angle c, y up. */
function stonePoint(at: V3, inward: V3, h: number, w: number, t: number, seed: number): (c: number, y: number) => V3 {
  const side = norm(cross([0, 1, 0], inward));
  const lean = (rng(seed)() - 0.5) * 0.08;
  const noiseAt = (c: number, y: number): number => 1 + 0.1 * noise2(c * 2.1 + seed, y * 1.4, seed) + 0.04 * noise2(c * 6.3, y * 5.1, seed + 3);
  return (c, y) => {
    const k = stoneWidth(h, y) * noiseAt(c, y);
    return add(add(at, [0, y, 0]), add(mul(side, Math.cos(c) * w * k + lean * y), mul(inward, Math.sin(c) * t * k)));
  };
}

/** A rough standing stone: rows up its height, an oval section with noise, a rounded top. Returns its inner face. */
function standingStone(O: Builder, at: V3, inward: V3, h: number, w: number, t: number, seed: number, L: LodOpts): (s: number, y: number) => { p: V3; n: V3 } {
  const sink = 0.28;
  const rows = [12, 8, 6, 4][L.lod];
  const cols = [20, 14, 10, 6][L.lod];
  const point = stonePoint(at, inward, h, w, t, seed);
  O.begin('standing stone', { layer: KL.stone, kind: KIND.solid, grounded: true, sink, tint: [1.02, 1.02, 0.98] });
  const from = O.count;
  surface(O, rows + 1, cols, true, (ri, ci) => {
    const y = -sink + ((h + sink) * ri) / rows;
    const c = (ci / cols) * Math.PI * 2;
    return { p: point(c, Math.min(h, y)), u: (c * (w + t)) / 2, v: y };
  }, (p) => [at[0], p[1], at[2]], () => at);
  // Lichen and weathering: lighter, greener patches; darker towards the ground.
  O.retint(from, (p, _n, tt) => {
    const li = Math.max(0, noise2(p[0] * 3.1 + p[2] * 2.3, p[1] * 2.7, seed + 5) - 0.55) * 1.6;
    const low = Math.max(0, 0.35 - p[1]) * 1.2;
    return [tt[0] * (1 + li * 0.15 - low), tt[1] * (1 + li * 0.25 - low), tt[2] * (1 - li * 0.1 - low)];
  });
  // The inner face at lateral offset s (m) and height y: the surface point and its outward direction.
  return (s: number, y: number) => {
    const cc = Math.acos(Math.max(-1, Math.min(1, s / (w * stoneWidth(h, y)))));
    return { p: point(cc, y), n: inward };
  };
}

/** A flat spiral of glowing groove laid on a surface: centre (s0, y0) on face(), turns, outer radius (m). */
function spiralGroove(O: Builder, face: (s: number, y: number) => { p: V3; n: V3 }, s0: number, y0: number, turns: number, rOut: number, seed: number, strength: number, sides: number): void {
  O.begin('spirit spiral', { layer: KL.stone, kind: KIND.spirit, tint: [0.55, 0.16, 0.08], extraB: strength });
  const n = Math.round(turns * 18);
  const pts: V3[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const a = t * turns * Math.PI * 2 + seed;
    const rr = 0.02 + (rOut - 0.02) * t;
    const f = face(s0 + Math.cos(a) * rr, y0 + Math.sin(a) * rr);
    pts.push(add(f.p, mul(f.n, 0.004)));
  }
  tube(O, pts, pts.map(() => 0.013), sides, pts[0]);
}

/** The Spirit Circle (3 x 3 cells): a horseshoe of standing stones with carved spirals, the totem at the back. */
export function buildCircle(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const SL = CIRCLE_LAYOUT;
  const step = Math.PI / 30;
  const stones = circleStones();
  const tops: V3[] = [];
  stones.forEach((s, k) => {
    const a = s.a * step;
    const at: V3 = [s.x / 100, 0, s.z / 100];
    const inward: V3 = [-Math.sin(a), 0, -Math.cos(a)];
    const r = rng(seed + k * 17);
    const h = s.h / 100, w = 0.42 + r() * 0.12, t = 0.24 + r() * 0.06;
    const face = standingStone(O, at, inward, h, w, t, seed + 300 + k, L);
    // (A tribe ties its cloth round every stone, and sets its horns or mane on the taller ones.)
    if (T) T.stone(O, C, L, stonePoint(at, inward, h, w, t, seed + 300 + k), at, h, seed + k);
    tops.push([at[0], h - 0.15, at[2]]);
    if (L.lod <= 1) spiralGroove(O, face, (r() - 0.5) * 0.1, h * (0.5 + r() * 0.1), 2.3, 0.2 + r() * 0.04, k * 1.3, 0.22, L.lod === 0 ? 4 : 3);
  });
  // The totem at the back: a carved pole, the tribe animal (a bison head with horns) on top, a mask below it,
  // grooves that glow turquoise, rope bands, streamers.
  const tp: V3 = [Math.sin(SL.totemA * step) * (SL.totemR / 100), 0, Math.cos(SL.totemA * step) * (SL.totemR / 100)];
  const H = 4.1;
  const rad = (y: number): number => 0.27 - 0.035 * (y / H);
  O.begin('totem pole', { layer: KL.carved, kind: KIND.carved, grounded: true, sink: 0.3, tint: [0.9, 0.82, 0.72] });
  const polePts: V3[] = [];
  for (let k = 0; k <= 8; k++) polePts.push(add(tp, [0, -0.3 + ((H + 0.3) * k) / 8, 0]));
  tube(O, polePts, polePts.map((p) => rad(p[1])), L.sides + 5, tp, true, 1, 0, seed);
  const front: V3 = [0, 0, 1];
  // A point on the pole's front: lateral s (m along the surface), height y.
  const poleFace = (s: number, y: number): { p: V3; n: V3 } => {
    const r0 = rad(y);
    const ang = s / r0;
    const n: V3 = [Math.sin(ang), 0, Math.cos(ang)];
    return { p: add(add(tp, [0, y, 0]), mul(n, r0)), n };
  };
  for (const y of [1.0, 2.25, 3.25]) {
    O.begin('totem band', { layer: KL.rope, kind: KIND.solid });
    lashing(O, add(tp, [0, y, 0]), [0, 1, 0], rad(y), 0.1, L.sides + 3);
  }
  // The mask: a broad oval face standing out from the pole, brow and nose ridges, glowing eyes.
  const maskC = add(tp, [0, 2.72, rad(2.72) * 0.75]);
  O.begin('totem mask', { layer: KL.carved, kind: KIND.carved, tint: [0.95, 0.86, 0.74] });
  stone(O, maskC, 0.27, 0.36, 0.13, seed + 401, L.lod <= 1 ? 1 : 0, 0);
  O.begin('totem brow', { layer: KL.carved, kind: KIND.carved, tint: [0.85, 0.76, 0.66] });
  stone(O, add(maskC, [0, 0.12, 0.1]), 0.24, 0.05, 0.05, seed + 402, 0, 0);
  stone(O, add(maskC, [0, -0.06, 0.12]), 0.05, 0.12, 0.06, seed + 403, 0, 0);
  for (const sx of [-1, 1]) {
    O.begin('totem eye', { layer: KL.stone, kind: KIND.spirit, tint: [0.05, 0.08, 0.08], extraB: 1 });
    stone(O, add(maskC, [sx * 0.11, 0.04, 0.11]), 0.06, 0.025, 0.025, seed + 404 + sx, 0, 0);
  }
  // The bison head: skull and muzzle carved from the pole's top, long horns, glowing eyes and grooves.
  const headC = add(tp, [0, 3.78, 0.08]);
  if (T) {
    // The tribe's own skull or head, its cloth wrapped round the pole below, its stones at the foot, and its banner.
    T.emblem(O, C, L, add(headC, [0, 0.12, 0.2]), 1.25, 0.2, -1, seed);
    for (const a of [0, 1, 2]) T.wrap(C, L, 'skirt', [tp[0], 2.2, tp[2]], [Math.sin(a * 2.0944), 0, Math.cos(a * 2.0944)], (y) => rad(y) + 0.03, 2.1, 0.62);
    T.foot(O, L, tp, 1.0, 0.45, -1, seed + 14);
    T.banner(O, C, L, add(tp, [1.35, 0, -0.35]), 4.7, seed + 9);
  } else {
    O.begin('totem bison', { layer: KL.carved, kind: KIND.carved, tint: [0.92, 0.84, 0.72] });
    stone(O, headC, 0.34, 0.33, 0.3, seed + 410, L.lod <= 1 ? 1 : 0, 0);
    stone(O, add(headC, [0, -0.2, 0.24]), 0.2, 0.2, 0.2, seed + 411, L.lod <= 1 ? 1 : 0, 0);
    for (const sx of [-1, 1]) {
      O.begin('totem horn', { layer: KL.daub, kind: KIND.solid, tint: [1.15, 1.06, 0.9] });
      const hp: V3[] = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        hp.push(add(headC, [sx * (0.28 + 0.42 * t), 0.1 + 0.36 * t * t, 0.05 - 0.1 * t]));
      }
      tube(O, hp, hp.map((_, k) => 0.085 - 0.07 * (k / 6)), L.sides + 1, headC);
      O.begin('totem bison eye', { layer: KL.stone, kind: KIND.spirit, tint: [0.05, 0.08, 0.08], extraB: 1 });
      stone(O, add(headC, [sx * 0.17, 0.02, 0.27]), 0.035, 0.03, 0.025, seed + 420 + sx, 0, 0);
    }
  }
  if (L.lod <= 2) {
    // Glowing grooves: down from the bison's eyes, a spiral under the mask, a zigzag lower down.
    if (!T) for (const sx of [-1, 1]) {
      O.begin('spirit groove', { layer: KL.stone, kind: KIND.spirit, tint: [0.06, 0.1, 0.1], extraB: 1 });
      const g: V3[] = [];
      for (let k = 0; k <= 6; k++) g.push(add(headC, [sx * (0.17 + 0.03 * Math.sin(k)), -0.06 - 0.08 * k, 0.27 - 0.02 * k]));
      tube(O, g, g.map(() => 0.016), Math.max(3, L.sides - 1), headC);
    }
    spiralGroove(O, poleFace, 0, 1.95, 2.2, 0.19, 0.4, 1, Math.max(3, L.sides - 1));
    O.begin('spirit zigzag', { layer: KL.stone, kind: KIND.spirit, tint: [0.06, 0.1, 0.1], extraB: 0.8 });
    const z: V3[] = [];
    for (let k = 0; k <= 8; k++) {
      const f = poleFace((k % 2 ? 0.09 : -0.09), 1.55 - k * 0.07);
      z.push(add(f.p, mul(f.n, 0.004)));
    }
    tube(O, z, z.map(() => 0.014), Math.max(3, L.sides - 1), z[0]);
  }
  if (L.lod <= 1) {
    // Streamers from the horns, rope swags to the two nearest stones with tassels; an offering bowl and a skull.
    if (!T) for (const sx of [-1, 1]) {
      C.begin('totem streamer', { layer: KL.hide, kind: KIND.cloth });
      const at = add(headC, [sx * 0.55, 0.2, 0.02]);
      panel(C, add(at, [-0.04, 0, 0]), add(at, [0.04, 0, 0]), 0.75, 1, 5, 0.0, 0.02, seed + 430 + sx, front);
    }
    const pair = [stones.length / 2 - 1, stones.length / 2].map((k) => tops[k]);
    for (const top of pair) {
      O.begin('rope swag', { layer: KL.rope, kind: KIND.solid });
      const a0 = add(tp, [Math.sign(top[0]) * rad(3.0), 3.0, 0]);
      const pts: V3[] = [];
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        const p = lerp3(a0, top, t);
        pts.push(add(p, [0, -0.45 * Math.sin(t * Math.PI), 0]));
      }
      tube(O, pts, pts.map(() => 0.018), 4, a0);
      for (let k = 2; k <= 8; k += 2) {
        C.begin('swag tassel', { layer: KL.hide, kind: KIND.cloth });
        const p = pts[k];
        panel(C, add(p, [-0.035, 0, 0]), add(p, [0.035, 0, 0]), 0.3, 1, 3, 0, 0.01, seed + 440 + k, front);
      }
    }
    pot(O, add(tp, [0.15, 0, 0.62]), 0.1, 0.19, seed + 450, -1, L.seg(16));
    for (let k = 0; k < 5; k++) {
      O.begin('offering stone', { layer: KL.stone, kind: KIND.spirit, tint: [0.25, 0.62, 0.58], extraB: 0.45 });
      const rr = rng(seed + 460 + k);
      stone(O, add(tp, [0.15 + (rr() - 0.5) * 0.18, 0.1, 0.62 + (rr() - 0.5) * 0.18]), 0.035, 0.028, 0.035, seed + 470 + k, 0, rr() * 3);
    }
    skull(O, add(tp, [-0.42, 0.1, 0.55]), [0.4, 0, 1], 0.9, -1, 0);
  }
  // Bare packed earth inside.
  if (L.lod <= 2) {
    const segs = L.seg(28);
    D.begin('circle ground', { layer: KL.turf, kind: KIND.trample });
    surface(D, 3, segs, true, (ri, ci) => {
      const a = (ci / segs) * Math.PI * 2;
      const wob = 0.3 * noise2(a * 1.9, 0, seed + 6);
      const rr = [0.01, 2.4, 3.9 + wob][ri];
      return { p: [Math.sin(a) * rr, 0.02, Math.cos(a) * rr], u: Math.sin(a) * rr, v: Math.cos(a) * rr, eb: [0.6, 0.6, 0][ri] };
    }, (p) => [p[0], p[1] - 1, p[2]], () => [0, 0, 0]);
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [tp[0], 2.0, tp[2] + 0.5] };
}

/** Step 9a: the progress step per log on the woodpile (each log settles in on its own as it arrives). */
export const WOODPILE_STEP = 0.04;
/** Step 9a: the shown progress for a woodpile count (the kit reveals log n at n x WOODPILE_STEP). */
export const woodpileProgress = (logs: number): number => Math.max(0, logs * WOODPILE_STEP - 0.004);

/**
 * Step 9a: the village woodpile (2 x 1 cells): two log racks side by side across the plot, each a pair of sleepers
 * and end stakes, filled in neat layers (12, 11, 10, 10, 9, 8: 60 logs a stack) as logs arrive. Logs lie front to
 * back, their cut ends towards the village. Every log is a part revealed at its own progress (WOODPILE_STEP each).
 */
function buildWoodpile(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const rows = [12, 11, 10, 10, 9, 8];
  const logR = 0.085, logLen = 1.25;
  let n = 0;
  for (const sx of [-1.45, 1.45]) {
    // Sleepers on the ground (front and back) and four end stakes: the empty rack.
    O.begin('woodpile sleepers', { layer: KL.wood, kind: KIND.solid, grounded: true, sink: 0.04, tint: [0.7, 0.62, 0.55] });
    for (const z of [-0.42, 0.42]) tube(O, [[sx - 1.25, 0.05, z], [sx, 0.06, z], [sx + 1.25, 0.05, z]], [0.06, 0.065, 0.06], L.sides, [sx, 0, z], true, 1, 0.1, seed + 3);
    O.begin('woodpile stakes', { layer: KL.wood, kind: KIND.solid, grounded: true, sink: 0.12, tint: [0.75, 0.68, 0.6] });
    for (const ex of [-1.2, 1.2]) for (const z of [-0.42, 0.42]) tube(O, [[sx + ex, -0.1, z], [sx + ex + (r() - 0.5) * 0.04, 1.05, z + (r() - 0.5) * 0.04]], [0.045, 0.035], L.sides, [sx + ex, 0, z], true);
    let y = 0.11 + logR;
    for (let row = 0; row < rows.length; row++) {
      const count = rows[row];
      // Each layer sits in the hollows of the one below (centred: a layer of one less shifts half a log).
      for (let k = 0; k < count; k++) {
        const x = sx + (k - (count - 1) / 2) * logR * 2.08 + (r() - 0.5) * 0.012;
        const len = logLen * (0.92 + r() * 0.14);
        const shift = (r() - 0.5) * 0.1;
        const rr = logR * (0.88 + r() * 0.24);
        const birch = r() < 0.35;
        O.begin(`woodpile log ${n}`, { layer: birch ? KL.birchbark : KL.pinebark, kind: KIND.solid, tIn: n * WOODPILE_STEP, tint: [0.85 + r() * 0.2, 0.85 + r() * 0.2, 0.85 + r() * 0.2] });
        const a: V3 = [x, y, -len / 2 + shift], b: V3 = [x + (r() - 0.5) * 0.02, y, len / 2 + shift];
        tube(O, [a, lerp3(a, b, 0.5), b], [rr, rr * 1.02, rr * 0.97], L.sides, [x, y - rr, shift], true, 1, 0.1, seed + 100 + n);
        n++;
      }
      y += logR * 1.78;
    }
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0] };
}

/** Step 9b: logs a site's pile shows at most (the most a stage of any size needs on site at once, and then some). */
export const SITEPILE_LOGS = 6;

/**
 * Step 9b: the logs lying on a Hut site, beside the plot: dropped in a loose heap (3, 2, 1) as they are carried in,
 * the bottom row first, and taken from the top as the stages use them. Each log is revealed at its own progress
 * (WOODPILE_STEP each, as the woodpile). Logs lie along the plot's long side (local z).
 */
function buildSitePile(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const rows = [3, 2, 1];
  const logR = 0.085;
  let n = 0, y = logR * 0.55;
  for (let row = 0; row < rows.length; row++) {
    const count = rows[row];
    for (let k = 0; k < count; k++) {
      const x = (k - (count - 1) / 2) * logR * 2.1 + (r() - 0.5) * 0.03;
      const len = 1.5 * (0.88 + r() * 0.2);
      const shift = (r() - 0.5) * 0.18;
      const rr = logR * (0.88 + r() * 0.24);
      const birch = r() < 0.35;
      // Dropped, not stacked: each log a little askew.
      const skew = (r() - 0.5) * 0.12;
      O.begin(`site log ${n}`, { layer: birch ? KL.birchbark : KL.pinebark, kind: KIND.solid, tIn: n * WOODPILE_STEP, grounded: row === 0, tint: [0.85 + r() * 0.2, 0.85 + r() * 0.2, 0.85 + r() * 0.2] });
      const a: V3 = [x - skew * len * 0.5, y, -len / 2 + shift], b: V3 = [x + skew * len * 0.5, y + (r() - 0.5) * 0.03, len / 2 + shift];
      tube(O, [a, lerp3(a, b, 0.5), b], [rr, rr * 1.02, rr * 0.97], L.sides, [x, y - rr, shift], true, 1, 0.1, seed + 100 + n);
      n++;
    }
    y += logR * 1.75;
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0] };
}

/** All Hut models: [model][lod]. Seeded so the same seed gives the same kit. */
const FOODS = [0, 1, 2] as const;
export function buildHutModels(seed = 6): HutModel[][] {
  const out: HutModel[][] = [];
  for (let m = 0; m < MODEL_NAMES.length; m++) {
    const row: HutModel[] = [];
    for (let lod = 0; lod < LODS; lod++) {
      const L = lodOpts(lod);
      const builders = [buildSmall, buildAnnex, buildLarge, buildCampfire, buildCircle, buildWoodpile, buildSitePile, buildShieldLodge, buildEmberLodge, buildTruthLodge, buildShadeLodge, buildTower, buildDock, buildBalloonHut, buildCanoe, buildBalloon, buildStorehouse, buildStoreLogs, buildMarket, buildFishhouse, buildHuntYard, buildBerryYard,
        ...FOODS.map((f) => buildOwnWares(f)), ...FOODS.flatMap((k) => FOODS.map((f) => buildInWares(k, f)))];
      row.push(builders[m](L, seed + m));
    }
    out.push(row);
    if (!m) setPlainHome((lod) => row[lod]);
  }
  return out;
}

/**
 * Which models a Hut draws, each with the progress it draws at (finished models at FINISHED_P) and whether it is
 * being taken down (growing into the longhouse: the old rooms come down while the new frame stands round them).
 */
export function hutDraws(size: number, fromSize: number, p: number): { model: number; p: number; down: boolean }[] {
  if (size === 0) return [{ model: MODEL.small, p, down: false }];
  if (size === 1) return [{ model: MODEL.small, p: FINISHED_P, down: false }, { model: MODEL.annex, p, down: false }];
  const out: { model: number; p: number; down: boolean }[] = [{ model: MODEL.large, p, down: false }];
  if (fromSize >= 0 && p < 0.62) {
    // The old Hut comes down (props, thatch, walls, frame, footings) between 42 % and 60 % of the longhouse.
    const down = Math.min(1, Math.max(0, (p - 0.42) / 0.18));
    const pd = FINISHED_P - down * 1.12;
    out.push({ model: MODEL.small, p: pd, down: true });
    if (fromSize >= 1) out.push({ model: MODEL.annex, p: pd, down: true });
  }
  return out;
}
