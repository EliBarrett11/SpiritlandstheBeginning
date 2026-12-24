import { Rng } from '../sim/rng';
import { ASHFIG, BIRCH, BOGCYPRESS, CHARRED, CINDERPINE, COPPERBEECH, DRUMLEAF, EMBERWOOD, GOLDENOAK, BOTTLE, CANE, CRAGBERRY, CROOKWILLOW, CROWN, DROWNED, FERN, FROSTFIR, KNOTWOOD, MANGROVE, PADDLE, PALETREE, PALM, PARASOL, PINE, SALTPALM, SIGHWOOD, SNAG, THORN, TREE_VARIANTS, WEEPWILLOW, WINDPINE, YELLOWBARK } from '../sim/trees';

/**
 * Tree shapes, generated in code at load (seeded: the same every time). Pure maths, no three.js: the result is
 * plain arrays, turned into geometry by render/trees.ts and checked by the tests.
 *
 * Local frame: y up, the trunk base at the origin (the root flare reaches 0.8 m below it, so trees sit into
 * slopes), metres. Two levels of detail: 0 = full, 1 = simplified (fewer, larger cards; main branches only).
 */

/** One drawable part: bark tubes or foliage cards. */
export interface TreePart {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Per vertex: trunk sway weight, branch sway weight, leaf flutter weight, phase (0..1). */
  wind: Float32Array;
  /** Per vertex: ambient occlusion (0..1), then bark: height / tree height; leaves: card layer (0..7). */
  extra: Float32Array;
  index: Uint32Array;
}

export interface TreeShape {
  species: number;
  variant: number;
  lod: number;
  bark: TreePart;
  leaves: TreePart;
  /** Top of the tree (m), including foliage. */
  height: number;
  /** Crown: centre height and radius (m); used by impostors and the camera. */
  crownY: number;
  crownR: number;
  /** Bounding sphere around (0, centreY, 0). */
  centreY: number;
  radius: number;
  cards: number;
}

/** Card art: aspect (width / height) and twig base in card uv, from public/textures/trees.json. */
export interface CardInfo {
  layer: number;
  aspect: number;
  attach: [number, number];
}

/** Final tree heights (m): Scots pine 12-20 m, silver birch 8-15 m (a little inside, so every tree is in range). */
export const TREE_HEIGHT = {
  [PINE]: [12.5, 19.2], [BIRCH]: [8.5, 14.2], [PALM]: [6.5, 11.5], [THORN]: [4.2, 7.2], [SNAG]: [3.5, 6.5],
  // Step 83: the Crowntree towers over the jungle; ferns, paddle-leaf and cane stay under it; mangroves low and wide.
  [CROWN]: [19, 27], [FERN]: [3.2, 6], [CANE]: [6, 10], [PADDLE]: [3, 5.2], [MANGROVE]: [5, 8.5],
  // Step 85: the Parasol tree low and very wide; the Bottle tree squat and enormous; Yellowbarks slim and taller.
  [PARASOL]: [6, 9.5], [BOTTLE]: [10, 15], [YELLOWBARK]: [8, 13],
  // Step 86: the Frostfir a tall dark spire; the Crookwillow a low, wind-bent bush of a tree; the Paletree in between.
  [FROSTFIR]: [11, 17], [CROOKWILLOW]: [3, 5.5], [PALETREE]: [8, 13],
  // Step 90: the Weepwillow a wide green dome; drowned trees broken grey stumps; the Bogcypress tall over the fen.
  [WEEPWILLOW]: [8, 12], [DROWNED]: [3.5, 7.5], [BOGCYPRESS]: [12, 17],
  // Step 92: charred snags black and broken; the Cinderpine thin and tall; the Ashfig low and wide.
  [CHARRED]: [4, 9], [CINDERPINE]: [9, 14], [ASHFIG]: [5, 8.5],
  // Step 94: the Emberwood a low scarlet dome; the Goldenoak broad and heavy; the Copperbeech tall.
  [EMBERWOOD]: [8, 12], [GOLDENOAK]: [11, 16], [COPPERBEECH]: [14, 19],
  // Step 96: the Windpine squat and swept; the Cragberry a small slender tree; the Knotwood hardly more than a bush.
  [WINDPINE]: [6, 10], [CRAGBERRY]: [5, 8], [KNOTWOOD]: [2.2, 4],
  // Step 98: the Saltpalm's height is where its crown hangs (its leaning trunk is longer); the Sighwood tall and thin; the
  // Drumleaf a low crooked dome.
  [SALTPALM]: [6.5, 10.5], [SIGHWOOD]: [11, 16], [DRUMLEAF]: [3.6, 6],
} as const;
/**
 * Per-tree scale: the rules' size value (0..255) picks a height in the species' range, and the shape is scaled to
 * reach it (so a variant's own height never pushes a tree out of range).
 */
export function treeScale(species: number, size: number, shapeHeight: number): number {
  const [lo, hi] = TREE_HEIGHT[species as keyof typeof TREE_HEIGHT];
  return (lo + (hi - lo) * (size / 255)) / shapeHeight;
}
/** Bark texture repeat (m), as in tools/treeTextures.mjs. */
const BARK_TILE = { [PINE]: 0.9, [BIRCH]: 0.7, [PALM]: 0.8, [THORN]: 0.7, [SNAG]: 0.7, [CROWN]: 1.4, [FERN]: 0.6, [CANE]: 0.5, [PADDLE]: 0.7, [MANGROVE]: 0.8, [PARASOL]: 0.8, [BOTTLE]: 2.2, [YELLOWBARK]: 0.7, [FROSTFIR]: 0.9, [CROOKWILLOW]: 0.6, [PALETREE]: 0.8, [WEEPWILLOW]: 0.9, [DROWNED]: 0.9, [BOGCYPRESS]: 0.8, [CHARRED]: 0.9, [CINDERPINE]: 0.9, [ASHFIG]: 0.8, [EMBERWOOD]: 0.9, [GOLDENOAK]: 1.1, [COPPERBEECH]: 1.2, [WINDPINE]: 0.9, [CRAGBERRY]: 0.6, [KNOTWOOD]: 0.7, [SALTPALM]: 0.8, [SIGHWOOD]: 0.9, [DRUMLEAF]: 0.9 } as const;

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Rotates v about unit axis k by angle a (Rodrigues). */
function rotate(v: V3, k: V3, a: number): V3 {
  const c = Math.cos(a), s = Math.sin(a);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}
/** Direction from azimuth (around y) and elevation (above horizontal). */
const dirAE = (az: number, el: number): V3 => [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];

class Builder {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  w: number[] = [];
  e: number[] = [];
  idx: number[] = [];
  get count(): number {
    return this.p.length / 3;
  }
  vert(p: V3, n: V3, u: number, v: number, wind: [number, number, number, number], e0: number, e1: number): void {
    this.p.push(...p);
    this.n.push(...n);
    this.uv.push(u, v);
    this.w.push(...wind);
    this.e.push(e0, e1);
  }
  part(): TreePart {
    return {
      positions: Float32Array.from(this.p),
      normals: Float32Array.from(this.n),
      uvs: Float32Array.from(this.uv),
      wind: Float32Array.from(this.w),
      extra: Float32Array.from(this.e),
      index: Uint32Array.from(this.idx),
    };
  }
}

/** A point on a tube's centreline. */
interface Node {
  p: V3;
  r: number;
}

interface TubeOpts {
  segments: number;
  tile: number;
  /** Wind weights per node: trunk sway from height, branch weight along the branch. */
  height: number;
  branch: (k: number) => number;
  phase: number;
  ao: (k: number) => number;
}

/** Tapered tube along nodes, with parallel-transport rings and bark uv (u around, v along; no stretching). */
function tube(b: Builder, nodes: Node[], o: TubeOpts): void {
  const S = o.segments;
  // Whole repeats around the widest ring, so the bark tiles seamlessly around the trunk.
  const maxR = Math.max(...nodes.map((nd) => nd.r));
  const uRep = Math.max(1, Math.round((2 * Math.PI * maxR) / o.tile));
  let t0 = norm(sub(nodes[1].p, nodes[0].p));
  let ref: V3 = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let nx = norm(cross(ref, t0));
  let along = 0;
  const base = b.count;
  for (let k = 0; k < nodes.length; k++) {
    const t = k === 0 ? t0 : k === nodes.length - 1 ? norm(sub(nodes[k].p, nodes[k - 1].p)) : norm(sub(nodes[k + 1].p, nodes[k - 1].p));
    // Parallel transport of the ring frame.
    nx = norm(sub(nx, mul(t, dot(nx, t))));
    const ny = cross(t, nx);
    if (k > 0) along += len(sub(nodes[k].p, nodes[k - 1].p));
    const v = along / o.tile;
    for (let s = 0; s <= S; s++) {
      const a = (s / S) * Math.PI * 2;
      const dir = add(mul(nx, Math.cos(a)), mul(ny, Math.sin(a)));
      const p = add(nodes[k].p, mul(dir, nodes[k].r));
      const trunkW = Math.max(0, p[1] / o.height) ** 2;
      b.vert(p, dir, (s / S) * uRep, v, [trunkW, o.branch(k), 0, o.phase], o.ao(k), Math.max(0, p[1]) / o.height);
    }
    t0 = t;
    ref = nx;
  }
  void ref;
  for (let k = 0; k < nodes.length - 1; k++)
    for (let s = 0; s < S; s++) {
      const a = base + k * (S + 1) + s;
      const c = a + S + 1;
      // Facing out (step 95: they faced in, so every trunk showed the inside of its far wall).
      b.idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
}

interface CardOpts {
  at: V3;
  /** Card up (from the twig base out along the spray) and a roll axis. */
  up: V3;
  size: number;
  roll: number;
  card: CardInfo;
  crownC: V3;
  crownR: [number, number];
  height: number;
  branchW: number;
  phase: number;
}

/** One foliage card: a quad with its twig base at `at`, normals bent out from the crown centre. */
function card(b: Builder, o: CardOpts): void {
  const V = norm(o.up);
  const ref: V3 = Math.abs(V[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  let U = norm(cross(V, ref));
  U = rotate(U, V, o.roll);
  const face = cross(U, V);
  const h = o.size;
  const w = h * o.card.aspect;
  const [au, av] = o.card.attach;
  const base = b.count;
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const p = add(add(o.at, mul(U, (u - au) * w)), mul(V, (v - av) * h));
    // Bent normal: mostly outward from the crown centre (an ellipsoid), a little of the card's own facing.
    const rel = sub(p, o.crownC);
    const radial = norm([rel[0] / o.crownR[0], (rel[1] / o.crownR[1]) * 0.8 + 0.25, rel[2] / o.crownR[0]]);
    const f = dot(face, radial) < 0 ? mul(face, -1) : face;
    const n = norm(add(mul(radial, 0.78), mul(f, 0.22)));
    // Darker towards the trunk and the crown's lower inside.
    const depth = Math.min(1, Math.hypot(rel[0] / o.crownR[0], rel[1] / o.crownR[1], rel[2] / o.crownR[0]));
    const ao = 0.42 + 0.58 * Math.min(1, depth ** 1.3 + Math.max(0, rel[1] / o.crownR[1]) * 0.25);
    const trunkW = Math.max(0, p[1] / o.height) ** 2;
    b.vert(p, n, u, v, [trunkW, o.branchW * (0.6 + 0.4 * v), 1, o.phase], ao, o.card.layer);
  }
  b.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
}

/** Points along a curved branch from `start` in direction `dir`, bending toward `bendTo` by the tip. */
function branchNodes(start: V3, dir: V3, length: number, r0: number, r1: number, bendAxis: V3, bend: number, n: number): Node[] {
  const out: Node[] = [];
  let p = start;
  let d = norm(dir);
  const step = length / (n - 1);
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    // A short flare where the branch leaves its parent: a smooth join.
    const r = r0 + (r1 - r0) * t ** 0.8 + (k === 0 ? r0 * 0.35 : 0);
    out.push({ p, r });
    d = norm(rotate(d, bendAxis, bend / (n - 1)));
    p = add(p, mul(d, step));
  }
  return out;
}

const rnd = (r: Rng): number => r.nextU32() / 4294967296;

/** Step 81: knocks a limb's inner nodes sideways so it reads crooked (desert wood grows in fits and starts). */
function crook(nodes: Node[], r: Rng, amount: number): Node[] {
  for (let k = 1; k < nodes.length - 1; k++) {
    const seg = Math.hypot(...sub(nodes[k + 1].p, nodes[k].p));
    nodes[k].p = add(nodes[k].p, [(rnd(r) - 0.5) * 2 * amount * seg, (rnd(r) - 0.5) * amount * seg, (rnd(r) - 0.5) * 2 * amount * seg]);
  }
  return nodes;
}
const range = (r: Rng, a: number, b: number): number => a + (b - a) * rnd(r);

/** Builds one variant of one species at one level of detail. */
export function buildTree(species: number, variant: number, lod: number, cards: CardInfo[]): TreeShape {
  if (species === PALM) return buildPalm(variant, lod, cards);
  if (species === THORN) return buildThorn(variant, lod, cards, false);
  if (species === SNAG) return buildThorn(variant, lod, cards, true);
  if (species === CROWN) return buildCrown(variant, lod, cards);
  if (species === FERN) return buildFern(variant, lod, cards);
  if (species === CANE) return buildCane(variant, lod, cards);
  if (species === PADDLE) return buildPaddle(variant, lod, cards);
  if (species === MANGROVE) return buildMangrove(variant, lod, cards);
  if (species === PARASOL) return buildParasol(variant, lod, cards);
  if (species === BOTTLE) return buildBottle(variant, lod, cards);
  if (species === YELLOWBARK) return buildYellowbark(variant, lod, cards);
  if (species === FROSTFIR) return buildFrostfir(variant, lod, cards);
  if (species === CROOKWILLOW) return buildCrookwillow(variant, lod, cards);
  if (species === PALETREE) return buildPaletree(variant, lod, cards);
  if (species === WEEPWILLOW) return buildWeepwillow(variant, lod, cards);
  if (species === DROWNED) return buildDrowned(variant, lod, cards);
  if (species === BOGCYPRESS) return buildBogcypress(variant, lod, cards);
  if (species === CHARRED) return buildCharred(variant, lod, cards);
  if (species === CINDERPINE) return buildCinderpine(variant, lod, cards);
  if (species === ASHFIG) return buildAshfig(variant, lod, cards);
  if (species === EMBERWOOD || species === GOLDENOAK || species === COPPERBEECH || species === CRAGBERRY || species === DRUMLEAF) return buildAutumn(species, variant, lod, cards);
  if (species === WINDPINE) return buildWindpine(variant, lod, cards);
  if (species === SALTPALM) return buildSaltpalm(variant, lod, cards);
  if (species === SIGHWOOD) return buildSighwood(variant, lod, cards);
  if (species === KNOTWOOD) return buildKnotwood(variant, lod, cards);
  return species === PINE ? buildPine(variant, lod, cards) : buildBirch(variant, lod, cards);
}

function finish(species: number, variant: number, lod: number, bark: Builder, leaves: Builder, crownY: number, crownR: number): TreeShape {
  let top = 0;
  let rad = 0;
  for (const bld of [bark, leaves]) for (let k = 1; k < bld.p.length; k += 3) top = Math.max(top, bld.p[k]);
  const centreY = top / 2;
  for (const bld of [bark, leaves])
    for (let k = 0; k < bld.p.length; k += 3) rad = Math.max(rad, Math.hypot(bld.p[k], bld.p[k + 1] - centreY, bld.p[k + 2]));
  return { species, variant, lod, bark: bark.part(), leaves: leaves.part(), height: top, crownY, crownR, centreY, radius: rad, cards: leaves.idx.length / 6 };
}

/**
 * Scots pine: a tall, nearly straight trunk; branches in whorls in the upper third forming an irregular,
 * slightly flat-topped crown; a few dead stubs lower down; needle sprays clustered at the branch ends.
 */
function buildPine(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  // Structure (trunk, branches) is the same at every level of detail; detail (sprays, stubs, cards) is not.
  const r = new Rng(1000 + variant * 7919);
  const rd = new Rng(2000 + variant * 7919 + lod * 31);
  const full = lod === 0;
  const pine = cards.filter((c) => c.layer < 4);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 14.2, 16.4);
  const baseR = range(r, 0.2, 0.27);
  const leanAz = range(r, 0, Math.PI * 2);
  const lean = range(r, 0, 0.025);
  const wob = [range(r, 0, 6.3), range(r, 0, 6.3)];
  const crownBase = H * range(r, 0.6, 0.68);
  const axis = (y: number): V3 => [
    Math.cos(leanAz) * lean * y + 0.12 * Math.sin(y * 0.45 + wob[0]) * (y / H),
    y,
    Math.sin(leanAz) * lean * y + 0.12 * Math.sin(y * 0.38 + wob[1]) * (y / H),
  ];
  const radiusAt = (y: number): number => {
    const yy = Math.max(0, y);
    const taper = baseR * (1 - 0.86 * (yy / H) ** 1.05);
    const flare = 1 + 0.85 * Math.exp(-yy / 0.35);
    return Math.max(0.025, taper * flare);
  };
  // Trunk (from 0.8 m below the ground so it sits into slopes).
  const trunkNodes: Node[] = [];
  const NT = full ? 18 : 8;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H + 0.8) * k) / NT;
    const yy = k < 3 && full ? -0.8 + ((k / 3) ** 1.6) * 1.4 : y; // denser rings over the flare
    trunkNodes.push({ p: axis(yy), r: radiusAt(yy) });
  }
  const crownMid = (crownBase + H) / 2;
  const crownC: V3 = [axis(crownMid)[0], crownMid, axis(crownMid)[2]];
  const crownRad: [number, number] = [4.2, (H - crownBase) / 2 + 1];
  tube(bark, trunkNodes, {
    segments: full ? 10 : 6,
    tile: BARK_TILE[PINE],
    height: H,
    branch: () => 0,
    phase: rnd(r),
    ao: (k) => (trunkNodes[k].p[1] > crownBase ? 0.62 : 0.78 + 0.12 * Math.min(1, trunkNodes[k].p[1] / 3)),
  });

  // Dead stubs on the lower trunk.
  if (full) {
    const stubs = 6 + Math.floor(rnd(rd) * 9);
    for (let s = 0; s < stubs; s++) {
      const y = range(rd, H * 0.22, crownBase - 0.3);
      const d = dirAE(range(rd, 0, 6.3), range(rd, -0.45, -0.1));
      const L = range(rd, 0.18, 0.6);
      const start = axis(y);
      tube(bark, branchNodes(start, d, L, radiusAt(y) * 0.22, 0.006, [0, 1, 0], 0, 3), {
        segments: 4, tile: BARK_TILE[PINE], height: H, branch: () => 0, phase: 0, ao: () => 0.7,
      });
    }
  }

  // Whorls of branches through the crown.
  let y = crownBase;
  let whorlAz = range(r, 0, 6.3);
  const Lmax = range(r, 3.2, 4.3);
  while (y < H - 0.5) {
    const yRel = (y - crownBase) / (H - crownBase);
    const n = 3 + Math.floor(rnd(r) * 3);
    for (let k = 0; k < n; k++) {
      const keep = rnd(r);
      const az = whorlAz + (k / n) * Math.PI * 2 + range(r, -0.35, 0.35);
      // Flat-topped: upper branches are still fairly long; lower ones droop a little.
      // Broad, flat-topped crown: long branches up to near the top, the highest ones rising steeply.
      const L = Lmax * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, 0.3 + yRel * 0.75))) * range(r, 0.7, 1.15);
      const el = 0.05 + yRel * yRel * 0.75 + range(r, -0.15, 0.15);
      const phase = rnd(r);
      // Mid level: the same branches, minus the smallest-chance ones.
      if (keep > 0.8 || (!full && keep > 0.62)) continue;
      const d = dirAE(az, el);
      const start = axis(y);
      const side = norm(cross(d, [0, 1, 0]));
      const nodes = branchNodes(start, d, L, 0.024 + 0.018 * (L / 4), 0.01, side, 0.32, full ? 5 : 3);
      const bw = L / 4;
      tube(bark, nodes, {
        segments: full ? 5 : 3, tile: BARK_TILE[PINE], height: H, phase,
        branch: (i) => (i / (nodes.length - 1)) * bw,
        ao: (i) => 0.6 + 0.35 * (i / (nodes.length - 1)),
      });
      const tip = nodes[nodes.length - 1].p;
      const outward = norm(sub(tip, nodes[0].p));
      // Sprays clustered on the outer part of the branch and on short side shoots.
      const sprays: { at: V3; dir: V3 }[] = [];
      const along = (t: number): V3 => {
        const f = t * (nodes.length - 1);
        const i0 = Math.min(nodes.length - 2, Math.floor(f));
        return add(nodes[i0].p, mul(sub(nodes[i0 + 1].p, nodes[i0].p), f - i0));
      };
      const step = full ? 0.32 : 0.55;
      for (let t = 0.35; t <= 1.001; t += step / L) sprays.push({ at: along(Math.min(1, t)), dir: outward });
      if (full) {
        const subs = 3 + Math.floor(rnd(rd) * 3);
        for (let s = 0; s < subs; s++) {
          const t = range(rd, 0.35, 0.85);
          const sd = norm(rotate(outward, [0, 1, 0], range(rd, 0.5, 0.9) * (rnd(rd) < 0.5 ? -1 : 1)));
          const sl = (1 - t) * L * range(rd, 0.35, 0.55);
          const s0 = along(t);
          const sn = branchNodes(s0, add(sd, [0, 0.15, 0]), sl, 0.016, 0.006, norm(cross(sd, [0, 1, 0])), 0.2, 3);
          tube(bark, sn, { segments: 3, tile: BARK_TILE[PINE], height: H, phase, branch: () => bw, ao: () => 0.8 });
          sprays.push({ at: sn[2].p, dir: sd });
          sprays.push({ at: sn[1].p, dir: sd });
        }
      }
      for (const s of sprays) {
        const up = norm(add(add(s.dir, [0, 0.45, 0]), [range(rd, -0.3, 0.3), range(rd, -0.2, 0.2), range(rd, -0.3, 0.3)]));
        card(leaves, {
          // Mid cards are larger; smaller near the top so the silhouette keeps the near tree's height.
          at: s.at, up, size: (full ? range(rd, 1.2, 1.7) : range(rd, 2.3, 2.9) * (1 - 0.45 * yRel * yRel)), roll: range(rd, 0, Math.PI),
          card: pine[Math.floor(rnd(rd) * pine.length)], crownC, crownR: crownRad, height: H, branchW: bw, phase,
        });
      }
    }
    whorlAz += range(r, 0.6, 1.6);
    y += range(r, 0.55, 0.95);
  }
  // Leader: a tuft at the top.
  const top = axis(H);
  const tuft = full ? 6 : 3;
  for (let k = 0; k < tuft; k++) {
    const d = dirAE(range(rd, 0, 6.3), range(rd, 0.6, 1.3));
    card(leaves, {
      at: add(top, [0, full ? -0.5 : -0.9, 0]), up: d, size: full ? range(rd, 1.0, 1.3) : 1.4, roll: range(rd, 0, Math.PI),
      card: pine[Math.floor(rnd(rd) * pine.length)], crownC, crownR: crownRad, height: H, branchW: 0.3, phase: rnd(rd),
    });
  }
  return finish(PINE, variant, lod, bark, leaves, crownMid, Math.max(crownRad[0], crownRad[1]));
}

/**
 * Silver birch: a slender, often slightly leaning or forked white trunk; thin branches rising steeply with
 * drooping tips; an airy oval crown with gaps; sprays hung along the twigs.
 */
function buildBirch(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(5000 + variant * 104729);
  const rd = new Rng(6000 + variant * 104729 + lod * 31);
  const full = lod === 0;
  const birch = cards.filter((c) => c.layer >= 4 && c.layer < 8); // (step 94: the birch's own four, not every later set's)
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 10.0, 12.0);
  const baseR = range(r, 0.11, 0.16);
  const leanAz = range(r, 0, 6.3);
  const lean = range(r, 0.01, 0.09);
  const forked = variant % 3 === 1;
  const forkY = H * range(r, 0.42, 0.58);
  const wob = range(r, 0, 6.3);
  const axis = (y: number): V3 => [
    Math.cos(leanAz) * lean * y + 0.1 * Math.sin(y * 0.5 + wob) * (y / H),
    y,
    Math.sin(leanAz) * lean * y + 0.1 * Math.cos(y * 0.43 + wob) * (y / H),
  ];
  const radiusAt = (y: number): number => {
    const yy = Math.max(0, y);
    return Math.max(0.02, baseR * (1 - 0.82 * (yy / H) ** 0.95) * (1 + 0.6 * Math.exp(-yy / 0.3)));
  };
  const crownBase = H * range(r, 0.3, 0.4);
  const crownMid = (crownBase + H) / 2;
  const crownRad: [number, number] = [2.8, (H - crownBase) / 2 + 0.8];
  const crownC: V3 = [axis(crownMid)[0], crownMid, axis(crownMid)[2]];

  // Leaders: one trunk, or a trunk that forks into two.
  const leaders: Node[][] = [];
  const NT = full ? 14 : 7;
  const trunkTop = forked ? forkY : H;
  const trunk: Node[] = [];
  for (let k = 0; k <= NT; k++) {
    const yy = -0.8 + ((trunkTop + 0.8) * k) / NT;
    trunk.push({ p: axis(yy), r: radiusAt(yy) });
  }
  leaders.push(trunk);
  if (forked) {
    const forkP = axis(forkY);
    const az = range(r, 0, 6.3);
    for (const sgn of [1, -1]) {
      const d = norm(add([0, 1, 0], mul(dirAE(az, 0), 0.22 * sgn)));
      const Ltop = (H - forkY) * (sgn > 0 ? 1 : range(r, 0.8, 0.95));
      leaders.push(branchNodes(forkP, d, Ltop, radiusAt(forkY) * 0.78, 0.02, norm(cross(d, [0, 1, 0])), 0.08 * sgn, full ? 8 : 4));
    }
  }
  for (const nodes of leaders)
    tube(bark, nodes, {
      segments: full ? 9 : 5, tile: BARK_TILE[BIRCH], height: H, branch: () => 0, phase: rnd(r),
      ao: (k) => (nodes[k].p[1] > crownBase ? 0.66 : 0.8 + 0.12 * Math.min(1, nodes[k].p[1] / 2)),
    });
  const pointOn = (nodes: Node[], y: number): V3 => {
    for (let k = 0; k < nodes.length - 1; k++)
      if (nodes[k + 1].p[1] >= y) {
        const t = (y - nodes[k].p[1]) / Math.max(1e-6, nodes[k + 1].p[1] - nodes[k].p[1]);
        return add(nodes[k].p, mul(sub(nodes[k + 1].p, nodes[k].p), Math.max(0, Math.min(1, t))));
      }
    return nodes[nodes.length - 1].p;
  };

  // Branches spiralling up the leaders: steeply rising, then drooping at the tips.
  let az = range(r, 0, 6.3);
  for (let li = 0; li < leaders.length; li++) {
    const ln = leaders[li];
    const y0 = li === 0 ? crownBase : ln[0].p[1] + 0.3;
    const y1 = ln[ln.length - 1].p[1] - 0.3;
    let bIdx = 0;
    for (let y = y0; y < y1; y += range(r, 0.24, 0.4)) {
      az += 2.39996 + range(r, -0.3, 0.3);
      const yRel = (y - crownBase) / (H - crownBase);
      const L = (1.2 + 2.0 * Math.sin(Math.PI * Math.min(1, yRel * 0.9 + 0.1))) * range(r, 0.75, 1.15);
      const el = range(r, 0.6, 1.0);
      const d = dirAE(az, el);
      const start = pointOn(ln, y);
      const side = norm(cross(d, [0, 1, 0]));
      const nodes = branchNodes(start, d, L, 0.022 + 0.012 * (L / 3), 0.005, side, -1.25, full ? 6 : 3);
      const phase = rnd(r);
      // Mid level: every other branch (the cards are larger).
      if (!full && bIdx++ % 2 === 1) continue;
      const bw = (L / 3) * 1.4;
      tube(bark, nodes, {
        segments: full ? 4 : 3, tile: BARK_TILE[BIRCH], height: H, phase,
        branch: (i) => (i / (nodes.length - 1)) * bw, ao: (i) => 0.65 + 0.3 * (i / (nodes.length - 1)),
      });
      const along = (t: number): V3 => {
        const f = t * (nodes.length - 1);
        const i0 = Math.min(nodes.length - 2, Math.floor(f));
        return add(nodes[i0].p, mul(sub(nodes[i0 + 1].p, nodes[i0].p), f - i0));
      };
      // Hanging twigs with sprays along them.
      const twigs = full ? 3 + Math.floor(rnd(rd) * 3) : 3;
      for (let s = 0; s < twigs; s++) {
        const t = full ? range(rd, 0.35, 0.95) : 0.75;
        const td = norm(add(dirAE(az + range(rd, -0.9, 0.9), range(rd, -1.3, -0.7)), mul(d, 0.2)));
        const tl = range(rd, 0.6, 1.3);
        const t0 = along(t);
        const tn = branchNodes(t0, td, tl, 0.008, 0.003, norm(cross(td, [0, 1, 0])), 0.15, 3);
        if (full) tube(bark, tn, { segments: 3, tile: BARK_TILE[BIRCH], height: H, phase, branch: () => bw, ao: () => 0.85 });
        const n = full ? 3 + Math.floor(rnd(rd) * 2) : 2;
        for (let c = 0; c < n; c++) {
          const at = c === 0 ? tn[2].p : add(t0, mul(sub(tn[2].p, t0), range(rd, 0.2, 0.7)));
          const up = norm(add(mul(td, 0.65), [range(rd, -0.3, 0.3), -0.35, range(rd, -0.3, 0.3)]));
          // Gaps: some sprays are simply missing.
          if (full && rnd(rd) < 0.12) continue;
          card(leaves, {
            at, up, size: full ? range(rd, 0.95, 1.3) : range(rd, 1.8, 2.2), roll: range(rd, 0, Math.PI),
            card: birch[Math.floor(rnd(rd) * birch.length)], crownC, crownR: crownRad, height: H, branchW: bw * 1.2, phase,
          });
        }
      }
      // A spray at the branch tip.
      card(leaves, {
        at: nodes[nodes.length - 1].p, up: norm(add(sub(nodes[nodes.length - 1].p, nodes[nodes.length - 2].p), [0, -0.3, 0])),
        size: full ? 0.95 : 1.25, roll: range(rd, 0, Math.PI), card: birch[Math.floor(rnd(rd) * birch.length)],
        crownC, crownR: crownRad, height: H, branchW: bw, phase,
      });
    }
  }
  // Leader tips: a few sprays so no bare white tip shows above the crown.
  for (const ln of leaders) {
    const tip = ln[ln.length - 1].p;
    if (tip[1] < H * 0.8) continue;
    for (let k = 0; k < (full ? 4 : 2); k++) {
      card(leaves, {
        at: add(tip, [0, -0.25, 0]), up: norm(add(dirAE(range(rd, 0, 6.3), range(rd, -0.2, 0.5)), [0, 0.2, 0])),
        size: full ? range(rd, 0.9, 1.2) : 1.05, roll: range(rd, 0, Math.PI), card: birch[Math.floor(rnd(rd) * birch.length)],
        crownC, crownR: crownRad, height: H, branchW: 0.5, phase: rnd(rd),
      });
    }
  }
  return finish(BIRCH, variant, lod, bark, leaves, crownMid, Math.max(crownRad[0], crownRad[1]));
}

/**
 * Step 81: the fan palm. A slim, slightly curving trunk ringed with old leaf bases; a ball of stiff fan leaves on long
 * stalks at the top (the card art carries the stalk), the lowest ones drooping, and a skirt of dead yellow fans
 * hanging under the living crown. Fronds are cards 8-11 (11 is the dying yellow one).
 */
function buildPalm(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(7000 + variant * 6151);
  const rd = new Rng(8000 + variant * 6151 + lod * 31);
  const full = lod === 0;
  const live = cards.filter((c) => c.layer >= 8 && c.layer <= 10);
  const dead = cards.filter((c) => c.layer === 11);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 8.0, 10.5);
  const baseR = range(r, 0.2, 0.26);
  const leanAz = range(r, 0, 6.3);
  const lean = range(r, 0.04, 0.2);
  const bow = range(r, -0.6, 0.9);
  const axis = (y: number): V3 => {
    const t = Math.max(0, y) / H;
    const off = lean * y + bow * t * t * 1.2;
    return [Math.cos(leanAz) * off, y, Math.sin(leanAz) * off];
  };
  const radiusAt = (y: number): number => {
    const yy = Math.max(0, y);
    return baseR * (1 - 0.25 * (yy / H)) * (1 + 0.55 * Math.exp(-yy / 0.45)) * (1 + 0.04 * Math.sin(yy * 9));
  };
  const trunk: Node[] = [];
  const NT = full ? 16 : 7;
  for (let k = 0; k <= NT; k++) {
    const yy = -0.8 + ((H + 0.8) * k) / NT;
    trunk.push({ p: axis(yy), r: radiusAt(yy) });
  }
  tube(bark, trunk, { segments: full ? 9 : 6, tile: BARK_TILE[PALM], height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.7 + 0.25 * Math.min(1, trunk[k].p[1] / 3) });
  const top = axis(H);
  // A knob of leaf bases where the fronds meet the trunk.
  tube(bark, [{ p: axis(H - 0.6), r: radiusAt(H - 0.6) }, { p: add(top, [0, 0.05, 0]), r: radiusAt(H) * 1.35 }, { p: add(top, [0, 0.5, 0]), r: 0.05 }], {
    segments: full ? 8 : 5, tile: BARK_TILE[PALM], height: H, branch: () => 0, phase: 0, ao: () => 0.6,
  });
  const crownC: V3 = add(top, [0, 0.4, 0]);
  const crownR: [number, number] = [3.0, 1.8];
  const n = full ? 22 + Math.floor(rnd(r) * 6) : 14;
  let az = range(r, 0, 6.3);
  for (let k = 0; k < n; k++) {
    az += 2.39996 + range(rd, -0.25, 0.25);
    // Elevation: young fronds up, older ones out and drooping.
    const age = k / n;
    const el = 1.25 - age * 1.7 + range(rd, -0.15, 0.15);
    const d = dirAE(az, el);
    card(leaves, {
      at: add(top, mul(d, 0.15)), up: d, size: full ? range(rd, 2.6, 3.4) : 3.2, roll: range(rd, -0.35, 0.35),
      card: live[Math.floor(rnd(rd) * live.length)], crownC, crownR, height: H, branchW: 1.6, phase: rnd(rd),
    });
  }
  // The skirt of dead fans hanging against the trunk.
  const nd = full ? 5 + Math.floor(rnd(r) * 6) : 3;
  for (let k = 0; k < nd; k++) {
    const a = range(rd, 0, 6.3);
    const d = norm(add(dirAE(a, -1.25), [0, 0, 0]));
    card(leaves, {
      at: add(axis(H - 0.2), mul(dirAE(a, 0), radiusAt(H) * 1.1)), up: d, size: range(rd, 1.7, 2.3), roll: Math.PI / 2 + range(rd, -0.3, 0.3),
      card: dead[0] ?? live[0], crownC, crownR, height: H, branchW: 0.5, phase: rnd(rd),
    });
  }
  return finish(PALM, variant, lod, bark, leaves, crownC[1], 3.0);
}

/**
 * Step 81: the ironthorn: a short trunk splitting low into a few leaders that spread up and out, holding a wide,
 * flat-topped umbrella of feathery thorn sprays laid almost level (cards 12-15). A snag is the same tree long dead:
 * bleached bare wood, broken leaders, no leaves.
 */
function buildThorn(variant: number, lod: number, cards: CardInfo[], snag: boolean): TreeShape {
  const r = new Rng((snag ? 11000 : 9000) + variant * 7907);
  const rd = new Rng((snag ? 12000 : 10000) + variant * 7907 + lod * 31);
  const full = lod === 0;
  const sprays = cards.filter((c) => c.layer >= 12 && c.layer <= 15);
  const bark = new Builder();
  const leaves = new Builder();
  const sp = snag ? SNAG : THORN;
  const H = snag ? range(r, 3.8, 5.6) : range(r, 5.0, 6.5);
  const baseR = range(r, 0.16, 0.24);
  const splitY = range(r, 1.2, 2.2);
  const lean = range(r, 0, 0.12), leanAz = range(r, 0, 6.3);
  const trunk: Node[] = [];
  const NT = full ? 6 : 3;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((splitY + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: [Math.cos(leanAz) * lean * yy, y, Math.sin(leanAz) * lean * yy], r: baseR * (1 + 0.5 * Math.exp(-yy / 0.35)) * (1 - 0.15 * (yy / splitY)) });
  }
  tube(bark, trunk, { segments: full ? 8 : 5, tile: BARK_TILE[sp], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.75 });
  const crownY = H - 0.5;
  const crownR: [number, number] = [snag ? 2.6 : range(r, 3.6, 4.8), 0.9];
  const crownC: V3 = [0, crownY, 0];
  const split = trunk[trunk.length - 1].p;
  const nl = 2 + Math.floor(rnd(r) * 3);
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += (Math.PI * 2) / nl + range(r, -0.4, 0.4);
    const out = range(r, 0.45, 0.8);
    const d = norm([Math.cos(az) * out, 1, Math.sin(az) * out]);
    const L = (crownY - split[1]) / d[1] * range(r, 0.92, 1.05) * (snag && rnd(r) < 0.6 ? range(r, 0.4, 0.75) : 1);
    const leader = crook(branchNodes(split, d, L, baseR * 0.62, snag ? 0.06 : 0.045, norm(cross(d, [0, 1, 0])), range(r, -0.5, 0.5), full ? 6 : 3), r, snag ? 0.4 : 0.22);
    const phase = rnd(r);
    tube(bark, leader, { segments: full ? 6 : 4, tile: BARK_TILE[sp], height: H, phase, branch: (i) => (i / (leader.length - 1)) * 0.5, ao: () => 0.72 });
    const tip = leader[leader.length - 1].p;
    // Level branches spreading from the leader's top: the umbrella.
    const nb = snag ? (full ? 2 + Math.floor(rnd(rd) * 2) : 2) : full ? 6 + Math.floor(rnd(rd) * 3) : 4;
    for (let b = 0; b < nb; b++) {
      const ba = az + range(rd, -1.3, 1.3);
      const bd = dirAE(ba, snag ? range(rd, 0.3, 0.9) : range(rd, 0.02, 0.22));
      const bl = range(rd, 1.2, 2.4) * (snag ? 0.5 : 1);
      const bn = crook(branchNodes(add(tip, [0, -0.1, 0]), bd, bl, snag ? 0.045 : 0.05, snag ? 0.02 : 0.012, norm(cross(bd, [0, 1, 0])), range(rd, -0.15, 0.1), full ? 4 : 3), rd, 0.3);
      if (full || b % 2 === 0) tube(bark, bn, { segments: 3, tile: BARK_TILE[sp], height: H, phase, branch: (i) => 0.5 + i * 0.3, ao: () => 0.8 });
      if (snag) continue;
      // Flat sprays along the branch, laid almost level, face up.
      const ns = full ? 4 : 3;
      for (let q = 0; q < ns; q++) {
        const t = (q + 0.6) / ns;
        const f = t * (bn.length - 1);
        const i0 = Math.min(bn.length - 2, Math.floor(f));
        const at = add(bn[i0].p, mul(sub(bn[i0 + 1].p, bn[i0].p), f - i0));
        const sd = norm(add(dirAE(ba + range(rd, -0.8, 0.8), range(rd, -0.05, 0.12)), [0, 0, 0]));
        card(leaves, {
          at, up: sd, size: full ? range(rd, 1.8, 2.5) : 3.3, roll: range(rd, -0.25, 0.25),
          card: sprays[Math.floor(rnd(rd) * sprays.length)], crownC, crownR, height: H, branchW: 0.8, phase,
        });
      }
    }
    if (!snag)
      // A few sprays over the top so the umbrella reads solid from above.
      for (let q = 0; q < (full ? 5 : 3); q++)
        card(leaves, {
          at: add(tip, [range(rd, -0.6, 0.6), 0.1, range(rd, -0.6, 0.6)]), up: dirAE(range(rd, 0, 6.3), 0.1), size: full ? 2.2 : 2.8, roll: 0,
          card: sprays[Math.floor(rnd(rd) * sprays.length)], crownC, crownR, height: H, branchW: 0.6, phase,
        });
  }
  if (snag) {
    // No leaves: one tiny card buried under the ground keeps the geometry lists in step with the other trees.
    card(leaves, { at: [0, -2, 0], up: [0, 1, 0], size: 0.01, roll: 0, card: sprays[0] ?? cards[0], crownC, crownR, height: H, branchW: 0, phase: 0 });
  }
  return finish(sp, variant, lod, bark, leaves, crownY, crownR[0]);
}

// ---------------------------------------------------------------- step 83: the jungle's trees
/** Jungle card layers (the jungle set follows the woods' 8 and the desert's 8). */
const JC = { crown: 16, fern: 20, cane: 24, paddle: 28, mangrove: 32, vine: 36 } as const;
const layerCards = (cards: CardInfo[], from: number, n = 4): CardInfo[] => {
  const out = cards.filter((c) => c.layer >= from && c.layer < from + n);
  return out.length ? out : [cards[0]];
};
const pickCard = (list: CardInfo[], r: Rng): CardInfo => list[Math.floor(rnd(r) * list.length)];

/** Hangs a vine card (leafy, flowering, aerial roots or moss) from a point: it hangs straight down from there. */
function hangVine(leaves: Builder, at: V3, r: Rng, vines: CardInfo[], len: number, crownC: V3, crownR: [number, number], H: number, kinds: number[]): void {
  const c = vines.find((v) => v.layer === JC.vine + kinds[Math.floor(rnd(r) * kinds.length)]) ?? vines[0];
  card(leaves, { at, up: [0, 1, 0], size: len, roll: range(r, 0, 6.3), card: { ...c, attach: [c.attach[0], 1] }, crownC, crownR, height: H, branchW: 0.9, phase: rnd(r) });
}

/**
 * The Crowntree: a giant of the forest cores. A tall, clean, pale trunk on flat buttress roots; high up it splits into a
 * few huge limbs spreading into a broad, flat-topped crown of glossy leaf clusters, hung with vines, roots and moss.
 */
function buildCrown(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(13000 + variant * 7451);
  const rd = new Rng(14000 + variant * 7451 + lod * 31);
  const full = lod === 0;
  const leafC = layerCards(cards, JC.crown);
  const vines = layerCards(cards, JC.vine);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 22, 25);
  const baseR = range(r, 0.5, 0.62);
  const splitY = H * range(r, 0.6, 0.68);
  const lean = range(r, 0, 0.02), leanAz = range(r, 0, 6.3);
  const axis = (y: number): V3 => [Math.cos(leanAz) * lean * y, y, Math.sin(leanAz) * lean * y];
  const radiusAt = (y: number): number => baseR * (1 - 0.35 * (Math.max(0, y) / splitY)) * (1 + 0.6 * Math.exp(-Math.max(0, y) / 0.8));
  const trunk: Node[] = [];
  const NT = full ? 12 : 6;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((splitY + 0.8) * k) / NT;
    trunk.push({ p: axis(y), r: radiusAt(y) });
  }
  tube(bark, trunk, { segments: full ? 12 : 7, tile: BARK_TILE[CROWN], height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.62 + 0.3 * Math.min(1, trunk[k].p[1] / 8) });
  // Buttress roots: thin fins running down and out from the trunk to the ground.
  const nb = full ? 5 + Math.floor(rnd(r) * 3) : 4;
  for (let k = 0; k < nb; k++) {
    const a = (k / nb) * 6.283 + range(r, -0.3, 0.3);
    const out = range(r, 1.8, 3.0);
    const top = range(r, 1.8, 3.2);
    const fin: Node[] = [];
    for (let q = 0; q <= 4; q++) {
      const t = q / 4;
      const rr = baseR * 0.7 + out * t;
      fin.push({ p: [Math.cos(a) * rr, top * (1 - t) ** 1.6 - 0.25, Math.sin(a) * rr], r: 0.22 * (1 - 0.75 * t) + 0.03 });
    }
    tube(bark, fin, { segments: full ? 6 : 4, tile: BARK_TILE[CROWN], height: H, branch: () => 0, phase: 0, ao: () => 0.55 });
  }
  const crownR: [number, number] = [range(r, 7, 9), 2.6];
  const crownC: V3 = [0, H - 2.2, 0];
  const split = trunk[trunk.length - 1].p;
  const nl = 4 + Math.floor(rnd(r) * 3);
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += 6.283 / nl + range(r, -0.35, 0.35);
    const d = dirAE(az, range(r, 0.5, 0.8));
    const L = range(r, 5.5, 8.0);
    const limb = crook(branchNodes(split, d, L, baseR * 0.45, 0.1, norm(cross(d, [0, 1, 0])), range(r, -0.45, -0.15), full ? 6 : 4), r, 0.12);
    const phase = rnd(r);
    tube(bark, limb, { segments: full ? 7 : 5, tile: BARK_TILE[CROWN], height: H, phase, branch: (i) => (i / (limb.length - 1)) * 0.3, ao: () => 0.6 });
    const tip = limb[limb.length - 1].p;
    // Side branches near the limb's end, then leaf clusters over them.
    const ns = full ? 4 : 3;
    for (let b = 0; b < ns; b++) {
      const bd = dirAE(az + range(rd, -1.2, 1.2), range(rd, 0.0, 0.45));
      const from = limb[Math.max(1, limb.length - 1 - (b % 3))].p;
      const bn = branchNodes(from, bd, range(rd, 2.2, 3.6), 0.09, 0.02, norm(cross(bd, [0, 1, 0])), range(rd, -0.3, 0.1), 3);
      if (full || b % 2 === 0) tube(bark, bn, { segments: 4, tile: BARK_TILE[CROWN], height: H, phase, branch: (i) => 0.3 + i * 0.3, ao: () => 0.7 });
      const nc = full ? 4 : 2;
      for (let q = 0; q < nc; q++) {
        const at = add(bn[Math.min(bn.length - 1, 1 + (q % 2))].p, [range(rd, -0.6, 0.6), range(rd, -0.2, 0.4), range(rd, -0.6, 0.6)]);
        card(leaves, { at, up: norm(add(dirAE(range(rd, 0, 6.3), range(rd, 0.3, 1.0)), [0, 0.2, 0])), size: full ? range(rd, 2.2, 3.0) : 3.6, roll: range(rd, -0.5, 0.5), card: pickCard(leafC, rd), crownC, crownR, height: H, branchW: 0.7, phase });
      }
    }
    // A cap of clusters over the limb's end so the crown reads solid from above.
    for (let q = 0; q < (full ? 3 : 2); q++)
      card(leaves, { at: add(tip, [range(rd, -1, 1), 0.3, range(rd, -1, 1)]), up: dirAE(range(rd, 0, 6.3), range(rd, 0.9, 1.3)), size: full ? 3.0 : 3.8, roll: 0, card: pickCard(leafC, rd), crownC, crownR, height: H, branchW: 0.6, phase });
    // Vines, roots and moss hanging from the limbs.
    // (Aerial roots, moss and the narrow flowering vine: the broad leafy strand read as a flat panel up close.)
    if (full || l % 2 === 0) hangVine(leaves, limb[Math.floor(limb.length / 2)].p, rd, vines, range(rd, 4, 7), crownC, crownR, H, [1, 2, 3]);
  }
  return finish(CROWN, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/** Tree fern: a slim, shaggy, slightly curving trunk under a shuttlecock of long arching fronds (cards 20-23). */
function buildFern(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(15000 + variant * 6011);
  const rd = new Rng(16000 + variant * 6011 + lod * 31);
  const full = lod === 0;
  const fronds = layerCards(cards, JC.fern);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 3.0, 4.6);
  const baseR = range(r, 0.13, 0.18);
  const leanAz = range(r, 0, 6.3), lean = range(r, 0.02, 0.12), bow = range(r, -0.3, 0.4);
  const axis = (y: number): V3 => {
    const t = Math.max(0, y) / H;
    const off = lean * y + bow * t * t;
    return [Math.cos(leanAz) * off, y, Math.sin(leanAz) * off];
  };
  const trunk: Node[] = [];
  const NT = full ? 8 : 4;
  for (let k = 0; k <= NT; k++) {
    const y = -0.5 + ((H + 0.5) * k) / NT;
    trunk.push({ p: axis(y), r: baseR * (1 + 0.5 * Math.exp(-Math.max(0, y) / 0.4)) * (1 + 0.15 * (Math.max(0, y) / H)) });
  }
  tube(bark, trunk, { segments: full ? 8 : 5, tile: BARK_TILE[FERN], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.72 });
  const top = axis(H);
  const crownC: V3 = add(top, [0, 0.6, 0]);
  const crownR: [number, number] = [2.6, 1.4];
  const n = full ? 7 + Math.floor(rnd(r) * 3) : 5;
  let az = range(r, 0, 6.3);
  for (let k = 0; k < n; k++) {
    az += 2.39996 + range(rd, -0.2, 0.2);
    // Each card is a few fronds arching out to its sides: crossed around the crown, young ones more upright.
    const d = dirAE(az, range(rd, 1.05, 1.4));
    card(leaves, { at: add(top, [0, -0.05, 0]), up: d, size: full ? range(rd, 2.0, 2.8) : 2.8, roll: range(rd, 0, 6.3), card: pickCard(fronds, rd), crownC, crownR, height: H, branchW: 1.2, phase: rnd(rd) });
  }
  return finish(FERN, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/** Reed-cane: a clump of tall jointed green canes arching out from one root, leaf sprays along their upper parts. */
function buildCane(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(17000 + variant * 5303);
  const rd = new Rng(18000 + variant * 5303 + lod * 31);
  const full = lod === 0;
  const sprays = layerCards(cards, JC.cane);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 7, 9);
  const crownC: V3 = [0, H * 0.65, 0];
  const crownR: [number, number] = [2.4, H * 0.35];
  const ns = full ? 9 + Math.floor(rnd(r) * 5) : 6;
  for (let c = 0; c < ns; c++) {
    const a = range(r, 0, 6.3);
    const base: V3 = [Math.cos(a) * range(r, 0, 0.7), -0.3, Math.sin(a) * range(r, 0, 0.7)];
    const L = H * range(r, 0.7, 1.05);
    const d = norm([Math.cos(a) * range(r, 0.05, 0.25), 1, Math.sin(a) * range(r, 0.05, 0.25)]);
    const axisB = norm(cross(d, [0, 1, 0]));
    const stem = branchNodes(base, d, L, range(r, 0.035, 0.05), 0.012, Math.hypot(...axisB) > 0.01 ? axisB : [1, 0, 0], -range(r, 0.3, 0.9), full ? 7 : 4);
    const phase = rnd(r);
    tube(bark, stem, { segments: full ? 5 : 4, tile: BARK_TILE[CANE], height: H, phase, branch: (i) => (i / (stem.length - 1)) * 0.6, ao: () => 0.8 });
    if (!full && c % 2 === 1) continue;
    const nl = full ? 5 : 3;
    for (let q = 0; q < nl; q++) {
      const t = 0.35 + (0.65 * (q + 0.5)) / nl;
      const f = t * (stem.length - 1);
      const i0 = Math.min(stem.length - 2, Math.floor(f));
      const at = add(stem[i0].p, mul(sub(stem[i0 + 1].p, stem[i0].p), f - i0));
      card(leaves, { at, up: dirAE(range(rd, 0, 6.3), range(rd, -0.2, 0.5)), size: full ? range(rd, 1.2, 1.7) : 2.0, roll: range(rd, -0.6, 0.6), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 1.0, phase });
    }
  }
  return finish(CANE, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/** Paddle-leaf: a short soft stem of sheathing leaf bases under a spray of huge paddle leaves, one browning (31). */
function buildPaddle(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(19000 + variant * 4931);
  const rd = new Rng(20000 + variant * 4931 + lod * 31);
  const full = lod === 0;
  const live = cards.filter((c) => c.layer >= JC.paddle && c.layer < JC.paddle + 3);
  const dying = cards.find((c) => c.layer === JC.paddle + 3) ?? live[0];
  const bark = new Builder();
  const leaves = new Builder();
  const S = range(r, 1.8, 2.6);
  const lean = range(r, 0, 0.1), leanAz = range(r, 0, 6.3);
  const stem: Node[] = [];
  const NT = full ? 5 : 3;
  for (let k = 0; k <= NT; k++) {
    const y = -0.4 + ((S + 0.4) * k) / NT;
    stem.push({ p: [Math.cos(leanAz) * lean * y, y, Math.sin(leanAz) * lean * y], r: 0.16 * (1 - 0.35 * (Math.max(0, y) / S)) * (1 + 0.3 * Math.exp(-Math.max(0, y) / 0.3)) });
  }
  tube(bark, stem, { segments: full ? 8 : 5, tile: BARK_TILE[PADDLE], height: S + 2, branch: () => 0, phase: rnd(r), ao: () => 0.75 });
  const top = stem[stem.length - 1].p;
  const H = S + 2.2;
  const crownC: V3 = add(top, [0, 1.0, 0]);
  const crownR: [number, number] = [2.4, 1.6];
  const n = full ? 7 + Math.floor(rnd(r) * 3) : 5;
  let az = range(r, 0, 6.3);
  for (let k = 0; k < n; k++) {
    az += 2.39996 + range(rd, -0.25, 0.25);
    const old = k / n;
    card(leaves, { at: add(top, [0, -0.1 - old * 0.3, 0]), up: dirAE(az, 1.35 - old * 0.9 + range(rd, -0.1, 0.1)), size: full ? range(rd, 2.0, 2.7) : 2.6, roll: range(rd, -0.4, 0.4), card: pickCard(live, rd), crownC, crownR, height: H, branchW: 1.4, phase: rnd(rd) });
  }
  if (rnd(r) < 0.7) card(leaves, { at: add(top, [0, -0.5, 0]), up: dirAE(az + 1.3, range(rd, -0.4, 0.0)), size: 2.2, roll: 0.2, card: dying, crownC, crownR, height: H, branchW: 0.8, phase: rnd(rd) });
  return finish(PADDLE, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/**
 * Mangrove: a short trunk standing on a cage of arching stilt roots (down into the swamp water), splitting into a few
 * low limbs under a dense rounded crown of leathery leaf clusters (cards 32-35).
 */
function buildMangrove(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(21000 + variant * 4409);
  const rd = new Rng(22000 + variant * 4409 + lod * 31);
  const full = lod === 0;
  const leafC = layerCards(cards, JC.mangrove);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 6, 7.5);
  const rootTop = range(r, 1.3, 1.9);
  const splitY = rootTop + range(r, 0.8, 1.4);
  const baseR = range(r, 0.15, 0.2);
  const trunk: Node[] = [];
  for (let k = 0; k <= 4; k++) {
    const y = rootTop * 0.6 + ((splitY - rootTop * 0.6) * k) / 4;
    trunk.push({ p: [0, y, 0], r: baseR * (1 - 0.15 * (k / 4)) });
  }
  tube(bark, trunk, { segments: full ? 7 : 5, tile: BARK_TILE[MANGROVE], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.7 });
  // Stilt roots: arches from the trunk down to the ground (or the swamp bed) all round.
  const nr = full ? 9 + Math.floor(rnd(r) * 5) : 6;
  for (let k = 0; k < nr; k++) {
    const a = (k / nr) * 6.283 + range(r, -0.25, 0.25);
    const out = range(r, 1.2, 2.4);
    const y0 = rootTop * range(r, 0.7, 1.1);
    const root: Node[] = [];
    const NQ = full ? 6 : 4;
    for (let q = 0; q <= NQ; q++) {
      const t = q / NQ;
      // Out, over a shallow arch, then steeply down into the ground.
      root.push({ p: [Math.cos(a) * out * Math.sin((t * Math.PI) / 2), y0 + (0.35 * Math.sin(t * Math.PI) - (y0 + 0.5) * t ** 2.2), Math.sin(a) * out * Math.sin((t * Math.PI) / 2)], r: 0.065 - 0.025 * t });
    }
    tube(bark, root, { segments: 4, tile: BARK_TILE[MANGROVE], height: H, branch: () => 0, phase: 0, ao: () => 0.6 });
  }
  const crownC: V3 = [0, (splitY + H) / 2 + 0.3, 0];
  const crownR: [number, number] = [range(r, 3.0, 3.8), (H - splitY) / 2 + 0.4];
  const split = trunk[trunk.length - 1].p;
  const nl = 3 + Math.floor(rnd(r) * 2);
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += 6.283 / nl + range(r, -0.4, 0.4);
    const d = dirAE(az, range(r, 0.45, 0.85));
    const limb = crook(branchNodes(split, d, range(r, 2.4, 3.4), baseR * 0.6, 0.03, norm(cross(d, [0, 1, 0])), range(r, -0.3, 0.1), full ? 5 : 3), r, 0.2);
    const phase = rnd(r);
    tube(bark, limb, { segments: full ? 5 : 4, tile: BARK_TILE[MANGROVE], height: H, phase, branch: (i) => (i / (limb.length - 1)) * 0.5, ao: () => 0.7 });
    const nc = full ? 9 : 5;
    for (let q = 0; q < nc; q++) {
      const t = 0.4 + 0.6 * rnd(rd);
      const f = t * (limb.length - 1);
      const i0 = Math.min(limb.length - 2, Math.floor(f));
      const at = add(add(limb[i0].p, mul(sub(limb[i0 + 1].p, limb[i0].p), f - i0)), [range(rd, -0.5, 0.5), range(rd, -0.2, 0.5), range(rd, -0.5, 0.5)]);
      const out = norm(add(sub(at, crownC), [0, 0.6, 0]));
      card(leaves, { at, up: norm(add(out, [range(rd, -0.3, 0.3), 0.2, range(rd, -0.3, 0.3)])), size: full ? range(rd, 1.4, 1.9) : 2.4, roll: range(rd, -0.6, 0.6), card: pickCard(leafC, rd), crownC, crownR, height: H, branchW: 0.7, phase });
    }
  }
  return finish(MANGROVE, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

// ---------------------------------------------------------------- step 85: the savanna's trees
/** Savanna card layers (after the woods' 8, the desert's 8 and the jungle's 24). */
const SC = { parasol: 40, bottle: 44, yellow: 48 } as const;

/** A spray card laid nearly level (face up) at a point, pointing out along azimuth az. */
function flatSpray(leaves: Builder, at: V3, az: number, size: number, list: CardInfo[], rd: Rng, crownC: V3, crownR: [number, number], H: number, phase: number, tilt = 0.08): void {
  card(leaves, { at, up: dirAE(az, range(rd, -tilt, tilt * 1.5)), size, roll: range(rd, -0.2, 0.2), card: pickCard(list, rd), crownC, crownR, height: H, branchW: 0.75, phase });
}

/**
 * The Parasol tree: a short trunk forking low into a few long leaders that lean out and up, holding a very wide,
 * flat-topped canopy of feathery sprays in two or three thin level layers (cards 40-43).
 */
function buildParasol(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(17000 + variant * 7103);
  const rd = new Rng(18000 + variant * 7103 + lod * 31);
  const full = lod === 0;
  const sprays = layerCards(cards, SC.parasol);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 6.5, 8.5);
  const baseR = range(r, 0.2, 0.28);
  const splitY = range(r, 1.4, 2.6);
  const lean = range(r, 0, 0.18), leanAz = range(r, 0, 6.3);
  const trunk: Node[] = [];
  const NT = full ? 6 : 3;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((splitY + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: [Math.cos(leanAz) * lean * yy, y, Math.sin(leanAz) * lean * yy], r: baseR * (1 + 0.45 * Math.exp(-yy / 0.4)) * (1 - 0.15 * (yy / splitY)) });
  }
  tube(bark, trunk, { segments: full ? 9 : 5, tile: BARK_TILE[PARASOL], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.75 });
  const crownY = H - 0.6;
  const crownR: [number, number] = [range(r, 5.2, 6.8), 0.9];
  const crownC: V3 = [0, crownY, 0];
  const split = trunk[trunk.length - 1].p;
  const nl = 2 + Math.floor(rnd(r) * 3);
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += (Math.PI * 2) / nl + range(r, -0.4, 0.4);
    const out = range(r, 0.7, 1.1);
    const d = norm([Math.cos(az) * out, 1, Math.sin(az) * out]);
    const L = ((crownY - 0.4 - split[1]) / d[1]) * range(r, 0.92, 1.05);
    const leader = crook(branchNodes(split, d, L, baseR * 0.62, 0.05, norm(cross(d, [0, 1, 0])), range(r, -0.35, 0.35), full ? 6 : 3), r, 0.2);
    const phase = rnd(r);
    tube(bark, leader, { segments: full ? 6 : 4, tile: BARK_TILE[PARASOL], height: H, phase, branch: (i) => (i / (leader.length - 1)) * 0.4, ao: () => 0.72 });
    const tip = leader[leader.length - 1].p;
    // Long level limbs fanning out from the leader's top: the canopy's frame.
    const nb = full ? 7 + Math.floor(rnd(rd) * 3) : 4;
    for (let b = 0; b < nb; b++) {
      const ba = az + range(rd, -1.5, 1.5);
      const bd = dirAE(ba, range(rd, 0.0, 0.16));
      const bl = range(rd, 1.8, 3.4);
      const bn = crook(branchNodes(add(tip, [0, -0.1, 0]), bd, bl, 0.06, 0.014, norm(cross(bd, [0, 1, 0])), range(rd, -0.12, 0.06), full ? 4 : 3), rd, 0.3);
      if (full || b % 2 === 0) tube(bark, bn, { segments: 3, tile: BARK_TILE[PARASOL], height: H, phase, branch: (i) => 0.5 + i * 0.3, ao: () => 0.8 });
      // Sprays along it in two thin layers (a little above and below the limb), all nearly level.
      const ns = full ? 5 : 3;
      for (let q = 0; q < ns; q++) {
        const t = (q + 0.5) / ns;
        const fq = t * (bn.length - 1);
        const i0 = Math.min(bn.length - 2, Math.floor(fq));
        const at = add(add(bn[i0].p, mul(sub(bn[i0 + 1].p, bn[i0].p), fq - i0)), [0, q % 2 ? 0.22 : -0.08, 0]);
        flatSpray(leaves, at, ba + range(rd, -0.9, 0.9), full ? range(rd, 1.7, 2.4) : 3.2, sprays, rd, crownC, crownR, H, phase);
      }
    }
    // A few sprays over the leader's top so the canopy reads solid from above.
    for (let q = 0; q < (full ? 5 : 3); q++) flatSpray(leaves, add(tip, [range(rd, -0.8, 0.8), 0.15, range(rd, -0.8, 0.8)]), range(rd, 0, 6.3), full ? 2.2 : 2.9, sprays, rd, crownC, crownR, H, phase);
  }
  return finish(PARASOL, variant, lod, bark, leaves, crownY, crownR[0]);
}

/**
 * The Bottle tree: an enormous swollen trunk, widest a third of the way up and narrowing to a stubby top, from which
 * thick crooked limbs spread like roots; sparse clusters of hand-shaped leaves and hanging pods at their ends (44-47).
 */
function buildBottle(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(19000 + variant * 6271);
  const rd = new Rng(20000 + variant * 6271 + lod * 31);
  const full = lod === 0;
  const leafC = layerCards(cards, SC.bottle);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 11, 13.5);
  const topY = H * range(r, 0.66, 0.74);
  const maxR = range(r, 1.5, 2.0);
  const lean = range(r, 0, 0.03), leanAz = range(r, 0, 6.3);
  const trunk: Node[] = [];
  const NT = full ? 14 : 7;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((topY + 0.8) * k) / NT;
    const t = Math.max(0, y) / topY;
    // Bottle profile: a flared foot, a fat belly a third of the way up, a narrowing neck.
    const belly = Math.sin(Math.min(1, t * 1.5 + 0.18) * Math.PI * 0.62 + 0.25);
    const rr = maxR * (0.55 + 0.45 * belly) * (1 - 0.72 * Math.min(1, Math.max(0, t - 0.5) / 0.5) ** 1.3) * (1 + 0.12 * Math.exp(-Math.max(0, y) / 0.6));
    trunk.push({ p: [Math.cos(leanAz) * lean * y, y, Math.sin(leanAz) * lean * y], r: rr });
  }
  tube(bark, trunk, { segments: full ? 16 : 9, tile: BARK_TILE[BOTTLE], height: H * 3, branch: () => 0, phase: rnd(r), ao: (k) => 0.6 + 0.3 * Math.min(1, trunk[k].p[1] / 4) });
  const crownR: [number, number] = [range(r, 5, 6.5), 2.2];
  const crownC: V3 = [0, H - 1.6, 0];
  const top = trunk[trunk.length - 1];
  const nl = 5 + Math.floor(rnd(r) * 3);
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += 6.283 / nl + range(r, -0.4, 0.4);
    const d = dirAE(az, range(r, 0.35, 0.75));
    const L = range(r, 3.5, 5.5);
    const from = add(top.p, [Math.cos(az) * top.r * 0.5, -range(r, 0, 0.6), Math.sin(az) * top.r * 0.5]);
    const limb = crook(branchNodes(from, d, L, top.r * 0.42, 0.09, norm(cross(d, [0, 1, 0])), range(r, -0.2, 0.25), full ? 5 : 3), r, 0.3);
    const phase = rnd(r);
    tube(bark, limb, { segments: full ? 7 : 5, tile: BARK_TILE[BOTTLE], height: H * 2, phase, branch: (i) => (i / (limb.length - 1)) * 0.15, ao: () => 0.66 });
    const tip = limb[limb.length - 1].p;
    // Stubby forks at the limb's end, each with a small cluster of leaves (and pods).
    const nf = full ? 3 : 2;
    for (let b = 0; b < nf; b++) {
      const bd = dirAE(az + range(rd, -1, 1), range(rd, 0.2, 0.9));
      const bn = crook(branchNodes(tip, bd, range(rd, 1.0, 2.0), 0.08, 0.035, norm(cross(bd, [0, 1, 0])), range(rd, -0.3, 0.3), 3), rd, 0.35);
      tube(bark, bn, { segments: full ? 4 : 3, tile: BARK_TILE[BOTTLE], height: H * 2, phase, branch: (i) => 0.2 + i * 0.25, ao: () => 0.75 });
      const end = bn[bn.length - 1].p;
      for (let q = 0; q < (full ? 2 : 1); q++)
        card(leaves, { at: add(end, [range(rd, -0.3, 0.3), range(rd, -0.1, 0.3), range(rd, -0.3, 0.3)]), up: dirAE(range(rd, 0, 6.3), range(rd, 0.5, 1.1)), size: full ? range(rd, 1.6, 2.2) : 2.6, roll: range(rd, -0.5, 0.5), card: pickCard(leafC, rd), crownC, crownR, height: H, branchW: 0.6, phase });
    }
  }
  return finish(BOTTLE, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/**
 * The Yellowbark: a slim, smooth, powdery yellow-green trunk splitting into two or three upright leaders, with an
 * open, airy, flat-ish crown of fine grey-green sprays (cards 48-51). It grows by water.
 */
function buildYellowbark(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(21000 + variant * 5791);
  const rd = new Rng(22000 + variant * 5791 + lod * 31);
  const full = lod === 0;
  const sprays = layerCards(cards, SC.yellow);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 9, 11.5);
  const baseR = range(r, 0.17, 0.24);
  const splitY = H * range(r, 0.32, 0.45);
  const lean = range(r, 0.02, 0.1), leanAz = range(r, 0, 6.3);
  const trunk: Node[] = [];
  const NT = full ? 7 : 4;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((splitY + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: [Math.cos(leanAz) * lean * yy, y, Math.sin(leanAz) * lean * yy], r: baseR * (1 + 0.3 * Math.exp(-yy / 0.4)) * (1 - 0.2 * (yy / splitY)) });
  }
  tube(bark, trunk, { segments: full ? 8 : 5, tile: BARK_TILE[YELLOWBARK], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.8 });
  const crownR: [number, number] = [range(r, 3.6, 4.8), 1.8];
  const crownC: V3 = [0, H - 1.6, 0];
  const split = trunk[trunk.length - 1].p;
  const nl = 2 + Math.floor(rnd(r) * 2);
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += (Math.PI * 2) / nl + range(r, -0.5, 0.5);
    const out = range(r, 0.25, 0.5);
    const d = norm([Math.cos(az) * out, 1, Math.sin(az) * out]);
    const L = ((H - 1.2 - split[1]) / d[1]) * range(r, 0.9, 1.0);
    const leader = crook(branchNodes(split, d, L, baseR * 0.7, 0.04, norm(cross(d, [0, 1, 0])), range(r, -0.25, 0.25), full ? 6 : 3), r, 0.12);
    const phase = rnd(r);
    tube(bark, leader, { segments: full ? 6 : 4, tile: BARK_TILE[YELLOWBARK], height: H, phase, branch: (i) => (i / (leader.length - 1)) * 0.5, ao: () => 0.8 });
    // Side branches up the leader's upper half, angled up and out, sprays along them.
    const nb = full ? 6 : 3;
    for (let b = 0; b < nb; b++) {
      const t = 0.45 + (0.5 * b) / nb;
      const from = leader[Math.min(leader.length - 1, Math.round(t * (leader.length - 1)))].p;
      const ba = az + range(rd, -1.6, 1.6);
      const bd = dirAE(ba, range(rd, 0.15, 0.55));
      const bn = branchNodes(from, bd, range(rd, 1.5, 2.6), 0.045, 0.012, norm(cross(bd, [0, 1, 0])), range(rd, -0.25, 0.05), 3);
      if (full || b % 2 === 0) tube(bark, bn, { segments: 3, tile: BARK_TILE[YELLOWBARK], height: H, phase, branch: (i) => 0.5 + i * 0.3, ao: () => 0.85 });
      for (let q = 0; q < (full ? 3 : 2); q++) flatSpray(leaves, bn[Math.min(bn.length - 1, 1 + q)].p, ba + range(rd, -0.8, 0.8), full ? range(rd, 1.5, 2.1) : 2.8, sprays, rd, crownC, crownR, H, phase, 0.35);
    }
    for (let q = 0; q < (full ? 3 : 2); q++) flatSpray(leaves, add(leader[leader.length - 1].p, [range(rd, -0.5, 0.5), 0.1, range(rd, -0.5, 0.5)]), range(rd, 0, 6.3), full ? 1.9 : 2.6, sprays, rd, crownC, crownR, H, phase, 0.3);
  }
  return finish(YELLOWBARK, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

// ---------------------------------------------------------------- step 86: the tundra's trees
/** Tundra card layers (after the savanna's 12). Frostfir sprays have their stem at the top right (they hang down-left
 * from it); Crookwillow and Paletree sprays at the bottom left (they reach up-right). */
const TC = { fir: 52, willow: 56, pale: 60 } as const;

/**
 * The Frostfir: a tall, narrow, dark spire. A straight trunk with whorls of short, drooping branches almost to the
 * ground, longest low down and shortening to a sharp top; dense needle sprays (some carrying snow) along them.
 */
function buildFrostfir(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(23000 + variant * 6151);
  const rd = new Rng(24000 + variant * 6151 + lod * 31);
  const full = lod === 0;
  const sprays = layerCards(cards, TC.fir);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 14, 16.5);
  const baseR = range(r, 0.2, 0.26);
  const leanAz = range(r, 0, 6.3), lean = range(r, 0, 0.015);
  const axis = (y: number): V3 => [Math.cos(leanAz) * lean * y, y, Math.sin(leanAz) * lean * y];
  const radiusAt = (y: number): number => {
    const yy = Math.max(0, y);
    return Math.max(0.02, baseR * (1 - 0.92 * (yy / H)) * (1 + 0.6 * Math.exp(-yy / 0.35)));
  };
  const trunk: Node[] = [];
  const NT = full ? 14 : 7;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H + 0.8) * k) / NT;
    trunk.push({ p: axis(y), r: radiusAt(y) });
  }
  const crownBase = H * range(r, 0.08, 0.16);
  const crownMid = (crownBase + H) / 2;
  const crownC: V3 = [0, crownMid, 0];
  const crownR: [number, number] = [2.6, (H - crownBase) / 2 + 0.6];
  tube(bark, trunk, { segments: full ? 9 : 5, tile: BARK_TILE[FROSTFIR], height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.55 + 0.25 * Math.min(1, trunk[k].p[1] / H + 0.2) });
  const Lmax = range(r, 1.5, 2.0);
  let y = crownBase;
  let whorlAz = range(r, 0, 6.3);
  while (y < H - 0.6) {
    const yRel = (y - crownBase) / (H - crownBase);
    const n = 4 + Math.floor(rnd(r) * 3);
    for (let k = 0; k < n; k++) {
      const keep = rnd(r);
      const az = whorlAz + (k / n) * Math.PI * 2 + range(r, -0.3, 0.3);
      const L = (0.35 + Lmax * (1 - yRel) ** 0.95) * range(r, 0.8, 1.1);
      const phase = rnd(r);
      if (keep > 0.88 || (!full && keep > 0.66)) continue;
      // Low branches droop; high ones reach out level or a little up.
      const d = dirAE(az, -0.35 + yRel * 0.45 + range(r, -0.1, 0.1));
      const start = axis(y);
      const nodes = branchNodes(start, d, L, 0.02 + 0.02 * (L / 3), 0.008, norm(cross(d, [0, 1, 0])), -0.25 + yRel * 0.2, full ? 4 : 3);
      const bw = L / 3;
      tube(bark, nodes, { segments: full ? 4 : 3, tile: BARK_TILE[FROSTFIR], height: H, phase, branch: (i) => (i / (nodes.length - 1)) * bw, ao: () => 0.6 });
      const outward = norm(sub(nodes[nodes.length - 1].p, nodes[0].p));
      const step = full ? 0.38 : 0.7;
      for (let t = 0.25; t <= 1.001; t += step / L) {
        const f = Math.min(1, t) * (nodes.length - 1);
        const i0 = Math.min(nodes.length - 2, Math.floor(f));
        const at = add(nodes[i0].p, mul(sub(nodes[i0 + 1].p, nodes[i0].p), f - i0));
        // The spray hangs from its stem (top right of the card) out along the branch: card "up" points back in.
        const up = norm(add(mul(outward, -1), [range(rd, -0.25, 0.25), range(rd, 0.35, 0.7), range(rd, -0.25, 0.25)]));
        const sz = full ? range(rd, 1.0, 1.4) : range(rd, 1.8, 2.3) * (1 - 0.4 * yRel);
        card(leaves, { at: add(at, mul(outward, sz * 0.25)), up, size: sz, roll: range(rd, -0.6, 0.6), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: bw, phase });
      }
    }
    whorlAz += range(r, 0.6, 1.5);
    y += range(r, 0.42, 0.7);
  }
  // Leader tip.
  const top = axis(H);
  for (let k = 0; k < (full ? 4 : 2); k++)
    card(leaves, { at: add(top, [0, -0.3, 0]), up: dirAE(range(rd, 0, 6.3), range(rd, -1.3, -0.9)), size: full ? 0.9 : 1.2, roll: range(rd, 0, 3.1), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.3, phase: rnd(rd) });
  return finish(FROSTFIR, variant, lod, bark, leaves, crownMid, Math.max(crownR[0], crownR[1]));
}

/**
 * The Crookwillow: a low tree of a few crooked, leaning stems from one root, all bent the same way by the wind, with
 * thin whippy twigs carrying grey-green leaves and pale catkins.
 */
function buildCrookwillow(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(25000 + variant * 4733);
  const rd = new Rng(26000 + variant * 4733 + lod * 31);
  const full = lod === 0;
  const sprays = layerCards(cards, TC.willow);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 4, 5);
  const windAz = range(r, 0, 6.3);
  const crownC: V3 = [Math.cos(windAz) * 0.6, H * 0.62, Math.sin(windAz) * 0.6];
  const crownR: [number, number] = [range(r, 2.2, 2.8), H * 0.4];
  const ns = 2 + Math.floor(rnd(r) * 3);
  for (let s = 0; s < ns; s++) {
    const az = windAz + range(r, -1.1, 1.1);
    const d = norm([Math.cos(az) * range(r, 0.35, 0.7), 1, Math.sin(az) * range(r, 0.35, 0.7)]);
    const L = H * range(r, 0.8, 1.0) / d[1];
    const r0 = range(r, 0.07, 0.11);
    const stem = crook(branchNodes([0, -0.5, 0], d, L + 0.5, r0, 0.025, norm(cross(d, [0, 1, 0])), range(r, -0.35, 0.35), full ? 7 : 4), r, 0.22);
    const phase = rnd(r);
    tube(bark, stem, { segments: full ? 6 : 4, tile: BARK_TILE[CROOKWILLOW], height: H, phase, branch: (i) => (i / (stem.length - 1)) * 0.6, ao: () => 0.7 });
    const nb = full ? 8 : 4;
    for (let b = 0; b < nb; b++) {
      const t = 0.3 + (0.65 * b) / nb;
      const from = stem[Math.min(stem.length - 1, Math.round(t * (stem.length - 1)))].p;
      const ba = windAz + range(rd, -1.8, 1.8);
      const bd = dirAE(ba, range(rd, 0.1, 0.7));
      const bn = branchNodes(from, bd, range(rd, 0.9, 1.6), 0.025, 0.008, norm(cross(bd, [0, 1, 0])), range(rd, -0.4, 0.1), 3);
      if (full || b % 2 === 0) tube(bark, bn, { segments: 3, tile: BARK_TILE[CROOKWILLOW], height: H, phase, branch: (i) => 0.6 + i * 0.2, ao: () => 0.8 });
      for (let q = 0; q < (full ? 4 : 2); q++) {
        const at = bn[Math.min(bn.length - 1, q % 3)].p;
        const up = norm(add(bd, [range(rd, -0.5, 0.5), range(rd, 0.2, 0.8), range(rd, -0.5, 0.5)]));
        card(leaves, { at, up, size: full ? range(rd, 1.2, 1.6) : 2.0, roll: range(rd, -0.8, 0.8), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.8, phase });
      }
    }
    for (let q = 0; q < (full ? 2 : 1); q++)
      card(leaves, { at: stem[stem.length - 1].p, up: norm(add(d, [range(rd, -0.4, 0.4), 0.3, range(rd, -0.4, 0.4)])), size: full ? 1.1 : 1.6, roll: range(rd, -0.8, 0.8), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.8, phase });
  }
  return finish(CROOKWILLOW, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/**
 * The Paletree: a deciduous conifer turned gold. A straight trunk with an open, narrow cone of level branches whose
 * tips turn up, the golden needle sprays (with small cones) along their outer halves; gaps show through.
 */
function buildPaletree(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(27000 + variant * 5303);
  const rd = new Rng(28000 + variant * 5303 + lod * 31);
  const full = lod === 0;
  const sprays = layerCards(cards, TC.pale);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 10, 12.5);
  const baseR = range(r, 0.16, 0.22);
  const leanAz = range(r, 0, 6.3), lean = range(r, 0, 0.03);
  const axis = (y: number): V3 => [Math.cos(leanAz) * lean * y, y, Math.sin(leanAz) * lean * y];
  const trunk: Node[] = [];
  const NT = full ? 12 : 6;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: axis(y), r: Math.max(0.02, baseR * (1 - 0.9 * (yy / H)) * (1 + 0.55 * Math.exp(-yy / 0.35))) });
  }
  tube(bark, trunk, { segments: full ? 9 : 5, tile: BARK_TILE[PALETREE], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.78 });
  const crownBase = H * range(r, 0.25, 0.35);
  const crownMid = (crownBase + H) / 2;
  const crownC: V3 = [0, crownMid, 0];
  const crownR: [number, number] = [3, (H - crownBase) / 2 + 0.5];
  const Lmax = range(r, 2.6, 3.3);
  let y = crownBase;
  let az = range(r, 0, 6.3);
  while (y < H - 0.5) {
    const yRel = (y - crownBase) / (H - crownBase);
    const keep = rnd(r);
    az += range(r, 1.9, 2.6);
    const phase = rnd(r);
    const L = (0.4 + Lmax * (1 - yRel)) * range(r, 0.8, 1.1);
    if (!(keep > 0.9 || (!full && keep > 0.65))) {
      const d = dirAE(az, range(r, -0.1, 0.15));
      const nodes = branchNodes(axis(y), d, L, 0.022 + 0.015 * (L / 3), 0.008, norm(cross(d, [0, 1, 0])), -0.45, full ? 4 : 3);
      const bw = L / 3;
      tube(bark, nodes, { segments: full ? 4 : 3, tile: BARK_TILE[PALETREE], height: H, phase, branch: (i) => (i / (nodes.length - 1)) * bw, ao: () => 0.72 });
      const outward = norm(sub(nodes[nodes.length - 1].p, nodes[0].p));
      const step = full ? 0.3 : 0.55;
      for (let t = 0.2; t <= 1.001; t += step / L) {
        const f = Math.min(1, t) * (nodes.length - 1);
        const i0 = Math.min(nodes.length - 2, Math.floor(f));
        const at = add(nodes[i0].p, mul(sub(nodes[i0 + 1].p, nodes[i0].p), f - i0));
        const up = norm(add(outward, [range(rd, -0.3, 0.3), range(rd, 0.3, 0.7), range(rd, -0.3, 0.3)]));
        card(leaves, { at, up, size: full ? range(rd, 1.2, 1.6) : range(rd, 2.0, 2.5) * (1 - 0.35 * yRel), roll: range(rd, -0.7, 0.7), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: bw, phase });
        // And one hanging off to the side, so the crown is full from below too.
        if (full) card(leaves, { at, up: norm(add(mul(outward, 0.4), [range(rd, -0.8, 0.8), range(rd, -0.2, 0.4), range(rd, -0.8, 0.8)])), size: range(rd, 1.0, 1.4), roll: range(rd, 0, 3.1), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: bw, phase });
      }
    }
    y += range(r, 0.26, 0.45);
  }
  const top = axis(H);
  for (let k = 0; k < (full ? 3 : 2); k++)
    card(leaves, { at: add(top, [0, -0.8, 0]), up: dirAE(range(rd, 0, 6.3), range(rd, 0.7, 1.2)), size: full ? 1.0 : 1.4, roll: range(rd, 0, 3.1), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.3, phase: rnd(rd) });
  return finish(PALETREE, variant, lod, bark, leaves, crownMid, Math.max(crownR[0], crownR[1]));
}

// ---------------------------------------------------------------- step 90: the swamp's trees
/** Swamp card layers (after the tundra's 12): willow curtains and hanging moss, both hung from their top centre. */
const MC = { willow: 64, moss: 68 } as const;

/** Hangs a card straight down from a point (its top edge there), turned to face any way. */
function hang(leaves: Builder, at: V3, r: Rng, list: CardInfo[], len: number, crownC: V3, crownR: [number, number], H: number, branchW: number, phase: number): void {
  const c = pickCard(list, r);
  card(leaves, { at, up: [0, 1, 0], size: len, roll: range(r, 0, 6.3), card: { ...c, attach: [c.attach[0], 1] }, crownC, crownR, height: H, branchW, phase });
}

/**
 * The Weepwillow: a short, thick, fissured trunk that splits low into a few great limbs arching up and out; from the
 * whole dome of the crown long curtains of narrow leaves hang straight down nearly to the ground (or the water), so the
 * tree reads as a green fountain with dark hollows inside.
 */
function buildWeepwillow(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(29000 + variant * 5843);
  const rd = new Rng(30000 + variant * 5843 + lod * 31);
  const full = lod === 0;
  const curtains = layerCards(cards, MC.willow);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 9.5, 11.5);
  const baseR = range(r, 0.36, 0.48);
  const splitY = range(r, 2.0, 3.0);
  const lean = range(r, 0, 0.08), leanAz = range(r, 0, 6.3);
  const trunk: Node[] = [];
  const NT = full ? 6 : 3;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((splitY + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: [Math.cos(leanAz) * lean * yy, y, Math.sin(leanAz) * lean * yy], r: baseR * (1 + 0.55 * Math.exp(-yy / 0.4)) * (1 - 0.12 * (yy / splitY)) });
  }
  tube(bark, trunk, { segments: full ? 10 : 6, tile: BARK_TILE[WEEPWILLOW], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.6 });
  const crownR: [number, number] = [range(r, 4.6, 5.6), H * 0.4];
  const crownC: V3 = [0, H * 0.55, 0];
  const split = trunk[trunk.length - 1].p;
  const nl = 3 + Math.floor(rnd(r) * 3);
  let az = range(r, 0, 6.3);
  const tips: { p: V3; phase: number }[] = [];
  for (let l = 0; l < nl; l++) {
    az += (Math.PI * 2) / nl + range(r, -0.35, 0.35);
    const d = dirAE(az, range(r, 0.75, 1.05));
    const L = range(r, 5.5, 7.5);
    // Up and out, then curving over: the dome's ribs.
    const limb = crook(branchNodes(split, d, L, baseR * 0.55, 0.05, norm(cross(d, [0, 1, 0])), range(r, 0.7, 1.0), full ? 7 : 4), r, 0.12);
    const phase = rnd(r);
    tube(bark, limb, { segments: full ? 7 : 4, tile: BARK_TILE[WEEPWILLOW], height: H, phase, branch: (i) => (i / (limb.length - 1)) * 0.5, ao: () => 0.7 });
    for (let i = 2; i < limb.length; i++) tips.push({ p: limb[i].p, phase });
  }
  // The curtains: strands hung from points on the crown's dome (a squashed half-ellipsoid over the limbs), each long
  // enough to come down to 0.6-1.6 m above the ground, longest at the rim. A strand longer than one card is two.
  const ns = full ? 95 : 36;
  for (let k = 0; k < ns; k++) {
    const a = range(rd, 0, 6.3);
    const rr = Math.sqrt(rnd(rd)) * 0.95;
    const top = H - 0.5 - (H - splitY - 1.5) * rr * rr;
    const at: V3 = [Math.cos(a) * rr * crownR[0], top + range(rd, -0.3, 0.2), Math.sin(a) * rr * crownR[0]];
    const near = tips.reduce((b, t) => (Math.hypot(t.p[0] - at[0], t.p[2] - at[2]) < Math.hypot(b.p[0] - at[0], b.p[2] - at[2]) ? t : b), tips[0]);
    const reach = at[1] - range(rd, 0.6, 1.6);
    const one = full ? range(rd, 2.6, 3.6) : range(rd, 3.8, 4.8);
    // Inner strands (under the dome's top) stop higher: the hollow inside stays open.
    const want = reach * (0.55 + 0.45 * rr);
    // The strand's top arches out over the dome (its first card leans outward), then falls straight.
    const out: V3 = [Math.cos(a), 0, Math.sin(a)];
    const arch = full ? 1.4 : 2.0;
    const c0 = pickCard(curtains, rd);
    card(leaves, { at: [at[0], at[1] + 0.35, at[2]], up: norm([-out[0] * 0.9 * rr, 1, -out[2] * 0.9 * rr]), size: arch, roll: range(rd, -0.4, 0.4) + a, card: { ...c0, attach: [c0.attach[0], 1] }, crownC, crownR, height: H, branchW: 0.9, phase: near.phase });
    for (let y = 0; y < want - 0.5; y += one * 0.82)
      hang(leaves, [at[0] + out[0] * 0.55 * rr, at[1] - y, at[2] + out[2] * 0.55 * rr], rd, curtains, Math.min(one, want - y + 0.4), crownC, crownR, H, 0.9 + 0.1 * (y / want), near.phase);
  }
  return finish(WEEPWILLOW, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/**
 * A drowned tree: a dead trunk standing in the water, bark long gone to bleached grey wood, the top snapped off in a
 * jagged stub and a few crooked, broken limbs; a rag or two of hanging moss.
 */
function buildDrowned(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(31000 + variant * 4127);
  const rd = new Rng(32000 + variant * 4127 + lod * 31);
  const full = lod === 0;
  const moss = layerCards(cards, MC.moss);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 4.5, 7);
  const baseR = range(r, 0.2, 0.32);
  const lean = range(r, 0.02, 0.18), leanAz = range(r, 0, 6.3);
  const trunk: Node[] = [];
  const NT = full ? 8 : 4;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: [Math.cos(leanAz) * lean * yy, y, Math.sin(leanAz) * lean * yy], r: baseR * (1 + 0.7 * Math.exp(-yy / 0.4)) * (1 - 0.45 * (yy / H)) });
  }
  crook(trunk, r, 0.08);
  // The snapped top: a short splinter off to one side of the stump.
  const tipP = trunk[trunk.length - 1].p, tipR = trunk[trunk.length - 1].r;
  tube(bark, trunk, { segments: full ? 8 : 5, tile: BARK_TILE[DROWNED], height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.62 + 0.3 * (k / NT) });
  const sd = dirAE(range(r, 0, 6.3), 1.3);
  tube(bark, [{ p: tipP, r: tipR * 0.9 }, { p: add(tipP, mul(sd, range(r, 0.4, 0.9))), r: 0.015 }], { segments: full ? 5 : 3, tile: BARK_TILE[DROWNED], height: H, branch: () => 0, phase: 0, ao: () => 0.9 });
  const crownC: V3 = [0, H * 0.7, 0];
  const crownR: [number, number] = [2.2, H * 0.35];
  const nb = 2 + Math.floor(rnd(r) * 3);
  let n = 0;
  for (let b = 0; b < nb; b++) {
    const t = range(r, 0.45, 0.9);
    const i0 = Math.min(trunk.length - 2, Math.floor(t * (trunk.length - 1)));
    const from = trunk[i0].p;
    const d = dirAE(range(r, 0, 6.3), range(r, 0.15, 0.85));
    const L = range(r, 0.8, 2.6);
    const limb = crook(branchNodes(from, d, L, trunk[i0].r * 0.45, 0.03, norm(cross(d, [0, 1, 0])), range(r, -0.3, 0.4), full ? 5 : 3), r, 0.35);
    tube(bark, limb, { segments: full ? 5 : 3, tile: BARK_TILE[DROWNED], height: H, phase: rnd(r), branch: (i) => (i / (limb.length - 1)) * 0.3, ao: () => 0.85 });
    if (rnd(rd) < 0.55) {
      hang(leaves, limb[Math.max(1, limb.length - 2)].p, rd, moss, full ? range(rd, 1.0, 1.6) : 1.8, crownC, crownR, H, 0.6, rnd(rd));
      n++;
    }
  }
  // Keeps the geometry lists in step with the other trees when no moss hangs.
  if (!n) card(leaves, { at: [0, -2, 0], up: [0, 1, 0], size: 0.01, roll: 0, card: moss[0], crownC, crownR, height: H, branchW: 0, phase: 0 });
  return finish(DROWNED, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/**
 * The Bogcypress: a tall, straight, red-brown trunk standing on a great fluted, flared foot that spreads into the mud
 * and water; an open, flat-topped crown of short level branches in its upper half, with soft feathery needle sprays,
 * every branch hung with grey-green beards of moss.
 */
function buildBogcypress(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(33000 + variant * 3989);
  const rd = new Rng(34000 + variant * 3989 + lod * 31);
  const full = lod === 0;
  // (Feathery needles: the woods' pine sprays, tinted softer in the shader; the moss is the swamp's own.)
  const sprays = layerCards(cards, 0);
  const moss = layerCards(cards, MC.moss);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 13, 16);
  const baseR = range(r, 0.26, 0.34);
  const lean = range(r, 0, 0.025), leanAz = range(r, 0, 6.3);
  const axis = (y: number): V3 => [Math.cos(leanAz) * lean * y, y, Math.sin(leanAz) * lean * y];
  const trunk: Node[] = [];
  const NT = full ? 14 : 7;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    // The flared foot: nearly three times the trunk at the ground, swelling down over the first 1.5 m.
    trunk.push({ p: axis(y), r: Math.max(0.03, baseR * (1 - 0.85 * (yy / H)) * (1 + 1.9 * Math.exp(-yy / 0.6))) });
  }
  tube(bark, trunk, { segments: full ? 12 : 6, tile: BARK_TILE[BOGCYPRESS], height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.55 + 0.3 * Math.min(1, trunk[k].p[1] / H + 0.15) });
  // Knees: knobbly woody cones standing up out of the mud and water round the foot, as bog cypresses grow them.
  const nk = full ? 7 + Math.floor(rnd(r) * 5) : 3;
  for (let q = 0; q < nk; q++) {
    const a = range(r, 0, 6.3), d = baseR * 3 + range(r, 0.3, 1.9);
    const at: V3 = [Math.cos(a) * d, -0.3, Math.sin(a) * d];
    const kh = range(r, 0.35, 0.8);
    tube(bark, [{ p: at, r: range(r, 0.07, 0.11) }, { p: add(at, [range(r, -0.05, 0.05), 0.3 + kh * 0.6, range(r, -0.05, 0.05)]), r: 0.06 }, { p: add(at, [0, 0.3 + kh, 0]), r: 0.025 }], { segments: full ? 6 : 4, tile: BARK_TILE[BOGCYPRESS], height: H, branch: () => 0, phase: 0, ao: () => 0.55 });
  }
  const crownBase = H * range(r, 0.45, 0.55);
  const crownMid = (crownBase + H) / 2;
  const crownC: V3 = [0, crownMid, 0];
  const crownR: [number, number] = [range(r, 3.2, 4.0), (H - crownBase) / 2 + 0.5];
  let y = crownBase;
  let az = range(r, 0, 6.3);
  while (y < H - 0.4) {
    const yRel = (y - crownBase) / (H - crownBase);
    az += range(r, 1.9, 2.7);
    const phase = rnd(r);
    const keep = rnd(r);
    // Level branches, about as long at the top as lower down (the flat top).
    const L = range(r, 2.0, 3.4) * (1 - 0.3 * yRel);
    if (!(keep > 0.92 || (!full && keep > 0.6))) {
      const d = dirAE(az, range(r, -0.05, 0.25));
      const nodes = crook(branchNodes(axis(y), d, L, 0.05 + 0.02 * L, 0.012, norm(cross(d, [0, 1, 0])), -0.2, full ? 5 : 3), r, 0.15);
      const bw = L / 3;
      tube(bark, nodes, { segments: full ? 5 : 3, tile: BARK_TILE[BOGCYPRESS], height: H, phase, branch: (i) => (i / (nodes.length - 1)) * bw, ao: () => 0.7 });
      const outward = norm(sub(nodes[nodes.length - 1].p, nodes[0].p));
      const step = full ? 0.28 : 0.55;
      for (let t = 0.2; t <= 1.001; t += step / L) {
        const f = Math.min(1, t) * (nodes.length - 1);
        const i0 = Math.min(nodes.length - 2, Math.floor(f));
        const at = add(nodes[i0].p, mul(sub(nodes[i0 + 1].p, nodes[i0].p), f - i0));
        const up = norm(add(outward, [range(rd, -0.4, 0.4), range(rd, 0.25, 0.6), range(rd, -0.4, 0.4)]));
        card(leaves, { at, up, size: full ? range(rd, 1.3, 1.8) : range(rd, 2.1, 2.6), roll: range(rd, -0.7, 0.7), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: bw, phase });
        // Moss beards hang from the branch's inner half.
        if (t < 0.75 && rnd(rd) < (full ? 0.3 : 0.2)) hang(leaves, add(at, [0, -0.05, 0]), rd, moss, full ? range(rd, 1.1, 2.0) : 2.2, crownC, crownR, H, bw, phase);
      }
    }
    y += range(r, 0.32, 0.55);
  }
  const top = axis(H);
  for (let k = 0; k < (full ? 4 : 2); k++)
    card(leaves, { at: add(top, [0, -0.4, 0]), up: dirAE(range(rd, 0, 6.3), range(rd, 0.3, 0.8)), size: full ? 1.3 : 1.8, roll: range(rd, 0, 3.1), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.3, phase: rnd(rd) });
  return finish(BOGCYPRESS, variant, lod, bark, leaves, crownMid, Math.max(crownR[0], crownR[1]));
}

// ---------------------------------------------------------------- step 92: the Ashlands' trees
/** Ashlands card layers (after the swamp's 8): Cinderpine needle sprays, Ashfig leaf twigs. */
const AC = { cinder: 72, fig: 76 } as const;

/**
 * A charred snag: a tree killed by fire, still standing: a black, deeply checked trunk tapering to a broken, burnt
 * top, a few stubby limbs burnt off short, often a split or a hollow lean. No leaves.
 */
function buildCharred(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(35000 + variant * 4441);
  const full = lod === 0;
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 5, 8.5);
  const baseR = range(r, 0.3, 0.42);
  const lean = range(r, 0, 0.12), leanAz = range(r, 0, 6.3);
  const trunk: Node[] = [];
  const NT = full ? 9 : 4;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: [Math.cos(leanAz) * lean * yy, y, Math.sin(leanAz) * lean * yy], r: Math.max(0.05, baseR * (1 + 0.6 * Math.exp(-yy / 0.35)) * (1 - 0.55 * (yy / H))) });
  }
  crook(trunk, r, 0.05);
  tube(bark, trunk, { segments: full ? 9 : 5, tile: BARK_TILE[CHARRED], height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.6 + 0.3 * (k / NT) });
  // The burnt-off top: one or two jagged splinters.
  const tipP = trunk[trunk.length - 1].p, tipR = trunk[trunk.length - 1].r;
  for (let q = 0; q < (full ? 2 : 1); q++)
    tube(bark, [{ p: tipP, r: tipR * 0.8 }, { p: add(tipP, mul(dirAE(range(r, 0, 6.3), range(r, 1.0, 1.45)), range(r, 0.3, 0.8))), r: 0.01 }], { segments: full ? 4 : 3, tile: BARK_TILE[CHARRED], height: H, branch: () => 0, phase: 0, ao: () => 0.9 });
  const crownC: V3 = [0, H * 0.6, 0];
  const crownR: [number, number] = [1.6, H * 0.4];
  const nb = 4 + Math.floor(rnd(r) * 4);
  for (let b = 0; b < nb; b++) {
    const t = range(r, 0.35, 0.95);
    const i0 = Math.min(trunk.length - 2, Math.floor(t * (trunk.length - 1)));
    const d = dirAE(range(r, 0, 6.3), range(r, 0.1, 0.7));
    const L = range(r, 0.8, 2.6) * (1.1 - t * 0.4);
    const limb = crook(branchNodes(trunk[i0].p, d, L, trunk[i0].r * 0.5, 0.025, norm(cross(d, [0, 1, 0])), range(r, -0.2, 0.3), full ? 4 : 3), r, 0.3);
    tube(bark, limb, { segments: full ? 5 : 3, tile: BARK_TILE[CHARRED], height: H, phase: rnd(r), branch: (i) => (i / (limb.length - 1)) * 0.15, ao: () => 0.8 });
  }
  // Keeps the geometry lists in step with the other trees (a charred snag has no leaves).
  card(leaves, { at: [0, -2, 0], up: [0, 1, 0], size: 0.01, roll: 0, card: cards[0], crownC, crownR, height: H, branchW: 0, phase: 0 });
  return finish(CHARRED, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

/**
 * The Cinderpine: a hardy pine that grows on the cinders: a straight dark trunk, bare and scorched low down, carrying
 * a thin, open crown of short upturned branches in tiers over its top half, each ending in tufts of long dark needles.
 */
function buildCinderpine(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(36000 + variant * 3863);
  const rd = new Rng(37000 + variant * 3863 + lod * 31);
  const full = lod === 0;
  const sprays = layerCards(cards, AC.cinder);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 10, 13);
  const baseR = range(r, 0.18, 0.26);
  const lean = range(r, 0, 0.05), leanAz = range(r, 0, 6.3);
  const axis = (y: number): V3 => [Math.cos(leanAz) * lean * y + Math.sin(y * 0.7 + variant) * 0.08, y, Math.sin(leanAz) * lean * y];
  const trunk: Node[] = [];
  const NT = full ? 12 : 6;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: axis(y), r: Math.max(0.025, baseR * (1 - 0.85 * (yy / H)) * (1 + 0.5 * Math.exp(-yy / 0.4))) });
  }
  tube(bark, trunk, { segments: full ? 10 : 6, tile: BARK_TILE[CINDERPINE], height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.55 + 0.35 * Math.min(1, trunk[k].p[1] / H + 0.1) });
  const crownBase = H * range(r, 0.42, 0.55);
  const crownMid = (crownBase + H) / 2;
  const crownC: V3 = [0, crownMid, 0];
  const crownR: [number, number] = [range(r, 2.0, 2.8), (H - crownBase) / 2 + 0.6];
  let y = crownBase;
  let az = range(r, 0, 6.3);
  while (y < H - 0.6) {
    const yRel = (y - crownBase) / (H - crownBase);
    // A tier of 2-4 branches, longer below, upturned.
    const nt = 2 + Math.floor(rnd(r) * 3);
    for (let q = 0; q < nt; q++) {
      az += (Math.PI * 2) / nt + range(r, -0.5, 0.5);
      if (rnd(r) < (full ? 0.06 : 0.4)) continue;
      const L = range(r, 1.2, 2.4) * (1 - 0.55 * yRel);
      const d = dirAE(az, range(r, 0.15, 0.45));
      const phase = rnd(r);
      const nodes = crook(branchNodes(axis(y), d, L, 0.045 + 0.015 * L, 0.01, norm(cross(d, [0, 1, 0])), 0.35, full ? 4 : 3), r, 0.18);
      const bw = L / 3;
      tube(bark, nodes, { segments: full ? 5 : 3, tile: BARK_TILE[CINDERPINE], height: H, phase, branch: (i) => (i / (nodes.length - 1)) * bw, ao: () => 0.7 });
      const end = nodes[nodes.length - 1].p;
      const outward = norm(sub(end, nodes[0].p));
      // Tufts at the end and one or two along the branch.
      const nTuft = full ? 4 : 2;
      for (let k = 0; k < nTuft; k++) {
        const f = k === 0 ? nodes.length - 1 : Math.max(1, nodes.length - 1 - k);
        const at = nodes[f].p;
        const up = norm(add(outward, [range(rd, -0.35, 0.35), range(rd, 0.3, 0.8), range(rd, -0.35, 0.35)]));
        card(leaves, { at, up, size: full ? range(rd, 1.2, 1.6) : range(rd, 1.9, 2.4), roll: range(rd, -0.8, 0.8), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: bw, phase });
      }
    }
    y += range(r, 0.42, 0.7);
  }
  const top = axis(H);
  for (let k = 0; k < (full ? 3 : 2); k++)
    card(leaves, { at: add(top, [0, -0.5, 0]), up: dirAE(range(rd, 0, 6.3), range(rd, 0.9, 1.3)), size: full ? 1.2 : 1.7, roll: range(rd, 0, 3.1), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.3, phase: rnd(rd) });
  return finish(CINDERPINE, variant, lod, bark, leaves, crownMid, Math.max(crownR[0], crownR[1]));
}

/**
 * The Ashfig: a low, wide tree with a pale, twisted, sinewy trunk that splits early into several writhing limbs
 * spreading up and out, and a broad, lumpy crown of leathery grey-green leaves in clusters at the limb ends.
 */
function buildAshfig(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(38000 + variant * 4733);
  const rd = new Rng(39000 + variant * 4733 + lod * 31);
  const full = lod === 0;
  const twigs = layerCards(cards, AC.fig);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 6, 8);
  const baseR = range(r, 0.26, 0.36);
  const splitY = range(r, 1.2, 2.0);
  const trunk: Node[] = [];
  const NT = full ? 5 : 3;
  const tw = range(r, 0, 6.3);
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((splitY + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: [Math.cos(tw + yy) * 0.08 * yy, y, Math.sin(tw + yy) * 0.08 * yy], r: baseR * (1 + 0.7 * Math.exp(-yy / 0.3)) });
  }
  tube(bark, trunk, { segments: full ? 10 : 6, tile: BARK_TILE[ASHFIG], height: H, branch: () => 0, phase: rnd(r), ao: () => 0.62 });
  const crownC: V3 = [0, H * 0.68, 0];
  const crownR: [number, number] = [range(r, 3.4, 4.4), H * 0.3];
  const split = trunk[trunk.length - 1].p;
  const nl = 3 + Math.floor(rnd(r) * 3);
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += (Math.PI * 2) / nl + range(r, -0.4, 0.4);
    const d = dirAE(az, range(r, 0.55, 0.95));
    const L = range(r, 3.6, 5.2);
    const phase = rnd(r);
    const limb = crook(branchNodes(split, d, L, baseR * 0.55, 0.04, norm(cross(d, [0, 1, 0])), range(r, 0.2, 0.5), full ? 6 : 4), r, 0.22);
    tube(bark, limb, { segments: full ? 7 : 4, tile: BARK_TILE[ASHFIG], height: H, phase, branch: (i) => (i / (limb.length - 1)) * 0.5, ao: () => 0.72 });
    // Side twigs off the limb's outer half, each ending in a leaf cluster; one at the tip.
    const ends: V3[] = [limb[limb.length - 1].p];
    const ns = full ? 4 : 2;
    for (let q = 0; q < ns; q++) {
      const i0 = Math.min(limb.length - 2, Math.floor(range(r, 0.45, 0.95) * (limb.length - 1)));
      const dd = norm(add(d, [range(r, -0.8, 0.8), range(r, -0.1, 0.5), range(r, -0.8, 0.8)]));
      const tw2 = branchNodes(limb[i0].p, dd, range(r, 0.8, 1.6), 0.04, 0.012, norm(cross(dd, [0, 1, 0])), 0.2, 3);
      tube(bark, tw2, { segments: full ? 4 : 3, tile: BARK_TILE[ASHFIG], height: H, phase, branch: () => 0.55, ao: () => 0.8 });
      ends.push(tw2[tw2.length - 1].p);
    }
    for (const e of ends) {
      const nc = full ? 6 : 3;
      for (let k = 0; k < nc; k++) {
        const at = add(e, [range(rd, -0.4, 0.4), range(rd, -0.25, 0.3), range(rd, -0.4, 0.4)]);
        const up = norm(add(norm(sub(at, split)), [range(rd, -0.5, 0.5), range(rd, 0.2, 0.7), range(rd, -0.5, 0.5)]));
        card(leaves, { at, up, size: full ? range(rd, 1.0, 1.4) : range(rd, 1.6, 2.0), roll: range(rd, -1.2, 1.2), card: pickCard(twigs, rd), crownC, crownR, height: H, branchW: 0.6, phase });
      }
    }
  }
  return finish(ASHFIG, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

// ---------------------------------------------------------------- step 94: Emberleaf's trees
/** How each autumn tree is built (metres; angles in radians). */
interface AutumnForm {
  /** First card layer (after the Ashlands' 8) and the seed. */
  cards: number;
  seed: number;
  height: [number, number];
  trunkR: [number, number];
  /** Share of the height where the trunk divides into limbs; with a leader the trunk runs on through the crown. */
  split: [number, number];
  leader: boolean;
  limbs: [number, number];
  /** Limb angle above level, low limbs to high ones, how crooked they are, and how strong next to the trunk. */
  rise: [number, number];
  crook: number;
  limbR: number;
  /** Crown: its half width, its foot as a share of the height, and how many leaf clusters fill it. */
  crownR: [number, number];
  foot: number;
  clusters: number;
  /** Cards per cluster (near, mid) and their size (near). */
  perCluster: [number, number];
  size: [number, number];
}
const AUTUMN: Record<number, AutumnForm> = {
  // A low round dome of scarlet on a slim grey trunk that divides low.
  [EMBERWOOD]: { cards: 80, seed: 41000, height: [9, 11.5], trunkR: [0.17, 0.24], split: [0.16, 0.24], leader: false, limbs: [4, 6], rise: [0.6, 1.25], crook: 0.14, limbR: 0.55, crownR: [3.4, 4.3], foot: 0.24, clusters: 56, perCluster: [8, 2], size: [1.05, 1.5] },
  // A short, massive trunk; a few heavy, crooked limbs reaching wide; a broad, broken crown.
  [GOLDENOAK]: { cards: 84, seed: 43000, height: [12, 15], trunkR: [0.42, 0.58], split: [0.2, 0.28], leader: false, limbs: [5, 7], rise: [0.3, 1.2], crook: 0.3, limbR: 0.5, crownR: [5.4, 6.8], foot: 0.26, clusters: 58, perCluster: [9, 2], size: [1.3, 1.85] },
  // A straight smooth trunk running to the top; many slim, rising branches; a tall oval crown.
  [COPPERBEECH]: { cards: 88, seed: 45000, height: [15, 18], trunkR: [0.28, 0.38], split: [0.2, 0.26], leader: true, limbs: [12, 15], rise: [0.45, 1.0], crook: 0.1, limbR: 0.3, crownR: [3.7, 4.6], foot: 0.2, clusters: 58, perCluster: [8, 2], size: [1.25, 1.75] },
  // Step 96: Stonecrown's Cragberry: a few slim grey stems rising from low down, an airy upright crown hung with berries.
  [CRAGBERRY]: { cards: 96, seed: 47000, height: [5.8, 7.4], trunkR: [0.1, 0.14], split: [0.12, 0.2], leader: false, limbs: [4, 6], rise: [0.85, 1.35], crook: 0.16, limbR: 0.6, crownR: [1.7, 2.3], foot: 0.28, clusters: 34, perCluster: [6, 2], size: [0.75, 1.05] },
  // Step 98: Saltshore's Drumleaf: a short crooked trunk forking low into sprawling limbs under a wide dome of big round leaves.
  [DRUMLEAF]: { cards: 112, seed: 53000, height: [4.0, 5.0], trunkR: [0.15, 0.22], split: [0.16, 0.26], leader: false, limbs: [5, 7], rise: [0.15, 1.0], crook: 0.42, limbR: 0.62, crownR: [2.7, 3.5], foot: 0.2, clusters: 40, perCluster: [5, 2], size: [0.95, 1.3] },
};

/**
 * Emberleaf's broad-leaved trees. The crown is filled first: leaf clusters spread over the shell of an uneven dome;
 * the limbs grow out into it, and every cluster hangs on a twig from the nearest limb, so no leaves float free.
 */
function buildAutumn(species: number, variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const F = AUTUMN[species];
  const r = new Rng(F.seed + variant * 4603);
  const rd = new Rng(F.seed + 1000 + variant * 4603 + lod * 31);
  const full = lod === 0;
  const tile = BARK_TILE[species as keyof typeof BARK_TILE];
  const sprays = layerCards(cards, F.cards);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, ...F.height);
  const baseR = range(r, ...F.trunkR);
  const splitY = H * range(r, ...F.split);
  const leanAz = range(r, 0, 6.3), lean = range(r, 0, 0.06), wob = range(r, 0, 6.3);
  const axis = (y: number): V3 => [Math.cos(leanAz) * lean * y + Math.sin(y * 0.5 + wob) * 0.012 * y, y, Math.sin(leanAz) * lean * y + Math.cos(y * 0.43 + wob) * 0.012 * y];
  const topY = F.leader ? H * 0.93 : splitY;
  const trunk: Node[] = [];
  const NT = F.leader ? (full ? 12 : 6) : full ? 6 : 3;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((topY + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: axis(y), r: Math.max(0.03, baseR * (1 + 0.75 * Math.exp(-yy / (baseR * 1.3))) * (F.leader ? 1 - 0.9 * (yy / H) : 1 - 0.1 * (yy / topY))) });
  }
  tube(bark, trunk, { segments: full ? 11 : 6, tile, height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.6 + 0.25 * Math.max(0, 1 - Math.max(0, trunk[k].p[1]) / (splitY * 1.4)) });

  const rx = range(r, ...F.crownR);
  const y0 = H * F.foot, ry = (H - y0) / 2;
  const mid = axis(y0 + ry);
  const crownC: V3 = [mid[0], y0 + ry, mid[2]];
  const crownR: [number, number] = [rx, ry];
  /** How far the uneven dome reaches in a direction (1 = the plain ellipsoid). */
  const b1 = range(r, 0, 6.3), b2 = range(r, 0, 6.3);
  const bulge = (az: number, el: number): number => 0.9 + 0.12 * Math.sin(az * 3 + b1 + el * 2) + 0.09 * Math.sin(az * 5 + b2 - el * 3.3);

  // Limbs: from the fork (or up the leader), each out to about three quarters of the crown.
  const joints: { p: V3; d: number; phase: number }[] = [];
  const nl = Math.round(range(r, ...F.limbs));
  let az = range(r, 0, 6.3);
  for (let l = 0; l < nl; l++) {
    az += F.leader ? 2.4 + range(r, -0.3, 0.3) : (Math.PI * 2) / Math.max(3, nl - 1) + range(r, -0.3, 0.3);
    const f = l / (nl - 1);
    const el = F.rise[0] + (F.rise[1] - F.rise[0]) * f + range(r, -0.1, 0.1);
    const y = F.leader ? splitY + (H * 0.84 - splitY) * f : splitY * range(r, 0.86, 0.99);
    const start = axis(y);
    const d = dirAE(az, el);
    // To where it would leave the crown (the limb bends upwards on the way).
    let L = 0.5;
    while (L < 14) {
      const q = sub(add(start, mul(d, L)), crownC);
      if (Math.hypot(q[0] / rx, q[1] / ry, q[2] / rx) > 0.8 && L > 1) break;
      L += 0.2;
    }
    if (L >= 14) L = rx * 0.7;
    const phase = rnd(r);
    const r0 = F.leader ? Math.max(0.03, baseR * F.limbR * (1 - 0.6 * f)) : baseR * F.limbR * range(r, 0.85, 1.1);
    const n = full ? 6 : 4;
    const limb = crook(branchNodes(start, d, L, r0, 0.022, norm(cross(d, [0, 1, 0])), 0.25, n), r, F.crook);
    const bw = L / 6;
    tube(bark, limb, { segments: full ? 7 : 4, tile, height: H, phase, branch: (i) => (i / (n - 1)) * bw, ao: (i) => 0.55 + 0.2 * (i / (n - 1)) });
    for (let i = 1; i < n; i++) joints.push({ p: limb[i].p, d: (i / (n - 1)) * bw, phase });
    if (full) for (let i = 1; i < n - 1; i++) joints.push({ p: mul(add(limb[i].p, limb[i + 1].p), 0.5), d: ((i + 0.5) / (n - 1)) * bw, phase });
  }
  if (F.leader) for (let y = H * 0.5; y <= topY; y += H * 0.07) joints.push({ p: axis(y), d: 0.05, phase: 0 });

  // Leaf clusters over the dome (a spiral, jittered), thin underneath; each on a twig from the nearest limb.
  for (let c = 0; c < F.clusters; c++) {
    const s = 1 - (2 * (c + 0.5)) / F.clusters;
    const el = Math.asin(s) + range(r, -0.1, 0.1);
    const a = c * 2.39996 + range(r, -0.3, 0.3);
    const deep = rnd(r) < 0.22 ? range(r, 0.45, 0.65) : range(r, 0.78, 0.98);
    const keep = rnd(r);
    if (el < -0.95 || (el < -0.5 && keep < 0.4)) continue;
    const reach = deep * bulge(a, el);
    const u = dirAE(a, el);
    const at: V3 = [crownC[0] + u[0] * rx * reach, crownC[1] + u[1] * ry * reach * 0.94, crownC[2] + u[2] * rx * reach];
    let best = joints[0], bd = Infinity;
    for (const j of joints) {
      const q = len(sub(j.p, at));
      // Twigs grow outwards and up: a joint above its cluster counts as further off.
      const cost = q + Math.max(0, j.p[1] - at[1]) * 0.6;
      if (cost < bd) { bd = cost; best = j; }
    }
    const out = norm(sub(at, best.p));
    const twig: Node[] = [{ p: best.p, r: 0.03 + 0.008 * len(sub(at, best.p)) }, { p: add(mul(add(best.p, at), 0.5), [range(r, -0.15, 0.15), range(r, 0, 0.25), range(r, -0.15, 0.15)]), r: 0.022 }, { p: at, r: 0.008 }];
    const bw = best.d + 0.25;
    tube(bark, twig, { segments: full ? 4 : 3, tile, height: H, phase: best.phase, branch: (i) => best.d + 0.125 * i, ao: () => 0.72 });
    const nc = F.perCluster[full ? 0 : 1];
    for (let k = 0; k < nc; k++) {
      const spread = full ? 0.55 : 0.35;
      const p = add(at, [range(rd, -spread, spread), range(rd, -spread * 0.7, spread * 0.6), range(rd, -spread, spread)]);
      const up = norm(add(add(mul(u, 0.7), mul(out, 0.4)), [range(rd, -0.7, 0.7), range(rd, -0.35, 0.6), range(rd, -0.7, 0.7)]));
      // (Set back along its own direction, so the spray straddles the cluster instead of standing off it.)
      const size = range(rd, ...F.size) * (full ? 1 : 1.7);
      card(leaves, { at: add(p, mul(up, -size * 0.3)), up, size, roll: range(rd, 0, Math.PI), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: bw, phase: best.phase });
    }
  }
  return finish(species, variant, lod, bark, leaves, crownC[1], Math.max(rx, ry));
}

// ---------------------------------------------------------------- step 96: Stonecrown's trees
/** Stonecrown's card layers, after Emberleaf's 12. */
const STC = { wind: 92, knot: 100 };

/**
 * The Windpine: an old mountain pine shaped by one wind. The short, stout trunk leans and curves downwind (+x: trees.ts
 * turns every Windpine so that this is the way the wind blows); its upwind side is bare but for a few dead stubs, and
 * the branches all stream out downwind in flat, layered shelves of dark needles.
 */
function buildWindpine(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(49000 + variant * 4231);
  const rd = new Rng(50000 + variant * 4231 + lod * 31);
  const full = lod === 0;
  const tile = BARK_TILE[WINDPINE];
  const sprays = layerCards(cards, STC.wind);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 7, 8.6);
  const baseR = range(r, 0.24, 0.34);
  const lean = range(r, 0.2, 0.38), side = range(r, -0.12, 0.12), wob = range(r, 0, 6.3);
  // Leaning further the higher it goes, with a kink or two.
  const axis = (y: number): V3 => [lean * y * (0.5 + 0.5 * (y / H)) + Math.sin(y * 0.9 + wob) * 0.1 * Math.min(1, y), y, side * y + Math.cos(y * 0.8 + wob) * 0.1 * Math.min(1, y)];
  const trunk: Node[] = [];
  const NT = full ? 12 : 6;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H * 0.95 + 0.8) * k) / NT;
    const yy = Math.max(0, y);
    trunk.push({ p: axis(y), r: Math.max(0.03, baseR * (1 - 0.82 * (yy / H)) * (1 + 0.7 * Math.exp(-yy / 0.4))) });
  }
  tube(bark, trunk, { segments: full ? 10 : 6, tile, height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.62 + 0.2 * Math.min(1, trunk[k].p[1] / H) });
  const mid = axis(H * 0.72);
  const crownC: V3 = [mid[0] + 1.3, H * 0.72, mid[2]];
  const crownR: [number, number] = [3.4, H * 0.36];
  // The shelves: each a fan of branches streaming downwind, longest in the middle of the tree.
  const shelves = 6;
  for (let q = 0; q < shelves; q++) {
    const f = q / (shelves - 1);
    const y = H * (0.42 + 0.5 * f) + range(r, -0.15, 0.15);
    const nb = 3 + (rnd(r) < 0.5 ? 1 : 0);
    for (let b = 0; b < nb; b++) {
      const az = (b / (nb - 1) - 0.5) * 2.3 + range(r, -0.2, 0.2);
      const L = range(r, 2.5, 3.5) * (1 - 0.5 * Math.abs(f - 0.3)) * (1 - 0.28 * Math.abs(az));
      // Out level or a little up, then bending round downwind.
      const d = dirAE(az * 1.25, range(r, 0.08, 0.3) + 0.25 * f);
      const phase = rnd(r);
      const n = full ? 5 : 3;
      const nodes = crook(branchNodes(axis(y), d, L, 0.05 + 0.018 * L, 0.012, [0, 1, 0], az * 0.5, n), r, 0.14);
      const bw = L / 4;
      tube(bark, nodes, { segments: full ? 5 : 3, tile, height: H, phase, branch: (i) => (i / (n - 1)) * bw, ao: () => 0.62 });
      // Flat pads of needles along the outer two thirds.
      const nPad = full ? 9 : 3;
      for (let k = 0; k < nPad; k++) {
        const t = 0.35 + (0.65 * (k + 0.5)) / nPad;
        const x = t * (n - 1), i0 = Math.min(n - 2, Math.floor(x)), u = x - i0;
        const at = add(mul(nodes[i0].p, 1 - u), mul(nodes[i0 + 1].p, u));
        const spread = 0.5 * (0.5 + t);
        const p = add(at, [range(rd, -0.2, 0.2), range(rd, -0.02, 0.2), range(rd, -spread, spread)]);
        const up = norm([range(rd, 0.55, 1.1), range(rd, 0.15, 0.6), range(rd, -0.7, 0.7)]);
        const size = full ? range(rd, 0.95, 1.35) : range(rd, 1.7, 2.1);
        card(leaves, { at: add(p, mul(up, -size * 0.3)), up, size, roll: range(rd, -0.7, 0.7), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: bw, phase });
      }
    }
    // Upwind: a dead stub, wind-stripped.
    if (rnd(r) < 0.75) {
      const d = dirAE(Math.PI + range(r, -0.7, 0.7), range(r, 0.05, 0.5));
      const stub = crook(branchNodes(axis(y * 0.8), d, range(r, 0.4, 1.0), 0.04, 0.008, [0, 0, 1], 0.4, 3), r, 0.2);
      tube(bark, stub, { segments: 3, tile, height: H, phase: 0, branch: (i) => i * 0.05, ao: () => 0.8 });
    }
  }
  const top = axis(H * 0.95);
  for (let k = 0; k < (full ? 7 : 3); k++) {
    const up = norm([range(rd, 0.5, 1), range(rd, 0.3, 0.9), range(rd, -0.6, 0.6)]);
    card(leaves, { at: add(top, [range(rd, -0.3, 0.3), range(rd, -0.4, 0.05), range(rd, -0.3, 0.3)]), up, size: full ? range(rd, 0.9, 1.2) : 1.7, roll: range(rd, -0.7, 0.7), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.3, phase: rnd(rd) });
  }
  return finish(WINDPINE, variant, lod, bark, leaves, crownC[1], Math.max(crownR[0], crownR[1]));
}

/**
 * The Knotwood: a low, ancient, twisted little tree gripping the rock: one or two thick, corkscrewing trunks half bare
 * and bleached, sprawling out as much as up, with dense dark blue-green tufts at the ends.
 */
function buildKnotwood(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(51000 + variant * 4969);
  const rd = new Rng(52000 + variant * 4969 + lod * 31);
  const full = lod === 0;
  const tile = BARK_TILE[KNOTWOOD];
  const sprays = layerCards(cards, STC.knot);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 2.7, 3.4);
  const crownC: V3 = [0, H * 0.6, 0];
  const crownR: [number, number] = [2.1, H * 0.45];
  const stems = 2 + (rnd(r) < 0.5 ? 1 : 0);
  const az0 = range(r, 0, 6.3);
  for (let s = 0; s < stems; s++) {
    const az = az0 + (s * Math.PI * 2) / stems + range(r, -0.4, 0.4);
    const r0 = range(r, 0.17, 0.25) * (s ? 0.8 : 1);
    const reach = range(r, 0.9, 1.5), top = H * range(r, 0.55, 0.78);
    const phase = rnd(r), tw = range(r, 0, 6.3), turns = range(r, 3.2, 4.6);
    const n = full ? 9 : 5;
    const stem: Node[] = [];
    // A corkscrew that climbs and sprawls outwards.
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const w = 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.15));
      const out = reach * t ** 1.3;
      stem.push({
        p: [Math.cos(az) * out + Math.cos(tw + turns * t) * w, -0.4 + (top + 0.4) * t, Math.sin(az) * out + Math.sin(tw + turns * t) * w],
        r: Math.max(0.03, r0 * (1 - 0.72 * t) * (1 + 0.5 * Math.exp(-t * 9)) * (1 + 0.14 * Math.sin(t * 17 + tw))),
      });
    }
    tube(bark, stem, { segments: full ? 9 : 5, tile, height: H, phase, branch: (i) => (i / (n - 1)) * 0.3, ao: () => 0.72 });
    const nb = full ? 8 : 5;
    for (let b = 0; b < nb; b++) {
      const t = 0.4 + (0.6 * b) / (nb - 1);
      const from = stem[Math.round(t * (n - 1))].p;
      const d = dirAE(az + (b % 2 ? 1 : -1) * range(r, 0.3, 1.9), range(r, 0.1, 0.9));
      const tip = crook(branchNodes(from, d, range(r, 0.5, 1.0), 0.05, 0.012, norm(cross(d, [0, 1, 0])), 0.4, 3), r, 0.25);
      tube(bark, tip, { segments: full ? 4 : 3, tile, height: H, phase, branch: (i) => 0.3 + i * 0.15, ao: () => 0.7 });
      const end = tip[2].p;
      const nc = full ? 10 : 3;
      for (let k = 0; k < nc; k++) {
        const p = add(end, [range(rd, -0.42, 0.42), range(rd, -0.2, 0.3), range(rd, -0.42, 0.42)]);
        const up = norm(add(mul(d, 0.5), [range(rd, -0.6, 0.6), range(rd, 0.2, 1.0), range(rd, -0.6, 0.6)]));
        const size = full ? range(rd, 0.6, 0.85) : range(rd, 1.05, 1.3);
        card(leaves, { at: add(p, mul(up, -size * 0.35)), up, size, roll: range(rd, 0, Math.PI), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.35, phase });
      }
    }
    // One bleached dead spike.
    if (s === 0) {
      const spike = crook(branchNodes(stem[Math.round(0.6 * (n - 1))].p, dirAE(az + 2.6, 1.0), range(r, 0.8, 1.2), 0.06, 0.008, [1, 0, 0], 0.3, 4), r, 0.3);
      tube(bark, spike, { segments: full ? 5 : 3, tile, height: H, phase, branch: (i) => i * 0.05, ao: () => 0.95 });
    }
  }
  return finish(KNOTWOOD, variant, lod, bark, leaves, crownC[1], crownR[0]);
}

// ---------------------------------------------------------------- step 98: Saltshore's trees
/** Saltshore's card layers, after Stonecrown's 12. */
const SHC = { palm: 104, sigh: 108 };

/**
 * A palm frond: a strip along a drooping rib, folded a little along it like a shallow roof, its card upright (the rib up
 * the card's middle). `out` is the way it grows, `el` its climb at the start (radians), `droop` how far it bends over.
 */
function frond(b: Builder, at: V3, az: number, el: number, droop: number, length: number, fold: number, info: CardInfo, segs: number, height: number, phase: number, crownC: V3): void {
  const side: V3 = [-Math.sin(az), 0, Math.cos(az)];
  const w = (length * info.aspect) / 2;
  const base = b.count;
  let p = at;
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const a = el - droop * t ** 1.25;
    const d = dirAE(az, a), n = norm(cross(side, d));
    const up: V3 = n[1] < 0 ? mul(n, -1) : n;
    // The leaflets hang more towards the tip.
    const drop = fold * (0.35 + 0.65 * t);
    const ao = 0.62 + 0.38 * Math.min(1, t * 1.6);
    const trunkW = Math.max(0, p[1] / height) ** 2;
    const rel = norm(sub(p, crownC));
    for (const u of [-1, 0, 1] as const) {
      const q = add(add(p, mul(side, u * w * Math.cos(drop))), mul(up, -Math.abs(u) * w * Math.sin(drop)));
      const nn = norm(add(add(mul(up, 0.75), mul(side, u * 0.4)), mul(rel, 0.35)));
      b.vert(q, nn, 0.5 + u * 0.5, t, [trunkW, 0.25 + 1.5 * t, 1, phase], ao, info.layer);
    }
    p = add(p, mul(d, length / segs));
  }
  for (let k = 0; k < segs; k++)
    for (const s of [0, 1]) {
      const a = base + k * 3 + s;
      b.idx.push(a, a + 1, a + 3, a + 3, a + 1, a + 4);
    }
}

/**
 * The Saltpalm: a ringed trunk that leaves the sand at a slant (towards +x: trees.ts turns every one of them out to sea)
 * and curves up to a full head of long arching fronds, a few of them yellowed, dead ones hanging, green nuts below.
 */
function buildSaltpalm(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(55000 + variant * 4421);
  const rd = new Rng(56000 + variant * 4421 + lod * 31);
  const full = lod === 0;
  const tile = BARK_TILE[SALTPALM];
  const live = [cards.find((c) => c.layer === SHC.palm)!, cards.find((c) => c.layer === SHC.palm + 1)!];
  const yellow = cards.find((c) => c.layer === SHC.palm + 2)!, dead = cards.find((c) => c.layer === SHC.palm + 3)!;
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 7.2, 9.2);
  // The trunk's lean from the upright, from its foot to its head.
  const a0 = range(r, 0.35, 0.95), a1 = range(r, 0.02, 0.22), side = range(r, -0.12, 0.12);
  const NT = full ? 18 : 8;
  const pts: V3[] = [[0, 0, 0]];
  const lean = (t: number): number => a0 + (a1 - a0) * Math.min(1, t * 1.15) ** 0.8;
  // (Stepped until it reaches its height.)
  let x = 0, z = 0;
  const steps = 60;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps, dy = H / steps, s = Math.tan(lean(t));
    x += s * dy;
    z += (side + 0.08 * Math.sin(t * 5 + variant)) * dy;
    pts.push([x, t * H, z]);
  }
  const baseR = range(r, 0.17, 0.22);
  const trunk: Node[] = [{ p: [-Math.tan(a0) * 0.6, -0.6, 0], r: baseR * 1.75 }];
  for (let k = 0; k <= NT; k++) {
    const t = k / NT, p = pts[Math.round(t * steps)];
    trunk.push({ p, r: baseR * (1 - 0.3 * t) * (1 + 0.7 * Math.exp((-t * H) / 0.5)) * (1 + (full ? 0.035 * Math.sin(k * 2.6) : 0)) });
  }
  const height = H + 1.5;
  tube(bark, trunk, { segments: full ? 9 : 6, tile, height, branch: () => 0, phase: rnd(r), ao: (k) => 0.72 + 0.2 * Math.min(1, Math.max(0, trunk[k].p[1]) / 3) });
  const top = pts[steps];
  // The knob of leaf bases, and a ring of nuts under it.
  tube(bark, [{ p: add(top, [0, -0.35, 0]), r: baseR * 0.72 }, { p: add(top, [0, 0.05, 0]), r: baseR * 1.15 }, { p: add(top, [0, 0.45, 0]), r: 0.05 }], { segments: full ? 8 : 5, tile, height, branch: () => 0, phase: 0, ao: () => 0.55 });
  if (full) {
    const nuts = 4 + Math.floor(rnd(r) * 4);
    for (let k = 0; k < nuts; k++) {
      const a = (k / nuts) * 6.283 + range(r, -0.3, 0.3), c = add(top, [Math.cos(a) * 0.27, -0.2 - 0.12 * (k % 2), Math.sin(a) * 0.27]);
      tube(bark, [[-0.15, 0.03], [-0.08, 0.1], [0.02, 0.115], [0.1, 0.07], [0.14, 0.015]].map(([y, q]) => ({ p: add(c, [0, y, 0]), r: q })), { segments: 6, tile, height, branch: () => 0, phase: 0, ao: () => 0.5 });
    }
  }
  const crownC: V3 = add(top, [0, 0.2, 0]);
  const at = add(top, [0, 0.12, 0]);
  const n = full ? 19 + Math.floor(rnd(r) * 5) : 13;
  let az = range(r, 0, 6.3);
  for (let k = 0; k < n; k++) {
    az += 2.39996 + range(rd, -0.2, 0.2);
    const age = k / n;
    const el = 1.3 - 1.5 * age + range(rd, -0.1, 0.1);
    const info = age > 0.86 && rnd(rd) < 0.6 ? yellow : live[rnd(rd) < 0.6 ? 0 : 1];
    frond(leaves, at, az, el, range(rd, 1.0, 1.5) - 0.25 * age, range(rd, 3.1, 3.9) * (1 - 0.18 * (1 - age)), range(rd, 0.3, 0.6), info, full ? 6 : 3, height, rnd(rd), crownC);
  }
  // Dead fronds hanging down the trunk.
  const nd = full ? 2 + Math.floor(rnd(r) * 3) : 2;
  for (let k = 0; k < nd; k++) frond(leaves, add(top, [0, -0.1, 0]), az + k * 2.1, -0.65 + range(rd, -0.1, 0.1), 0.75, range(rd, 2.3, 2.9), 0.9, dead, full ? 4 : 2, height, rnd(rd), crownC);
  return finish(SALTPALM, variant, lod, bark, leaves, crownC[1], 3.4);
}

/** The Sighwood: a tall thin shaggy-barked tree whose hair-fine grey-green needles hang from upswept branches. */
function buildSighwood(variant: number, lod: number, cards: CardInfo[]): TreeShape {
  const r = new Rng(57000 + variant * 4733);
  const rd = new Rng(58000 + variant * 4733 + lod * 31);
  const full = lod === 0;
  const tile = BARK_TILE[SIGHWOOD];
  const sprays = layerCards(cards, SHC.sigh);
  const bark = new Builder();
  const leaves = new Builder();
  const H = range(r, 11.5, 14.5);
  const baseR = range(r, 0.2, 0.28);
  const leanAz = range(r, 0, 6.3), lean = range(r, 0.01, 0.07), wob = range(r, 0, 6.3);
  const axis = (y: number): V3 => [Math.cos(leanAz) * lean * y + Math.sin(y * 0.55 + wob) * 0.018 * y, y, Math.sin(leanAz) * lean * y + Math.cos(y * 0.47 + wob) * 0.018 * y];
  const trunk: Node[] = [];
  const NT = full ? 14 : 7;
  for (let k = 0; k <= NT; k++) {
    const y = -0.8 + ((H * 0.97 + 0.8) * k) / NT, yy = Math.max(0, y);
    trunk.push({ p: axis(y), r: Math.max(0.025, baseR * (1 - 0.9 * (yy / H)) * (1 + 0.7 * Math.exp(-yy / 0.4))) });
  }
  tube(bark, trunk, { segments: full ? 9 : 6, tile, height: H, branch: () => 0, phase: rnd(r), ao: (k) => 0.66 + 0.2 * Math.min(1, trunk[k].p[1] / H) });
  const mid = axis(H * 0.6);
  const crownC: V3 = [mid[0], H * 0.6, mid[2]];
  const crownR: [number, number] = [2.5, H * 0.42];
  const nb = full ? 26 : 13;
  let az = range(r, 0, 6.3);
  for (let b = 0; b < nb; b++) {
    az += 2.39996 + range(r, -0.3, 0.3);
    const f = b / (nb - 1);
    const y = H * (0.24 + 0.71 * f);
    const L = (0.9 + 2.3 * Math.sin(Math.PI * (0.18 + 0.78 * f)) ** 0.8) * range(r, 0.8, 1.15);
    const d = dirAE(az, range(r, 0.5, 0.95));
    const phase = rnd(r), bw = L / 3, n = full ? 5 : 3;
    // Upswept, then the tip weighs over.
    const nodes = crook(branchNodes(axis(y), d, L, 0.02 + 0.016 * L, 0.007, norm(cross(d, [0, 1, 0])), -0.75, n), r, 0.16);
    tube(bark, nodes, { segments: full ? 4 : 3, tile, height: H, phase, branch: (i) => (i / (n - 1)) * bw, ao: () => 0.66 });
    const nc = full ? 11 : 4;
    for (let k = 0; k < nc; k++) {
      const t = 0.25 + (0.75 * (k + 0.5)) / nc, x = t * (n - 1), i0 = Math.min(n - 2, Math.floor(x));
      const at = add(mul(nodes[i0].p, 1 - (x - i0)), mul(nodes[i0 + 1].p, x - i0));
      // (The spray hangs from its top corner: its "up" is nearly the world's.)
      const up = norm([d[0] * -0.35 + range(rd, -0.35, 0.35), 1, d[2] * -0.35 + range(rd, -0.35, 0.35)]);
      card(leaves, { at: add(at, [range(rd, -0.12, 0.12), 0.08, range(rd, -0.12, 0.12)]), up, size: (full ? range(rd, 1.25, 1.8) : range(rd, 2.1, 2.6)), roll: range(rd, 0, 6.3), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.4 + bw * t, phase });
    }
  }
  const top = axis(H * 0.97);
  for (let k = 0; k < (full ? 6 : 3); k++) card(leaves, { at: add(top, [range(rd, -0.1, 0.1), range(rd, -0.3, 0.35), range(rd, -0.1, 0.1)]), up: norm([range(rd, -0.3, 0.3), 1, range(rd, -0.3, 0.3)]), size: full ? 1.3 : 2, roll: range(rd, 0, 6.3), card: pickCard(sprays, rd), crownC, crownR, height: H, branchW: 0.5, phase: rnd(rd) });
  return finish(SIGHWOOD, variant, lod, bark, leaves, crownC[1], crownR[1]);
}

/** Step 95: the Crimson Elder's size (m): its height and how far its crown reaches. */
export const ELDER = { height: 28, reach: 14.5 };

/**
 * Step 95: the Crimson Elder: Emberleaf's one enormous ancient Emberwood (src/sim/trees.ts addOldGiant). A short, massive,
 * fluted trunk on great roots that follow the ground (groundAt: its height against the trunk's foot, m, at x, z); a few
 * huge crooked limbs that fork and fork again; a broad scarlet dome, every leaf cluster on a twig from the nearest limb.
 * Drawn at this one level of detail at any distance.
 */
export function buildElder(cards: CardInfo[], groundAt: (x: number, z: number) => number): TreeShape {
  const r = new Rng(47001);
  const H = ELDER.height, tile = 2.3;
  const sprays = layerCards(cards, 80);
  const bark = new Builder();
  const leaves = new Builder();
  const crownC: V3 = [0.6, 17, -0.4];
  const crownR: [number, number] = [ELDER.reach, H - crownC[1]];
  // The trunk: leaning a little, waisted, its foot spreading into the roots; then fluted (deep vertical folds).
  const splitY = 6.4;
  const axis = (y: number): V3 => [0.05 * y + 0.18 * Math.sin(y * 0.55), y, -0.04 * y + 0.15 * Math.sin(y * 0.7 + 1)];
  const trunk: Node[] = [];
  for (let k = 0; k <= 18; k++) {
    const y = -1.6 + ((splitY + 1.6) * k) / 18, yy = Math.max(0, y);
    trunk.push({ p: axis(y), r: 1.35 + 1.0 * Math.exp(-yy / 0.9) + 0.3 * Math.max(0, (yy - 3.6) / 2.8) ** 2 });
  }
  // Its top closed over in the fork, a low gnarled boss between the limbs.
  const rim = trunk[18].r;
  for (const [dy, f] of [[0.35, 0.93], [0.65, 0.74], [0.85, 0.45], [0.92, 0.02]]) trunk.push({ p: axis(splitY + dy), r: rim * f });
  tube(bark, trunk, { segments: 40, tile, height: H, branch: () => 0, phase: 0.2, ao: (k) => 0.46 + 0.2 * Math.min(1, Math.max(0, trunk[k].p[1]) / 5) });
  for (let v = 0; v < bark.p.length; v += 3) {
    const c = axis(bark.p[v + 1]);
    const x = bark.p[v] - c[0], z = bark.p[v + 2] - c[2];
    const a = Math.atan2(z, x) + bark.p[v + 1] * 0.07;
    const f = 1 + 0.07 * Math.sin(a * 2 + bark.p[v + 1] * 1.3) + 0.1 * Math.sin(a * 7 + 0.6 * Math.sin(bark.p[v + 1] * 0.8)) + 0.05 * Math.sin(a * 13 + 1.7) + 0.05 * Math.sin(a * 3 + bark.p[v + 1] * 0.9);
    bark.p[v] = c[0] + x * f;
    bark.p[v + 2] = c[2] + z * f;
  }
  // Roots: from the flare out over the ground, twisting, some forking, their ends going under.
  const root = (a0: number, from: number, reach: number, thick: number, s0: number): void => {
    const nodes: Node[] = [];
    const n = 12, w = range(r, 0, 6.3), bend = range(r, -0.5, 0.5);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const a = a0 + bend * t * t + 0.1 * Math.sin(t * 8 + w);
      const d = from + reach * t;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      // (Slim where it leaves the trunk, so its start is lost in the bark.)
      const rad = thick * (1 - t) ** 0.75 * (0.45 + 0.55 * Math.min(1, t * 5)) + 0.05;
      const y = groundAt(x, z) + s0 * (1 - t) ** 3.2 + rad * (0.35 - 1.5 * t * t);
      nodes.push({ p: [x, y, z], r: rad });
    }
    tube(bark, nodes, { segments: 9, tile, height: H, branch: () => 0, phase: 0, ao: (k) => 0.52 + 0.14 * (k / n) });
  };
  const nr = 11;
  for (let k = 0; k < nr; k++) {
    const a = (k / nr) * Math.PI * 2 + range(r, -0.18, 0.18);
    const reach = range(r, 5, 9);
    root(a, 0.5, reach, range(r, 0.45, 0.7), range(r, 1.9, 2.9));
    if (k % 2 === 0) root(a + range(r, 0.15, 0.3), 1.2, reach * 0.62, 0.3, 0.7);
  }
  // Limbs: seven from the fork, each forking three times over, steered to stay inside the dome.
  const joints: { p: V3; d: number; phase: number; used: number }[] = [];
  const inside = (p: V3): number => {
    const q = sub(p, crownC);
    return Math.hypot(q[0] / crownR[0], q[1] / crownR[1], q[2] / crownR[0]);
  };
  const limb = (start: V3, dir: V3, L: number, r0: number, depth: number, phase: number, bw: number): void => {
    const n = depth === 0 ? 8 : 6;
    let length = L;
    while (length > 1 && inside(add(start, mul(norm(dir), length))) > 0.88) length -= 0.4;
    const nodes = crook(branchNodes(start, dir, length, r0, r0 * 0.5, norm(cross(dir, [0, 1, 0])), depth === 0 ? 0.35 : 0.2, n), r, 0.2);
    const at = (i: number): number => bw + (i / (n - 1)) * (length / 9);
    tube(bark, nodes, { segments: [14, 9, 6, 5][depth], tile, height: H, phase, branch: at, ao: (i) => 0.5 + 0.12 * (i / (n - 1)) });
    for (let i = depth === 0 ? 4 : 1; i < n; i++) {
      joints.push({ p: nodes[i].p, d: at(i), phase, used: 0 });
      if (depth > 1) joints.push({ p: mul(add(nodes[i - 1].p, nodes[i].p), 0.5), d: at(i - 0.5), phase, used: 0 });
    }
    if (depth === 3) return;
    const kids = depth === 0 ? 4 : 3;
    for (let c = 0; c < kids; c++) {
      const i = Math.min(n - 1, Math.round((n - 1) * (0.5 + (0.5 * (c + 1)) / kids)));
      const d0 = norm(sub(nodes[i].p, nodes[i - 1].p));
      const side = (c % 2 ? 1 : -1) * range(r, 0.45, 0.85);
      const d = norm(add(rotate(d0, [0, 1, 0], c === kids - 1 ? side * 0.4 : side), [0, range(r, -0.25, 0.6), 0]));
      limb(nodes[i].p, d, length * range(r, 0.6, 0.8), nodes[i].r * range(r, 0.62, 0.8), depth + 1, rnd(r), at(i));
    }
  };
  let az = 0.4;
  for (let l = 0; l < 7; l++) {
    az += (Math.PI * 2) / 6 + range(r, -0.2, 0.2);
    const up = l === 6;
    const d = dirAE(az, up ? 1.35 : range(r, 0.4, 0.9));
    // (From the heart of the trunk: only the limb shows, never its cut end.)
    limb(add(axis(splitY * range(r, 0.8, 0.9)), mul(d, -0.25)), d, up ? 9.5 : range(r, 10, 13), up ? 0.7 : range(r, 0.52, 0.72), 0, rnd(r), 0);
  }
  // The dome: billows of leaf clusters over an uneven shell, some deeper in, thin underneath.
  const CLUSTERS = 420;
  for (let c = 0; c < CLUSTERS; c++) {
    const el = Math.asin(1 - (2 * (c + 0.5)) / CLUSTERS) + range(r, -0.06, 0.06);
    const a = c * 2.39996 + range(r, -0.15, 0.15);
    const keep = rnd(r);
    if (el < -0.75 || (el < -0.3 && keep < 0.4)) continue;
    const bulge = 0.88 + 0.1 * Math.sin(a * 5 + 1.3 + el * 3) * Math.cos(el * 4 + 0.4) + 0.07 * Math.sin(a * 9 - el * 6);
    const deep = rnd(r) < 0.25 ? range(r, 0.55, 0.78) : range(r, 0.86, 1);
    const u = dirAE(a, el);
    const at: V3 = [crownC[0] + u[0] * crownR[0] * bulge * deep, crownC[1] + u[1] * crownR[1] * bulge * deep, crownC[2] + u[2] * crownR[0] * bulge * deep];
    let best = joints[0], bd = Infinity;
    for (const j of joints) {
      const cost = len(sub(j.p, at)) + Math.max(0, j.p[1] - at[1]) * 0.6 + j.used * 0.5; // (shared out: no sheaves of twigs from one spot)
      if (cost < bd) { bd = cost; best = j; }
    }
    best.used++;
    const L = len(sub(at, best.p));
    const twig: Node[] = [{ p: best.p, r: 0.05 + 0.018 * L }, { p: add(mul(add(best.p, at), 0.5), [L * range(r, -0.12, 0.12), L * range(r, -0.2, 0.04), L * range(r, -0.12, 0.12)]), r: 0.035 + 0.008 * L }, { p: at, r: 0.012 }];
    tube(bark, twig, { segments: 5, tile, height: H, phase: best.phase, branch: (i) => best.d + 0.15 * i, ao: () => 0.42 });
    const out = norm(sub(at, best.p));
    for (let k = 0; k < 13; k++) {
      const p = add(at, [range(r, -1.05, 1.05), range(r, -0.75, 0.65), range(r, -1.05, 1.05)]);
      const up = norm(add(add(mul(u, 0.7), mul(out, 0.4)), [range(r, -0.7, 0.7), range(r, -0.35, 0.6), range(r, -0.7, 0.7)]));
      const size = range(r, 1.25, 1.8);
      card(leaves, { at: add(p, mul(up, -size * 0.3)), up, size, roll: range(r, 0, Math.PI), card: pickCard(sprays, r), crownC, crownR, height: H, branchW: best.d + 0.3, phase: best.phase });
    }
  }
  return finish(EMBERWOOD, 0, 0, bark, leaves, crownC[1], crownR[0]);
}

/** The species drawn, from how many barks the loaded sets hold: 2 the woods only, 4 with the desert (step 81), 9 with
 * the jungle too (step 83; a jungle planet loads the desert set as well, so the species stay in their order), 12 with
 * the savanna (step 85; a savanna planet loads the desert's and jungle's too).
 */
export function speciesSet(barks: number): number[] {
  // Step 98: 30 with Saltshore (a Saltshore planet loads every set before it).
  if (barks >= 30) return [...speciesSet(27), SALTPALM, SIGHWOOD, DRUMLEAF];
  // Step 96: 27 with Stonecrown (a Stonecrown planet loads every set before it).
  if (barks >= 27) return [...speciesSet(24), WINDPINE, CRAGBERRY, KNOTWOOD];
  // Step 94: 24 with Emberleaf (an Emberleaf planet loads every set before it).
  if (barks >= 24) return [...speciesSet(21), EMBERWOOD, GOLDENOAK, COPPERBEECH];
  // Step 92: 21 with the Ashlands (an Ashlands planet loads every set before it).
  if (barks >= 21) return [PINE, BIRCH, PALM, THORN, SNAG, CROWN, FERN, CANE, PADDLE, MANGROVE, PARASOL, BOTTLE, YELLOWBARK, FROSTFIR, CROOKWILLOW, PALETREE, WEEPWILLOW, DROWNED, BOGCYPRESS, CHARRED, CINDERPINE, ASHFIG];
  // Step 90: 18 with the swamp (a swamp planet loads every set before it).
  if (barks >= 18) return [PINE, BIRCH, PALM, THORN, SNAG, CROWN, FERN, CANE, PADDLE, MANGROVE, PARASOL, BOTTLE, YELLOWBARK, FROSTFIR, CROOKWILLOW, PALETREE, WEEPWILLOW, DROWNED, BOGCYPRESS];
  // Step 86: 15 with the tundra (a tundra planet loads every set before it).
  if (barks >= 15) return [PINE, BIRCH, PALM, THORN, SNAG, CROWN, FERN, CANE, PADDLE, MANGROVE, PARASOL, BOTTLE, YELLOWBARK, FROSTFIR, CROOKWILLOW, PALETREE];
  if (barks >= 12) return [PINE, BIRCH, PALM, THORN, SNAG, CROWN, FERN, CANE, PADDLE, MANGROVE, PARASOL, BOTTLE, YELLOWBARK];
  return barks >= 9 ? [PINE, BIRCH, PALM, THORN, SNAG, CROWN, FERN, CANE, PADDLE, MANGROVE] : barks >= 4 ? [PINE, BIRCH, PALM, THORN, SNAG] : [PINE, BIRCH];
}

/** Every variant of each species in the set at one level of detail. */
export function buildAll(lod: number, cards: CardInfo[], set: number[] = [PINE, BIRCH]): TreeShape[] {
  const out: TreeShape[] = [];
  for (const sp of set) for (let v = 0; v < TREE_VARIANTS; v++) out.push(buildTree(sp, v, lod, cards));
  return out;
}

// ---------------------------------------------------------------- impostor atlas layout

/** Impostor views per variant: 8 around at two elevations, plus one from straight above. */
export const IMPOSTOR_AZIMUTHS = 8;
export const IMPOSTOR_ELEVATIONS = [0.12, 0.85] as const; // radians above horizontal
export const IMPOSTOR_VIEWS = IMPOSTOR_AZIMUTHS * IMPOSTOR_ELEVATIONS.length + 1;
/** Pixels per impostor cell. */
export const IMPOSTOR_CELL = 128;
/** Step 90: pixels per cell when the atlas needs four bands. */
export const IMPOSTOR_CELL_SMALL = 120;
/** Step 94: and with an Emberleaf planet's 25 species, 75 columns a band. */
export const IMPOSTOR_CELL_LEAST = 108;
/** Step 96: and with a Stonecrown planet's 28 species, 84 columns a band. */
export const IMPOSTOR_CELL_TINY = 96;

export interface ImpostorEntry {
  species: number;
  variant: number;
  /** Column in the atlas (one per variant); rows are the views. */
  column: number;
}

/** Most columns in one band of the atlas (64 x 128 px = 8192 px, WebGPU's guaranteed texture size; step 86: was 60,
 * which stacked 4 bands past 8192 px on a tundra planet's 16 species). */
export const IMPOSTOR_BAND_COLUMNS = 64;
/** Step 92: columns per band for an atlas of this many variants: an Ashlands planet's 22 species (264 columns) take 68 a
 * band, so four bands of 120 px cells still fit in 8192 px both ways. */
export function impostorBandColumns(total: number): number {
  // Step 98: a Saltshore planet's 31 species (372 columns) take 75 a band in five bands, at 96 px a cell.
  if (total > 4 * 84) return Math.ceil(total / 5);
  // Step 94: an Emberleaf planet's 25 species (300 columns) take 75 a band, at 108 px a cell.
  if (total > 4 * 68) return Math.ceil(total / 4);
  return total > 4 * IMPOSTOR_BAND_COLUMNS ? 68 : IMPOSTOR_BAND_COLUMNS;
}

/**
 * Atlas layout: one column per variant (pines first), one row per view. Step 83: past IMPOSTOR_BAND_COLUMNS columns
 * the atlas wraps into bands stacked downwards (column c is in band floor(c / columns)).
 */
export function impostorLayout(set: number[] = [PINE, BIRCH]): { entries: ImpostorEntry[]; columns: number; bands: number; rows: number; cell: number; width: number; height: number } {
  const entries: ImpostorEntry[] = [];
  for (const sp of set) for (let v = 0; v < TREE_VARIANTS; v++) entries.push({ species: sp, variant: v, column: entries.length });
  const columns = Math.min(entries.length, impostorBandColumns(entries.length));
  const bands = Math.ceil(entries.length / columns);
  // Step 90: four bands (a swamp planet's 19 species) would stack past 8192 px at 128 px a cell: 120 px then.
  const cell = columns > 75 || bands > 4 ? IMPOSTOR_CELL_TINY : columns > 68 ? IMPOSTOR_CELL_LEAST : bands > 3 ? IMPOSTOR_CELL_SMALL : IMPOSTOR_CELL;
  return { entries, columns, bands, rows: IMPOSTOR_VIEWS * bands, cell, width: columns * cell, height: IMPOSTOR_VIEWS * bands * cell };
}

/** View direction (towards the camera, tree frame) of an atlas row. */
export function impostorViewDir(row: number): V3 {
  if (row === IMPOSTOR_VIEWS - 1) return [0, 1, 0];
  const e = IMPOSTOR_ELEVATIONS[Math.floor(row / IMPOSTOR_AZIMUTHS)];
  const a = ((row % IMPOSTOR_AZIMUTHS) / IMPOSTOR_AZIMUTHS) * Math.PI * 2;
  return dirAE(a, e);
}
