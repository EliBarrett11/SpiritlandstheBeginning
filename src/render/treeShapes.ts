import { Rng } from '../sim/rng';
import { BIRCH, PALM, PINE, SNAG, THORN, TREE_VARIANTS } from '../sim/trees';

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
export const TREE_HEIGHT = { [PINE]: [12.5, 19.2], [BIRCH]: [8.5, 14.2], [PALM]: [6.5, 11.5], [THORN]: [4.2, 7.2], [SNAG]: [3.5, 6.5] } as const;
/**
 * Per-tree scale: the rules' size value (0..255) picks a height in the species' range, and the shape is scaled to
 * reach it (so a variant's own height never pushes a tree out of range).
 */
export function treeScale(species: number, size: number, shapeHeight: number): number {
  const [lo, hi] = TREE_HEIGHT[species as 0 | 1 | 2 | 3 | 4];
  return (lo + (hi - lo) * (size / 255)) / shapeHeight;
}
/** Bark texture repeat (m), as in tools/treeTextures.mjs. */
const BARK_TILE = { [PINE]: 0.9, [BIRCH]: 0.7, [PALM]: 0.8, [THORN]: 0.7, [SNAG]: 0.7 } as const;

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
      b.idx.push(a, c, a + 1, a + 1, c, c + 1);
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
  const birch = cards.filter((c) => c.layer >= 4);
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

/** Every variant of each species at one level of detail (step 81: the desert's three too when their art is loaded). */
export function buildAll(lod: number, cards: CardInfo[], desert = false): TreeShape[] {
  const out: TreeShape[] = [];
  const list = desert ? [PINE, BIRCH, PALM, THORN, SNAG] : [PINE, BIRCH];
  for (const sp of list) for (let v = 0; v < TREE_VARIANTS; v++) out.push(buildTree(sp, v, lod, cards));
  return out;
}

// ---------------------------------------------------------------- impostor atlas layout

/** Impostor views per variant: 8 around at two elevations, plus one from straight above. */
export const IMPOSTOR_AZIMUTHS = 8;
export const IMPOSTOR_ELEVATIONS = [0.12, 0.85] as const; // radians above horizontal
export const IMPOSTOR_VIEWS = IMPOSTOR_AZIMUTHS * IMPOSTOR_ELEVATIONS.length + 1;
/** Pixels per impostor cell. */
export const IMPOSTOR_CELL = 128;

export interface ImpostorEntry {
  species: number;
  variant: number;
  /** Column in the atlas (one per variant); rows are the views. */
  column: number;
}

/** Atlas layout: one column per variant (pines first), one row per view. */
export function impostorLayout(desert = false): { entries: ImpostorEntry[]; columns: number; rows: number; width: number; height: number } {
  const entries: ImpostorEntry[] = [];
  for (const sp of desert ? [PINE, BIRCH, PALM, THORN, SNAG] : [PINE, BIRCH]) for (let v = 0; v < TREE_VARIANTS; v++) entries.push({ species: sp, variant: v, column: entries.length });
  return { entries, columns: entries.length, rows: IMPOSTOR_VIEWS, width: entries.length * IMPOSTOR_CELL, height: IMPOSTOR_VIEWS * IMPOSTOR_CELL };
}

/** View direction (towards the camera, tree frame) of an atlas row. */
export function impostorViewDir(row: number): V3 {
  if (row === IMPOSTOR_VIEWS - 1) return [0, 1, 0];
  const e = IMPOSTOR_ELEVATIONS[Math.floor(row / IMPOSTOR_AZIMUTHS)];
  const a = ((row % IMPOSTOR_AZIMUTHS) / IMPOSTOR_AZIMUTHS) * Math.PI * 2;
  return dirAE(a, e);
}
