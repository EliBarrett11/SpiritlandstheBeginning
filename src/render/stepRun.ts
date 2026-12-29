/**
 * Spirit Step: what happens when (seconds). `t` counts from the moment the rules move them (before it: negative; the cast
 * is CAST_S long). They sink through the water before it, are beneath it on their way, and leap up out of the far pool.
 * Pure numbers, shared by the pools, the river, the reflections and the figures themselves. Graphics only.
 */
export const CAST_S = 2;
/** On their way under the ground. */
export const UNDER_S = 0.6;
/** Until the last trace is gone (the drop has risen, the last footprint has its own time). */
export const STEP_GONE = 6;

export const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const clamp = (x: number): number => Math.min(1, Math.max(0, x));

/** The pool round her: how far its edge is drawn (0..1), how far the water has spread (0..1 of its size), and how much is left of it. */
export function nearPool(t: number): { drawn: number; open: number; there: number } {
  const c = t + CAST_S;
  return { drawn: smooth(0.1, 0.95, c), open: smooth(0.45, 1.4, c) * (1 - smooth(0.3, 1.15, t)), there: smooth(0.4, 0.7, c) * (1 - smooth(1.05, 1.2, t)) };
}
/** The pool where they are going: a drop, an eye, then wide; it closes when the last is out. */
export function farPool(t: number): { drawn: number; open: number; there: number } {
  const c = t + CAST_S, shut = smooth(UNDER_S + 1.15, UNDER_S + 2.35, t);
  return { drawn: smooth(0.9, 1.7, c), open: (0.14 * smooth(0.75, 1.05, c) + 0.86 * smooth(1.2, 2.05, c)) * (1 - shut), there: smooth(0.75, 0.95, c) * (1 - smooth(UNDER_S + 2.2, UNDER_S + 2.4, t)) };
}
/** The last drop of each pool, falling upward: 0..1 of its way, or null. */
export const lastDrop = (t: number, far: boolean): number | null => { const u = (t - (far ? UNDER_S + 2.28 : 1.08)) / 1.05; return u > 0 && u < 1 ? u : null; };

/** The river of stars between them: from and to (0..1 of the way), and how wide (0..1). A thread first, a flood as they go, then it runs dry behind them. */
export function river(t: number): { from: number; to: number; wide: number; there: number } {
  const c = t + CAST_S;
  return {
    from: smooth(UNDER_S * 0.75, UNDER_S + 1, t), to: smooth(0.95, 1.95, c),
    wide: 0.12 + 0.88 * smooth(-0.35, 0.1, t) * (1 - 0.55 * smooth(UNDER_S, UNDER_S + 0.9, t)), there: smooth(0.95, 1.15, c) * (1 - smooth(UNDER_S + 0.8, UNDER_S + 1.1, t)),
  };
}

/** How far the river winds to the side (m), s metres along a way of L metres (the same in stepPool.ts and blast.ts: SWAY). */
export const SWAY = { a: 0.19, b: 0.083, ka: 0.75, kb: 0.95, in: 9 } as const;
export const swayAt = (s: number, L: number): number => (Math.sin(s * SWAY.a + 1) * SWAY.ka + Math.sin(s * SWAY.b + 4) * SWAY.kb) * smooth(1, SWAY.in, s) * smooth(L - 1, L - SWAY.in, s);

const DEEP = 2.5, DROP_S = 0.4, RISE_S = 0.66;
/** The leap: up from DEEP under, over the ground, and down on it (0..1 of its time -> m). */
const UP = 8.62, DOWN = UP - DEEP;
/** When someone goes under, and when they break the surface again (own: 0..1, each a moment apart). */
export const divesAt = (own: number): number => -0.62 + 0.2 * own;
export const leapsAt = (own: number): number => UNDER_S - 0.12 + 0.2 * own;
/** When their feet meet the ground. */
export const landsAt = (own: number): number => leapsAt(own) + RISE_S;

export interface StepBody {
  /** How far they are starlight (0..1), whether they are to be drawn at all, and how high they are over the ground (m; under it: negative). */
  light: number;
  there: number;
  y: number;
}
export function stepBody(t: number, own: number): StepBody {
  if (t < 0) {
    const u = clamp((t - divesAt(own)) / DROP_S);
    return { light: 0.6 * smooth(-1.5, -0.7, t), there: u < 1 ? 1 : 0, y: -DEEP * u * u };
  }
  const u = (t - leapsAt(own)) / RISE_S;
  return { light: 1 - smooth(landsAt(own), landsAt(own) + 1.1, t), there: u > 0 ? 1 : 0, y: u >= 1 ? 0 : u <= 0 ? -DEEP : -DEEP + UP * u - DOWN * u * u };
}
/** The reflection under them: it moves first and reaches up (0..1), as if to take their hands. */
export const reaches = (t: number, own: number): number => smooth(-1.25 + 0.12 * own, -0.6 + 0.12 * own, t);
/** Everyone's own number (0..1). */
export const ownOf = (id: number): number => (id * 0.618034) % 1;
