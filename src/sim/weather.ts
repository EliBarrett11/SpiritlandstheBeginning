/**
 * Step 100 (weather step 1): the weather fronts of a match. Pure, integer-only and seeded.
 *
 * A front is a round patch of weather, 120 to 180 m across, that drifts over the planet at 1 m a second for 6 minutes
 * (it builds for the first minute and fades over the last), along the wind. The wind blows from one point of the planet
 * to the point opposite (the match's wind axis, chosen so no tribe's village lies near either), so a front's way is a
 * great circle through them and trees, flags and smoke lean the way the weather travels.
 *
 * Fair: fronts come in rounds. In every round each village gets one front straight overhead, all of the same size and
 * strength, at the same spacing for everyone; wanderers in between pass over land and sea far from any village.
 *
 * The schedule lives here, with its own random stream, so every player's game shows the same sky. Step 158: the rules
 * read it in one place only (skyAt): the sky over a Spiritcaller changes how fast some spells charge (spellNature.ts).
 */
import { cubePos, isqrt, SPHERE_UNITS, spherifyInt, type CubePoint, type Vec3i } from './cube';
import { WEATHER_OFF, WEATHER_WILD } from './matchOptions';
import { PLANET_RADIUS_M } from './planetConstants';
import { Rng } from './rng';
import { fallsOn, SKY_STORM } from './skyKinds';

export { WEATHER_CALM, WEATHER_LEVEL_NAMES, WEATHER_OFF, WEATHER_WILD } from './matchOptions';

export const WEATHER = {
  /** A front's life (ticks) and its speed: 6 minutes at 1 m a second. */
  lifeTicks: 3600,
  cmPerTick: 10,
  /** Ticks it takes to build and to fade. */
  buildTicks: 600,
  /** Half its width, metres (120 to 180 m across). */
  radiusMinM: 60,
  radiusMaxM: 90,
  /** How heavy a front is at its height, percent. */
  strengthMin: 70,
  strengthMax: 100,
  /** Ticks between two fronts over the same village, per level: 9 minutes on Calm, 4.5 on Wild. */
  roundTicks: [0, 5400, 2700],
  /** The first front reaches a village this long after the match starts. */
  firstTicks: 2100,
  /** Never more fronts than this at once. */
  most: 6,
  /** Points a front's way is given at (every 22.5 m), end points included. */
  points: 17,
  /** Step 156: one front in this many is a thunderstorm; over that many rounds every village gets exactly one. */
  stormEvery: 3,
  /**
   * Step 281: of every this many storm rounds (stormEvery fronts over a village), one brings a rare event, per level: one
   * front in six on Calm, one in three on Wild. Never a front that is a thunderstorm.
   */
  rareRounds: [0, 2, 1],
  /** A wanderer's way keeps this far (m) from every village, plus its own radius. */
  clearM: 45,
} as const;

const SALT = 0x57ea;
const unitsOfM = (m: number): number => Math.floor((m * SPHERE_UNITS) / PLANET_RADIUS_M);
const dot = (a: Vec3i, b: Vec3i): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export interface Front {
  readonly id: number;
  /** The village it is meant for, or -1 (a wanderer). */
  readonly village: number;
  readonly startTick: number;
  readonly radiusM: number;
  /** Percent. */
  readonly strength: number;
  /** Step 156: a thunderstorm. */
  readonly storm: boolean;
  /** Step 281: it brings the rare event of the land under it (looks only: the rules never read it). */
  readonly rare: boolean;
  /** Its centre's way: WEATHER.points sphere positions (radius SPHERE_UNITS), evenly spaced in time over its life. */
  readonly way: readonly Vec3i[];
}

/** v scaled to the sphere's radius. */
function onSphere(v: Vec3i): Vec3i {
  const l = Math.max(1, isqrt(dot(v, v)));
  return [Math.trunc((v[0] * SPHERE_UNITS) / l), Math.trunc((v[1] * SPHERE_UNITS) / l), Math.trunc((v[2] * SPHERE_UNITS) / l)];
}

/** Integer smoothstep: 0 at a, 1000 at b. */
function ramp(a: number, b: number, x: number): number {
  const s = Math.max(0, Math.min(1000, Math.trunc(((x - a) * 1000) / (b - a))));
  return Math.trunc((s * s * (3000 - 2 * s)) / 1_000_000);
}

/** Step 158: where a front's centre is at a tick (radius SPHERE_UNITS), between the points of its way. */
export function frontCentre(f: Front, tick: number): Vec3i {
  const seg = Math.trunc(WEATHER.lifeTicks / (WEATHER.points - 1));
  const age = Math.max(0, Math.min(WEATHER.lifeTicks, tick - f.startTick));
  const k = Math.min(f.way.length - 2, Math.trunc(age / seg)), t = age - k * seg, a = f.way[k], b = f.way[k + 1];
  return onSphere([a[0] + Math.trunc(((b[0] - a[0]) * t) / seg), a[1] + Math.trunc(((b[1] - a[1]) * t) / seg), a[2] + Math.trunc(((b[2] - a[2]) * t) / seg)]);
}

/** One move of `units` along the wind (sign 1) or against it (-1) from p. */
function drift(p: Vec3i, axis: Vec3i, units: number, sign: number): Vec3i {
  const k = Math.trunc(dot(p, axis) / SPHERE_UNITS);
  const t: Vec3i = [
    axis[0] - Math.trunc((p[0] * k) / SPHERE_UNITS),
    axis[1] - Math.trunc((p[1] * k) / SPHERE_UNITS),
    axis[2] - Math.trunc((p[2] * k) / SPHERE_UNITS),
  ];
  const l = Math.max(1, isqrt(dot(t, t)));
  const s = sign * units;
  return onSphere([p[0] + Math.trunc((t[0] * s) / l), p[1] + Math.trunc((t[1] * s) / l), p[2] + Math.trunc((t[2] * s) / l)]);
}

/** The way of a front whose middle (half its life) lies at `mid`. */
export function frontWay(mid: Vec3i, axis: Vec3i): Vec3i[] {
  const half = (WEATHER.points - 1) / 2;
  const step = unitsOfM((WEATHER.lifeTicks * WEATHER.cmPerTick) / 100 / (WEATHER.points - 1));
  const back: Vec3i[] = [], on: Vec3i[] = [];
  for (let k = 0, a = mid, b = mid; k < half; k++) {
    back.unshift((a = drift(a, axis, step, -1)));
    on.push((b = drift(b, axis, step, 1)));
  }
  return [...back, mid, ...on];
}

/**
 * Step 158: whether what falls from a front `heavy` (0..1000) falls on p: the same sums as weatherLook.ts fallAt, and
 * the same mark (over 0.4) as the badge. Depth: 1000 at its centre, 0 at its rim.
 */
function under(p: Vec3i, centre: Vec3i, radiusM: number, heavy: number): boolean {
  const d: Vec3i = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
  // The rim's straight-line distance squared: (2R sin(a/2))^2 = r^2 (1 - a^2 / 12).
  const r = unitsOfM(radiusM), rim = r * r - Math.trunc((r * r * radiusM * radiusM) / (12 * PLANET_RADIUS_M * PLANET_RADIUS_M));
  const d2 = dot(d, d);
  if (d2 >= rim) return false;
  const depth = 1000 - Math.trunc((d2 * 1000) / rim);
  return ramp(200, 550, depth) * ramp(300, 700, heavy) > 400_000;
}

export class Weather {
  /** WEATHER_OFF until a match starts with weather. */
  level = WEATHER_OFF;
  /** The point the wind blows towards (radius SPHERE_UNITS). */
  axis: Vec3i = [0, 0, SPHERE_UNITS];
  /** The fronts alive now, oldest first. */
  readonly fronts: Front[] = [];
  private rng = new Rng(0);
  private homes: { village: number; at: Vec3i }[] = [];
  /** Fronts between two rounds: the villages in their order, then as many wanderers, evenly spaced. */
  private wanderers = 0;
  private slotTicks = 0;
  private startTick = 0;
  private slot = 0;
  private nextTick = 0;
  private nextId = 0;
  private roundRadius = 0;
  private roundStrength = 0;
  /** Step 156: which of every stormEvery slots brings a storm (from the seed, not the weather's stream: the fronts stay as they were). */
  private stormSlot = 0;
  /** Step 158: the weather test page's front, standing still at full strength (never in a match). */
  private pinned: { at: Vec3i; radiusM: number; storm: boolean } | null = null;

  constructor(private readonly seed: number) {}

  /** Starts the weather of a match between these villages. */
  start(level: number, villages: readonly { readonly village: number; readonly site: CubePoint }[], tick: number): void {
    this.fronts.length = 0;
    this.level = villages.length ? Math.max(WEATHER_OFF, Math.min(WEATHER_WILD, level | 0)) : WEATHER_OFF;
    if (this.level === WEATHER_OFF) return;
    this.rng = new Rng((this.seed ^ SALT) | 0);
    this.homes = villages.map((v) => ({ village: v.village, at: spherifyInt(cubePos(v.site.face, v.site.i, v.site.j)) }));
    this.axis = this.pickAxis();
    // The villages' order: shuffled once, so each one's fronts stay evenly spaced from round to round.
    for (let a = this.homes.length - 1; a > 0; a--) {
      const b = this.rng.nextInt(a + 1);
      [this.homes[a], this.homes[b]] = [this.homes[b], this.homes[a]];
    }
    const round = WEATHER.roundTicks[this.level], n = this.homes.length;
    this.stormSlot = ((this.seed ^ SALT) >>> 3) % WEATHER.stormEvery;
    this.wanderers = Math.max(0, Math.min(n, Math.floor((WEATHER.most * round) / WEATHER.lifeTicks) - n));
    this.slotTicks = Math.floor(round / (n + this.wanderers));
    this.startTick = tick + WEATHER.firstTicks - WEATHER.lifeTicks / 2;
    this.slot = 0;
    this.nextTick = this.startTick;
  }

  /** One rules tick. */
  step(tick: number): void {
    if (this.level === WEATHER_OFF) return;
    while (this.fronts.length && tick >= this.fronts[0].startTick + WEATHER.lifeTicks) this.fronts.shift();
    while (tick >= this.nextTick) this.launch();
  }

  /** Step 158, the weather test page: a front standing over a place (null: none). */
  pin(p: { at: Vec3i; radiusM: number; storm: boolean } | null): void {
    this.pinned = p;
  }

  /**
   * Step 158: the sky over a place at a tick (SKY_ bits; 0: nothing falls): what the badge shows there. `ahead` ticks
   * later than now is a forecast: the fronts alive now, where they will be.
   */
  skyAt(p: Vec3i, tick: number, terrain: number, hCm: number): number {
    let falls = false, storm = false;
    for (const f of this.fronts) {
      const age = tick - f.startTick;
      if (age <= 0 || age >= WEATHER.lifeTicks) continue;
      const life = Math.trunc((ramp(0, WEATHER.buildTicks, age) * ramp(0, WEATHER.buildTicks, WEATHER.lifeTicks - age)) / 1000);
      const heavy = f.storm ? life : Math.trunc((life * f.strength) / 100);
      if (!under(p, frontCentre(f, tick), f.radiusM, heavy)) continue;
      falls = true;
      if (f.storm) storm = true;
    }
    const q = this.pinned;
    if (q && under(p, q.at, q.radiusM, 1000)) {
      falls = true;
      if (q.storm) storm = true;
    }
    return falls ? fallsOn(terrain, hCm) | (storm ? SKY_STORM : 0) : 0;
  }

  private launch(): void {
    const n = this.homes.length, per = n + this.wanderers, k = this.slot % per;
    if (k === 0) {
      this.roundRadius = WEATHER.radiusMinM + this.rng.nextInt(WEATHER.radiusMaxM - WEATHER.radiusMinM + 1);
      this.roundStrength = WEATHER.strengthMin + this.rng.nextInt(WEATHER.strengthMax - WEATHER.strengthMin + 1);
    }
    // Villages and wanderers take turns.
    const home = k < 2 * this.wanderers ? (k % 2 === 0 ? this.homes[k / 2] : null) : this.homes[k - this.wanderers];
    // (Where a round is a multiple of stormEvery slots long, it shifts by one each round, or one village would get them all.)
    const shift = per % WEATHER.stormEvery === 0 ? Math.floor(this.slot / per) : 0;
    const storm = (this.slot + shift) % WEATHER.stormEvery === this.stormSlot;
    const rare = this.rareAt(this.slot + shift, Math.floor(this.slot / per), k, !!home);
    const way = home ? frontWay(home.at, this.axis) : this.wander();
    if (way) {
      this.fronts.push({ id: this.nextId, village: home ? home.village : -1, startTick: this.nextTick, radiusM: this.roundRadius, strength: this.roundStrength, storm, rare, way });
    }
    this.nextId++;
    this.slot++;
    this.nextTick = this.startTick + this.slot * this.slotTicks;
  }

  /**
   * Step 281: whether a front brings a rare event: the slot after the storm's in every stormEvery, so each village gets
   * one in every three fronts on Wild, and on Calm every other one of those. (From the slot alone: the fronts stay as they
   * were, and nothing is drawn from the stream.) On Calm a wanderer leaves it out while another is about.
   */
  private rareAt(slot: number, round: number, k: number, home: boolean): boolean {
    if ((slot + WEATHER.stormEvery - this.stormSlot) % WEATHER.stormEvery !== 1) return false;
    const every = WEATHER.rareRounds[this.level];
    if ((Math.floor(round / WEATHER.stormEvery) + k + ((this.seed ^ SALT) >>> 6)) % every !== 0) return false;
    return home || every === 1 || !this.fronts.some((f) => f.rare);
  }

  /** A way over the wilds: clear of every village (null if none is found: that wanderer is left out). */
  private wander(): Vec3i[] | null {
    const clear = unitsOfM(WEATHER.clearM + this.roundRadius);
    for (let tries = 0; tries < 40; tries++) {
      const mid = this.randomPoint();
      // (Not close to where the wind starts or ends: its way would run over that point.)
      if (Math.abs(dot(mid, this.axis)) > Math.floor((SPHERE_UNITS * SPHERE_UNITS) / 2)) continue;
      const way = frontWay(mid, this.axis);
      if (way.every((p) => this.homes.every((h) => { const d: Vec3i = [p[0] - h.at[0], p[1] - h.at[1], p[2] - h.at[2]]; return dot(d, d) > clear * clear; }))) return way;
    }
    return null;
  }

  private randomPoint(): Vec3i {
    for (;;) {
      const c = (): number => this.rng.nextInt(2001) - 1000;
      const v: Vec3i = [c() * 100, c() * 100, c() * 100];
      const l2 = dot(v, v);
      if (l2 > 1e8 && l2 <= 1e10) return onSphere(v);
    }
  }

  /** The wind's axis: of 200 seeded directions, the one every village lies farthest from (both its ends). */
  private pickAxis(): Vec3i {
    let best = this.randomPoint(), worst = Infinity;
    for (let k = 0; k < 200; k++) {
      const a = this.randomPoint();
      const w = Math.max(...this.homes.map((h) => Math.abs(dot(a, h.at))));
      if (w < worst) { worst = w; best = a; }
    }
    return best;
  }

  checksum(mix: (v: number) => void): void {
    if (this.level === WEATHER_OFF) return;
    mix(this.level);
    mix(this.slot);
    mix(this.rng.getState());
    for (const f of this.fronts) { mix(f.id); mix(f.way[0][0]); mix(f.storm ? 1 : 0); }
  }
}
