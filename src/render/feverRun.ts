/**
 * Wasting Fever: what happens when, in seconds from the moment the cloud lands (before it, the spirit is on its way).
 * Pure, tested (feverLook.test.ts). The rules' own times (src/sim/spells.ts LAND.sick): the cloud hangs 5 s, a
 * sickness lasts 40 s.
 */
export const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

/** She blows this long before it lands; the spirit has gone this long after; the withered patch lives this long, then heals. */
export const FLIGHT_S = 0.9, SPIRIT_GONE = 2.9, PATCH_S = 40, HEAL_S = 7;
/** How long the spores take from one of the sick to the next, and how long someone's last breath of dust shows. */
export const PASS_S = 1.15, LAST_BREATH_S = 1.6;

/** The sick cough in fits of three, each person by their own clock (ticks), so that what is seen and heard goes together. */
export const COUGH_EVERY = 34, COUGHS: readonly number[] = [0, 0.33, 0.68];
/** Which fit someone is in or past, the tick it began, and (with a part of a tick) the seconds since. */
export const coughFit = (tick: number, id: number): number => Math.floor((tick + id * 13) / COUGH_EVERY);
export const coughTick = (fit: number, id: number): number => fit * COUGH_EVERY - id * 13;
export const coughAt = (tick: number, id: number): number => (tick - coughTick(coughFit(tick, id), id)) / 10;

/** The plague spirit: how far its face has gathered out of the dust, its mouth open, its breath, how far it has blown apart. */
export function spiritAt(t: number): { form: number; jaw: number; breath: number; apart: number } | null {
  if (t < -FLIGHT_S || t > SPIRIT_GONE) return null;
  return {
    form: smooth(-FLIGHT_S, -0.1, t),
    jaw: smooth(-0.25, 0.3, t) * (1 - 0.6 * smooth(1.5, 2.1, t)),
    breath: smooth(-0.05, 0.25, t) * (1 - smooth(1.4, 1.9, t)),
    apart: smooth(1.5, SPIRIT_GONE, t),
  };
}

/** The ground: how far out it has withered (of the circle), and how withered it is (heals at the end). */
export function blightAt(t: number): { out: number; there: number } {
  return { out: 0.12 + 0.88 * smooth(0, 3.4, t), there: smooth(0.05, 0.8, t) * (1 - smooth(PATCH_S, PATCH_S + HEAL_S, t)) };
}

/** The low murk: how far it has rolled out, how thick it is (left: seconds the rules' cloud still hangs). */
export function murkAt(t: number, left: number): { out: number; thick: number } {
  return { out: smooth(-0.1, 1.5, t), thick: smooth(0, 0.7, t) * smooth(-1.6, 1.2, left) };
}

/** A mushroom at d (0 the middle .. 1 the edge) with its own chance: how far grown (a little over 1 as it springs), how far shrivelled. */
export function shroomAt(t: number, d: number, own: number): { grown: number; dead: number } {
  const born = 0.7 + d * 2.4 + own * 1.1, x = Math.min(1, Math.max(0, (t - born) / 1.25)), k = 1 - x;
  return { grown: x <= 0 ? 0 : 1 - k * k * k * Math.cos(x * 7), dead: smooth(PATCH_S - 5 + own * 4, PATCH_S + own * 4.5, t) };
}
