/**
 * Tribe identities proof: how a tribe dresses its other buildings (the lodges, Watch Tower, Dock, Balloon Hut, Spirit
 * Circle and campfire) to match its Huts. The builders in lodgeKit.ts, vesselKit.ts and hutKit.ts take a Dress and call
 * it in place of their plain thatch, doors, cloths and banners; without one they build what they always did. Pure geometry.
 */
import {
  add, Builder, buildCampfire, buildCircle, cross, KIND, KL, lodOpts, LODS, mul, noise2, norm, rng, sub, surface, tube,
  type HutModel, type LodOpts, type V3, type WallSpec,
} from './hutKit';
import { buildEmberLodge, buildShadeLodge, buildShieldLodge, buildTower, buildTruthLodge } from './lodgeKit';
import { buildBalloonHut, buildDock } from './vesselKit';
import { BISON, buildBisonHuts } from './bisonHut';
import { buildLionHuts, LION } from './lionHut';
import { buildOwlHuts, OWL } from './owlHut';
import { buildSerpentHuts, SERPENT } from './serpentHut';
import { art, banner, CORD, dye, evenPath, locks, paintedBand, TRIBE_HUTS, type Cover, type LodgeLook, type Path } from './tribeHut';

/** A slope of a straight gabled roof: the point at height s (0 eave .. 1 ridge) and z on this side (-1, 1). */
export type GableAt = (side: number, s: number, z: number, out: number) => V3;

export interface Dress extends Pick<LodgeLook, 'front' | 'emblem' | 'foot' | 'cap' | 'rock' | 'hide'> {
  /** Recolours the thatch added since o0 and c0. */
  thatch: (O: Builder, C: Builder, o0: number, c0: number, seed: number) => void;
  /** Shaggy locks over a round roof, rows of them from height `from` over `reach` of it. */
  shag: (C: Builder, L: LodOpts, S: Cover, seed: number, o?: { rows?: number; from?: number; reach?: number; slope?: number; path?: Path }) => void;
  /** The dyed cloth round a round roof's top in n points, from height s0 to s1. */
  cloth: (O: Builder, C: Builder, L: LodOpts, S: Cover, n: number, s0: number, s1: number, seed: number) => void;
  /** A gabled roof from z0 to z1, slope m long: locks, the dyed cloth over its ridge, and locks over its ends. up: how far the cloth lies off the roof (m; 0.24). */
  gable: (O: Builder, C: Builder, L: LodOpts, at: GableAt, z0: number, z1: number, slope: number, seed: number, up?: number) => void;
  /** Its stones along a round or square wall's foot. */
  footings: (O: Builder, L: LodOpts, W: WallSpec, n: number, seed: number, big?: number) => void;
  /** Its painted band round a wall as high as the longhouse's, in n pieces. */
  band: (C: Builder, L: LodOpts, W: WallSpec, n: number) => void;
  banner: (O: Builder, C: Builder, L: LodOpts, at: V3, h: number, seed: number, foot?: number) => void;
  /** One of its painted pieces hung flat: top: the middle of its upper edge. */
  hang: (C: Builder, L: LodOpts, piece: 'door' | 'skirt' | 'wall' | 'post' | 'ridge', top: V3, out: V3, w: number, h: number, wind?: number) => void;
  /** One wrapped round an upright of radius r(y), over `angle` of it, h high from c down. */
  wrap: (C: Builder, L: LodOpts, piece: 'skirt' | 'wall' | 'post', c: V3, out: V3, r: (y: number) => number, angle: number, h: number) => void;
  /** A standing stone h high: its cloth tied round it. pt: the outline at an angle, y up. */
  stone: (O: Builder, C: Builder, L: LodOpts, pt: (c: number, y: number) => V3, at: V3, h: number, seed: number) => void;
  /** Locks hanging in a row from a line, `drop` m long. */
  fringe: (C: Builder, L: LodOpts, at: (u: number) => V3, length: number, out: V3 | ((u: number) => V3), drop: number, seed: number) => void;
}

const SPACING = [0.3, 0.42, 0.62] as const;

function dress(K: LodgeLook): Dress {
  const wallAt = (W: WallSpec): Path => {
    if (W.n <= 2) return { a: (u) => W.doorA + K.footGap + (Math.PI * 2 - 2 * K.footGap) * u, length: (W.rx + W.rz) * Math.PI };
    const side = Math.atan2(W.rz, 0.95);
    return evenPath(W.rx, W.rz, W.n, Math.PI - side, Math.PI * 2 + side);
  };
  const D: Dress = {
    front: K.front, emblem: K.emblem, foot: K.foot, cap: K.cap, rock: K.rock, hide: K.hide,
    thatch: (O, C, o0, c0, seed) => dye(O, C, K, o0, c0, seed),
    shag: (C, L, S, seed, o = {}) => {
      if (L.lod > 2) return;
      // (Under a cloth that only winds round the roof, they go on up to its top.)
      if (K.roundCloth && !o.path) { const reach = (K.domeReach ?? 0.92) - (o.from ?? 0); o = { ...o, rows: Math.round(((o.rows ?? 9) * reach) / (o.reach ?? reach)), reach }; }
      const rows = o.rows ?? 9;
      locks(C, K, S, Math.max(2, Math.round(rows * [1, 0.67, 0.45][L.lod])), SPACING[L.lod], seed + 60, 0.76, 0.97, o);
    },
    cloth: (O, C, L, S, n, s0, s1, seed) => {
      if (K.roundCloth) return K.roundCloth(O, C, L, S, s0, s1, seed);
      for (let k = 0; k < n; k++)
        art(C, 'dyed roof cloth', K.art.skirt, 1.0, [9, 5, 3, 1][L.lod], [7, 4, 2, 1][L.lod], 0, (p) => [S.cx, p[1] - 2, S.cz], (x, y) => {
          const a = ((k + 1 - x) / n) * Math.PI * 2 + 0.2;
          return S.pt(s0 + (s1 - s0) * y, a, 0.235 + 0.02 * Math.sin(a * 23) * (1 - y));
        });
    },
    gable: (O, C, L, at, z0, z1, slope, seed, lie = 0.24) => {
      const len = z1 - z0;
      if (K.ridgeEnd) for (const [z, d] of [[z0, -1], [z1, 1]] as const) { const p = at(1, 1, z, lie); K.ridgeEnd(O, L, [(p[0] + at(-1, 1, z, lie)[0]) / 2, p[1] + 0.06, z], [0, 0, d], seed + d); }
      for (const side of [-1, 1]) {
        const S: Cover = {
          cx: at(side, 1, 0, 0)[0], cz: (z0 + z1) / 2, pt: (s, a, out = 0) => at(side, s, a, out),
          n: (s, a) => { const n = norm(cross(sub(at(side, s + 0.02, a, 0), at(side, s, a, 0)), [0, 0, 1])); return n[1] < 0 ? mul(n, -1) : n; },
        };
        D.shag(C, L, S, seed + side, { path: { a: (u) => z0 + len * u, length: len }, rows: 7, reach: 0.6, slope });
        // The cloth over the ridge.
        const n = Math.max(2, Math.round(len / 1.15)), up = lie + (K.clothUp ?? 0) * (lie / 0.24);
        for (let k = 0; k < n; k++)
          art(C, 'dyed roof cloth', K.art.ridge, 1.0, [9, 5, 3, 1][L.lod], [7, 4, 3, 2][L.lod], 0, (p) => [S.cx, p[1] - 3, p[2]], (x, y) => {
            const z = z0 + (len * (k + (side > 0 ? 1 - x : x))) / n;
            const p = at(side, 0.52 + 0.48 * y, z, up + 0.02 * Math.sin(z * 9) * (1 - y));
            // The two sides meet on the middle line.
            const m = Math.max(0, (y - 0.75) / 0.25) ** 2;
            return [p[0] + (S.cx - p[0]) * m, p[1] + 0.12 * m, p[2]];
          });
        // Locks hanging over both ends.
        for (const [z, o] of [[z0, -1], [z1, 1]] as const)
          D.fringe(C, L, (u) => add(at(side, 0.04 + 0.9 * u, z, 0.06), [0, 0, o * 0.1]), slope, [0, 0, o], 0.5, seed + 9 * side + o);
      }
    },
    footings: (O, L, W, n, seed, big) => K.footings(O, W, L, L.lod >= 3 ? Math.round(n * 0.6) : n, wallAt(W).a, seed, rng(seed + 40), big),
    band: (C, L, W, n) => paintedBand(C, W, L, K, [n, K.band[2][1], K.band[2][2]], wallAt(W).a),
    banner: (O, C, L, at, h, seed, foot) => banner(O, C, L, K, at, h, seed, foot),
    hang: (C, L, piece, top, out, w, h, wind = 0.3) => {
      const o = norm(out), side = norm(cross([0, 1, 0], o));
      art(C, 'hung cloth', K.art[piece as 'skirt'], 1.01, [6, 4, 2, 1][L.lod], [6, 4, 2, 1][L.lod], wind, (p) => sub(p, o), (x, y) =>
        add(add(top, mul(side, (x - 0.5) * w)), add([0, -(1 - y) * h, 0], mul(o, 0.03 * Math.sin(x * 7) * (1 - y)))));
    },
    wrap: (C, L, piece, c, out, r, angle, h) => {
      const a0 = Math.atan2(out[0], out[2]);
      art(C, 'wrapped cloth', K.art[piece], 1.01, [8, 5, 3, 2][L.lod], [4, 2, 1, 1][L.lod], 0, (p) => [c[0], p[1], c[2]], (x, y) => {
        const a = a0 + (x - 0.5) * angle, yy = c[1] - (1 - y) * h, rr = r(yy);
        return [c[0] + Math.sin(a) * rr, yy, c[2] + Math.cos(a) * rr];
      });
    },
    stone: (O, C, L, pt, at, h, seed) => {
      const out = (c: number, y: number, by: number): V3 => { const p = pt(c, y), o = norm([p[0] - at[0], 0, p[2] - at[2]]); return add(p, mul(o, by)); };
      if (L.lod <= 2) for (let k = 0; k < 4; k++)
        art(C, 'stone cloth', K.art.skirt, 1.01, [6, 4, 2][L.lod], [4, 2, 1][L.lod], 0, (p) => [at[0], p[1], at[2]], (x, y) => out(((k + 1 - x) / 4) * Math.PI * 2, h * 0.76 - (1 - y) * 0.52, 0.03));
      if (L.lod <= 1) {
        O.begin('stone cord', { layer: KL.rope, kind: KIND.solid, tIn: 1.01, tint: CORD });
        const ring: V3[] = Array.from({ length: 17 }, (_, k) => out((k / 16) * Math.PI * 2, h * 0.76 - 0.03, 0.045));
        tube(O, ring, ring.map(() => 0.024), 4, at);
      }
      K.foot(O, L, at, 0.75, 0.26, 0, seed);
    },
    fringe: (C, L, at, length, out, drop, seed) => {
      if (L.lod > 2) return;
      const step = SPACING[L.lod] * 0.62, n = Math.max(2, Math.round(length / step));
      for (let k = 0; k <= n; k++) {
        const u = k / n, o = typeof out === 'function' ? out(u) : out, side = norm(cross([0, 1, 0], o)), j = noise2(k * 3.3, seed, 7), j2 = noise2(k * 5.1, seed, 9);
        const root = add(at(u), mul(o, 0.02 + 0.03 * (k % 2))), h = drop * (0.8 + 0.45 * j), w = step * 2.4;
        const id = `lock${Math.floor(j2 * 7.99) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}` as const;
        C.begin('hanging lock', { layer: K.art[id].id, kind: KIND.art, tIn: 0.985 });
        surface(C, 4, 3, false, (ri, ci) => {
          const v = ri / 3, x = ci / 2 - 0.5;
          return { p: add(root, add(mul(side, x * w + (j2 - 0.5) * 0.2 * v * v), add([0, -v * h, 0], mul(o, 0.07 * Math.sin(v * 2.4) + 0.03 * (1 - 4 * x * x))))), u: ci / 2, v: 1 - v, ec: 0.3 * v * v };
        }, (p) => sub(p, o), () => root);
      }
    },
  };
  return D;
}

/** The other buildings a tribe dresses, in this order (buildings.ts finds them by hutKit's MODEL numbers). */
const BUILDERS = [buildCampfire, buildCircle, buildShieldLodge, buildEmberLodge, buildTruthLodge, buildShadeLodge, buildTower, buildDock, buildBalloonHut] as const;
/** hutKit's MODEL number of each of BUILDERS. */
export const DRESSED_MODELS = [3, 4, 7, 8, 9, 10, 11, 12, 13] as const;
/** The tribes that have them so far, in the tribes' order. */
const LOOKS = [BISON, LION] as const;
export const DRESSED_TRIBES = LOOKS.length;

/** Every dressed building at every detail level: the first tribe's in BUILDERS' order, then the next one's. */
export function buildTribeBuildings(seed = 6, looks: readonly LodgeLook[] = LOOKS): HutModel[][] {
  return looks.flatMap((K) => {
    const T = dress(K);
    return BUILDERS.map((build, k) => Array.from({ length: LODS }, (_, lod) => build(lodOpts(lod), seed + DRESSED_MODELS[k], T)));
  });
}

/** Every finished tribe's own Huts, then their other buildings, as BuildingView keeps them after hutKit's models. */
export function buildTribeModels(): HutModel[][] {
  return [...buildBisonHuts(), ...buildLionHuts(), ...buildTribeBuildings()];
}
/** The Serpent's Huts and other buildings, not finished yet: after all of those (buildings.ts: SERPENT_PROOF). */
export function buildSerpentModels(): HutModel[][] {
  return [...buildSerpentHuts(), ...buildTribeBuildings(6, [SERPENT])];
}
/** The Owl's Huts and other buildings, after the Serpent's. */
export function buildOwlModels(): HutModel[][] {
  return [...buildOwlHuts(), ...buildTribeBuildings(6, [OWL])];
}
/** Where the other buildings start, and what comes after them all. */
export const TRIBE_BUILDINGS = TRIBE_HUTS + 3 * DRESSED_TRIBES;
export const TRIBE_MODELS_END = TRIBE_BUILDINGS + DRESSED_MODELS.length * DRESSED_TRIBES;
export const OWL_MODELS = TRIBE_MODELS_END + 3 + DRESSED_MODELS.length;
