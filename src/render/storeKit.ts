/**
 * Step 144: the Storehouse, built from the 6b kit (hutKit.ts) with the lodges' stages, damage, burning and ruin. Pure
 * geometry (no GPU).
 *
 * Local frame and 9 x 9 m plot as the lodges' (lodgeKit.ts). A narrow thatched barn stands at the back of the plot. What
 * it holds stands in the open round it, where it can be counted from above: the logs in a rack along each of its long
 * sides (buildStoreLogs), the baskets of food on a stepped shelf before its door (buildFoodPile), both with the rules'
 * count. A tribe that dresses its buildings (tribeDress.ts) dresses the barn too.
 */
import {
  Builder, DOOR_H, DOOR_W, groundDecals, KIND, KL, lashing, lathe, lerp3, pole, pot, rng, signCloth, stone, tribeBanner, tube,
  wall, wallTop, WOODPILE_STEP, type HutModel, type LodOpts, type PartInfo, type V3, type WallSpec,
} from './hutKit';
import { clothBand, doorway, footings, gableFill, gablePoint, gableThatch, plotStakes, trample, type GableSpec } from './lodgeKit';
import type { Dress } from './tribeDress';

/** The barn: its walls (middle z, half-widths), the roof's half-width, eaves, ridge and ends (m). */
const SH = { wz: -1.75, rx: 1.75, rz: 2.3, hw: 2.3, ye: 1.9, top: 4.1, z0: -4.4, z1: 1.05 };
/** The log racks: how far out (x), their middle and half-length (z). */
const RACK = { x: 3.4, z: -1.6, half: 1.25 };
/** The shelf's two steps: how high their planks lie, and where (z). */
const SHELF = [{ y: 0.3, z: 3.35 }, { y: 0.68, z: 2.72 }] as const;

/** Baskets drawn, each for this many in the rules' count. */
export const FOODPILE_BASKETS = 20;
export const FOODPILE_PER = 5;
/** The shown progress for a count of baskets (as woodpileProgress). */
export const foodpileProgress = (n: number): number => Math.max(0, Math.min(FOODPILE_BASKETS, Math.ceil(n / FOODPILE_PER)) * WOODPILE_STEP - 0.004);

export function buildStorehouse(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const W: WallSpec = { cx: 0, cz: SH.wz, rx: SH.rx, rz: SH.rz, n: 10, h: 1.75, hDoor: DOOR_H + 0.15, doorA: Math.PI / 2, doorHalf: DOOR_W / 2 };
  const G: GableSpec = { cx: 0, z0: SH.z0, z1: SH.z1, hw: SH.hw, ye: SH.ye, top: SH.top, lumps: 0.06, seed };
  const roofY = (x: number): number => { const t = Math.max(0, 1 - Math.abs(x) / G.hw); return G.ye + (G.top - G.ye) * t - 0.06 * Math.sin(Math.PI * t); };
  const front = SH.wz + SH.rz, back = SH.wz - SH.rz;
  plotStakes(O, L, seed, [[-4.2, 0, -4.2], [-4.2, 0, 4.2], [4.2, 0, 4.2], [4.2, 0, -4.2]]);
  if (T) T.footings(O, L, W, 22, seed);
  else footings(O, L, W, seed, 0.44);
  // Posts along the long walls, a pair under the front of the roof; the ridge pole and rafters.
  let k = 0;
  for (const s of [-1, 1])
    for (const z of [back + 0.15, SH.wz, front - 0.1, SH.z1 - 0.2]) {
      const porch = z > front, x = s * (SH.rx + 0.06);
      O.begin(`store post ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.21 + 0.015 * k, grounded: true, sink: 0.25, tint: [0.95, 0.9, 0.82] });
      pole(O, [x, -0.25, z], [x, roofY(x) - 0.1, z], porch ? 0.13 : 0.1, porch ? 0.11 : 0.085, seed + 20 + k, L.sides, L.lod >= 2 ? 2 : 3, 0.02);
      if (porch) clothBand(C, [x, 1.3, z], [0, 1, 0], 0.14, 0.18, L.sides + 1, 1.0);
      k++;
    }
  O.begin('store tie beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.35 });
  pole(O, [-SH.rx - 0.35, 2.3, SH.z1 - 0.2], [SH.rx + 0.35, 2.3, SH.z1 - 0.2], 0.085, 0.08, seed + 44, L.sides, 3, 0.015, true);
  O.begin('store ridge pole', { layer: KL.wood, kind: KIND.solid, tIn: 0.38, tint: [0.9, 0.85, 0.78] });
  pole(O, [0, G.top - 0.14, G.z0 - 0.15], [0, G.top - 0.14, G.z1 + 0.15], 0.1, 0.09, seed + 52, L.sides, 5, 0.012, true);
  const nRaf = L.lod >= 2 ? 4 : 7;
  for (let i = 0; i < nRaf; i++) {
    const z = G.z0 + 0.3 + ((G.z1 - G.z0 - 0.6) * i) / (nRaf - 1);
    for (const s of [-1, 1]) {
      O.begin(`store rafter ${i}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.4 + (0.07 * i) / nRaf, tint: [0.95, 0.9, 0.85] });
      const a = gablePoint(G, s, -0.03, z, -0.16), b = gablePoint(G, s, 1, z, -0.16);
      tube(O, [a, lerp3(a, b, 0.5), b], [0.05, 0.047, 0.04], Math.max(3, L.sides - 2), a);
    }
    if (L.lod <= 1) {
      O.begin('store lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.48 });
      lashing(O, [0, G.top - 0.14, z], [0, 0, 1], 0.1, 0.1, L.sides);
    }
  }
  // Walls: wattle and daub, the gables filled up to the roof.
  wall(O, W, { sections: L.lod >= 2 ? 6 : 12, colsPer: L.lod >= 2 ? 3 : 5, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed, paint: T ? 0 : 1 });
  T?.band(C, L, W, 9);
  const angAt = (x: number, s: number): number => s * Math.acos(Math.sign(x) * Math.pow(Math.min(1, Math.abs(x) / SH.rx), W.n / 2));
  const gx: [number, number] = [-SH.rx * 0.985, SH.rx * 0.985];
  gableFill(O, L, gx, front - 0.004, -1, (x) => wallTop(W, angAt(x, 1)), (x) => roofY(x) - 0.1, 0.6);
  gableFill(O, L, gx, back + 0.004, 1, (x) => wallTop(W, angAt(x, -1)), (x) => roofY(x) - 0.1, 0.62);
  // The stepped shelf before the door, for the baskets.
  SHELF.forEach((sh, i) => {
    for (const x of L.lod >= 2 ? [-2.1, 2.1] : [-2.1, 0, 2.1]) {
      O.begin('shelf leg', { layer: KL.wood, kind: KIND.solid, tIn: 0.64 + 0.02 * i, grounded: true, sink: 0.1 });
      pole(O, [x, -0.12, sh.z], [x, sh.y - 0.03, sh.z], 0.06, 0.055, seed + 60 + i * 3 + x, Math.max(3, L.sides - 1), 1, 0.01);
    }
    for (const dz of [-0.16, 0.12]) {
      O.begin('shelf plank', { layer: KL.planks, kind: KIND.solid, tIn: 0.68 + 0.02 * i, tint: [0.95, 0.9, 0.82] });
      tube(O, [[-2.45, sh.y - 0.02, sh.z + dz], [0, sh.y - 0.03, sh.z + dz], [2.45, sh.y - 0.02, sh.z + dz]], [0.09, 0.09, 0.09], 4, [0, 0, sh.z], true);
    }
  });
  // Roof.
  const o0 = O.count, c0 = C.count;
  const flames = gableThatch(O, C, G, L, { t0: 0.75, t1: 0.96, igniteZ: G.z0 });
  const doorP: V3 = [0, 0, front];
  if (T) {
    T.thatch(O, C, o0, c0, seed);
    T.gable(O, C, L, (side, s, z, out) => gablePoint(G, side, s, z, out), G.z0, G.z1, 3.2, seed);
    T.front(O, C, L, [0, 0, front + 0.32], { emblem: 0, deep: 0 }, seed);
    O.begin('gable bar', { layer: KL.wood, kind: KIND.solid, tIn: 0.99 });
    pole(O, [-1.2, 2.75, G.z1 + 0.16], [1.2, 2.75, G.z1 + 0.16], 0.08, 0.075, seed + 53, L.sides, 3, 0.02, true);
    T.emblem(O, C, L, [0, 2.85, G.z1 + 0.3], 1.15, 0.4, 1.02, seed);
    T.banner(O, C, L, [3.7, 0, 3.6], 5, seed + 70);
  } else {
    doorway(O, C, L, seed, doorP, [0, 0, 1], { postTop: DOOR_H + 0.2, lintelHalf: 0.8 });
    signCloth(C, 'store sign', 1.0, 1.2, L.lod >= 2 ? 1 : 4, L.lod >= 2 ? 2 : 5, 0.35, (p) => [p[0], p[1], p[2] - 1], (x, y) => [(x - 0.5) * 0.95, 2.15 + y * 1.15, G.z1 + 0.1]);
    tribeBanner(O, C, L, seed + 70, [3.9, 0, 3.6], [0, 0, 1], { h: 5, w: 0.95, drop: 2.2 });
  }
  if (L.lod <= 2) {
    pot(O, [-3.2, 0, 1.5], 0.62, 0.5, seed + 80, 1.0, L.seg(18));
    pot(O, [-3.75, 0, 1.85], 0.5, 0.42, seed + 81, 1.0, L.seg(18));
    O.begin('store block', { layer: KL.pinebark, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.12 });
    tube(O, [[3.5, -0.12, 1.4], [3.5, 0.42, 1.4]], [0.26, 0.24], L.sides + 2, [3.5, 0, 1.4], true, 1, 0.12, seed + 84);
    trample(D, L, seed, 0, 2.3, 4.0, 1.9, 0.9);
    groundDecals(D, W, 0.5, L, seed);
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames, hearth: [0, 1.0, front + 0.8] };
}

/** The logs beside the barn: a rack along each side, a layer on one and then on the other (120; WOODPILE_STEP each). */
export function buildStoreLogs(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const rows = [12, 11, 10, 10, 9, 8], R = 0.085;
  for (const s of [-1, 1]) {
    const x = s * RACK.x;
    O.begin('store rack sleepers', { layer: KL.wood, kind: KIND.solid, grounded: true, sink: 0.04, tint: [0.7, 0.62, 0.55] });
    for (const dx of [-0.36, 0.36]) tube(O, [[x + dx, 0.05, RACK.z - RACK.half], [x + dx, 0.06, RACK.z], [x + dx, 0.05, RACK.z + RACK.half]], [0.06, 0.065, 0.06], L.sides, [x, 0, RACK.z], true, 1, 0.1, seed + 3);
    O.begin('store rack stakes', { layer: KL.wood, kind: KIND.solid, grounded: true, sink: 0.12, tint: [0.75, 0.68, 0.6] });
    for (const e of [-1.2, 1.2]) for (const dx of [-0.36, 0.36]) tube(O, [[x + dx, -0.12, RACK.z + e], [x + dx, 1.05, RACK.z + e]], [0.045, 0.035], L.sides, [x, 0, RACK.z + e], true);
  }
  let n = 0, y = 0.11 + R;
  for (const count of rows) {
    for (const s of [-1, 1])
      for (let k = 0; k < count; k++) {
        const x = s * RACK.x + (r() - 0.5) * 0.08, z = RACK.z + (k - (count - 1) / 2) * R * 2.08, half = 0.55 * (0.92 + r() * 0.14), rr = R * (0.88 + r() * 0.24);
        O.begin(`store log ${n}`, { layer: r() < 0.35 ? KL.birchbark : KL.pinebark, kind: KIND.solid, tIn: n * WOODPILE_STEP, tint: [0.85 + r() * 0.2, 0.85 + r() * 0.2, 0.85 + r() * 0.2] });
        tube(O, [[x - half, y, z], [x, y, z], [x + half, y, z]], [rr, rr * 1.02, rr * 0.97], L.sides, [x, y - rr, z], true, 1, 0.1, seed + 100 + n);
        n++;
      }
    y += R * 1.78;
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0] };
}

/** One basket of fruit, the b-th to be revealed. */
export function basketAt(O: Builder, L: LodOpts, at: V3, b: number, seed: number, r: () => number): void {
  const tIn = b * WOODPILE_STEP;
  const segs = [12, 8, 6, 5][L.lod], loose = [9, 5, 0, 0][L.lod];
  const tones: V3[] = [[0.95, 0.2, 0.14], [1.2, 0.5, 0.14], [0.62, 0.14, 0.26], [1.1, 0.72, 0.2]];
  const w = 0.2 + r() * 0.025, h = 0.24 + r() * 0.05;
  O.begin(`basket ${b}`, { layer: KL.basket, kind: KIND.solid, tIn, tint: [0.9 + r() * 0.2, 0.86 + r() * 0.2, 0.8 + r() * 0.2] });
  lathe(O, at, [[w * 0.66, 0], [w * 0.92, h * 0.45], [w, h], [w * 0.86, h - 0.01], [w * 0.8, h - 0.06]], segs, at);
  // The heap of fruit (a low dome), and close up single fruit on it.
  const tone = tones[Math.floor(r() * tones.length)];
  O.begin(`basket fruit ${b}`, { layer: KL.daub, kind: KIND.solid, tIn, tint: tone });
  lathe(O, [at[0], at[1] + h - 0.05, at[2]], [[w * 0.84, 0], [w * 0.62, 0.07], [w * 0.3, 0.11], [0.005, 0.12]], segs, at);
  for (let f = 0; f < loose; f++) {
    const a = f * 2.4 + b, d = w * 0.68 * Math.sqrt((f + 0.3) / loose), v = 0.8 + 0.4 * ((f * 0.618) % 1);
    O.begin(`fruit ${b}`, { layer: KL.daub, kind: KIND.solid, tIn, tint: [tone[0] * v, tone[1] * v, tone[2] * v] });
    stone(O, [at[0] + Math.cos(a) * d, at[1] + h + 0.075 - d * d * 3, at[2] + Math.sin(a) * d], 0.05, 0.05, 0.05, seed + b * 11 + f, 0, a);
  }
}

/** The baskets on the shelf, front step first; each is revealed at its own progress (WOODPILE_STEP each). */
export function buildFoodPile(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const per = FOODPILE_BASKETS / SHELF.length;
  for (let b = 0; b < FOODPILE_BASKETS; b++) {
    const sh = SHELF[Math.floor(b / per)], i = b % per;
    const at: V3 = [-2.2 + (4.4 * i) / (per - 1), sh.y + 0.05, sh.z - 0.02 + (r() - 0.5) * 0.06];
    basketAt(O, L, at, b, seed, r);
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0] };
}
