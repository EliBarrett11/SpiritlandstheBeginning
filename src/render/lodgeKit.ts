/**
 * Step 10a: the four warrior lodges, built from the 6b kit (hutKit.ts) with the same stages, damage, burning and ruin.
 * Pure geometry (no GPU), so tests can measure it.
 *
 * Local frame as for the Hut: y up, +z the way the door looks, x = y x z. The origin is the middle of the 3 x 3-cell plot
 * (about 9 x 9 m: x and z -4.5..4.5). Build progress: plot 0 (stakes and cord), footings 0-20 %, frame 20-50 %,
 * walls 50-75 %, roof 75-100 %, finishing touches 1.0-1.04 (they draw at FINISHED_P).
 *
 * The four (the design sheet and the R3 concepts):
 *  - Shieldbearer: a tall gabled hall (8 x 6 m, 4.5 m) of daub under steep thatch, the rafter ends crossed above both
 *    gables like spear points, an open front with racks of dyed shields and spears, training posts in a trampled yard
 *    beside it, a bison skull over the door.
 *  - Emberthrower: a round house (7 m) of dry stone to shoulder height under a low thatch cone, a tall soot-black clay
 *    chimney at the side with embers and sparks at its mouth, a fire pit with clay fuel pots outside.
 *  - Truthsinger: a round, domed drum-house (7 m, 5 m) of painted hides over a bent-pole frame (no cone, no pole crown),
 *    spirals in the tribe dye, a ring of carved poles with feathers and bone beads, a big hide drum by the door, incense.
 *  - Shade: a half-sunken pit-house (7 x 6 m, 2 m above the ground): a low turf mound and a ramp down to a dark doorway,
 *    its edges hidden by grass tussocks and brambles; dried herbs and a small skull charm by the door.
 */
import {
  add, Builder, cross, DOOR_H, DOOR_W, doorGap, groundDecals, KIND, KL, lashing, lathe, len, lerp3, logPile, mul, noise2,
  norm, panel, pole, pot, rng, skull, smooth, stone, sub, surface, thatchRoof, tube, wall, wallPoint, wallTop, roofNormal, roofPoint,
  addRoomBasics, flamesOn, ridgeRunner, roofSkirt, roundRoofColours, signCloth, smokeHoleCollar, tribeBanner,
  type HutModel, type LodOpts, type PartInfo, type RoofSpec, type V3, type WallSpec,
} from './hutKit';
import type { Dress } from './tribeDress';
import type { Cover } from './tribeHut';

// ---------------------------------------------------------------- shared lodge parts

/** A round roof as a tribe's locks and cloth see it. */
const roofCoverOf = (R: RoofSpec): Cover => ({ cx: R.cx, cz: R.cz, pt: (s, a, out) => roofPoint(R, s, a, out), n: (s, a) => roofNormal(R, s, a) });

/** Plot stakes at the corners of the levelled plot, with cord between them (gone once the frame is up). */
export function plotStakes(O: Builder, L: LodOpts, seed: number, pts: V3[]): void {
  for (let k = 0; k < pts.length; k++) {
    O.begin(`stake ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: -1, tOut: 0.25, grounded: true, sink: 0.2, tint: [1.1, 1.05, 0.95] });
    const s = pts[k];
    pole(O, add(s, [0, -0.2, 0]), add(s, [0.02, 0.55, 0.01]), 0.03, 0.022, seed + k, Math.max(3, L.sides - 2), 2, 0.05);
  }
  if (L.lod >= 3) return;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    O.begin(`cord ${k}`, { layer: KL.rope, kind: KIND.solid, tIn: -1, tOut: 0.25 });
    tube(O, [add(a, [0, 0.45, 0]), add(lerp3(a, b, 0.5), [0, 0.38, 0]), add(b, [0, 0.45, 0])], [0.008, 0.008, 0.008], 3, a);
  }
}

/** A dyed cloth wrap round a post or a rope (it shows the tribe colour; it does not move in the wind). */
export function clothBand(C: Builder, at: V3, axis: V3, r: number, h: number, sides: number, tIn: number): void {
  C.begin('dyed band', { layer: KL.hide, kind: KIND.cloth, tIn });
  const d = norm(axis);
  tube(C, [sub(at, mul(d, h / 2)), at, add(at, mul(d, h / 2))], [r, r * 1.03, r], sides, at);
}

/**
 * A doorway in a wall facing `out` at doorP (on the ground, in the wall's plane): two posts, a lintel, a threshold stone,
 * the dark inside and firelight behind (only under the finished roof), and the dyed door hanging.
 */
export function doorway(O: Builder, C: Builder, L: LodOpts, seed: number, doorP: V3, out: V3, o: { postTop: number; lintelHalf: number; floorY?: number; postR?: number; noThreshold?: boolean; hanging?: 'plain' | 'tattered' }): void {
  const side = norm(cross([0, 1, 0], out));
  const fy = o.floorY ?? 0;
  const pr = o.postR ?? 0.085;
  for (const sgn of [-1, 1]) {
    const base = add(add(doorP, mul(side, sgn * (DOOR_W / 2 + 0.08))), mul(out, 0.05));
    O.begin(`door post ${sgn}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.12 + (sgn > 0 ? 0.04 : 0), grounded: true, sink: 0.25, tint: [1.05, 1.0, 0.94] });
    const from = O.count;
    pole(O, add(base, [0, fy - 0.25, 0]), add(base, [0, o.postTop, 0]), pr, pr * 0.82, seed + 200 + sgn, L.sides, L.lod >= 2 ? 2 : 4, 0.02);
    O.retint(from, (q, n, t) => {
      const inward = Math.max(0, -(n[0] * side[0] + n[2] * side[2]) * sgn);
      const hand = smooth(fy + 0.7, fy + 1.0, q[1]) * smooth(fy + 1.65, fy + 1.3, q[1]) * inward;
      return [t[0] * (1 + 0.3 * hand), t[1] * (1 + 0.26 * hand), t[2] * (1 + 0.2 * hand)];
    });
  }
  O.begin('lintel', { layer: KL.wood, kind: KIND.solid, tIn: 0.19 });
  const lt = add(add(doorP, mul(out, 0.06)), [0, fy + DOOR_H + 0.08, 0]);
  pole(O, add(lt, mul(side, -o.lintelHalf)), add(lt, mul(side, o.lintelHalf)), 0.075, 0.068, seed + 210, L.sides, 2, 0.03);
  if (L.lod <= 1)
    for (const sgn of [-1, 1]) {
      O.begin('lintel lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.46 });
      lashing(O, add(lt, mul(side, sgn * (DOOR_W / 2 + 0.08))), side, 0.078, 0.12, L.sides + 1);
    }
  if (!o.noThreshold) {
    O.begin('threshold', { layer: KL.stone, kind: KIND.solid, tIn: 0.1, grounded: true, sink: 0.1 });
    stone(O, add(add(doorP, mul(out, 0.18)), [0, fy - 0.035, 0]), 0.42, 0.1, 0.22, seed + 220, L.lod >= 2 ? 0 : 1, Math.atan2(side[0], side[2]));
  }
  O.begin('doorway dark', { layer: KL.hide, kind: KIND.dark, tIn: 0.96 });
  const dIn = add(doorP, mul(out, -0.12));
  surface(O, 2, 2, false, (ri, c) => ({ p: add(add(dIn, mul(side, (c - 0.5) * (DOOR_W + 0.12))), [0, fy + ri * (DOOR_H + 0.06), 0]), u: c, v: ri }), (p) => add(p, mul(out, 1)), () => dIn);
  O.begin('doorway glow', { layer: KL.hide, kind: KIND.glow, tIn: 1.0 });
  const gIn = add(doorP, mul(out, -0.08));
  surface(O, 2, 2, false, (ri, c) => ({ p: add(add(gIn, mul(side, 0.2 + c * 0.24)), [0, fy + 0.05 + ri * 1.5, 0]), u: c, v: ri }), (p) => add(p, mul(out, 1)), () => gIn);
  C.begin('door hanging', { layer: KL.hide, kind: KIND.cloth, tIn: 1.0 });
  const top = add(add(doorP, mul(out, 0.14)), [0, fy + DOOR_H + 0.02, 0]);
  const tattered = o.hanging === 'tattered';
  panel(C, add(top, mul(side, -0.5)), add(top, mul(side, tattered ? 0.3 : 0.42)), DOOR_H - (tattered ? 0.45 : 0.12), L.lod >= 2 ? 2 : 5, L.lod >= 2 ? 2 : 6, 0.02, 0.04, seed + 500, out);
}

/** Footing stones along a closed wall (round its foot, leaving the door gap), half buried, 0 - 12 %. */
export function footings(O: Builder, L: LodOpts, W: WallSpec, seed: number, spacing = 0.42, sizeK = 1): void {
  const r = rng(seed + 11);
  const gap = doorGap(W);
  const footN = Math.round(((W.rx + W.rz) * Math.PI) / (L.lod >= 2 ? spacing * 1.8 : spacing));
  for (let k = 0; k < footN; k++) {
    const a = W.doorA + gap * 1.15 + ((Math.PI * 2 - gap * 2.3) * k) / Math.max(1, footN - 1);
    const p = wallPoint(W, a, 0, -0.08);
    const size = (0.19 + r() * 0.09) * sizeK;
    const sink = 0.1 + r() * 0.12;
    O.begin(`footing stone ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.01 + (0.11 * k) / footN, grounded: true, sink, tint: [0.95 + r() * 0.15, 0.95 + r() * 0.12, 0.92 + r() * 0.1] });
    stone(O, [p[0], size * 0.3 - sink * 0.5, p[2]], size, size * 0.7, size * 0.85, seed + 100 + k, L.lod >= 2 ? 0 : 1, a);
  }
}

/** Trampled earth with footprints on the ground (a decal), an oval at (cx, cz). */
export function trample(D: Builder, L: LodOpts, seed: number, cx: number, cz: number, rx: number, rz: number, strength: number): void {
  const segs = L.seg(28);
  D.begin('trampled yard', { layer: KL.turf, kind: KIND.trample });
  surface(D, 3, segs, true, (ri, ci) => {
    const a = (ci / segs) * Math.PI * 2;
    const wob = 0.25 * noise2(a * 1.9, cx, seed + 6);
    const k = [0.01, 0.6, 1 + wob * 0.4][ri];
    const p: V3 = [cx + Math.cos(a) * rx * k, 0.02, cz + Math.sin(a) * rz * k];
    return { p, u: p[0], v: p[2], eb: [strength, strength, 0][ri] };
  }, (p) => [p[0], p[1] - 1, p[2]], () => [cx, 0, cz]);
}

/** A round shield: a hide disc on a wooden rim, painted with the tribe dye (a ring and a boss). */
function shield(O: Builder, C: Builder, at: V3, n: V3, r: number, seed: number, L: LodOpts, tIn: number): void {
  const nn = norm(n);
  const e1 = norm(cross([0, 1, 0], nn)), e2 = cross(nn, e1);
  const segs = L.lod >= 2 ? 8 : 14;
  const disc = (B: Builder, rad: number, off: number, rows: number): void => {
    surface(B, rows + 1, segs, true, (ri, ci) => {
      const a = (ci / segs) * Math.PI * 2;
      const k = (ri / rows) * rad;
      const dome = 0.04 * (1 - (ri / rows) ** 2);
      const p = add(add(at, mul(nn, off + dome)), add(mul(e1, Math.cos(a) * k), mul(e2, Math.sin(a) * k)));
      return { p, u: Math.cos(a) * k + seed, v: Math.sin(a) * k };
    }, (p) => sub(p, mul(nn, 1)), () => at);
  };
  O.begin('shield hide', { layer: KL.hide, kind: KIND.solid, tIn, tint: [1.12, 1.02, 0.86] });
  disc(O, r, 0, 2);
  O.begin('shield rim', { layer: KL.wood, kind: KIND.solid, tIn, tint: [0.75, 0.66, 0.56] });
  const rim: V3[] = [];
  for (let k = 0; k <= segs; k++) {
    const a = (k / segs) * Math.PI * 2;
    rim.push(add(at, add(mul(e1, Math.cos(a) * r), mul(e2, Math.sin(a) * r))));
  }
  tube(O, rim, rim.map(() => 0.022), 3, at);
  // The painted device: a dyed ring and a boss (cloth kind: the dye).
  C.begin('shield paint', { layer: KL.hide, kind: KIND.cloth, tIn: tIn + 0.002 });
  surface(C, 2, segs, true, (ri, ci) => {
    const a = (ci / segs) * Math.PI * 2;
    const k = r * (ri ? 0.78 : 0.58);
    return { p: add(add(at, mul(nn, 0.045 + 0.012 * (1 - ri))), add(mul(e1, Math.cos(a) * k), mul(e2, Math.sin(a) * k))), u: a * 0.3, v: ri * 0.4 };
  }, (p) => sub(p, mul(nn, 1)), () => at);
  C.begin('shield boss', { layer: KL.hide, kind: KIND.cloth, tIn: tIn + 0.002 });
  surface(C, 2, Math.max(6, segs >> 1), true, (ri, ci) => {
    const a = (ci / Math.max(6, segs >> 1)) * Math.PI * 2;
    const k = r * 0.2 * ri;
    return { p: add(add(at, mul(nn, 0.07 - 0.02 * ri)), add(mul(e1, Math.cos(a) * k), mul(e2, Math.sin(a) * k))), u: a * 0.2, v: ri * 0.2 };
  }, (p) => sub(p, mul(nn, 1)), () => at);
}

/** A spear: a straight shaft with a knapped stone head (and a dyed binding below it). */
function spear(O: Builder, C: Builder, foot: V3, tip: V3, seed: number, L: LodOpts, tIn: number): void {
  const d = norm(sub(tip, foot));
  O.begin('spear shaft', { layer: KL.wood, kind: KIND.solid, tIn, tint: [1.05, 0.95, 0.82] });
  pole(O, foot, sub(tip, mul(d, 0.2)), 0.02, 0.017, seed, Math.max(3, L.sides - 2), 2, 0.01);
  O.begin('spear head', { layer: KL.stone, kind: KIND.solid, tIn, tint: [0.75, 0.72, 0.7] });
  const base = sub(tip, mul(d, 0.24));
  tube(O, [base, add(base, mul(d, 0.08)), tip], [0.022, 0.038, 0.002], 4, base);
  if (L.lod <= 1) clothBand(C, sub(tip, mul(d, 0.28)), d, 0.024, 0.07, 4, tIn + 0.001);
}

/** Feathers hanging from a point: narrow hide cards (pale with dark tips), moving in the wind. */
export function feathers(C: Builder, at: V3, n: number, len0: number, seed: number, L: LodOpts, tIn: number): void {
  const r = rng(seed);
  for (let k = 0; k < n; k++) {
    const a = r() * Math.PI * 2;
    const o: V3 = [Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05];
    const p = add(at, o);
    const w: V3 = [Math.sin(a) * 0.035, 0, -Math.cos(a) * 0.035];
    C.begin('feather', { layer: KL.hide, kind: KIND.hide, tIn, tint: k % 2 ? [1.25, 1.2, 1.1] : [0.55, 0.5, 0.45] });
    panel(C, sub(p, w), add(p, w), len0 * (0.8 + r() * 0.4), 1, L.lod >= 1 ? 2 : 3, 0.0, 0.02, seed + k, norm(o));
  }
}

/**
 * A straight-sided gabled thatch roof (both ends open gables): ridge along z from z0 to z1 at height top, eaves at
 * x = cx +- hw (height ye). A solid shell under overlapping courses of strand cards on both slopes, a bound ridge roll,
 * verge rolls at both gables and a thick eave edge. tIn spreads over [t0, t1], eaves first.
 */
export interface GableSpec { cx: number; z0: number; z1: number; hw: number; ye: number; top: number; lumps: number; seed: number }
export function gablePoint(G: GableSpec, s: number, t: number, z: number, out = 0): V3 {
  const tc = Math.min(1, t);
  const x = G.cx + s * G.hw * (1 - tc);
  // A slight sag between the rafters and fuller thatch at the eave (never a flat sheet).
  const y = G.ye + (G.top - G.ye) * tc - 0.06 * Math.sin(Math.PI * tc);
  const n = gableNormal(G, s);
  const lump = G.lumps * (noise2(z * 0.9 + G.seed, t * 4 + s, G.seed) - 0.5) * 2 * (1 - 0.6 * tc);
  const p: V3 = [x, y, z];
  if (t < 0) {
    // Below the eave: on down the slope (the hanging straw ends).
    const d: V3 = [s * G.hw, -(G.top - G.ye), 0];
    return add(add(p, mul(norm(d), -t * len([G.hw, G.top - G.ye, 0]))), mul(n, out + lump));
  }
  return add(p, mul(n, out + lump));
}
function gableNormal(G: GableSpec, s: number): V3 {
  return norm([s * (G.top - G.ye), G.hw, 0]);
}
export function gableThatch(O: Builder, C: Builder, G: GableSpec, L: LodOpts, o: { t0: number; t1: number; igniteZ: number; ridge?: number }): { p: V3; spread: number }[] {
  const nz = L.seg(36);
  const slope = len([G.hw, G.top - G.ye, 0]);
  const tOf = (t: number): number => o.t0 + (o.t1 - o.t0) * Math.min(1, Math.max(0, t));
  const spread = (t: number, z: number): number => Math.min(1, (Math.abs(z - o.igniteZ) / (G.z1 - G.z0)) * 0.75 + (1 - Math.max(0, t)) * 0.25);
  const tint = (t: number, z: number): V3 => {
    const w = 0.88 + 0.22 * noise2(z * 0.8 + G.seed, t * 4, G.seed) - 0.12 * smooth(0.4, 0, t);
    const soot = smooth(0.75, 1, t) * 0.3 * smooth(1.4, 0, Math.abs(z - (G.z0 + G.z1) * 0.5 + 1.2));
    const k = w * (1 - soot);
    return [k, k * 0.98, k * 0.95];
  };
  const rows = [8, 6, 4, 3][L.lod];
  for (const s of [-1, 1]) {
    O.begin('thatch shell', { layer: KL.thatch, kind: KIND.shell, tIn: o.t0 });
    for (let r = 0; r < rows; r++) {
      const ta = r / rows, tb = (r + 1) / rows;
      O.s.tIn = tOf(ta);
      surface(O, 2, nz + 1, false, (ri, c) => {
        const t = ri === 0 ? (r === 0 ? -0.04 : ta) : tb;
        const z = G.z0 + ((G.z1 - G.z0) * c) / nz;
        return { p: gablePoint(G, s, t, z, -0.02), u: z, v: (1 - t) * slope, tint: mul(tint(t, z), 0.8), ec: spread(t, z) };
      }, (p) => [G.cx, p[1] - 4, p[2]], (_ri, c) => gablePoint(G, s, ta, G.z0 + ((G.z1 - G.z0) * c) / nz, -0.02));
    }
    if (L.lod <= 2) {
      // The eave's thick edge, seen from below and the side.
      O.begin('thatch eave rim', { layer: KL.thatch, kind: KIND.shell, tIn: o.t0 });
      surface(O, 3, nz + 1, false, (ri, c) => {
        const z = G.z0 + ((G.z1 - G.z0) * c) / nz;
        const outer = gablePoint(G, s, -0.05, z, 0.02);
        const n = gableNormal(G, s);
        const p = ri === 0 ? outer : ri === 1 ? add(add(outer, mul(n, -0.16)), [0, 0.04, 0]) : add(outer, [-s * 0.5, 0.28, 0]);
        return { p, u: z, v: ri * 0.12, tint: [0.62, 0.58, 0.5], ec: spread(0, z) };
      }, (p) => [G.cx, p[1] + 2, p[2]], (_ri, c) => gablePoint(G, s, 0, G.z0 + ((G.z1 - G.z0) * c) / nz));
    }
    const K = [11, 7, 4, 0][L.lod];
    const r = rng(G.seed + 7 + s);
    for (let k = 0; k < K; k++) {
      const t0 = k === 0 ? -0.06 : k / K - 0.03 - r() * 0.02;
      const t1 = Math.min(1.0, (k + 1) / K + 0.12);
      const ph = r() * 10;
      C.begin(`thatch course ${k}`, { layer: KL.thatch, kind: KIND.card, tIn: tOf(Math.max(0, k / K)) + 0.005 });
      surface(C, 3, nz + 1, false, (ri, c) => {
        const v = ri / 2;
        const z = G.z0 + ((G.z1 - G.z0) * c) / nz;
        const jag = (noise2(z * 3 + ph, k * 3.1, G.seed) - 0.5) * 0.05 * (1 - v) * (k === 0 ? 1.6 : 1);
        const t = t0 + (t1 - t0) * v + jag;
        const out = 0.035 + (1 - v) * (0.07 + 0.03 * noise2(z * 1.3 + ph, k, G.seed)) + (k === 0 ? (1 - v) * 0.05 : 0);
        return { p: gablePoint(G, s, t, z, out), u: z + ph, v: (1 - v) * (t1 - t0) * slope + k * 0.37, eb: v * (t1 - t0) * slope, tint: tint(Math.max(0, t), z), ec: spread(Math.max(0, t), z) };
      }, (p) => [G.cx, p[1] - 4, p[2]], (_ri, c) => gablePoint(G, s, t1, G.z0 + ((G.z1 - G.z0) * c) / nz, 0.03));
    }
  }
  // Verge rolls along both gables' edges (hiding the courses' cut ends), and the bound ridge roll.
  const vn = L.lod >= 2 ? 4 : 10;
  for (const z of [G.z0, G.z1])
    for (const s of [-1, 1]) {
      const pts: V3[] = [];
      for (let k = 0; k <= vn; k++) pts.push(gablePoint(G, s, -0.06 + (1.06 * k) / vn, z, 0.05));
      O.begin('verge roll', { layer: KL.thatch, kind: KIND.shell, tIn: 0.955, tint: [0.92, 0.88, 0.8], extraC: 0.4 });
      tube(O, pts, pts.map((_, k) => 0.12 - 0.03 * (k / vn)), Math.max(4, L.sides), pts[0], false, 1, 0.25, G.seed + z);
    }
  O.begin('ridge roll', { layer: KL.thatch, kind: KIND.shell, tIn: 0.965, tint: [0.85, 0.8, 0.72], extraC: 0.5 });
  // (ridge: in so many pieces, for a roof that is bent afterwards.)
  const nr = o.ridge ?? 2;
  tube(O, Array.from({ length: nr + 1 }, (_, k): V3 => [G.cx, G.top + 0.02 + 0.03 * Math.sin((Math.PI * k) / nr), G.z0 - 0.08 + ((G.z1 - G.z0 + 0.16) * k) / nr]), Array.from({ length: nr + 1 }, (_, k) => 0.16 + 0.01 * Math.sin((Math.PI * k) / nr)), Math.max(5, L.sides + 1), [G.cx, G.top, 0], true, 1, 0.2, G.seed);
  if (L.lod <= 1) {
    const nb = Math.max(7, nr);
    for (let k = 0; k <= nb; k++) {
      O.begin('ridge binding', { layer: KL.rope, kind: KIND.solid, tIn: 0.975 + (0.02 * k) / nb });
      lashing(O, [G.cx, G.top + 0.04, G.z0 + 0.2 + ((G.z1 - G.z0 - 0.4) * k) / nb], [0, 0, 1], 0.17, 0.08, L.sides + 1);
    }
  }
  // Flames for a fire: points over both slopes with their spread.
  const r = rng(G.seed + 99);
  const flames: { p: V3; spread: number }[] = [];
  for (let k = 0; k < 80; k++) {
    const s = r() < 0.5 ? -1 : 1, t = 0.08 + r() * 0.85, z = G.z0 + r() * (G.z1 - G.z0);
    flames.push({ p: gablePoint(G, s, t, z, 0.05), spread: spread(t, z) });
  }
  return flames;
}

/** The gable infill (daub) between a straight wall's top and the roof's underside, in the plane z = zw. */
export function gableFill(O: Builder, L: LodOpts, xs: [number, number], zw: number, outZ: number, bottom: (x: number) => number, top: (x: number) => number, tIn: number): void {
  const n = L.lod >= 2 ? 6 : 14;
  O.begin('gable wall', { layer: KL.daub, kind: KIND.wall, tIn, extraB: tIn + 0.1, grounded: false });
  surface(O, 3, n + 1, false, (ri, c) => {
    const x = xs[0] + ((xs[1] - xs[0]) * c) / n;
    const b = bottom(x) - 0.04, t = Math.max(b, top(x));
    const y = b + ((t - b) * ri) / 2;
    return { p: [x, y, zw], u: x, v: y, tint: ri === 2 ? [0.7, 0.66, 0.6] : [1, 0.98, 0.95] };
  }, (p) => [p[0], p[1], p[2] - outZ], (_r, c) => [xs[0] + ((xs[1] - xs[0]) * c) / n, bottom(xs[0] + ((xs[1] - xs[0]) * c) / n), zw]);
}

// ---------------------------------------------------------------- the Shieldbearer lodge

/** Shieldbearer lodge: the hall's middle (x) and its walls (z), the roof, the porch and the yard (local m). */
const SB = { hx: -0.95, wz: -1.05, rx: 2.55, rz: 2.95, porchZ: 3.85, roofHW: 3.15, ye: 1.95, top: 4.5, z0: -4.45, z1: 4.15 };

export function buildShieldLodge(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const doorA = Math.PI / 2;
  const W: WallSpec = { cx: SB.hx, cz: SB.wz, rx: SB.rx, rz: SB.rz, n: 10, h: 1.8, hDoor: DOOR_H + 0.15, doorA, doorHalf: DOOR_W / 2 };
  const G: GableSpec = { cx: SB.hx, z0: SB.z0, z1: SB.z1, hw: SB.roofHW, ye: SB.ye, top: SB.top, lumps: 0.06, seed };
  const roofY = (x: number): number => G.ye + (G.top - G.ye) * Math.max(0, 1 - Math.abs(x - G.cx) / G.hw) - 0.06 * Math.sin(Math.PI * Math.max(0, 1 - Math.abs(x - G.cx) / G.hw));
  const frontZ = SB.wz + SB.rz, backZ = SB.wz - SB.rz;
  plotStakes(O, L, seed, [[-4.3, 0, -4.3], [-4.3, 0, 4.3], [4.3, 0, 4.3], [4.3, 0, -4.3]]);
  if (T) T.footings(O, L, W, 30, seed);
  else footings(O, L, W, seed, 0.42);
  // Frame (12 - 48 %): wall posts along the long walls and the porch, wall stakes, a ridge pole and pairs of rafters.
  const postZ = [-3.6, -2.1, -0.6, 0.9, frontZ - 0.08];
  let pk = 0;
  for (const sgn of [-1, 1])
    for (const z of [...postZ, SB.porchZ - 0.15]) {
      const x = SB.hx + sgn * (SB.rx + 0.06);
      const porch = z > frontZ;
      const topY = porch ? roofY(x) - 0.12 : 1.95;
      O.begin(`wall post ${pk}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.13 + (0.12 * pk) / 12, grounded: true, sink: 0.25, tint: [1, 0.96, 0.9] });
      pole(O, [x, -0.25, z], [x, topY, z], porch ? 0.12 : 0.1, porch ? 0.1 : 0.085, seed + 900 + pk, L.sides, L.lod >= 2 ? 2 : 3, 0.03);
      if (porch) {
        T?.foot(O, L, [x, 0, z], 0.5, 0.36, 0.13 + (0.12 * pk) / 12, seed + 905 + pk * 7);
        // The porch posts carry dyed bands (the tribe colour from mid zoom).
        for (const y of [0.85, 1.55]) clothBand(C, [x, y, z], [0, 1, 0], 0.13, 0.16, L.sides + 1, 1.0);
      } else if (L.lod <= 1) {
        O.begin(`wall post lashing ${pk}`, { layer: KL.rope, kind: KIND.solid, tIn: 0.47 });
        lashing(O, [x, 1.75, z], [0, 1, 0], 0.09, 0.12, L.sides + 1);
      }
      pk++;
    }
  // The porch: a middle post up to the ridge, a tie beam across.
  O.begin('porch king post', { layer: KL.wood, kind: KIND.solid, tIn: 0.24, grounded: !T, sink: T ? 0 : 0.25 });
  // (A tribe's own front stands open: its king post starts at the tie beam.)
  pole(O, [SB.hx, T ? 2.3 : -0.25, SB.porchZ - 0.15], [SB.hx, G.top - 0.12, SB.porchZ - 0.15], 0.11, 0.09, seed + 930, L.sides, 4, 0.02);
  if (!T) for (const y of [0.95, 1.7]) clothBand(C, [SB.hx, y, SB.porchZ - 0.15], [0, 1, 0], 0.12, 0.15, L.sides + 1, 1.0);
  O.begin('porch tie beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.3 });
  pole(O, [SB.hx - SB.rx - 0.15, 2.3, SB.porchZ - 0.15], [SB.hx + SB.rx + 0.15, 2.3, SB.porchZ - 0.15], 0.08, 0.075, seed + 931, L.sides, 3, 0.02);
  O.begin('ridge pole', { layer: KL.wood, kind: KIND.solid, tIn: 0.3, tint: [0.9, 0.85, 0.78] });
  pole(O, [SB.hx, G.top - 0.14, G.z0 - 0.15], [SB.hx, G.top - 0.14, G.z1 + 0.15], 0.1, 0.09, seed + 932, L.sides, 6, 0.015);
  const rafZ: number[] = [];
  const nRaf = L.lod >= 2 ? 5 : 9;
  for (let k = 0; k < nRaf; k++) rafZ.push(G.z0 + 0.35 + ((G.z1 - G.z0 - 0.7) * k) / (nRaf - 1));
  rafZ.forEach((z, k) => {
    for (const s of [-1, 1]) {
      O.begin(`rafter ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.33 + (0.12 * k) / nRaf, tint: [0.95, 0.9, 0.85] });
      const a = gablePoint(G, s, -0.03, z, -0.16), b = gablePoint(G, s, 1.0, z, -0.16);
      tube(O, [a, lerp3(a, b, 0.5), b], [0.05, 0.047, 0.04], Math.max(3, L.sides - 2), a);
    }
    if (L.lod <= 1) {
      O.begin(`rafter lashing ${k}`, { layer: KL.rope, kind: KIND.solid, tIn: 0.45 });
      lashing(O, [SB.hx, G.top - 0.14, z], [0, 0, 1], 0.1, 0.1, L.sides);
    }
  });
  // Crossed rafter ends above both gables, like spear points (stone heads, dyed bindings, streamers).
  for (const [k, z] of [[0, G.z0 - 0.12], [1, G.z1 + 0.12]] as const) {
    const apex: V3 = [SB.hx, G.top + 0.05, z];
    for (const s of [-1, 1]) {
      const low: V3 = [SB.hx + s * 1.35, roofY(SB.hx + s * 1.35) + 0.1, z];
      const d = norm(sub(apex, low));
      const tip = add(apex, mul(d, 1.05));
      O.begin(`gable spear ${k} ${s}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.4, tint: [0.9, 0.84, 0.76] });
      pole(O, low, sub(tip, mul(d, 0.22)), 0.06, 0.045, seed + 940 + k * 2 + s, L.sides, 3, 0.02);
      O.begin('gable spear head', { layer: KL.stone, kind: KIND.solid, tIn: 0.99, tint: [0.8, 0.78, 0.74] });
      const hb = sub(tip, mul(d, 0.3));
      tube(O, [hb, add(hb, mul(d, 0.1)), tip], [0.05, 0.075, 0.004], Math.max(4, L.sides), hb);
      clothBand(C, sub(tip, mul(d, 0.36)), d, 0.055, 0.12, Math.max(4, L.sides), 1.0);
    }
    if (L.lod <= 1) {
      O.begin('gable spear lashing', { layer: KL.rope, kind: KIND.solid, tIn: 0.45 });
      lashing(O, apex, [0, 0, 1], 0.08, 0.14, L.sides + 1);
    }
    if (L.lod <= 2 && !(T && k)) {
      C.begin('gable streamer', { layer: KL.hide, kind: KIND.cloth, tIn: 1.01 });
      const zz = z + (k ? 0.05 : -0.05);
      panel(C, [SB.hx - 0.07, G.top, zz], [SB.hx + 0.07, G.top, zz], 1.0, 1, L.lod >= 2 ? 3 : 6, 0, 0.03, seed + 950 + k, [0, 0, k ? 1 : -1]);
    }
  }
  // Walls (50 - 74 %): wattle then daub, the gables filled up to the roof.
  wall(O, W, { sections: L.lod >= 2 ? 6 : 12, colsPer: L.lod >= 2 ? 3 : 6, t0: 0.5, t1: 0.62, d0: 0.6, d1: 0.74, seed, paint: T ? 0 : 1 });
  T?.band(C, L, W, 11);
  const zWall = (x: number): number => SB.rz * Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x - SB.hx) / SB.rx), W.n)), 1 / W.n);
  const angAt = (x: number, front: boolean): number => {
    const a = Math.acos(Math.sign(x - SB.hx) * Math.pow(Math.min(1, Math.abs(x - SB.hx) / SB.rx), W.n / 2));
    return front ? a : -a;
  };
  gableFill(O, L, [SB.hx - SB.rx * 0.985, SB.hx + SB.rx * 0.985], frontZ - 0.004, -1, (x) => wallTop(W, angAt(x, true)) + 0 * zWall(x), (x) => roofY(x) - 0.1, 0.6);
  gableFill(O, L, [SB.hx - SB.rx * 0.985, SB.hx + SB.rx * 0.985], backZ + 0.004, 1, (x) => wallTop(W, angAt(x, false)), (x) => roofY(x) - 0.1, 0.62);
  // Roof (75 - 97 %).
  const o0 = O.count, c0 = C.count;
  const flames = gableThatch(O, C, G, L, { t0: 0.75, t1: 0.96, igniteZ: G.z0 });
  // Step 108: a dyed runner along the ridge with the tribe's sign down both slopes, and a tall banner by the yard.
  if (T) {
    T.thatch(O, C, o0, c0, seed);
    T.gable(O, C, L, (side, s, z, out) => gablePoint(G, side, s, z, out), G.z0, G.z1, 4.0, seed);
    T.banner(O, C, L, [3.3, 0, 3.8], 5.6, seed + 970);
    // Its skull or head on a bar across the front gable.
    O.begin('gable bar', { layer: KL.wood, kind: KIND.solid, tIn: 0.99 });
    pole(O, [SB.hx - 1.75, 2.95, G.z1 + 0.16], [SB.hx + 1.75, 2.95, G.z1 + 0.16], 0.085, 0.08, seed + 933, L.sides, 3, 0.02, true);
    T.emblem(O, C, L, [SB.hx, 3.05, G.z1 + 0.3], 1.4, 0.4, 1.02, seed);
  } else ridgeRunner(O, L, 1.0, G.z0 + 0.25, G.z1 - 0.25, (G.z0 + G.z1) / 2, 1.7, (side, d, z) => (d === 0 ? [G.cx, G.top + 0.24, z] : gablePoint(G, side, 1 - d * 0.2, z, 0.16)));
  if (!T) tribeBanner(O, C, L, seed + 970, [3.9, 0, 3.7], [0, 0, 1], { h: 5.7, w: 1.0, drop: 2.5 });
  // The door (in the front wall, under the porch), the bison skull over it.
  const doorP: V3 = [SB.hx, 0, frontZ];
  if (T) T.front(O, C, L, add(doorP, [0, 0, 0.32]), { emblem: 0, deep: 0 }, seed);
  else doorway(O, C, L, seed, doorP, [0, 0, 1], { postTop: DOOR_H + 0.25, lintelHalf: 0.8 });
  if (L.lod <= 2 && !T) skull(O, [SB.hx, DOOR_H + 0.55, frontZ + 0.16], [0, 0, 1], 1.15, 1.02, L.lod >= 1 ? 0 : 1);
  // Inside the open front: racks of dyed shields and spears either side of the door.
  if (L.lod <= 2) {
    for (const s of [-1, 1]) {
      const x0 = SB.hx + s * 0.85, x1 = SB.hx + s * 2.45;
      const z = frontZ + 0.32;
      for (const x of [x0, x1]) {
        O.begin('rack post', { layer: KL.wood, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.12 });
        pole(O, [x, -0.12, z], [x, 1.35, z], 0.04, 0.034, seed + 960 + Math.round(x * 10), Math.max(3, L.sides - 2), 2, 0.03);
      }
      for (const y of [0.42, 1.18]) {
        O.begin('rack rail', { layer: KL.wood, kind: KIND.solid, tIn: 1.004 });
        pole(O, [x0, y, z], [x1, y, z], 0.03, 0.028, seed + 970 + Math.round(y * 10), Math.max(3, L.sides - 2), 2, 0.02);
      }
      const nSh = L.lod >= 2 ? 2 : 3;
      for (let k = 0; k < nSh; k++) {
        const x = x0 + ((x1 - x0) * (k + 0.5)) / nSh;
        shield(O, C, [x, 0.5, z + 0.16], [s * 0.15, 0.32, 1], 0.36, seed + 980 + k * 7 + s, L, 1.01 + k * 0.004);
      }
      const nSp = L.lod >= 2 ? 3 : 5;
      for (let k = 0; k < nSp; k++) {
        const x = x0 + ((x1 - x0) * (k + 0.3)) / nSp + (r() - 0.5) * 0.06;
        spear(O, C, [x, 0.02, z - 0.1], [x + (r() - 0.5) * 0.1, 2.05 + r() * 0.15, z + 0.05], seed + 990 + k * 3 + s, L, 1.02);
      }
    }
  }
  // The training yard beside the hall: two posts with arms, wrapped in rope, hide pads, a chopping stump.
  if (L.lod <= 2) {
    for (const [k, p] of ([[0, [3.35, 0, -2.0]], [1, [3.4, 0, 1.6]]] as [number, V3][])) {
      O.begin('training post', { layer: KL.wood, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.3, tint: [0.92, 0.86, 0.78] });
      pole(O, add(p, [0, -0.3, 0]), add(p, [0, 1.75, 0]), 0.11, 0.095, seed + 1000 + k, L.sides, 3, 0.02, true);
      O.begin('training arm', { layer: KL.wood, kind: KIND.solid, tIn: 1.005 });
      pole(O, add(p, [0, 1.3, -0.55]), add(p, [0, 1.3, 0.55]), 0.05, 0.045, seed + 1010 + k, L.sides, 2, 0.02, true);
      O.begin('training wrap', { layer: KL.rope, kind: KIND.solid, tIn: 1.01 });
      lashing(O, add(p, [0, 0.95, 0]), [0, 1, 0], 0.115, 0.42, L.sides + 2);
      lashing(O, add(p, [0, 1.3, 0]), [0, 0, 1], 0.06, 0.18, L.sides + 1);
      if (L.lod <= 1) {
        C.begin('training pad', { layer: KL.hide, kind: KIND.hide, tIn: 1.02, tint: [0.9, 0.8, 0.68] });
        panel(C, add(p, [0.06, 1.28, 0.3]), add(p, [0.06, 1.28, 0.5]), 0.45, 1, 3, 0.02, 0.02, seed + 1020 + k, [1, 0, 0]);
        panel(C, add(p, [0.06, 1.28, -0.5]), add(p, [0.06, 1.28, -0.3]), 0.4, 1, 3, 0.02, 0.02, seed + 1030 + k, [1, 0, 0]);
      }
    }
    O.begin('stump', { layer: KL.pinebark, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.15, tint: [0.85, 0.8, 0.72] });
    tube(O, [[3.6, -0.15, -0.2], [3.6, 0.2, -0.2], [3.62, 0.42, -0.2]], [0.26, 0.25, 0.24], L.sides + 2, [3.6, 0, -0.2], true, 1, 0.15, seed + 1040);
    trample(D, L, seed, 3.3, -0.2, 1.35, 3.9, 0.85);
    trample(D, L, seed + 1, SB.hx, 3.9, 2.4, 1.0, 0.6);
  }
  if (L.lod <= 2) groundDecals(D, W, 0.55, L, seed);
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [[SB.hx, G.top + 0.25, -1.6]], smokeK: [0.85], flames, hearth: [SB.hx, 1.0, frontZ + 0.9] };
}

// ---------------------------------------------------------------- the Emberthrower lodge

const EM = { cx: -0.45, cz: -0.2, r: 3.0, wallH: 1.45, chimA: -0.35 };

/** A dry-stone wall: a battered core ring and rows of rough stones on its face, laid in sections over [t0, t1]. */
function stoneWall(O: Builder, L: LodOpts, W: WallSpec, seed: number, t0: number, t1: number, bare = false): void {
  const gap = doorGap(W) * 1.05;
  const start = W.doorA + gap, span = Math.PI * 2 - 2 * gap;
  const S = L.lod >= 2 ? 6 : 10;
  const r = rng(seed + 41);
  const thick = 0.42;
  for (let sct = 0; sct < S; sct++) {
    const tIn = t0 + ((t1 - t0) * sct) / S;
    const a0 = start + (span * sct) / S, a1 = start + (span * (sct + 1)) / S;
    const cols = (L.lod >= 2 ? 2 : 5) + 1;
    O.begin(`stone wall core ${sct}`, { layer: KL.stone, kind: KIND.solid, tIn, grounded: true, sink: 0.15, tint: [0.9, 0.82, 0.7] });
    for (const face of [0, 1, 2]) {
      const rows = face === 2 ? 2 : 4;
      surface(O, rows, cols, false, (ri, c) => {
        const a = a0 + ((a1 - a0) * c) / (cols - 1);
        const top = W.h + 0.06 * noise2(a * 4, 0, seed);
        if (face === 2) return { p: wallPoint(W, a, top, ri === 0 ? -0.04 : thick), u: a * W.rx, v: ri * 0.4, tint: [0.78, 0.76, 0.72] };
        const y = -0.15 + ((top + 0.15) * ri) / (rows - 1);
        // Battered: the outer face leans in a little towards the top.
        const inset = face === 0 ? -0.08 + 0.1 * (y / top) : thick;
        return { p: wallPoint(W, a, y, inset), u: a * W.rx, v: y, tint: face === 1 ? [0.42, 0.4, 0.38] : [0.82 - 0.18 * smooth(0.5, 0, y), 0.8 - 0.2 * smooth(0.5, 0, y), 0.76 - 0.2 * smooth(0.5, 0, y)] };
      }, (p) => (face === 1 ? [p[0] * 2 - W.cx, p[1], p[2] * 2 - W.cz] : [W.cx, p[1], W.cz]), (_ri, c) => wallPoint(W, a0 + ((a1 - a0) * c) / (cols - 1), -0.15, face === 1 ? thick : 0));
    }
    // Face stones: rows of rough stones standing out of the core, smaller towards the top.
    const rowsN = bare ? 0 : [5, 4, 2, 0][L.lod];
    for (let row = 0; row < rowsN; row++) {
      const y = 0.12 + (row * (W.h - 0.2)) / Math.max(1, rowsN - 1);
      const per = Math.max(1, Math.round(((a1 - a0) * W.rx) / (L.lod >= 1 ? 0.62 : 0.46)));
      // Warm field stone (the kit's stone reads blue-grey in shade).
      O.begin(`wall stones ${sct} ${row}`, { layer: KL.stone, kind: KIND.solid, tIn: tIn + 0.004 * row, grounded: row === 0, sink: 0.1, tint: [1.18 + r() * 0.2, 0.98 + r() * 0.14, 0.66 + r() * 0.1] });
      for (let k = 0; k < per; k++) {
        const a = a0 + ((a1 - a0) * (k + 0.5 + (row % 2) * 0.5)) / per;
        if (a > a1) continue;
        const sz = (0.24 + r() * 0.1) * (1 - 0.25 * (row / Math.max(1, rowsN - 1)));
        const p = wallPoint(W, a, y + (r() - 0.5) * 0.05, -0.07 + 0.1 * (y / W.h));
        stone(O, [p[0], row === 0 ? Math.min(p[1], sz * 0.4 - 0.08) : p[1], p[2]], sz, sz * 0.62, sz * 0.55, seed + 500 + sct * 40 + row * 7 + k, L.lod === 0 ? 1 : 0, -a + Math.PI / 2);
      }
    }
  }
}

export function buildEmberLodge(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const { cx, cz } = EM;
  const doorA = Math.PI / 2;
  const W: WallSpec = { cx, cz, rx: EM.r, rz: EM.r, n: 2, h: EM.wallH, hDoor: DOOR_H + 0.12, doorA, doorHalf: DOOR_W / 2 + 0.05 };
  const R: RoofSpec = { cx, cz, ax: EM.r + 0.62, az: EM.r + 0.62, n: 2, ye: 1.42, top: 4.0, topX: 0.14, topZ: 0.14, doorLift: 0.62, doorA, doorW: 0.4, kp: 1, yp: 1, round: 0.08, lumps: 0.05, seed };
  addRoomBasics(O, C, L, W, R, seed, {
    stakes: [[-4.3, 0, -4.3], [-4.3, 0, 4.3], [4.3, 0, 4.3], [4.3, 0, -4.3]], pileAt: [], pileAxis: [0, 0, 1], tribePaint: 0, doorPosts: 'plain', wallStakes: false,
    ...(T ? { ownFront: true, ownFootings: true } : {}),
  });
  const w0 = O.count;
  stoneWall(O, L, W, seed, 0.5, 0.72, !!T);
  if (T) {
    O.retint(w0, (_p, _n, t) => [t[0] * T.rock[0], t[1] * T.rock[1], t[2] * T.rock[2]]);
    T.footings(O, L, W, 17, seed, 2.05);
  }
  const o0 = O.count, c0 = C.count;
  const ignite = -Math.PI / 2;
  thatchRoof(O, C, R, { courses: [9, 6, 4, 0][L.lod], segs: L.seg(64), shellRows: [9, 7, 5, 4][L.lod], t0: 0.75, t1: 0.97, seed, rim: L.lod <= 2, ignite });
  const top = roofPoint(R, 1, 0);
  smokeHoleCollar(O, C, [cx, top[1], cz], 0.18, L, 0.98, seed);
  if (T) {
    T.thatch(O, C, o0, c0, seed);
    T.shag(C, L, roofCoverOf(R), seed, { reach: 0.6, slope: 3.8 });
    T.cloth(O, C, L, roofCoverOf(R), 9, 0.5, 0.97, seed);
    T.front(O, C, L, add(wallPoint(W, doorA, 0), [0, 0, 0.5]), { emblem: 1.25, deep: 1.1 }, seed);
    T.banner(O, C, L, [-3.7, 0, 3.4], 5.4, seed + 970);
  } else roundRoofColours(O, L, R, 1.0, { s0: 0.72, s1: 0.95, out: 0.14, sign: 1.4, signS: 0.46 });
  if (!T) tribeBanner(O, C, L, seed + 970, [-3.7, 0, 3.6], [0, 0, 1], { h: 5.7, w: 1.0, drop: 2.5 });
  // A small crown of crossed poles bound over the apex (the Emberthrower's; the Truthsinger's dome has none).
  if (L.lod <= 2) {
    const ap: V3 = [cx, top[1] - 0.25, cz];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.4;
      const d = norm([Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35]);
      O.begin('apex pole', { layer: KL.wood, kind: KIND.solid, tIn: 0.985, tint: [0.88, 0.82, 0.74] });
      pole(O, sub(ap, mul(d, 0.35)), add(ap, mul(d, 0.95)), 0.04, 0.03, seed + 60 + k, Math.max(3, L.sides - 1), 2, 0.04);
    }
    O.begin('apex binding', { layer: KL.rope, kind: KIND.solid, tIn: 0.99 });
    lashing(O, add(ap, [0, 0.3, 0]), [0, 1, 0], 0.12, 0.14, L.sides + 1);
  }
  // Horns on the lintel's ends (bone), a dyed binding.
  const doorP = wallPoint(W, doorA, 0);
  if (L.lod <= 1 && !T)
    for (const s of [-1, 1]) {
      O.begin('lintel horn', { layer: KL.daub, kind: KIND.solid, tIn: 1.01, tint: [1.3, 1.24, 1.1] });
      const b: V3 = [doorP[0] + s * 0.74, DOOR_H + 0.1, doorP[2] + 0.1];
      const pts: V3[] = [];
      for (let k = 0; k <= 5; k++) {
        const t = k / 5;
        pts.push(add(b, [s * 0.08 * t, -0.42 * t + 0.18 * t * t, 0.12 * t]));
      }
      tube(O, pts, pts.map((_, k) => 0.045 - 0.035 * (k / 5)), 5, b);
    }
  // The chimney: a tall tapered clay stack against the wall at the side, black with soot from the middle up.
  const ca = EM.chimA;
  const cw = wallPoint(W, ca, 0, -0.42);
  const cAt: V3 = [cw[0], 0, cw[2]];
  const chimH = 5.15;
  O.begin('chimney', { layer: KL.daub, kind: KIND.solid, tIn: 0.52, grounded: true, sink: 0.2, tint: [0.86, 0.68, 0.54] });
  const cf = O.count;
  lathe(O, cAt, [[0.98, -0.2], [0.95, 0.4], [0.86, 1.4], [0.72, 2.6], [0.58, 3.8], [0.47, 4.8], [0.5, chimH - 0.1], [0.46, chimH], [0.34, chimH - 0.02], [0.3, chimH - 0.35]], L.seg(22), cAt);
  O.retint(cf, (p, _n, t) => {
    const y = p[1];
    const soot = Math.min(1, smooth(0.4, 3.0, y) * (0.8 + 0.4 * noise2(p[0] * 2.1 + p[2] * 1.7, y * 1.3, seed)) + smooth(4.2, 5.0, y));
    const low = smooth(0.5, 0, y) * 0.3;
    const k = (1 - 0.9 * soot) * (1 - low);
    return [t[0] * k, t[1] * k, t[2] * k];
  });
  // A painted chevron band on the chimney's front (the tribe dye), or a tribe's own cloths tied round it.
  if (T) {
    for (let k = 0; k < 4; k++) {
      const a = ca + (k * Math.PI) / 2, out: V3 = [Math.cos(a), 0, Math.sin(a)];
      T.wrap(C, L, 'skirt', [cAt[0], 3.35, cAt[2]], out, (y) => 0.72 - 0.115 * (y - 2.6) + 0.03, Math.PI / 2, 1.05);
    }
  } else if (L.lod <= 2) {
    const out = norm([Math.cos(ca), 0, Math.sin(ca)]);
    const side = norm(cross([0, 1, 0], out));
    for (const [k, y0] of [[0, 2.2], [1, 2.6]] as const) {
      C.begin(`chimney chevron ${k}`, { layer: KL.daub, kind: KIND.cloth, tIn: 1.01 });
      const pts: V3[] = [];
      for (let q = 0; q <= 6; q++) {
        const sx = (q / 6 - 0.5) * 0.9;
        const y = y0 + 0.28 - Math.abs(sx) * 0.62;
        const rad = 0.86 - (0.86 - 0.58) * ((y - 1.4) / 2.4) + 0.012;
        pts.push(add(add(cAt, mul(out, Math.sqrt(Math.max(0, rad * rad - sx * sx)))), add(mul(side, sx), [0, y, 0])));
      }
      tube(C, pts, pts.map(() => 0.045), 3, pts[0]);
    }
  }
  O.begin('chimney embers', { layer: KL.stone, kind: KIND.ember, tIn: 1.0, tint: [0.25, 0.2, 0.18] });
  surface(O, 2, 10, true, (ri, c) => {
    const a = (c / 10) * Math.PI * 2;
    return { p: [cAt[0] + Math.cos(a) * 0.32 * ri, chimH - 0.3 + ri * 0.05, cAt[2] + Math.sin(a) * 0.32 * ri], u: a, v: ri };
  }, (p) => [p[0], p[1] - 1, p[2]], () => cAt);
  // Outside: the fire pit (a stone ring, coals, its ash), clay fuel pots and a stack of wood by the chimney.
  const fp: V3 = [2.35, 0, 2.75];
  const ringN = [10, 8, 6, 5][L.lod];
  for (let k = 0; k < ringN; k++) {
    const a = (k / ringN) * Math.PI * 2 + r() * 0.2;
    O.begin('fire pit stone', { layer: KL.stone, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.06, tint: [0.85, 0.83, 0.8] });
    const from = O.count;
    stone(O, [fp[0] + Math.cos(a) * 0.62, 0.05, fp[2] + Math.sin(a) * 0.62], 0.17 + r() * 0.05, 0.13, 0.14, seed + 700 + k, L.lod <= 1 ? 1 : 0, a);
    O.retint(from, (_p, n, t) => {
      const inward = Math.max(0, -(n[0] * Math.cos(a) + n[2] * Math.sin(a))) + Math.max(0, n[1]) * 0.4;
      const k2 = Math.min(1, inward * 0.9);
      return [t[0] * (1 - 0.8 * k2), t[1] * (1 - 0.82 * k2), t[2] * (1 - 0.84 * k2)];
    });
  }
  O.begin('fire pit coals', { layer: KL.stone, kind: KIND.ember, tIn: 1.0, tint: [0.22, 0.2, 0.18] });
  surface(O, 3, L.seg(14), true, (ri, c) => {
    const a = (c / L.seg(14)) * Math.PI * 2;
    const rad = [0.02, 0.3, 0.52][ri];
    return { p: [fp[0] + Math.cos(a) * rad, [0.08, 0.06, 0.02][ri], fp[2] + Math.sin(a) * rad], u: a, v: ri };
  }, (p) => [p[0], p[1] - 1, p[2]], () => fp);
  if (L.lod <= 2) {
    pot(O, [3.4, -0.03, 1.75], 0.55, 0.24, seed + 801, 1.01, L.seg(16));
    pot(O, [3.75, -0.03, 2.4], 0.38, 0.18, seed + 802, 1.012, L.seg(14));
    pot(O, [1.35, -0.02, 3.75], 0.14, 0.17, seed + 803, 1.014, L.seg(14));
    logPile(O, [3.7, 0, -0.4], [0.2, 0, 1], L.lod >= 1 ? [4, 3, 2] : [5, 4, 3, 2], 1.1, 0.075, seed + 810, { tIn: 1.01, sides: L.sides, name: 'fuel wood' });
    const segs = L.seg(20);
    D.begin('fire pit ash', { layer: KL.stone, kind: KIND.ashBed, tIn: 1.0 });
    surface(D, 4, segs, true, (ri, c) => {
      const a = (c / segs) * Math.PI * 2;
      const wob = 0.1 * noise2(a * 2.3, 0, seed + 8);
      const rad = [0, 0.6, 0.85 + wob, 1.3 + wob * 2][ri];
      return { p: [fp[0] + Math.cos(a) * rad, 0.025, fp[2] + Math.sin(a) * rad], u: Math.cos(a) * rad, v: Math.sin(a) * rad, eb: [1, 1, 0.75, 0][ri] };
    }, (p) => [p[0], p[1] - 1, p[2]], () => fp);
    trample(D, L, seed, 1.0, 3.0, 3.0, 1.4, 0.7);
    groundDecals(D, W, 0.62, L, seed);
  }
  const chimTop: V3 = [cAt[0], chimH, cAt[2]];
  return {
    opaque: O.build(), cutout: C.build(), decal: D.build(), parts,
    smoke: [add(chimTop, [0, 0.15, 0]), [cx, top[1] + 0.1, cz]], smokeK: [1.1, 0.6],
    flames: flamesOn(R, 50, seed, ignite), hearth: [doorP[0], 1.0, doorP[2] + 0.9],
    fires: [{ p: [chimTop[0], chimH - 0.25, chimTop[2]], fuel: 0.4 }, { p: [fp[0], 0.04, fp[2]], fuel: 0.55 }],
  };
}

// ---------------------------------------------------------------- the Truthsinger lodge

const TS = { cx: 0, cz: -0.35, r: 3.05, h: 4.65, poleR: 4.05 };

/** The drum-house's dome: radius at height y (a rounded dome with steep sides, no point). */
function domeR(y: number): number {
  const k = Math.min(1, Math.max(0, y / TS.h));
  return TS.r * Math.pow(Math.max(0, 1 - Math.pow(k, 2.3)), 1 / 2.3);
}
function domePoint(a: number, y: number, out = 0): V3 {
  const rr = domeR(y) + out;
  return [TS.cx + Math.cos(a) * rr, y, TS.cz + Math.sin(a) * rr];
}
/** A point on the dome by its meridian position m (0 at the foot .. 1 at the top) round angle a. */
function domeM(a: number, m: number, out = 0): V3 {
  // Even steps along the dome's outline: up the side, then over the top.
  const y = TS.h * Math.sin((Math.min(1, Math.max(0, m)) * Math.PI) / 2) ** 0.9;
  return domePoint(a, Math.min(TS.h, y), out);
}

export function buildTruthLodge(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const doorA = Math.PI / 2;
  const W: WallSpec = { cx: TS.cx, cz: TS.cz, rx: TS.r, rz: TS.r, n: 2, h: 1.2, hDoor: DOOR_H + 0.1, doorA, doorHalf: DOOR_W / 2 + 0.1 };
  plotStakes(O, L, seed, [[-4.3, 0, -4.3], [-4.3, 0, 4.3], [4.3, 0, 4.3], [4.3, 0, -4.3]]);
  if (T) T.footings(O, L, W, 16, seed, 1.05);
  else footings(O, L, W, seed, 0.5, 1.25);
  // Frame (20 - 48 %): bent poles from the ground arching over to the top, and two hoops lashed round them.
  const ribs = L.lod >= 2 ? 8 : 12;
  const ribPts = (a: number): V3[] => {
    const pts: V3[] = [];
    const n = L.lod >= 2 ? 6 : 12;
    for (let k = 0; k <= n; k++) pts.push(domeM(a, 0.98 * (k / n), 0.05));
    pts[0] = [pts[0][0], -0.25, pts[0][2]];
    return pts;
  };
  for (let k = 0; k < ribs; k++) {
    const a = doorA + 0.32 + (k / ribs) * Math.PI * 2;
    O.begin(`bent pole ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.2 + (0.16 * k) / ribs, grounded: true, sink: 0.25, tint: [0.95, 0.88, 0.78] });
    const pts = ribPts(a);
    tube(O, pts, pts.map((_, q) => 0.06 - 0.025 * (q / (pts.length - 1))), Math.max(3, L.sides - 1), pts[0], false, 1, 0.12, seed + k);
  }
  for (const [k, m] of [[0, 0.35], [1, 0.66]] as const) {
    const pts: V3[] = [];
    const n = L.seg(36);
    for (let q = 0; q <= n; q++) pts.push(domeM((q / n) * Math.PI * 2, m, 0.07));
    O.begin(`hoop ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.38 + k * 0.06 });
    tube(O, pts, pts.map(() => 0.04), Math.max(3, L.sides - 2), pts[0]);
  }
  // Hides (50 - 96 %): painted panels laid round the dome from the ground up, each between two poles, sagging a
  // little between them. The top is one round hide: no cone, no crown.
  const rowsM = [0, 0.36, 0.68, 0.9];
  const h0 = O.count;
  const gap = 0.24;
  const tones: V3[] = [[1.08, 1.0, 0.86], [0.92, 0.82, 0.68], [1.0, 0.9, 0.74], [0.78, 0.68, 0.56], [1.12, 1.04, 0.9]];
  const cols = L.lod >= 2 ? 2 : L.lod === 1 ? 4 : 6;
  let pn = 0;
  for (let row = 0; row < rowsM.length - 1; row++) {
    const per = row === 2 ? ribs >> 1 : ribs;
    for (let k = 0; k < per; k++) {
      const a0 = doorA + 0.32 + (k / per) * Math.PI * 2, a1 = a0 + (Math.PI * 2) / per;
      // The doorway: over the door's panel the bottom row starts above the lintel (no hole above the door).
      const mid = (a0 + a1) / 2;
      const overDoor = row === 0 && Math.abs(Math.atan2(Math.sin(mid - doorA), Math.cos(mid - doorA))) < gap + 0.12;
      const m0 = overDoor ? 0.2 : rowsM[row] - (row ? 0.03 : 0.02), m1 = rowsM[row + 1] + 0.02;
      const tIn = 0.5 + 0.46 * ((row + k / per) / (rowsM.length - 1));
      O.begin(`painted hide ${pn}`, { layer: KL.hide, kind: KIND.painted, tIn, grounded: row === 0 && !overDoor, sink: 0.05, tint: tones[(pn * 7 + row) % tones.length] });
      surface(O, (L.lod >= 2 ? 2 : 4) + 1, cols + 1, false, (ri, c) => {
        const tc = c / cols, tr = ri / (L.lod >= 2 ? 2 : 4);
        const a = a0 - 0.02 + (a1 - a0 + 0.04) * tc;
        const m = m0 + (m1 - m0) * tr;
        const sag = -0.07 * Math.sin(Math.PI * tc) * Math.sin(Math.PI * Math.min(1, tr * 1.2));
        const p = domeM(a, m, 0.09 + sag + 0.012 * row);
        const y0 = row === 0 && ri === 0 && !overDoor ? -0.06 : p[1];
        return { p: [p[0], y0, p[2]], u: a * domeR(Math.max(0, p[1])) + seed * 0.3, v: m * TS.h * 1.25, ec: 0 };
      }, (p) => [TS.cx, Math.min(p[1], TS.h * 0.7) - 0.5, TS.cz], (_ri, c) => domeM(a0 + (a1 - a0) * (c / cols), m0, 0.05));
      pn++;
    }
  }
  O.begin('top hide', { layer: KL.hide, kind: KIND.painted, tIn: 0.95, tint: [0.88, 0.78, 0.64] });
  surface(O, 3, L.seg(20), true, (ri, c) => {
    const a = (c / L.seg(20)) * Math.PI * 2;
    const m = [1.0, 0.95, 0.86][ri];
    const p = domeM(a, m, 0.13);
    return { p: ri === 0 ? [TS.cx, TS.h + 0.12, TS.cz] : p, u: Math.cos(a) * (1 - m) * 6, v: Math.sin(a) * (1 - m) * 6 };
  }, (p) => [TS.cx, p[1] - 3, TS.cz], () => [TS.cx, TS.h, TS.cz]);
  if (T) {
    O.retint(h0, (_p, _n, t) => [t[0] * T.hide[0], t[1] * T.hide[1], t[2] * T.hide[2]]);
    const S: Cover = {
      cx: TS.cx, cz: TS.cz, pt: (s, a, out) => domeM(a, s, out),
      n: (s, a) => norm(sub(domeM(a, s, 1), [TS.cx, domeM(a, s)[1] * 0.75, TS.cz])),
    };
    T.shag(C, L, S, seed, { rows: 9, from: 0.33, reach: 0.34, slope: 5.4 });
    T.cloth(O, C, L, S, 11, 0.56, 0.9, seed);
  }
  // Lashing ties where the hides meet the hoops.
  if (L.lod <= 1)
    for (let k = 0; k < ribs; k++) {
      const a = doorA + 0.32 + (k / ribs) * Math.PI * 2;
      for (const m of [0.35, 0.66]) {
        O.begin('hide tie', { layer: KL.rope, kind: KIND.solid, tIn: 0.97 });
        lashing(O, domeM(a, m, 0.12), [0, 1, 0], 0.05, 0.08, L.sides);
      }
    }
  // The door: a short porch frame out of the dome, a dyed hanging painted with a spiral.
  const doorP: V3 = [TS.cx, 0, TS.cz + TS.r + 0.25];
  if (T) T.front(O, C, L, add(doorP, [0, 0, 0.2]), { emblem: 1.25, deep: 0.9 }, seed);
  else doorway(O, C, L, seed, doorP, [0, 0, 1], { postTop: DOOR_H + 0.3, lintelHalf: 0.85 });
  if (L.lod <= 2)
    for (const s of [-1, 1]) {
      O.begin('porch side', { layer: KL.hide, kind: KIND.painted, tIn: 0.9, tint: [0.95, 0.86, 0.72] });
      const a: V3 = [doorP[0] + s * 0.58, 0, doorP[2] + 0.02], b = domePoint(doorA + s * (gap + 0.14), 0, 0.06);
      surface(O, 3, 2, false, (ri, c) => {
        const p = lerp3(a, b, c);
        const y = [-0.04, 1.0, DOOR_H + 0.12][ri];
        return { p: [p[0], y, p[2]], u: c * 0.6, v: y };
      }, (p) => [TS.cx, p[1], TS.cz], (_ri, c) => lerp3(a, b, c));
    }
  // Step 108: a dyed skirt over the dome's top, the tribe's sign at the front and back, a tall banner.
  if (!T) roofSkirt(O, L, 1.0, 7, 0.6, 0.86, 12, [TS.cx, 1.5, TS.cz], (s, a) => domeM(a, s, 0.13));
  if (!T) for (const at of [doorA, doorA + Math.PI]) {
    const h = TS.h * 0.3;
    signCloth(O, 'roof sign', 1.005, 1, L.lod >= 2 ? 2 : 6, L.lod >= 2 ? 2 : 6, 0, (p) => [TS.cx, p[1] - 0.5, TS.cz],
      (x, y) => { const yy = TS.h * 0.6 + y * h; return domePoint(at - ((x - 0.5) * 1.6) / Math.max(0.4, domeR(yy)), yy, 0.16); });
  }
  if (T) T.banner(O, C, L, [-3.6, 0, 3.8], 5.0, seed + 970);
  else tribeBanner(O, C, L, seed + 970, [-3.6, 0, 3.9], [0, 0, 1], { h: 5.0, w: 1.0, drop: 2.2 });
  // The ring of carved poles round the house (open at the door), feathers and dyed bands on each, strings of bone
  // beads swagged between them.
  const nPoles = 8;
  const poleTops: V3[] = [];
  const poleAt: V3[] = [];
  for (let k = 0; k < nPoles; k++) {
    const a = doorA + 0.55 + (k / (nPoles - 1)) * (Math.PI * 2 - 1.1);
    const p: V3 = [TS.cx + Math.cos(a) * TS.poleR, 0, TS.cz + Math.sin(a) * TS.poleR * 0.97];
    const h = 2.55 + r() * 0.35;
    poleAt.push(p);
    poleTops.push(add(p, [0, h, 0]));
    O.begin(`carved pole ${k}`, { layer: KL.carved, kind: KIND.carved, tIn: 1.0 + k * 0.002, grounded: true, sink: 0.3, tint: [0.95, 0.86, 0.74] });
    pole(O, add(p, [0, -0.3, 0]), add(p, [0, h, 0]), 0.15, 0.13, seed + 300 + k, L.sides + 2, L.lod >= 2 ? 2 : 4, 0.0, true);
    if (L.lod <= 2) {
      // A carved face near the top (brow, nose) and a rounded cap.
      const inward = norm([TS.cx - p[0], 0, TS.cz - p[2]]);
      O.begin('pole face', { layer: KL.carved, kind: KIND.carved, tIn: 1.0 + k * 0.002, tint: [0.9, 0.8, 0.68] });
      stone(O, add(add(p, [0, h - 0.42, 0]), mul(inward, -0.08)), 0.15, 0.22, 0.14, seed + 320 + k, L.lod === 0 ? 1 : 0, Math.atan2(inward[0], inward[2]));
      O.begin('pole cap', { layer: KL.carved, kind: KIND.carved, tIn: 1.0 + k * 0.002 });
      lathe(O, add(p, [0, h - 0.05, 0]), [[0.14, 0], [0.17, 0.07], [0.12, 0.16], [0.02, 0.2]], L.seg(10), p);
      T?.cap(O, C, L, add(p, [0, h + 0.06, 0]), 0.17, 1.01, seed + 330 + k);
      clothBand(C, add(p, [0, h - 0.85, 0]), [0, 1, 0], 0.16, 0.14, L.sides + 2, 1.01);
      clothBand(C, add(p, [0, 0.9, 0]), [0, 1, 0], 0.16, 0.1, L.sides + 2, 1.01);
    }
    if (L.lod <= 1) feathers(C, add(p, [0, h - 0.95, 0]), L.lod === 0 ? 4 : 2, 0.42, seed + 340 + k, L, 1.02);
  }
  if (L.lod <= 1)
    for (let k = 0; k < nPoles - 1; k++) {
      const a = add(poleTops[k], [0, -0.55, 0]), b = add(poleTops[k + 1], [0, -0.55, 0]);
      const pts: V3[] = [];
      const n = 10;
      for (let q = 0; q <= n; q++) {
        const t = q / n;
        pts.push(add(lerp3(a, b, t), [0, -0.5 * Math.sin(t * Math.PI), 0]));
      }
      O.begin('bead string', { layer: KL.rope, kind: KIND.solid, tIn: 1.02 });
      tube(O, pts, pts.map(() => 0.008), 3, a);
      if (L.lod === 0) {
        O.begin('bone beads', { layer: KL.daub, kind: KIND.solid, tIn: 1.025, tint: [1.4, 1.34, 1.18] });
        for (let q = 1; q < n * 2; q++) {
          const t = q / (n * 2);
          const p = add(lerp3(a, b, t), [0, -0.5 * Math.sin(t * Math.PI) - 0.04, 0]);
          tube(O, [add(p, [0, 0.03, 0]), add(p, [0, -0.06, 0])], [0.014, 0.008], 3, p);
        }
      }
    }
  // The big hide drum by the door on its stand, its head painted; incense in a bowl on a stone.
  const dr: V3 = [1.65, 0, TS.cz + TS.r + 0.95];
  if (L.lod <= 2) {
    const ax = norm([0.45, 0.1, 1]);
    const cc = add(dr, [0, 0.95, 0]);
    for (const [k, off] of ([[0, [-0.42, 0, -0.3]], [1, [0.42, 0, -0.3]], [2, [-0.42, 0, 0.3]], [3, [0.42, 0, 0.3]]] as [number, V3][])) {
      O.begin('drum stand leg', { layer: KL.wood, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.1 });
      pole(O, add(add(dr, off), [0, -0.1, 0]), add(cc, mul(off, 0.4)), 0.035, 0.03, seed + 400 + k, Math.max(3, L.sides - 2), 2, 0.02);
    }
    O.begin('drum body', { layer: KL.hide, kind: KIND.solid, tIn: 1.004, tint: [0.75, 0.62, 0.5] });
    const a0 = sub(cc, mul(ax, 0.2)), a1 = add(cc, mul(ax, 0.2));
    tube(O, [a0, cc, a1], [0.6, 0.62, 0.6], L.seg(18), cc);
    O.begin('drum head', { layer: KL.hide, kind: KIND.painted, tIn: 1.006, tint: [1.12, 1.04, 0.88] });
    const e1 = norm(cross([0, 1, 0], ax)), e2 = cross(ax, e1);
    for (const [s, at] of [[1, a1], [-1, a0]] as const)
      surface(O, 3, L.seg(18), true, (ri, c) => {
        const a = (c / L.seg(18)) * Math.PI * 2;
        const k = [0, 0.32, 0.6][ri];
        return { p: add(add(at, mul(ax, s * 0.005)), add(mul(e1, Math.cos(a) * k), mul(e2, Math.sin(a) * k))), u: 0.85 + Math.cos(a) * k, v: 0.85 + Math.sin(a) * k };
      }, (p) => sub(p, mul(ax, s)), () => at);
    if (L.lod <= 1) {
      O.begin('drum lacing', { layer: KL.rope, kind: KIND.solid, tIn: 1.008 });
      for (const at of [a0, a1]) {
        const pts: V3[] = [];
        for (let q = 0; q <= 16; q++) {
          const a = (q / 16) * Math.PI * 2;
          pts.push(add(at, add(mul(e1, Math.cos(a) * 0.61), mul(e2, Math.sin(a) * 0.61))));
        }
        tube(O, pts, pts.map(() => 0.02), 3, at);
      }
    }
  }
  const ins: V3 = [2.55, 0, TS.cz + TS.r + 0.35];
  if (L.lod <= 2) {
    O.begin('incense stone', { layer: KL.stone, kind: KIND.solid, tIn: 1.0, grounded: true, sink: 0.08 });
    stone(O, add(ins, [0, 0.08, 0]), 0.24, 0.16, 0.22, seed + 450, L.lod <= 1 ? 1 : 0, 0.4);
    pot(O, add(ins, [0.05, 0, 0.32]), 0.16, 0.15, seed + 451, 1.01, L.seg(14));
    O.begin('incense embers', { layer: KL.stone, kind: KIND.ember, tIn: 1.012, tint: [0.25, 0.2, 0.18] });
    surface(O, 2, 8, true, (ri, c) => {
      const a = (c / 8) * Math.PI * 2;
      return { p: add(ins, [0.05 + Math.cos(a) * 0.08 * ri, 0.145, 0.32 + Math.sin(a) * 0.08 * ri]), u: a, v: ri };
    }, (p) => [p[0], p[1] - 1, p[2]], () => ins);
    trample(D, L, seed, TS.cx, TS.cz + 0.3, 4.2, 4.1, 0.55);
    groundDecals(D, W, 0.2, L, seed);
  }
  // Fire: flames over the hides.
  const fl: { p: V3; spread: number }[] = [];
  for (let k = 0; k < 50; k++) {
    const a = r() * Math.PI * 2, m = 0.08 + r() * 0.85;
    fl.push({ p: domeM(a, m, 0.14), spread: Math.min(1, (Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) / Math.PI) * 0.75 + (1 - m) * 0.25) });
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [add(ins, [0.05, -1.0, 0.32])], smokeK: [0.3], flames: fl, hearth: [doorP[0], 1.0, doorP[2] + 0.8] };
}

// ---------------------------------------------------------------- the Shade lodge

const SH = { cz: -0.45, rx: 2.55, rz: 2.15, floor: -1.0, doorZ: 2.05 };

export function buildShadeLodge(L: LodOpts, seed: number, T?: Dress): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const doorA = Math.PI / 2;
  const fy = SH.floor;
  plotStakes(O, L, seed, [[-4.3, 0, -4.3], [-4.3, 0, 4.3], [4.3, 0, 4.3], [4.3, 0, -4.3]]);
  // Footings (digging, 0 - 20 %): the corner posts set in the pit floor, the ramp's retaining logs.
  const corner: V3[] = [[-2.1, 0, SH.cz - 1.7], [2.1, 0, SH.cz - 1.7], [2.1, 0, SH.cz + 1.75], [-2.1, 0, SH.cz + 1.75]];
  corner.forEach((p, k) => {
    O.begin(`pit post ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.04 + 0.03 * k, grounded: true, sink: 0.25, tint: [0.85, 0.78, 0.7] });
    pole(O, [p[0], fy - 0.25, p[2]], [p[0], 1.05, p[2]], 0.11, 0.095, seed + 10 + k, L.sides, 3, 0.03);
  });
  for (const s of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      O.begin(`ramp log ${s} ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.15 + 0.02 * k, grounded: true, sink: 0.12, tint: [0.7, 0.62, 0.55] });
      const a: V3 = [s * 0.78, fy + 0.12 + k * 0.22, SH.doorZ + 0.1], b: V3 = [s * 0.82, -0.25 + k * 0.2, 4.15];
      tube(O, [a, lerp3(a, b, 0.5), b], [0.11, 0.115, 0.1], L.sides, a, true, 1, 0.12, seed + 30 + k + s);
    }
  }
  // Frame (20 - 50 %): the ridge beam and the roof poles from the pit's edge up to it.
  O.begin('ridge beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.22 });
  pole(O, [0, 1.12, SH.cz - 2.0], [0, 1.12, SH.cz + 2.05], 0.12, 0.11, seed + 40, L.sides, 4, 0.02);
  for (const z of [SH.cz - 1.7, SH.cz + 1.75]) {
    O.begin('tie beam', { layer: KL.wood, kind: KIND.solid, tIn: 0.25 });
    pole(O, [-2.2, 1.0, z], [2.2, 1.0, z], 0.1, 0.09, seed + 41 + z, L.sides, 3, 0.02);
  }
  const nPoles = L.lod >= 2 ? 6 : 11;
  for (let k = 0; k < nPoles; k++) {
    const z = SH.cz - 2.1 + (4.2 * k) / (nPoles - 1);
    for (const s of [-1, 1]) {
      O.begin(`roof pole ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.28 + (0.2 * k) / nPoles, tint: [0.85, 0.78, 0.7] });
      tube(O, [[s * 3.0, -0.55, z], [s * 1.6, 0.55, z], [0, 1.25, z]], [0.06, 0.055, 0.05], Math.max(3, L.sides - 2), [s * 3.0, -0.55, z]);
    }
  }
  // Walls (50 - 74 %): a lining of logs round the pit's edge, under the roof poles.
  for (let row = 0; row < 3; row++) {
    const pts: V3[] = [];
    const n = L.seg(24);
    for (let k = 0; k <= n; k++) {
      const a = doorA + 0.42 + ((Math.PI * 2 - 0.84) * k) / n;
      pts.push([Math.cos(a) * SH.rx, fy + 0.14 + row * 0.26, SH.cz + Math.sin(a) * SH.rz]);
    }
    O.begin(`pit lining ${row}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.52 + row * 0.07, tint: [0.72, 0.64, 0.56] });
    tube(O, pts, pts.map(() => 0.12), Math.max(3, L.sides - 1), pts[0]);
  }
  // Roof (75 - 97 %): turf over the poles, a low mound sunk into the ground; long grass hangs from its courses.
  const R: RoofSpec = { cx: 0, cz: SH.cz, ax: 3.55, az: 3.2, n: 2.4, ye: -0.62, top: 1.9, topX: 0.25, topZ: 0.45, doorLift: 1.6, doorA, doorW: 0.34, kp: 1, yp: 1, round: 0.95, lumps: 0.16, seed };
  const ignite = -Math.PI / 2;
  thatchRoof(O, C, R, { courses: [7, 5, 3, 0][L.lod], segs: L.seg(56), shellRows: [8, 6, 4, 3][L.lod], t0: 0.75, t1: 0.97, seed, rim: false, ignite, layer: KL.turf });
  // Step 108: the sly one shows the least: a dyed cloth over the mound's top and a sign on either side.
  if (T) {
    const S = roofCoverOf(R);
    T.shag(C, L, S, seed, { rows: 10, from: 0.2, reach: 0.54, slope: 3.6 });
    T.cloth(O, C, L, S, 9, 0.62, 1, seed);
    T.banner(O, C, L, [-3.6, 0, 3.6], 3.4, seed + 970);
  } else roundRoofColours(O, L, R, 1.0, { s0: 0.76, s1: 0.97, out: 0.14, sign: 1.3, signS: 0.52, signAt: [0, Math.PI] });
  // The doorway at the bottom of the ramp: posts, a log lintel, the dark inside, a tattered hanging.
  const doorP: V3 = [0, 0, SH.doorZ];
  if (T) T.front(O, C, L, [0, fy, SH.doorZ + 0.2], { emblem: 1.05, deep: 0.9 }, seed);
  else doorway(O, C, L, seed, doorP, [0, 0, 1], { postTop: fy + DOOR_H + 0.2, lintelHalf: 0.95, floorY: fy, postR: 0.1, noThreshold: true, hanging: 'tattered' });
  // Earth faces either side of the door, under the turf (the pit's cut sides).
  for (const s of [-1, 1]) {
    O.begin('door cheek', { layer: KL.turf, kind: KIND.solid, tIn: 0.8, tint: [0.5, 0.46, 0.38] });
    surface(O, 3, 3, false, (ri, c) => {
      const x = s * (0.58 + c * 0.3), y = [fy - 0.05, fy + 0.9, fy + DOOR_H + 0.35][ri];
      return { p: [x, y, SH.doorZ - 0.1 - c * 0.25], u: x, v: y };
    }, (p) => [0, p[1], p[2] - 2], (_ri, c) => [s * (0.58 + c * 0.3), fy, SH.doorZ]);
  }
  // Finished: herbs drying from the lintel, a small skull charm, brambles and grass tussocks over the mound's edges.
  if (L.lod <= 2 && !T) {
    const lt: V3 = [0, fy + DOOR_H + 0.08, SH.doorZ + 0.12];
    for (const [k, x] of [[0, 0.62], [1, 0.78], [2, -0.66]] as const) {
      C.begin(`herb bundle ${k}`, { layer: KL.hide, kind: KIND.hide, tIn: 1.01 + k * 0.003, tint: [0.42, 0.5, 0.26] });
      panel(C, add(lt, [x - 0.05, -0.02, 0.03]), add(lt, [x + 0.05, -0.02, 0.03]), 0.5, 1, 3, 0.02, 0.02, seed + 60 + k, [0, 0, 1]);
      O.begin('herb tie', { layer: KL.rope, kind: KIND.solid, tIn: 1.012 });
      lashing(O, add(lt, [x, -0.06, 0.03]), [0, 1, 0], 0.035, 0.06, 4);
    }
    skull(O, add(lt, [-0.88, -0.32, 0.08]), [0, 0, 1], 0.32, 1.02, 0);
    O.begin('charm cord', { layer: KL.rope, kind: KIND.solid, tIn: 1.02 });
    tube(O, [add(lt, [-0.88, 0, 0.06]), add(lt, [-0.88, -0.25, 0.08])], [0.008, 0.008], 3, lt);
  }
  if (L.lod <= 2) {
    // Brambles: thorny arching canes over the mound's edges (dark red-brown), a few berries.
    const nB = L.lod >= 2 ? 5 : 9;
    for (let k = 0; k < nB; k++) {
      const a = doorA + 0.7 + ((Math.PI * 2 - 1.4) * (k + r() * 0.5)) / nB;
      const base = roofPoint(R, 0.02, a, 0.05);
      const d = norm([Math.cos(a), 0, Math.sin(a)]);
      for (let c = 0; c < (L.lod >= 1 ? 2 : 3); c++) {
        const side = norm(cross([0, 1, 0], d));
        const sw = (r() - 0.5) * 1.2;
        const p0 = add(add(base, mul(d, 0.25)), mul(side, sw * 0.4));
        const p1 = add(add(add(base, mul(d, -0.4)), mul(side, sw)), [0, 0.65 + r() * 0.35, 0]);
        const p2 = add(add(add(base, mul(d, -1.1)), mul(side, sw * 1.6)), [0, 0.35 + r() * 0.3, 0]);
        O.begin('bramble cane', { layer: KL.wood, kind: KIND.solid, tIn: 1.0, grounded: true, tint: [0.42, 0.24, 0.18] });
        tube(O, [add(p0, [0, -0.15, 0]), p1, p2], [0.018, 0.015, 0.008], 3, p0);
        if (L.lod === 0) {
          O.begin('berries', { layer: KL.daub, kind: KIND.solid, tIn: 1.01, tint: [0.35, 0.06, 0.08] });
          for (let q = 0; q < 3; q++) stone(O, add(lerp3(p1, p2, 0.3 + q * 0.2), [0, -0.04, 0]), 0.025, 0.025, 0.025, seed + 90 + k * 5 + q, 0, 0);
        }
      }
    }
    // Tussocks of long grass round the mound's foot and the ramp's top (little turf roofs of their own).
    const tus: V3[] = [[-1.4, 0, 3.6], [1.45, 0, 3.75], [-3.4, 0, 1.4], [3.3, 0, 1.6], [-3.3, 0, -2.2], [3.2, 0, -2.6], [0.2, 0, -3.9], [-2.0, 0, -3.7],
      [2.1, 0, -3.6], [-3.7, 0, -0.4], [3.75, 0, -0.5], [-2.6, 0, 2.6], [2.6, 0, 2.7], [-1.0, 0, -4.0]];
    tus.slice(0, L.lod >= 1 ? 6 : 14).forEach((p, k) => {
      // Low, wide and lumpy, so they read as clumps of grass hugging the mound rather than domes or little stacks.
      const T: RoofSpec = { cx: p[0], cz: p[2], ax: 0.5 + r() * 0.2, az: 0.46 + r() * 0.2, n: 2, ye: -0.12, top: 0.3 + r() * 0.12, topX: 0.05, topZ: 0.05, doorLift: 0, doorA: 0, doorW: 1, kp: 1, yp: 1, round: 0.35, lumps: 0.14, seed: seed + 120 + k };
      thatchRoof(O, C, T, { courses: L.lod === 0 ? 3 : 2, segs: L.seg(16), shellRows: 2, t0: 1.0, t1: 1.02, seed: seed + 130 + k, rim: false, ignite: 0, layer: KL.turf });
    });
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames: flamesOn(R, 40, seed, ignite), hearth: [0, fy + 1.0, SH.doorZ + 0.9] };
}

// ---------------------------------------------------------------- step 14d: the Watch Tower

/** Watch Tower: the platform's height and half width, the legs' foot and top half spread (local m, 2 x 2-cell plot). */
export const TW = { deck: 4.6, half: 1.35, foot: 1.75, top: 1.2, rail: 1.05 } as const;

/**
 * Step 14d: the Watch Tower (R3-6): four splayed log legs on footing stones, X-braced and lashed, a plank platform
 * about 4.6 m up with a parapet of posts and rails hung with painted hides, a ladder up the front, a dyed banner on a
 * pole at one corner. Stages: footings 0-20 %, legs and braces 20-50 %, the platform 50-75 %, the parapet and ladder
 * 75-100 %, finishing touches (banner, charms) after. The warrior posted on it stands on the deck (y = TW.deck).
 */
export function buildTower(L: LodOpts, seed: number, T?: Dress, post?: { plot: number; more: (O: Builder, C: Builder, D: Builder) => void }): HutModel {
  const parts: PartInfo[] = [];
  const O = new Builder(parts), C = new Builder(parts), D = new Builder(parts);
  const r = rng(seed);
  const { deck, half, foot, top, rail } = TW;
  // (A Storehouse's lookout is one too: no plot and no banner of its own.)
  const e = post?.plot ?? 2.8;
  if (e) plotStakes(O, L, seed, [[-e, 0, -e], [-e, 0, e], [e, 0, e], [e, 0, -e]]);
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  // Footings (0 - 20 %): a ring of stones round each leg's foot.
  corners.forEach(([sx, sz], k) => {
    if (T) return T.foot(O, L, [sx * foot, 0, sz * foot], 0.78, 0.5, 0.03 + 0.035 * k, seed + 10 + k * 7);
    O.begin(`footing stones ${k}`, { layer: KL.stone, kind: KIND.solid, tIn: 0.03 + 0.035 * k, grounded: true, sink: 0.1 });
    for (let q = 0; q < (L.lod >= 2 ? 2 : 4); q++) {
      const a = (q / 4) * Math.PI * 2 + r() * 0.6;
      stone(O, [sx * foot + Math.cos(a) * 0.36, -0.02, sz * foot + Math.sin(a) * 0.36], 0.2 + r() * 0.08, 0.15 + r() * 0.06, 0.18 + r() * 0.08, seed + 10 + k * 4 + q, L.lod >= 2 ? 0 : 1, r() * 3);
    }
  });
  // Legs (20 - 38 %): four splayed logs from the footings to above the deck (the parapet's corner posts).
  const legAt = (sx: number, sz: number, y: number): V3 => {
    const t = y / deck;
    const s = foot + (top - foot) * t;
    return [sx * s, y, sz * s];
  };
  corners.forEach(([sx, sz], k) => {
    O.begin(`leg ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.21 + 0.04 * k, grounded: true, sink: 0.3, tint: [0.9, 0.84, 0.76] });
    // (A tribe's front legs run on up to carry its skull or head over the ladder.)
    pole(O, legAt(sx, sz, -0.3), T && sz > 0 ? add(legAt(sx, sz, deck + rail), [0, 1.45, 0]) : legAt(sx, sz, deck + rail + 0.15), 0.17, 0.12, seed + 20 + k, L.sides, L.lod >= 2 ? 3 : 5, 0.025, true);
  });
  // Braces (38 - 50 %): an X on each side at two heights, lashed where they cross the legs.
  const sides: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0]];
  sides.forEach(([a, b], k) => {
    for (const [y0, y1] of [[0.45, 2.35], [2.35, 4.25]]) {
      const [ax, az] = corners[a], [bx, bz] = corners[b];
      O.begin(`brace ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.38 + 0.015 * k + (y0 > 1 ? 0.05 : 0), tint: [0.88, 0.8, 0.72] });
      pole(O, legAt(ax, az, y0), legAt(bx, bz, y1), 0.075, 0.07, seed + 40 + k * 3 + y0, Math.max(3, L.sides - 1), 3, 0.03);
      pole(O, legAt(bx, bz, y0), legAt(ax, az, y1), 0.075, 0.07, seed + 41 + k * 3 + y0, Math.max(3, L.sides - 1), 3, 0.03);
      if (L.lod <= 1) {
        O.begin(`brace lashing ${k}`, { layer: KL.rope, kind: KIND.solid, tIn: 0.48 });
        for (const [c, y] of [[a, y0], [b, y1], [b, y0], [a, y1]] as const) lashing(O, legAt(corners[c][0], corners[c][1], y), [0, 1, 0], 0.16, 0.16, L.sides + 1);
      }
    }
  });
  // Platform (50 - 75 %): two bearers, joists across, then planks (split logs) laid side by side.
  for (const s of [-1, 1]) {
    O.begin('deck bearer', { layer: KL.wood, kind: KIND.solid, tIn: 0.51 });
    pole(O, [-half - 0.25, deck - 0.2, s * (half - 0.05)], [half + 0.25, deck - 0.2, s * (half - 0.05)], 0.12, 0.11, seed + 60 + s, L.sides, 3, 0.02);
  }
  const nJ = L.lod >= 2 ? 3 : 5;
  for (let k = 0; k < nJ; k++) {
    const x = -half + 0.1 + ((2 * half - 0.2) * k) / (nJ - 1);
    O.begin('deck joist', { layer: KL.wood, kind: KIND.solid, tIn: 0.55 + 0.01 * k });
    pole(O, [x, deck - 0.08, -half - 0.2], [x, deck - 0.08, half + 0.2], 0.07, 0.065, seed + 70 + k, Math.max(3, L.sides - 1), 2, 0.02);
  }
  const nP = L.lod >= 2 ? 8 : 15;
  for (let k = 0; k < nP; k++) {
    const z = -half + ((2 * half) * (k + 0.5)) / nP;
    O.begin(`deck plank ${k}`, { layer: KL.pinebark, kind: KIND.solid, tIn: 0.6 + (0.14 * k) / nP, tint: [0.78 + r() * 0.1, 0.7 + r() * 0.08, 0.6] });
    const w = (2 * half) / nP * 0.55;
    tube(O, [[-half - 0.1 - r() * 0.1, deck, z], [0, deck + 0.01, z], [half + 0.1 + r() * 0.1, deck, z]], [w, w, w], 4, [0, deck, z], true, 1, 0.05, seed + 80 + k);
  }
  // Parapet and ladder (75 - 100 %): rails between the corner posts at two heights, painted hides on three sides,
  // a ladder up the front with lashed rungs.
  corners.forEach(([ax, az], k) => {
    const [bx, bz] = corners[(k + 1) % 4];
    for (const y of [deck + 0.5, deck + rail]) {
      O.begin(`parapet rail ${k}`, { layer: KL.wood, kind: KIND.solid, tIn: 0.76 + 0.02 * k + (y > deck + 0.6 ? 0.04 : 0) });
      pole(O, legAt(ax, az, y), legAt(bx, bz, y), 0.055, 0.05, seed + 100 + k + y, Math.max(3, L.sides - 2), 2, 0.02);
    }
    // Hides on every side but the ladder's (front, +z).
    const front = az > 0 && bz > 0;
    if (!front) {
      const tl = legAt(ax, az, deck + rail - 0.02), tr = legAt(bx, bz, deck + rail - 0.02);
      const out: V3 = norm([(ax + bx) / 2, 0, (az + bz) / 2]);
      C.begin(`parapet hide ${k}`, { layer: KL.hide, kind: KIND.hide, tIn: 0.86 + 0.02 * k, tint: T ? T.hide : [0.92, 0.84, 0.7] });
      panel(C, add(tl, mul(out, 0.07)), add(tr, mul(out, 0.07)), rail - 0.15, L.lod >= 2 ? 2 : 4, L.lod >= 2 ? 1 : 2, 0.05, 0.02, seed + 110 + k, out);
    }
  });
  const ladZ0 = foot + 0.75, ladZ1 = half + 0.05;
  for (const s of [-1, 1]) {
    O.begin('ladder rail', { layer: KL.wood, kind: KIND.solid, tIn: 0.8, grounded: true, sink: 0.1 });
    pole(O, [s * 0.32, -0.1, ladZ0], [s * 0.3, deck + 0.7, ladZ1], 0.05, 0.045, seed + 130 + s, Math.max(3, L.sides - 2), 3, 0.015);
  }
  const nR = L.lod >= 2 ? 6 : 12;
  for (let k = 0; k < nR; k++) {
    const t = (k + 0.6) / (nR + 0.5);
    const y = -0.1 + (deck + 0.8) * t, z = ladZ0 + (ladZ1 - ladZ0) * t;
    O.begin('ladder rung', { layer: KL.wood, kind: KIND.solid, tIn: 0.84 + (0.1 * k) / nR });
    pole(O, [-0.36, y, z], [0.36, y, z], 0.03, 0.03, seed + 140 + k, Math.max(3, L.sides - 3), 1, 0);
  }
  // Finished: the banner pole at the back corner with a dyed banner, a few feather charms hanging from the rails.
  const bp = legAt(-1, -1, deck + rail + 0.1);
  if (T) {
    if (!post) T.banner(O, C, L, [bp[0] + 0.1, 0, bp[2] + 0.1], bp[1] + 3.0, seed + 150, bp[1] - 0.6);
    const gx = legAt(1, 1, deck + rail)[0], gy = deck + rail + 1.3;
    O.begin('gate bar', { layer: KL.wood, kind: KIND.solid, tIn: 0.99 });
    pole(O, [-gx - 0.4, gy, gx], [gx + 0.4, gy, gx], 0.09, 0.085, seed + 155, L.sides, 3, 0.02, true);
    T.emblem(O, C, L, [0, gy + 0.18, gx + 0.14], 1.05, 0.15, 1.02, seed);
    // Its cloth over the parapet's closed sides, and locks hanging all round the deck.
    for (const [sx, sz] of [[0, -1], [1, 0], [-1, 0]] as const) {
      const out: V3 = [sx, 0, sz], side = norm(cross([0, 1, 0], out)), at = gx + 0.17, e = half + 0.24;
      for (const s of [-0.5, 0.5]) T.hang(C, L, 'skirt', add(add(mul(out, at), mul(side, s * 1.1)), [0, deck + rail + 0.04, 0]), out, 1.1, 0.95);
      T.fringe(C, L, (u) => add(add(mul(out, e), mul(side, (u - 0.5) * 2 * e)), [0, deck + 0.06, 0]), 2 * e, out, 0.55, seed + 3 * sx + sz);
    }
    for (const s of [-1, 1]) T.fringe(C, L, (u) => [s * (0.45 + 1.1 * u), deck + 0.06, half + 0.24], 1.1, [0, 0, 1], 0.55, seed + 20 + s);
  } else if (!post) tribeBanner(O, C, L, seed + 150, [bp[0] + 0.1, 0, bp[2] + 0.1], [0, 0, 1], { h: bp[1] + 3.0, w: 1.0, drop: 2.0, tIn: 1.0, foot: bp[1] - 0.9 });
  // Step 108: the tribe's sign hung over the parapet hides on the three closed sides.
  if (!T) for (const [sx, sz] of [[0, -1], [1, 0], [-1, 0]] as const) {
    const out: V3 = [sx, 0, sz], side = norm(cross([0, 1, 0], out));
    const at = Math.abs(legAt(1, 1, deck + rail)[0]) + 0.16;
    signCloth(C, 'parapet sign', 1.01, 1.1, L.lod >= 2 ? 1 : 3, L.lod >= 2 ? 1 : 3, 0.25, (p) => sub(p, out),
      (x, y) => add(add(mul(out, at), mul(side, (x - 0.5) * 1.05)), [0, deck + rail - 1.15 + y * 1.15, 0]));
  }
  if (L.lod <= 1) {
    for (let k = 0; k < 3; k++) {
      const p = legAt([-1, 1, 1][k], [1, -1, 1][k], deck + 0.48);
      feathers(C, add(p, [0, -0.05, 0]), 2, 0.22, seed + 160 + k, L, 1.02);
    }
    clothBand(C, legAt(1, 1, deck + rail + 0.05), [0, 1, 0], 0.14, 0.12, L.sides + 1, 1.01);
    clothBand(C, legAt(-1, 1, deck + rail + 0.05), [0, 1, 0], 0.14, 0.12, L.sides + 1, 1.01);
  }
  post?.more(O, C, D);
  // Ground: a trampled ring round the foot of the tower.
  if (e) trample(D, L, seed, 0, 0.6, 2.6, 2.9, 0.8);
  // Flames when it burns: on the hides and the deck.
  const flames: { p: V3; spread: number }[] = [];
  for (let k = 0; k < 24; k++) {
    const a = r() * Math.PI * 2, s = r();
    const y = deck + (r() < 0.5 ? 0.1 : 0.3 + r() * 0.7);
    flames.push({ p: [Math.cos(a) * half * s, y, Math.sin(a) * half * s], spread: Math.min(1, s * 0.6 + r() * 0.4) });
  }
  return { opaque: O.build(), cutout: C.build(), decal: D.build(), parts, smoke: [], flames, hearth: [0, deck + 0.5, 0] };
}
