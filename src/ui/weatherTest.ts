/**
 * Step 100: the weather test page (?weathertest=1): plays any weather on demand, so nobody has to wait for a front.
 * Pick a place (the village, each terrain on this planet, the open sea), a front, where it stands (coming in, overhead,
 * going, or drifting past), the time of day there and how high to look from.
 *
 * It makes up the fronts that are drawn; the match's own weather is off here. Step 158: the rules are told where the
 * front stands (pin), so the spells it helps or hinders show it.
 */
import { GRID_N, PLANET_RADIUS_M } from '../sim/planetConstants';
import { EMBERLEAF, FROSTMOOR, GREENWILD, GREENWOOD, MIREFEN, STONECROWN, TERRAINS } from '../sim/planetSettings';
import type { Terrain } from '../sim/terrain';
import { dirToFace, type FaceST } from '../render/terrainMath';
import { tangent, type FrontNow } from '../render/weatherLook';

type V3 = [number, number, number];

export interface WeatherTestHooks {
  readonly terrain: Terrain;
  /** Your village and the wind (unit directions). */
  readonly home: V3;
  readonly wind: V3;
  setView(dir: V3, toward: V3, altitude: number): void;
  /** Makes it this hour at a place; the sky then stands still, or runs on. */
  setHour(dir: V3, hour: number, run: boolean): void;
  /** Step 158: the front the rules know of (null: none). */
  /** Step 158: your Spiritcaller is put down at a place (her spells feel the sky there). */
  bring(dir: V3): void;
  pin(front: { dir: V3; radiusM: number; storm: boolean } | null): void;
}

/** A front of the middle size (150 m across). */
const RADIUS_M = 75;
/** Places she isn't taken to. */
const NO_VISIT = ['Open sea', 'High peak'];
const FRONTS = [['None', 0], ['Light', 0.6], ['Heavy', 1], ['Thunderstorm', 1], ['Rare event', 1]] as const;
const THUNDER = 3, RARE = 4;
/** Where the front's centre stands, metres along the wind from the place looked at. */
const PLACES_M = [['Coming in', -70], ['Overhead', 0], ['Going', 70]] as const;
const HOURS = [['Morning', 8], ['Midday', 13], ['Sunset', 17.6], ['Night', 0]] as const;
const VIEWS = [['Close', 22], ['Village', 60], ['High', 190], ['Planet', 520]] as const;
const SPEEDS = [['Real', 1], ['5×', 5], ['20×', 20]] as const;
/** A drifting front starts and ends this far from the place (m). */
const PAST_M = 170;

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** The direction `m` metres from `at` along the tangent `t`. */
const along = (at: V3, t: V3, m: number): V3 => {
  const a = m / PLANET_RADIUS_M, c = Math.cos(a), s = Math.sin(a);
  return [at[0] * c + t[0] * s, at[1] * c + t[1] * s, at[2] * c + t[2] * s];
};

export class WeatherTest {
  readonly el: HTMLDivElement;
  private readonly side: HTMLDivElement;
  private readonly spots: { name: string; dir: V3 }[];
  private spot = 0;
  private front = 2;
  /** Index into PLACES_M, or its length: drifting past. */
  private where = 1;
  private hour = 1;
  private run = false;
  private view = 1;
  private speed = 1;
  private past = -PAST_M;
  private started = false;
  /** Tools: the front's centre this many metres along the wind, in place of `where` (null: as chosen). */
  shift: number | null = null;
  private pinned = '';

  constructor(private readonly h: WeatherTestHooks) {
    this.spots = [{ name: 'Village', dir: unit(h.home) }, ...findSpots(h.terrain)];
    this.el = document.createElement('div');
    this.el.className = 'spell-shop';
    this.side = document.createElement('div');
    this.side.className = 'hud hud-wood shop-list weather-list';
    this.el.append(this.side);
    document.body.appendChild(this.el);
    this.draw();
  }

  /** The places to look at (tools). */
  get places(): string[] {
    return this.spots.map((s) => s.name);
  }

  /** Chooses by number, as the buttons do (tools). `where` 3 drifts past. */
  set(c: { place?: number; front?: number; where?: number; hour?: number; run?: boolean; view?: number; speed?: number }): void {
    const moved = c.place !== undefined || c.view !== undefined, timed = c.place !== undefined || c.hour !== undefined || c.run !== undefined;
    this.spot = c.place ?? this.spot;
    this.front = c.front ?? this.front;
    if (c.where !== undefined) this.past = -PAST_M;
    this.where = c.where ?? this.where;
    this.hour = c.hour ?? this.hour;
    this.run = c.run ?? this.run;
    this.view = c.view ?? this.view;
    this.speed = c.speed ?? this.speed;
    if (moved) this.look();
    if (c.place !== undefined && !NO_VISIT.includes(this.spots[this.spot].name)) this.h.bring(this.spots[this.spot].dir);
    if (timed) this.h.setHour(this.spots[this.spot].dir, HOURS[this.hour][1], this.run);
    this.draw();
  }

  /** The wind over a place (unit tangent). */
  private windAt(at: V3): V3 {
    const w = this.h.wind, k = dot(at, w);
    return unit([w[0] - at[0] * k, w[1] - at[1] * k, w[2] - at[2] * k]);
  }

  private look(): void {
    // Across the wind, so a front passes from one side of the screen to the other.
    const at = this.spots[this.spot].dir;
    this.h.setView(at, along(at, cross(this.windAt(at), at), 40), VIEWS[this.view][1]);
  }

  update(dt: number): void {
    if (!this.started) {
      this.started = true;
      this.set({ place: this.spot });
    }
    if (this.where === PLACES_M.length) this.past = this.past > PAST_M ? -PAST_M : this.past + dt * SPEEDS[this.speed][1];
    // (Told again only when it has moved 2 m.)
    const f = this.fronts(0)[0], key = f ? `${this.front}:${f.dir.map((x) => Math.round((x * PLANET_RADIUS_M) / 2)).join()}` : '';
    if (key === this.pinned) return;
    this.pinned = key;
    this.h.pin(f ? { dir: f.dir, radiusM: f.radiusM, storm: f.storm > 0 } : null);
  }

  /** The front to draw, `ahead` seconds from now. */
  fronts(ahead: number): FrontNow[] {
    const strength = FRONTS[this.front][1];
    if (!strength) return [];
    const at = this.spots[this.spot].dir;
    const m = this.shift ?? (this.where === PLACES_M.length ? this.past + ahead * SPEEDS[this.speed][1] : PLACES_M[this.where][1]);
    const dir = along(at, this.windAt(at), m);
    return [{ dir, radiusM: RADIUS_M, strength, way: tangent(this.h.wind, dir), wet: 1, rain: 1, gaps: 0, cloud: 1, snow: 0, storm: this.front === THUNDER ? 1 : 0, rare: this.front === RARE ? 1 : 0, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0 }];
  }

  private draw(): void {
    const el = this.side;
    el.replaceChildren();
    const div = (cls: string, text: string): void => {
      const x = document.createElement('div');
      x.className = cls;
      x.textContent = text;
      el.append(x);
    };
    const row = (names: readonly string[], on: number, pick: (k: number) => void): void => {
      const r = document.createElement('div');
      r.className = 'shop-row';
      names.forEach((n, k) => {
        const b = document.createElement('button');
        b.className = 'hud-btn' + (k === on ? ' hud-on' : '');
        b.textContent = n;
        b.addEventListener('click', (e) => { e.stopPropagation(); pick(k); });
        r.append(b);
      });
      el.append(r);
    };
    const names = (list: readonly (readonly [string, number])[]): string[] => list.map((x) => x[0]);
    div('shop-title', 'Weather');
    div('shop-note', 'Pick a place and a front, then tell me in words what to change.');
    div('shop-page', 'Place');
    row(this.places, this.spot, (place) => this.set({ place }));
    div('shop-page', 'Front');
    row(names(FRONTS), this.front, (front) => this.set({ front }));
    div('shop-page', 'Where it is');
    row([...names(PLACES_M), 'Drifting past'], this.where, (where) => this.set({ where }));
    if (this.where === PLACES_M.length) row(names(SPEEDS), this.speed, (speed) => this.set({ speed }));
    div('shop-page', 'Time there');
    row(names(HOURS), this.hour, (hour) => this.set({ hour }));
    row(['Time stands still', 'Time runs'], this.run ? 1 : 0, (k) => this.set({ run: k === 1 }));
    div('shop-page', 'View');
    row(names(VIEWS), this.view, (view) => this.set({ view }));
  }
}

/** The middle of the widest stretch of each terrain on the planet, and of the open sea. */
function findSpots(T: Terrain): { name: string; dir: V3 }[] {
  const N = 1500, golden = Math.PI * (3 - Math.sqrt(5));
  const SEA = -1;
  const at: FaceST = { face: 0, s: 0, t: 0 };
  const kindAt = (d: V3): number => {
    const c = dirToFace(d[0], d[1], d[2], at);
    const i = Math.round(c.s), j = Math.round(c.t);
    const cm = T.heightAt(c.face, i, j);
    return cm < -300 ? SEA : cm < 60 ? -2 : T.terrainAt(c.face, j * (GRID_N + 1) + i);
  };
  const best = new Map<number, { score: number; dir: V3 }>();
  // Step 109: the highest land that gets snow for rain.
  let peak: V3 | null = null, top = 4400;
  for (let k = 0; k < N; k++) {
    const y = 1 - (2 * (k + 0.5)) / N, r = Math.sqrt(1 - y * y), a = golden * k;
    const d: V3 = [Math.cos(a) * r, y, Math.sin(a) * r];
    const kind = kindAt(d);
    if (kind < SEA) continue;
    if (kind === GREENWOOD || kind === GREENWILD || kind === FROSTMOOR || kind === MIREFEN || kind === EMBERLEAF || kind === STONECROWN) {
      const c = dirToFace(d[0], d[1], d[2], at), cm = T.heightAt(c.face, Math.round(c.s), Math.round(c.t));
      if (cm > top) [top, peak] = [cm, d];
    }
    const t1 = unit(cross(Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], d)), t2 = cross(d, t1);
    let score = 0;
    for (const m of [12, 25, 40]) for (let q = 0; q < 8; q++) {
      const c = Math.cos((q * Math.PI) / 4), s = Math.sin((q * Math.PI) / 4);
      if (kindAt(along(d, [t1[0] * c + t2[0] * s, t1[1] * c + t2[1] * s, t1[2] * c + t2[2] * s], m)) === kind) score++;
    }
    const b = best.get(kind);
    if (!b || score > b.score) best.set(kind, { score, dir: d });
  }
  const list = [...best].sort((a, b) => (a[0] === SEA ? 99 : a[0]) - (b[0] === SEA ? 99 : b[0])).map(([kind, b]) => ({ name: kind === SEA ? 'Open sea' : TERRAINS[kind].name, dir: b.dir }));
  return peak ? [...list, { name: 'High peak', dir: peak }] : list;
}
