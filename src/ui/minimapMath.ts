/**
 * Step 14b: the minimap's projection. The map is a disc centred on the camera's focus, turned so the camera's forward
 * points up the map (azimuthal equidistant: distance from the centre is the angle round the planet). CAP is the angle
 * at the disc's rim: 100 degrees, a little more than half the planet, so the nearest rivals (~110 degrees away) sit
 * just outside and appear as you turn towards them.
 */
export const CAP_RAD = (100 * Math.PI) / 180;

/** Step 182: the big map shows more of the planet: 130 degrees out, all but the far side (which would be smeared round the rim). */
export const BIG_CAP_RAD = (130 * Math.PI) / 180;

/** Step 182: what the big map shows: everything, or only one kind of thing. */
export const MAP_FILTERS = [['all', 'Everything'], ['food', 'Food and goods'], ['warriors', 'My warriors'], ['enemies', 'Enemies']] as const;
export type MapFilter = (typeof MAP_FILTERS)[number][0];

/** Whether a mark is shown under a filter. The villages' rings always are, to know the way. */
export function passes(f: MapFilter, d: { kind: string; tribe: number; mine?: boolean; store?: boolean }): boolean {
  if (f === 'all' || d.kind === 'village') return true;
  if (f === 'food') return d.kind === 'food' || d.kind === 'goods' || d.kind === 'herd' || (!!d.store && !!d.mine);
  if (f === 'warriors') return !!d.mine && (d.kind === 'warrior' || d.kind === 'caller');
  return d.tribe >= 0 && !d.mine;
}

export type V3 = [number, number, number];

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The map's frame: centre (unit), up the map (forward, tangent) and right. */
export interface MapFrame {
  c: V3;
  f: V3;
  r: V3;
}

export function mapFrame(centre: readonly number[], forward: readonly number[]): MapFrame {
  const c = norm([centre[0], centre[1], centre[2]]);
  const d = dot(forward, c);
  let f: V3 = [forward[0] - c[0] * d, forward[1] - c[1] * d, forward[2] - c[2] * d];
  if (Math.hypot(...f) < 1e-6) f = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  f = norm(f);
  const r = cross(f, c);
  return { c, f, r };
}

/** Map point (-1..1, y up) to a unit direction on the planet; null outside the disc. */
export function mapToDir(F: MapFrame, x: number, y: number, out: V3 = [0, 0, 0], cap = CAP_RAD): V3 | null {
  const rr = Math.hypot(x, y);
  if (rr > 1) return null;
  const a = rr * cap;
  const s = Math.sin(a), co = Math.cos(a);
  const ux = rr > 1e-9 ? x / rr : 0, uy = rr > 1e-9 ? y / rr : 0;
  for (let k = 0; k < 3; k++) out[k] = F.c[k] * co + (F.r[k] * ux + F.f[k] * uy) * s;
  return out;
}

/** Direction (any length) to a map point (-1..1, y up), and whether it is inside the disc. */
export function dirToMap(F: MapFrame, dir: readonly number[], cap = CAP_RAD): { x: number; y: number; inside: boolean } {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const cz = dot(dir, F.c) / l, cx = dot(dir, F.r) / l, cy = dot(dir, F.f) / l;
  const a = Math.acos(Math.max(-1, Math.min(1, cz)));
  const t = Math.hypot(cx, cy);
  const rr = a / cap;
  if (t < 1e-9) return { x: 0, y: 0, inside: cz > 0 };
  return { x: (cx / t) * rr, y: (cy / t) * rr, inside: rr <= 1 };
}

/** Step 219: land and sea nobody of yours has seen: their shape and nothing else (no greens, no peaks picked out). */
export function unknownColour(h: number, shade: number): number {
  const c = h < 0 ? [15, 21, 29] : [52, 49, 45];
  // (The sea is flat; the land's slopes stand out a little more than on known ground.)
  const k = h < 0 ? 1 : Math.max(0.5, Math.min(1.7, 1 + (shade - 1) * 2));
  return (Math.round(c[0] * k) << 16) | (Math.round(c[1] * k) << 8) | Math.round(c[2] * k);
}

/** Ground colour for a height in metres (below 0: sea, deeper darker). Returns 0xRRGGBB. */
export function groundColour(h: number, shade: number): number {
  let r: number, g: number, b: number;
  if (h < 0) {
    const d = Math.min(1, -h / 25);
    r = 52 - 30 * d; g = 92 - 45 * d; b = 108 - 35 * d;
  } else if (h < 1.2) { r = 176; g = 158; b = 116; }
  else if (h < 14) { const t = h / 14; r = 92 + 18 * t; g = 108 - 6 * t; b = 58 + 4 * t; }
  else if (h < 28) { const t = (h - 14) / 14; r = 110 + 20 * t; g = 102 + 8 * t; b = 62 + 30 * t; }
  else { r = 206; g = 204; b = 198; }
  const k = h < 0 ? 1 : shade;
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}
