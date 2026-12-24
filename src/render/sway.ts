/**
 * Swinging clothes: how far a person's hanging cloth (cloak, sash, bone toggles) leans from straight down, as one damped
 * spring per person. Heavy fur, so slow and gentle: it eases back as they set off, trails while they run, settles as they
 * stop, and gives a little in the wind. Pure maths (tested); the people shader bends the cloth by it (people.ts).
 */
export interface Sway {
  /** Last place (world, m) and speed (m/s). */
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** The lean in the person's own frame (m sideways per m of hanging cloth: x to their left, z ahead) and its speed. */
  lx: number; lz: number;
  sx: number; sz: number;
  seen: number;
}

/** The cloth's own swing (rad/s) and how fast it dies down (of critical). */
export const SWAY_RATE = 4.6;
/** Quicker while it is being lifted (setting off: it is clear of the first stride), slower as it comes to rest. */
export const SWAY_LIFT = 8;
export const SWAY_DAMP = 0.75;
/** Lean per m/s of speed (air drag), and the most it leans. */
export const SWAY_DRAG = 0.11;
export const SWAY_MAX = 0.6;
/** A jump faster than this (m/s) is not a move (a new place, a new person): the cloth starts again at rest. */
const JUMP = 25;

export const newSway = (): Sway => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, lx: 0, lz: 0, sx: 0, sz: 0, seen: -10 });

/**
 * One frame. (px, py, pz): the feet; q: the person's turn (x, y, z, w); wind: the wind's push there (world, lean units).
 */
export function stepSway(s: Sway, frame: number, dt: number, px: number, py: number, pz: number, q: { x: number; y: number; z: number; w: number }, wx: number, wy: number, wz: number): void {
  const fresh = frame - s.seen > 2;
  s.seen = frame;
  const h = Math.max(1 / 240, Math.min(0.1, dt));
  const nx = (px - s.x) / h, ny = (py - s.y) / h, nz = (pz - s.z) / h;
  s.x = px; s.y = py; s.z = pz;
  if (fresh || nx * nx + ny * ny + nz * nz > JUMP * JUMP) {
    s.vx = s.vy = s.vz = s.lx = s.lz = s.sx = s.sz = 0;
    return;
  }
  // Smoothed speed: the rules' steps are ten a second, the drawing between them is not perfectly even.
  const k = 1 - Math.exp(-h * 10);
  s.vx += (nx - s.vx) * k; s.vy += (ny - s.vy) * k; s.vz += (nz - s.vz) * k;
  // The push in the world, then in the person's frame (their left and ahead).
  const gx = -s.vx * SWAY_DRAG + wx, gy = -s.vy * SWAY_DRAG + wy, gz = -s.vz * SWAY_DRAG + wz;
  const { x, y, z, w } = q;
  let tx = (1 - 2 * (y * y + z * z)) * gx + 2 * (x * y + z * w) * gy + 2 * (x * z - y * w) * gz;
  let tz = 2 * (x * z + y * w) * gx + 2 * (y * z - x * w) * gy + (1 - 2 * (x * x + y * y)) * gz;
  const l = Math.hypot(tx, tz);
  if (l > SWAY_MAX) { tx *= SWAY_MAX / l; tz *= SWAY_MAX / l; }
  const lift = Math.max(0, Math.min(1, (Math.hypot(tx, tz) - Math.hypot(s.lx, s.lz)) * 5));
  const rate = SWAY_RATE + (SWAY_LIFT - SWAY_RATE) * lift;
  // Two half steps keep the spring steady at 10 frames a second.
  for (let i = 0; i < 2; i++) {
    const d = h / 2;
    s.sx += ((tx - s.lx) * rate * rate - s.sx * 2 * SWAY_DAMP * rate) * d;
    s.sz += ((tz - s.lz) * rate * rate - s.sz * 2 * SWAY_DAMP * rate) * d;
    s.lx += s.sx * d;
    s.lz += s.sz * d;
  }
  const m = Math.hypot(s.lx, s.lz);
  if (m > SWAY_MAX) { s.lx *= SWAY_MAX / m; s.lz *= SWAY_MAX / m; }
}
