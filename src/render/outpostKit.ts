/**
 * Step 251: the Outpost, built from the same kit as the rest. Pure geometry (no GPU).
 *
 * Local frame and 9 x 9 m plot as the Storehouse's (storeKit.ts). A Watch Tower's frame and platform stand in the middle, for the
 * one who keeps watch (y = TW.deck). Hide awnings spread from its legs over the packing ground, food dries on a frame at the
 * back, and the goods lie where they can be counted from above: logs in the Storehouse's racks on both sides
 * (buildStoreLogs), baskets on two shelves with the way to the ladder between them (buildOutpostFood).
 */
import { Builder, KIND, KL, lashing, lathe, lerp3, pole, pot, rng, stone, surface, tribeBanner, tube, type HutModel, type LodOpts, type PartInfo, type V3 } from './hutKit';
import { buildTower, TW, trample } from './lodgeKit';
import { basketAt, FOODPILE_BASKETS } from './storeKit';
import type { Dress } from './tribeDress';

/** The two shelves before the tower: planks at this height and place, from x0 to x1 on either side of the ladder. */
const SHELF = [{ y: 0.3, z: 3.55 }, { y: 0.68, z: 2.92 }] as const, X0 = 0.72, X1 = 2.95;

export function buildOutpost(L: LodOpts, seed: number, T?: Dress): HutModel {
  return buildTower(L, seed, T, {
    plot: 4.2,
    more: (O, C, D) => {
      const r = rng(seed + 900), legX = TW.foot + (TW.top - TW.foot) * (3.0 / TW.deck);
      // Awnings: a hide on each side from the legs to two posts, a dyed hem along its edge.
      for (const s of [-1, 1]) {
        const out = 2.8;
        for (const z of [-1.55, 1.35]) {
          O.begin('awning post', { layer: KL.pinebark, kind: KIND.solid, tIn: 0.52, grounded: true, sink: 0.2, tint: [0.92, 0.86, 0.78] });
          pole(O, [s * out, -0.2, z], [s * (out - 0.06), 2.5, z], 0.085, 0.07, seed + 200 + z, L.sides, 3, 0.02);
          O.begin('awning spar', { layer: KL.wood, kind: KIND.solid, tIn: 0.56 });
          pole(O, [s * (legX - 0.12), 3.02, z * 0.72], [s * (out + 0.22), 2.36, z], 0.05, 0.045, seed + 204 + z, Math.max(3, L.sides - 2), 2, 0.02, true);
          if (L.lod <= 1) {
            O.begin('awning lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.58 });
            lashing(O, [s * (out - 0.05), 2.42, z], [0, 1, 0], 0.08, 0.14, L.sides);
          }
        }
        C.begin('awning', { layer: KL.hide, kind: KIND.hide, tIn: 0.9, tint: T ? T.hide : [0.92, 0.84, 0.7] });
        const rows = L.lod >= 2 ? 3 : 6, cols = L.lod >= 2 ? 3 : 7;
        surface(C, rows, cols, false, (ri, ci) => {
          const v = ri / (rows - 1), u = ci / (cols - 1), wide = 1.05 + 0.5 * v;
          const p: V3 = [s * (legX - 0.05 + (out + 0.12 - legX) * v), 3.06 - 0.68 * v - 0.16 * Math.sin(Math.PI * v) * (0.6 + 0.4 * Math.sin(u * 9 + seed)) - 0.05 * Math.sin(Math.PI * u), (u - 0.5) * 2 * wide - 0.1];
          return { p, u: u * 2.2, v: v * 1.4, ec: 0.12 * Math.sin(Math.PI * v) };
        }, (p) => [p[0], p[1] - 1, p[2]], () => [s * legX, 3, 0]);
      }
      // The drying frame at the back: two crossed legs at each end, a pole between them hung with strips and strings of fruit.
      for (const s of [-1, 1])
        for (const z of [-3.05, -3.85]) {
          O.begin('drying leg', { layer: KL.wood, kind: KIND.solid, tIn: 0.7, grounded: true, sink: 0.15 });
          pole(O, [s * 2.1, -0.15, z], [s * 2.02, 1.95, -3.45 - (z + 3.45) * 0.45], 0.055, 0.045, seed + 220 + s + z, Math.max(3, L.sides - 1), 2, 0.02);
        }
      O.begin('drying pole', { layer: KL.wood, kind: KIND.solid, tIn: 0.74 });
      pole(O, [-2.4, 1.78, -3.45], [2.4, 1.78, -3.45], 0.05, 0.045, seed + 226, Math.max(3, L.sides - 1), 4, 0.02, true);
      const strips = L.lod >= 2 ? 6 : 13;
      for (let k = 0; k < strips; k++) {
        const x = -1.85 + (3.7 * k) / (strips - 1) + (r() - 0.5) * 0.08, h = 0.6 + r() * 0.35, w = 0.1 + r() * 0.05;
        C.begin('drying strip', { layer: KL.hide, kind: KIND.hide, tIn: 1.0, tint: k % 3 === 1 ? [0.9, 0.36, 0.2] : [0.72, 0.36, 0.28] });
        surface(C, 3, 2, false, (ri, ci) => ({ p: [x + (ci - 0.5) * w * 2, 1.76 - (h * ri) / 2, -3.45 + 0.03 * Math.sin(k + ri)] as V3, u: ci * 0.2, v: ri * 0.3, ec: 0.1 * ri }), (p) => [p[0], p[1], p[2] - 1], () => [x, 1.76, -3.45]);
      }
      // The shelves for the baskets, the ladder's foot between them.
      SHELF.forEach((sh, i) => {
        for (const s of [-1, 1]) {
          for (const x of [X0 + 0.05, X1 - 0.05]) {
            O.begin('shelf leg', { layer: KL.wood, kind: KIND.solid, tIn: 0.64 + 0.02 * i, grounded: true, sink: 0.1 });
            pole(O, [s * x, -0.12, sh.z], [s * x, sh.y - 0.03, sh.z], 0.055, 0.05, seed + 240 + i * 3 + x * s, Math.max(3, L.sides - 1), 1, 0.01);
          }
          for (const dz of [-0.15, 0.12]) {
            O.begin('shelf plank', { layer: KL.planks, kind: KIND.solid, tIn: 0.68 + 0.02 * i, tint: [0.95, 0.9, 0.82] });
            tube(O, [[s * (X0 - 0.12), sh.y - 0.02, sh.z + dz], [s * ((X0 + X1) / 2), sh.y - 0.035, sh.z + dz], [s * (X1 + 0.12), sh.y - 0.02, sh.z + dz]], [0.085, 0.085, 0.085], 4, [s * X0, 0, sh.z], true);
          }
        }
      });
      // Its banner stands at the plot's corner, where the path sets out.
      if (T) T.banner(O, C, L, [3.8, 0, 3.75], 5, seed + 70);
      else tribeBanner(O, C, L, seed + 70, [3.9, 0, 3.75], [0, 0, 1], { h: 5, w: 0.95, drop: 2.2 });
      if (L.lod <= 2) {
        // Traders' packs that wait to be shouldered, and their water.
        for (const [x, z, k] of [[-3.75, 2.3, 0.4], [-3.4, 1.75, 0.34], [3.55, 2.05, 0.36]] as const) {
          O.begin('pack basket', { layer: KL.basket, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.05, tint: [0.9 + r() * 0.15, 0.84, 0.74] });
          lathe(O, [x, 0, z], [[k * 0.6, 0], [k * 0.86, k * 0.8], [k * 0.94, k * 1.7], [k * 0.8, k * 1.72], [k * 0.7, k * 1.4]], L.seg(14), [x, 0, z]);
          if (L.lod <= 1) {
            O.begin('pack strap', { layer: KL.rope, kind: KIND.solid, tIn: 1.0 });
            const a: V3 = [x - k * 0.5, k * 1.6, z + k * 0.75], b: V3 = [x + k * 0.5, k * 1.6, z + k * 0.75], m = lerp3(a, b, 0.5);
            tube(O, [a, [m[0], k * 0.7, z + k * 1.05], b], [0.022, 0.022, 0.022], 3, a);
          }
        }
        pot(O, [3.2, 0, 1.55], 0.5, 0.42, seed + 81, 1.0, L.seg(16));
        for (let k = 0; k < 7; k++) {
          O.begin('path stone', { layer: KL.stone, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.08 });
          stone(O, [(k % 2 ? 1 : -1) * (0.62 + r() * 0.12), 0, 3.0 + 0.32 * k * 0.5], 0.13 + r() * 0.05, 0.08, 0.12, seed + 260 + k, 0, r() * 3);
        }
        trample(D, L, seed + 1, 0, 1.6, 4.1, 2.6, 0.9);
      }
    },
  });
}

/** The baskets on its shelves, front step first, side by side out from the ladder; revealed as the Storehouse's (WOODPILE_STEP each). */
export function buildOutpostFood(L: LodOpts, seed: number): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts), r = rng(seed), per = FOODPILE_BASKETS / SHELF.length;
  for (let b = 0; b < FOODPILE_BASKETS; b++) {
    const sh = SHELF[Math.floor(b / per)], i = b % per, s = i % 2 ? 1 : -1, x = X0 + 0.08 + ((X1 - X0 - 0.16) * (i >> 1)) / (per / 2 - 1);
    basketAt(O, L, [s * x, sh.y + 0.05, sh.z - 0.02 + (r() - 0.5) * 0.06], b, seed, r);
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: [], hearth: [0, 0.5, 0] };
}
