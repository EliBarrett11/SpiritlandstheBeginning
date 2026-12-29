/**
 * Step 233 (Elliott: "clarity over when buildings are being attacked"; no health bars, so the building tells it): how a
 * building moves under blows. Pure numbers (tested); buildings.ts draws them, razeFx.ts adds what flies off.
 *
 * A building stands on its foot and moves above it: `lean` is how far its parts shift per metre of height (across and
 * along its own frame), `crush` how much of their height they have lost. A blow knocks it away from the striker and it
 * springs back; badly damaged it leans over and creaks; brought down, it sways, buckles towards its weakest side (where the
 * blows drove it) and comes down in a heap.
 */

/** The three stages of damage begin at these (out of 4, as 1000 health is lost). */
export const RAZE_STAGES = [1, 2, 3] as const;
/** Its own swing (rad/s), how fast that dies down (of critical), and the most a blow or many can knock it. */
export const RAZE_RATE = 19;
const RAZE_DAMP = 0.17;
export const RAZE_MOST = 0.1;
/** The lean of one that is about to fall. */
const TIRED = 0.2;
/** Its fall: it sways back until SWAY_S, comes down until CRASH_S (seconds after the rules have it destroyed). */
export const SWAY_S = 0.45;
export const CRASH_S = 1.55;

/** How each kind comes down: how far over it goes, and how flat it lies. */
export interface FallShape { over: number; flat: number }
export const FALLS = {
  home: { over: 0.45, flat: 0.84 },
  tower: { over: 0.95, flat: 0.93 },
  stones: { over: 0.35, flat: 0.72 },
} satisfies Record<string, FallShape>;

export interface Raze {
  /** The spring: the lean blows have given it, and its speed. */
  x: number; z: number;
  vx: number; vz: number;
  /** Where the blows have been driving it (own frame), so its weakest side. */
  wx: number; wz: number;
  /** The damage shown (0..3.99), easing to the rules'. */
  damage: number;
  /** It was burning as it fell: it lies charred. */
  burnt: boolean;
  t: number;
  /** What to draw. */
  leanX: number; leanZ: number; crush: number;
  /** For razeFx: the stage last told of, and how far its fall was told (0 no, 1 swaying, 2 down). */
  stage: number; fell: number;
}

export function newRaze(seed: number, damage: number, ruinS: number): Raze {
  const a = seed * Math.PI * 2;
  return {
    x: 0, z: 0, vx: 0, vz: 0, wx: Math.sin(a) * 0.05, wz: Math.cos(a) * 0.05, damage, burnt: false, t: seed * 50, leanX: 0, leanZ: 0, crush: 0,
    stage: Math.floor(damage), fell: ruinS < 0 ? 0 : ruinS < CRASH_S ? 1 : 2,
  };
}

/** A blow that drives it along (dx, dz) (own frame, any length; 0, 0: from nowhere) this hard (the lean it swings to). */
export function strike(r: Raze, dx: number, dz: number, hard: number): void {
  let l = Math.hypot(dx, dz);
  if (l < 1e-6) {
    const a = (r.t * 12.9898) % (Math.PI * 2);
    dx = Math.sin(a); dz = Math.cos(a); l = 1;
  } else {
    r.wx += (dx / l) * hard; r.wz += (dz / l) * hard;
    const w = Math.hypot(r.wx, r.wz);
    if (w > 1) { r.wx /= w; r.wz /= w; }
  }
  // (Many at once: it shakes harder, up to a point.)
  const v = hard * RAZE_RATE;
  r.vx += (dx / l) * v; r.vz += (dz / l) * v;
  const s = Math.hypot(r.vx, r.vz), most = RAZE_MOST * RAZE_RATE;
  if (s > most) { r.vx *= most / s; r.vz *= most / s; }
}

/** Whether nothing about it needs working out. */
export const atRest = (r: Raze, damage: number, ruinS: number): boolean => ruinS < 0 && r.crush === 0 && damage < 1.6 && r.damage === damage && r.x === 0 && r.z === 0 && r.vx === 0 && r.vz === 0;

export function stepRaze(r: Raze, dt: number, damage: number, ruinS: number, shape: FallShape): void {
  if (atRest(r, damage, ruinS)) { r.leanX = r.leanZ = 0; return; }
  dt = Math.min(0.1, Math.max(0, dt));
  r.t += dt;
  r.damage = r.damage < damage ? Math.min(damage, r.damage + dt * 2.5) : Math.max(damage, r.damage - dt * 1.5);
  // The spring, in steps short enough to stay steady at ten frames a second.
  for (let left = dt; left > 1e-6; left -= 1 / 120) {
    const h = Math.min(left, 1 / 120), k = RAZE_RATE * RAZE_RATE, c = 2 * RAZE_DAMP * RAZE_RATE;
    r.vx += (-k * r.x - c * r.vx) * h; r.vz += (-k * r.z - c * r.vz) * h;
    r.x += r.vx * h; r.z += r.vz * h;
  }
  if (Math.hypot(r.x, r.z) < 2e-4 && Math.hypot(r.vx, r.vz) < 4e-3) r.x = r.z = r.vx = r.vz = 0;
  const w = Math.hypot(r.wx, r.wz) || 1, wx = r.wx / w, wz = r.wz / w;
  // From the second stage on it gives way, and in the third it creaks slowly to and fro.
  const tired = Math.min(1, Math.max(0, r.damage - 1.6) / 2.2) ** 1.5 * TIRED * (1 + 0.16 * Math.sin(r.t * 2.1));
  let over = tired;
  r.crush = 0;
  if (ruinS >= 0) {
    const back = Math.sin(Math.min(1, ruinS / SWAY_S) * Math.PI) * 0.05;
    const f = Math.min(1, Math.max(0, (ruinS - SWAY_S * 0.8) / (CRASH_S - SWAY_S * 0.8))), down = f * f;
    // (What lies there gives once as it lands.)
    const give = ruinS > CRASH_S ? 0.05 * Math.exp(-(ruinS - CRASH_S) * 7) * Math.sin((ruinS - CRASH_S) * 16) : 0;
    over = tired - back + (shape.over - tired) * down;
    r.crush = Math.max(0, shape.flat * down - Math.max(0, give));
  }
  const still = 1 - r.crush;
  r.leanX = r.x * still + wx * over; r.leanZ = r.z * still + wz * over;
}

/** The same bend as the shader's (buildings.ts), for flames, smoke and what falls off: a point of its own frame, moved in place. */
export function bend(p: { x: number; y: number; z: number }, r: Pick<Raze, 'leanX' | 'leanZ' | 'crush'>): void {
  const h = Math.max(0, p.y - FOOT_M);
  p.x += r.leanX * h; p.z += r.leanZ * h;
  p.y -= h * r.crush * 0.9;
}
/** Below this height (m) a building stands still. */
export const FOOT_M = 0.12;
