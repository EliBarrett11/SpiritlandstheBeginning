/**
 * Whirlwind's times and shapes: how the storm forms, how wide it is at each height, when the dancer shows in it and how
 * she stands, how it ends; what colour the land gives it. Lengths in the storm's own metres (a storm at full strength:
 * SIZE 1). Pure.
 */
type P3 = [number, number, number];
export const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How tall it is (m), where her waist is, and how high its cloud hangs. */
export const TALL = 27, WAIST = 9.4, CLOUD_Y = 26.5;
/** The cast's and the storm's: seconds to form, seconds after its end until the last of it has gone. */
export const FORM_S = 1, END_S = 6.5;
/** When (s) the ribbons leave her hand on the way to the target: with the storm's first moment. */
export const RIBBON_S = 0.55;

/** How large it is at strength s (0..1): it draws in as it tires. */
export const sizeAt = (s: number): number => 0.58 + 0.42 * Math.min(1, Math.max(0, s));

/** Half its width at height y; k: how much of the dancer there is (then its foot is her skirt, drawn in at her waist). */
export function radiusAt(y: number, k: number): number {
  const h = Math.max(0, y), storm = 1.25 + 1.9 * Math.exp(-h / 1.5) + 5 * (h / TALL) ** 1.8;
  const below = Math.max(0, 1 - h / WAIST), above = Math.max(0, (h - 13) / (TALL - 13));
  const skirt = 0.8 + 4.5 * below ** 1.2 + 6.2 * above ** 1.25;
  return storm + (skirt - storm) * k;
}

/** Forming, t s after it was cast: how far down the cloud's finger has come and how high the dust has climbed (m), and how much cloud there is. */
export function forming(t: number): { tip: number; rise: number; cloud: number } {
  return { tip: TALL * (1 - smooth(0.25, 0.95, t)) - 0.01, rise: 11 * smooth(0.2, 0.95, t) ** 1.4, cloud: smooth(0, 0.7, t) };
}

/** How much of the dancer there is: t s since the cast, `last` s from the cast to its end, `e` s since the end (0 before). */
export function dancerAt(t: number, last: number, e: number): number {
  if (e > 0) return 1 - smooth(0.9, 2.1, e);
  const from = last - 2.6;
  const show = (a: number, b: number): number => smooth(a, a + 0.9, t) * (1 - smooth(b - 0.9, b, t));
  return Math.max(show(2.1, 5.9), show(8.2, Math.min(12.1, from)), smooth(from, from + 0.9, t));
}

export interface Dancer { chest: P3; head: P3; look: P3; crown: P3; shoulders: [P3, P3]; elbows: [P3, P3]; hands: [P3, P3]; hair: [P3, P3, P3] }
const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** How she stands: `t` s of dance; lift: how far up she looks (a turn); face: which way she looks (turn about the upright, 0 = along z); bow: 0..1. x to her left. */
export function pose(t: number, face: number, bow: number, lift = 0): Dancer {
  const c = Math.cos(face), s = Math.sin(face), own = (x: number, y: number, z: number): P3 => [x * c + z * s, y, z * c - x * s];
  // Her body leans one way and then the other; in the bow it folds forward from the waist.
  const lean = 0.2 * Math.sin(t * 1.15) * (1 - bow), fold = 1.02 * smooth(0, 1, bow), up: P3 = [Math.sin(lean), Math.cos(fold) * Math.cos(lean), Math.sin(fold)];
  const at = (h: number, x = 0, z = 0): P3 => { const l = own(up[0] * h + x * Math.cos(lean), WAIST + up[1] * h - x * Math.sin(lean) - z * Math.sin(fold), up[2] * h + z * Math.cos(fold)); return l; };
  const chest = at(3.7), head = at(7.05, 0, 0.25 + 0.3 * bow), nod = 0.5 * bow - lift * (1 - bow), ahead = own(0, -Math.sin(nod + fold * 0.5), Math.cos(nod + fold * 0.5)), side = own(1, 0, 0);
  const crown = unit([ahead[1] * side[2] - ahead[2] * side[1], ahead[2] * side[0] - ahead[0] * side[2], ahead[0] * side[1] - ahead[1] * side[0]]);
  const shoulders: [P3, P3] = [at(4.75, 1.35), at(4.75, -1.35)], elbows: P3[] = [], hands: P3[] = [];
  for (const k of [1, -1] as const) {
    // One arm sweeps up over her as the other sweeps low and round; in the bow both open wide, then fall.
    const w = Math.sin(t * 1.15 + (k > 0 ? 0 : 2.6)), open = smooth(0, 0.45, bow) * (1 - smooth(0.75, 1, bow));
    const high = (0.35 + 0.95 * w) * (1 - bow) + open * 0.2 - 0.95 * smooth(0.75, 1, bow), swing = 0.5 * Math.sin(t * 1.15 + k) * (1 - bow) + 0.25;
    const a = unit([k * Math.cos(high), Math.sin(high) * 0.9, swing]), b = unit([k * Math.cos(high + 0.75 * (1 - bow)), Math.sin(high + 0.75 * (1 - bow)), swing + 0.45]);
    const from = shoulders[k > 0 ? 0 : 1], e = add(from, own(...a), 2.9);
    elbows.push(e); hands.push(add(e, own(...b), 3));
  }
  // Her hair streams back and round from the turning, and falls forward over her in the bow.
  const drift = Math.sin(t * 1.15 - 0.9), h0 = add(head, own(0.2 * drift, 0.75, -0.75)), h1 = add(h0, own(1.7 * drift, 0.5 - 1.9 * bow, -2.1 + 2.2 * bow)), h2 = add(h1, own(2.1 * drift, -0.5 - 2 * bow, -1.6 + 1.7 * bow));
  return { chest, head, look: unit(ahead), crown, shoulders, elbows: elbows as [P3, P3], hands: hands as [P3, P3], hair: [h0, h1, h2] };
}

/** The end, e s after the rules' last moment: how far she has bowed, how far the storm has come apart, how much cloud is left. */
export function ending(e: number): { bow: number; gone: number; cloud: number; fall: number } {
  return { bow: smooth(0.1, 1.5, e), gone: smooth(0.75, 2.6, e), cloud: 1 - smooth(1.6, 4.2, e), fall: HANG_S };
}
/** How long what flies hangs still in the air after the storm lets go (s). */
export const HANG_S = 0.75;

/** What the land under it gives: dust's colour, a darker one for its depth (linear rgb), and how far it is water. */
export interface Land { dust: P3; deep: P3; water: number; snow: number; grass: number; rock: number }
export interface LandShares { sand: number; snow: number; ash: number; rock: number; red: number }
const C = {
  earth: [0.255, 0.19, 0.12], earthDeep: [0.062, 0.043, 0.027], sand: [0.68, 0.51, 0.31], sandDeep: [0.3, 0.2, 0.11], snow: [0.62, 0.68, 0.75], snowDeep: [0.24, 0.29, 0.36],
  ash: [0.2, 0.19, 0.185], ashDeep: [0.05, 0.047, 0.045], rock: [0.4, 0.38, 0.35], rockDeep: [0.14, 0.13, 0.12], red: [0.42, 0.19, 0.09], redDeep: [0.14, 0.055, 0.028], sea: [0.62, 0.76, 0.8], seaDeep: [0.09, 0.22, 0.27],
} as const;
export function landAt(h: number, w: LandShares): Land {
  const water = 1 - smooth(-0.6, 0.1, h), beach = (1 - smooth(1.4, 2.4, h)) * (1 - w.snow) * (1 - w.ash);
  const out = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], e: readonly number[], f: readonly number[]): P3 => [0, 1, 2].map((i) => {
    let v = a[i];
    for (const [q, k] of [[b, Math.max(w.sand, beach)], [c, w.red], [d, w.rock], [e, w.ash], [f, w.snow]] as const) v += (q[i] - v) * Math.min(1, k);
    return v;
  }) as P3;
  const dust = out(C.earth, C.sand, C.red, C.rock, C.ash, C.snow), deep = out(C.earthDeep, C.sandDeep, C.redDeep, C.rockDeep, C.ashDeep, C.snowDeep);
  for (let i = 0; i < 3; i++) { dust[i] += (C.sea[i] - dust[i]) * water; deep[i] += (C.seaDeep[i] - deep[i]) * water; }
  return { dust, deep, water, snow: w.snow, rock: w.rock, grass: (1 - water) * (1 - Math.min(1, Math.max(w.sand, beach) + w.snow + w.ash + w.rock)) };
}
