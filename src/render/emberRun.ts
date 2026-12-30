/**
 * Ember Rain's timing: pure numbers, tested. t is seconds since the rules' storm began (its cast is the second before it).
 * The sky closes over the place with a lid of smoke, coals glow through its underside and breathe, embers drift, then
 * streaks and burning coals fall; fire creeps through the grass from every place one lands; the lid burns through, ash
 * comes down like snow, and the land turns green again.
 */
export const CAST_S = 1;
/** The rules' storm (s). */
export const LAST = 9;
/** The lid is burnt away (s), the last ash is down, the fire in the grass is out, the green starts to come back, all over. */
export const CLEAR = LAST + 3.4, ASH_OUT = LAST + 14, FIRE_OUT = LAST + 4.5, GREEN = 26, OVER = 46;
/** How fast fire creeps through grass (m/s). */
export const CREEP = 0.55;

export const smooth = (a: number, b: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** How far the lid has drawn over (0..1), and how far it is burnt through (0..1, from its middle). */
export const cover = (t: number): number => smooth(-CAST_S + 0.15, 1.1, t);
export const hole = (t: number): number => smooth(LAST - 0.4, CLEAR, t);
/** The coals in it: they breathe like a fire that is blown on. */
export const breath = (t: number): number => 0.72 + 0.2 * Math.sin(t * 2.1 - 0.6) + 0.08 * Math.sin(t * 5.3);
export const heat = (t: number): number => smooth(-0.5, 1.5, t) * breath(t) * (1 - 0.5 * hole(t));
/** The daylight under it turned to copper. */
export const copper = (t: number): number => smooth(-CAST_S, 0.5, t) * (1 - smooth(LAST - 0.5, CLEAR, t));
/** Embers that drift, streaks that fall (shares of all there are), ash. */
export const drift = (t: number): number => smooth(-0.6, 0.8, t) * (1 - smooth(LAST, CLEAR + 1.5, t));
export const streaks = (t: number): number => (t < 0 ? 0 : (0.05 + 0.95 * smooth(0.6, 4.2, t)) * (1 - smooth(LAST - 0.7, LAST + 0.5, t)));
export const ash = (t: number): number => smooth(LAST - 1.5, LAST + 1.5, t) * (1 - smooth(LAST + 8, ASH_OUT, t));
/** How far the burnt ground is green again. */
export const green = (t: number): number => smooth(GREEN, OVER - 2, t);
/** Where a falling coal is on its way (0..1 of its time): it comes faster and faster. */
export const fallen = (k: number): number => k * (0.55 + 0.45 * k);

/** When fire reaches each place of the burnt circle (s of the storm): a square of `n` x `n` places, `half` m to each side. */
export const NEVER = 90;
export class Burn {
  readonly at: Float32Array;
  constructor(readonly n: number) { this.at = new Float32Array(n * n).fill(NEVER); }
  clear(): void { this.at.fill(NEVER); }
  /** Set alight at (x, z) m from the middle at time t, a place `r` m wide at once. Past `reach` m it hardly gets on. */
  light(x: number, z: number, t: number, r: number, half: number, reach: number): void {
    const n = this.n, step = (2 * half) / n;
    for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) {
      const px = -half + (k + 0.5) * step, pz = -half + (j + 0.5) * step, out = Math.max(0, Math.hypot(px, pz) - reach);
      const when = t + Math.max(0, Math.hypot(px - x, pz - z) - r) / CREEP + out * 4;
      if (when < this.at[i]) this.at[i] = when;
    }
  }
}
