// Step 238: how people ride: in a canoe they kneel and paddle, all in one time, the left and the right side turn about by
// seat; when it lies still the paddle rests across their thighs. In a balloon's basket they simply stand. Pure (tested).

/** Seconds of the paddling clip played in a second: a stroke takes 1.6 s. */
const STROKE_RATE = 1.25;
/** Ticks a canoe goes on being rowed after it last moved, so that a turn on the spot doesn't make them down paddles. */
export const ROW_ON = 6;

/** Someone rowing: their side, whether the canoe is under way, and the time everyone aboard shares (s). */
export interface Row { left: boolean; going: boolean; t: number }

/** Seat k of canoe `id`, the canoe last having moved at tick `moved`; `now` in ticks. */
export const rowOf = (id: number, k: number, moved: number, now: number): Row =>
  ({ left: k % 2 === 0, going: now - moved <= ROW_ON, t: (now / 10) * STROKE_RATE + id * 0.77 });

/** The clip and its time for someone rowing; the ones at rest each breathe in their own time (`off`, s). */
export const rowClip = (r: Row, off: number): { clip: string; t: number; hold: boolean } =>
  r.going ? { clip: r.left ? 'paddle-l' : 'paddle-r', t: r.t, hold: false } : { clip: r.left ? 'paddle-rest-l' : 'paddle-rest-r', t: r.t / STROKE_RATE + off, hold: false };
