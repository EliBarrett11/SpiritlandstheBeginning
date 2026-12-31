import { PLANET_RADIUS_M } from './planetConstants';
import { isqrt, SPHERE_UNITS, type Vec3i } from './cube';
import { fbm, gradNoise } from './noise';
import { mountainPercent, seaPercentile } from './planetSettings';

/**
 * Step 264 (Elliott): the shape of the land, chosen apart from its terrains (planetSettings.ts LAND_SHAPES). A shape
 * changes only what makes land and sea (the continent field: high is land) and how much is mountain or terrace, so every
 * terrain, water and mountain setting goes with every shape. Pure and integer-only. Shape 0 changes nothing.
 *
 * Two kinds: shapes made of noise alone, and shapes laid out round the tribes' four sites (FRAMED), which lie at the
 * corners of a regular tetrahedron: those are the same for every tribe.
 */
const [GREAT_LAND, TWO_CONTINENTS, FOUR_ISLANDS, MANY_ISLANDS, ATOLLS, CROSSROADS, RING, NARROW, FJORDS, LAKES, WALLS] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12];
export const MOUNTAIN_WALLS = WALLS;
/** Laid out round the villages? */
export const FRAMED = (shape: number): boolean => shape === GREAT_LAND || shape === TWO_CONTINENTS || shape === FOUR_ISLANDS || shape === ATOLLS || shape === CROSSROADS || shape === RING || shape === WALLS;

interface ShapeRow {
  /** How much of the planet is sea, percent, by the Water setting. */
  seaPct: readonly number[];
  /** Mountain height by the Mountains setting, percent of the classic planet's; and how much more of the land is mountain. */
  mountainPct: readonly number[];
  mountainMore: number;
  /** The least a mountain's crests and hollows rise, of 65536 (0: as the noise has it): makes a range a wall. */
  ridgeMin: number;
  /** Rolling hills, percent of the classic planet's. */
  hillPct: number;
  /** How much faster the sea deepens, times. */
  deeper: number;
  /** Added to the noise that makes terraces (0: about a sixth of the land). */
  terraceMore: number;
  /** Terraces begin this far from a village and are full there (metres). */
  terraceM: readonly [number, number];
  /** The field's rise from the shore to full inland (0: from the field's own spread, as on a natural planet). */
  coastScale: number;
}
const each = <T>(n: number, fn: (k: number) => T): T[] => Array.from({ length: n }, (_, k) => fn(k));
const NATURAL: ShapeRow = {
  seaPct: each(5, (water) => seaPercentile({ water })), mountainPct: each(5, (mountains) => mountainPercent({ mountains })),
  mountainMore: 0, ridgeMin: 0, hillPct: 100, deeper: 1, terraceMore: 0, terraceM: [125, 150], coastScale: 0,
};
/** The laid-out shapes' field rises by this much a metre away from the shore. */
const PER_M = 100;
const laid: Partial<ShapeRow> = { coastScale: 45 * PER_M, deeper: 2 };
export const SHAPE: readonly ShapeRow[] = ([
  {},
  { ...laid, seaPct: [20, 25, 30, 36, 42] },
  { ...laid, seaPct: [30, 38, 45, 52, 58] },
  { ...laid, seaPct: [45, 50, 56, 62, 68] },
  { seaPct: [50, 56, 62, 67, 72] },
  { ...laid, seaPct: [48, 54, 60, 65, 70] },
  { ...laid, seaPct: [38, 44, 50, 56, 62] },
  { ...laid, seaPct: [40, 46, 52, 58, 64] },
  { seaPct: [44, 50, 55, 60, 65] },
  { seaPct: [24, 29, 35, 41, 47] },
  { seaPct: [14, 18, 23, 28, 34] },
  { mountainPct: [120, 155, 190, 220, 250], mountainMore: 7500, seaPct: [34, 41, 48, 55, 62] },
  { ...laid, mountainPct: [90, 120, 150, 180, 210], ridgeMin: 23000, seaPct: [22, 28, 34, 40, 46] },
  { terraceMore: 8000, terraceM: [100, 118], hillPct: 190, mountainPct: [0, 40, 70, 100, 140] },
  { mountainPct: [0, 0, 0, 25, 50], hillPct: 60, terraceMore: -65536 },
] as Partial<ShapeRow>[]).map((r) => ({ ...NATURAL, ...r }));

const UNITS_PER_M = SPHERE_UNITS / PLANET_RADIUS_M;
const um = (metres: number): number => Math.round(metres * UNITS_PER_M);
/** Lengths of a shape (metres on the 200 m planet) grow with the planet. */
const wide = (metres: number): number => Math.round((metres * SPHERE_UNITS) / 200);
const toM = (units: number): number => Math.floor((units * 200) / SPHERE_UNITS);

const cross = (a: Vec3i, b: Vec3i): Vec3i => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** An integer vector (up to about 1e11 long) scaled to the sphere. */
const toSphere = (v: Vec3i): Vec3i => {
  const big = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]));
  const cut = Math.max(1, Math.floor(big / 16777216));
  const a: Vec3i = [Math.trunc(v[0] / cut), Math.trunc(v[1] / cut), Math.trunc(v[2] / cut)];
  const l = Math.max(1, isqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]));
  return [Math.trunc((a[0] * SPHERE_UNITS) / l), Math.trunc((a[1] * SPHERE_UNITS) / l), Math.trunc((a[2] * SPHERE_UNITS) / l)];
};
const dot = (a: Vec3i, b: Vec3i): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist = (a: Vec3i, b: Vec3i): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

/** The way between two places: its ends, the normal of its great circle, and the normals of its two ends' planes. */
interface Way { a: Vec3i; b: Vec3i; n: Vec3i; na: Vec3i; nb: Vec3i }
const wayOf = (a: Vec3i, b: Vec3i): Way => {
  const n = toSphere(cross(a, b));
  return { a, b, n, na: toSphere(cross(n, a)), nb: toSphere(cross(b, n)) };
};
/** How far p is from a way (sphere units). */
const offWay = (p: Vec3i, w: Way): number => (dot(p, w.na) >= 0 && dot(p, w.nb) >= 0 ? Math.floor(Math.abs(dot(p, w.n)) / SPHERE_UNITS) : Math.min(dist(p, w.a), dist(p, w.b)));

/** Where a laid-out shape's parts are on one planet. */
export interface ShapeFrame {
  v: readonly Vec3i[];
  /** Two Continents: from the middle of one to the middle of the other. */
  axis: Vec3i;
  /** Great Land: the line its ocean lies along; it passes near every tribe. */
  ocean: Way;
  /** All six ways between the tribes, and the four of the ring. */
  ways: readonly Way[];
  ring: readonly Way[];
  /** Lagoon Isles: the middle of each lagoon, as far as can be from the tribes. */
  lagoons: readonly Vec3i[];
  salt: number;
}
export function frameOf(v: readonly Vec3i[], salt: number): ShapeFrame {
  // The map's number picks which tribes are neighbours: one of the three ways to pair four.
  const [b, c, d] = [[1, 2, 3], [2, 3, 1], [3, 1, 2]][((salt % 3) + 3) % 3];
  const mid = (...at: number[]): Vec3i => toSphere([0, 1, 2].map((q) => at.reduce((sum, k) => sum + v[k][q], 0)) as unknown as Vec3i);
  const ways = [[0, b], [c, d], [0, c], [b, d], [0, d], [b, c]].map(([p, q]) => wayOf(v[p], v[q]));
  // Opposite each tribe lies the middle of the other three.
  const lagoons = v.map((q): Vec3i => [-q[0], -q[1], -q[2]]);
  return { v, axis: mid(0, b), ocean: wayOf(lagoons[0], lagoons[b]), ways, ring: [ways[0], ways[3], ways[1], ways[2]], lagoons, salt };
}

/** The point moved about by slow noise, so that nothing laid out is straight or round. */
function warped(s: Vec3i, salt: number, metres: number): Vec3i {
  const cell = um(110), fine = um(42);
  const push = (k: number): number => Math.floor(((gradNoise(s[0], s[1], s[2], cell, salt + 101 * k) * 3 + gradNoise(s[0], s[1], s[2], fine, salt + 977 * k)) * um(metres)) / 65536);
  return [s[0] + push(1), s[1] + push(2), s[2] + push(3)];
}

/**
 * The continent field of a shape at sphere position s; `natural` is the natural planet's there. Only the order and the
 * slope matter: where the sea stands is a share of the planet (seaPct).
 */
export function shapedField(shape: number, s: Vec3i, natural: number, salt: number, at: ShapeFrame | null): number {
  if (shape === MANY_ISLANDS) return fbm(s[0], s[1], s[2], um(135), 4, salt ^ 0x15a) + Math.trunc(natural / 4);
  // Where a slow noise crosses zero runs a net of winding lines: land along them, or sea.
  if (shape === NARROW) return 7000 - Math.abs(fbm(s[0], s[1], s[2], um(170), 3, salt ^ 0x2b7)) + Math.trunc(natural / 8);
  if (shape === FJORDS) return Math.min(9000, 2 * Math.abs(fbm(s[0], s[1], s[2], um(210), 4, salt ^ 0x3c9))) + Math.trunc(natural / 3);
  if (shape === LAKES) return fbm(s[0], s[1], s[2], um(95), 3, salt ^ 0x4d1) + Math.trunc(natural / 5);
  if (!at) return natural;
  const p = warped(s, salt ^ 0x5e3, 34);
  const rough = Math.trunc((natural * 10 * PER_M) / 10000);
  let off = 0;
  if (shape === GREAT_LAND) off = -toM(offWay(p, at.ocean));
  else if (shape === TWO_CONTINENTS) off = -Math.floor(toM(Math.abs(Math.trunc(dot(p, at.axis) / SPHERE_UNITS))));
  // (Four seas, each in the middle of three tribes: between every two tribes the land is broad, for the range to cross.)
  else if (shape === WALLS) off = -toM(Math.min(...at.lagoons.map((l) => dist(p, l))));
  else if (shape === FOUR_ISLANDS) off = toM(Math.min(...at.v.map((v) => dist(p, v))));
  else if (shape === ATOLLS) off = Math.min(toM(Math.min(...at.v.map((v) => dist(p, v)))) - 55, ...at.lagoons.map((l) => toM(Math.abs(dist(p, l) - wide(66)))));
  else if (shape === CROSSROADS || shape === RING) {
    // The ways are narrow; round each tribe the land is broad.
    const way = Math.min(...(shape === RING ? at.ring : at.ways).map((w) => offWay(p, w))), home = Math.min(...at.v.map((v) => dist(p, v)));
    off = Math.min(toM(way), toM(home) - (shape === RING ? 25 : 45));
  }
  return -off * PER_M + rough;
}

/** Mountain Walls: the mountain mask, high along the borders between the two nearest tribes, with passes through it. */
export function mountainWall(s: Vec3i, at: ShapeFrame): number {
  const p = warped(s, at.salt ^ 0x6f5, 30);
  let a = Infinity, b = Infinity;
  for (const v of at.v) {
    const d = dist(p, v);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  // A pass on the straight way between each two tribes, and others where a slow noise crosses zero.
  const way = Math.max(0, toM(Math.min(...at.ways.map((w) => offWay(s, w)))) - 6);
  const pass = Math.abs(gradNoise(s[0], s[1], s[2], um(120), at.salt ^ 0x77d));
  return Math.min(17000 - toM(b - a) * 190, 3000 + pass * 9, way * 900);
}
