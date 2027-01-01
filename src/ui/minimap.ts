import { named } from './names';
import type { FrontNow } from '../render/weatherLook';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { ARMY_LEAST, ArmyGroups } from './armyGroups';
import { stampToken, TOKEN } from './foodBadge';
import { drawLost, drawSighting, MARK_FOOD, type MapMarkers } from './mapMarkers';
import { BIG_CAP_RAD, CAP_RAD, dirToMap, groundColour, unknownColour, MAP_FILTERS, mapFrame, mapToDir, passes, type MapFilter, type MapFrame, type V3 } from './minimapMath';

/** A dot on the minimap: a direction (any length), its tribe (-1 none), and its kind. */
export interface MapDot {
  p: readonly number[];
  tribe: number;
  /** Step 154: marked by your Shades. */
  marked?: boolean;
  kind: 'unit' | 'warrior' | 'caller' | 'building' | 'village' | 'food' | 'herd' | 'goods' | 'sky' | 'camp' | 'spring';
  /** Step 182, for the big map: yours; a unit's id and kind (ROLE_*); a badge's type (mapMarkers.ts), whether that
   *  building is finished, whether it is a Storehouse; a herd no longer in sight, where it was last seen. */
  mine?: boolean;
  id?: number;
  role?: number;
  type?: number;
  done?: boolean;
  store?: boolean;
  lost?: boolean;
  /** Step 233: a building of yours under attack or on fire. */
  hit?: boolean;
  /** Step 276: a Storehouse everyone is shown: its tribe's last, or one it builds against time. */
  last?: boolean;
  /** Step 246: enemies a scout saw, no longer in sight (`lost`): everyone in this mark. */
  ids?: number[];
}

type Place = (p: readonly number[]) => { x: number; y: number; inside: boolean };

const SIZE = 196;
const RES = 128;
/** Step 182: the big map's ground picture, and the rows of it redrawn a frame. */
const BIG_RES = 256;
const BIG_ROWS = 12;
/** Rows of the ground picture redrawn a frame (the picture is swapped in once whole: no tearing). */
const ROWS_PER_FRAME = 16;

/**
 * Step 14b: the minimap, bottom left. A round view of the planet round the camera, turned so the camera looks up the
 * map: land and sea shaded by height, Huts and lodges as squares, people as dots in their tribe's dye, the
 * Spiritcallers as rings, and the part of the land on screen as a light outline. Click or drag on it to fly there.
 * The ground picture is redrawn a few rows a frame whenever the view has moved (or the land changed), into a hidden
 * canvas that is shown once complete. The dots are redrawn 10 times a second.
 *
 * Step 182: the big map (Enter, M or its button): the same map over the middle of the screen, showing more of the planet,
 * with the buildings' own badges, bands of warriors with their numbers, and buttons to show only one kind of thing. The
 * match goes on round it.
 */
/** Step 102: how long an alert flash shows (s). */
const PING_S = 6;

export class Minimap {
  readonly el: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly back = document.createElement('canvas');
  private readonly backCtx: CanvasRenderingContext2D;
  private readonly shown = document.createElement('canvas');
  private readonly shownCtx: CanvasRenderingContext2D;
  private img: ImageData;
  private hRow = new Float32Array(BIG_RES + 1).fill(NaN);
  /** Step 182: the big map is open; how far out it reaches (radians) and its picture's size; the shown picture's reach. */
  big = false;
  private cap = CAP_RAD;
  private res = RES;
  private shownCap = CAP_RAD;
  private filter: MapFilter = 'all';
  private readonly filterBtns: HTMLButtonElement[] = [];
  private readonly toggleBtn = document.createElement('button');
  private readonly bands = new ArmyGroups();
  /** The frame the shown picture was drawn for, and the one being drawn. */
  private shownFrame: MapFrame | null = null;
  private drawFrame: MapFrame | null = null;
  private row = 0;
  private dirty = true;
  private lastDots = -1;
  private frame: MapFrame = mapFrame([0, 0, 1], [0, 1, 0]);
  private dragging = false;
  private readonly tmp: V3 = [0, 0, 0];
  /** Last frame's work, ms (for the budget). */
  ms = 0;
  /** Step 14c: the fog of war at a direction (1 seen, ~0.43 explored, 0 never seen); null: no fog. */
  fogAt: ((x: number, y: number, z: number) => number) | null = null;
  /** Step 100: the weather fronts now, drawn as soft grey patches. */
  fronts: readonly FrontNow[] = [];

  constructor(
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly dyes: readonly string[],
    private readonly onFly: (dir: [number, number, number]) => void,
    private readonly art: Pick<MapMarkers, 'badge' | 'shield' | 'drawArmy'>,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'minimap';
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.el.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    for (const c of [this.back, this.shown]) c.width = c.height = RES;
    this.backCtx = this.back.getContext('2d')!;
    this.shownCtx = this.shown.getContext('2d')!;
    this.img = this.backCtx.createImageData(RES, RES);
    const fly = (e: PointerEvent): void => {
      const b = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - b.left) / b.width) * 2 - 1, y = 1 - ((e.clientY - b.top) / b.height) * 2;
      const d = mapToDir(this.frame, x, y, [0, 0, 0], this.cap);
      if (d) this.onFly([d[0], d[1], d[2]]);
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      fly(e);
    });
    this.canvas.addEventListener('pointermove', (e) => { if (this.dragging) fly(e); });
    this.canvas.addEventListener('pointerup', () => (this.dragging = false));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    // Step 182: the button on its rim, and the big map's own buttons under it.
    this.toggleBtn.className = 'hud-btn map-toggle';
    this.toggleBtn.addEventListener('click', () => {
      this.toggleBtn.blur();
      this.setBig(!this.big);
    });
    const bar = document.createElement('div');
    bar.className = 'map-filters';
    for (const [id, name] of MAP_FILTERS) {
      const b = document.createElement('button');
      b.className = 'hud-btn';
      b.textContent = named(name);
      b.addEventListener('click', () => {
        b.blur();
        this.pick(id);
      });
      this.filterBtns.push(b);
      bar.append(b);
    }
    for (const el of [bar, this.toggleBtn]) for (const t of ['pointerdown', 'pointerup', 'contextmenu'] as const) el.addEventListener(t, (e) => e.stopPropagation());
    this.el.append(this.toggleBtn, bar);
    this.pick('all');
    this.setBig(false);
  }

  private pick(f: MapFilter): void {
    this.filter = f;
    MAP_FILTERS.forEach(([id], k) => this.filterBtns[k].classList.toggle('on', id === f));
    this.lastDots = -1;
  }

  /** Step 182: opens the big map, or goes back to the small one. */
  setBig(on: boolean): void {
    this.big = on;
    this.el.classList.toggle('big', on);
    this.toggleBtn.textContent = on ? '\u2715' : '\u2922';
    this.toggleBtn.title = on ? 'Close the big map (Enter or Esc)' : 'The big map (Enter, or M with nobody selected)';
    this.cap = on ? BIG_CAP_RAD : CAP_RAD;
    this.res = on ? BIG_RES : RES;
    this.back.width = this.back.height = this.res;
    this.img = this.backCtx.createImageData(this.res, this.res);
    this.hRow.fill(NaN);
    this.dragging = false;
    // (The picture there is stays, at its own scale, until the new one is ready.)
    this.drawFrame = null;
    this.dirty = true;
    this.lastDots = -1;
    this.fit();
  }

  /** The canvas as sharp as the big map is large (the small one keeps its fixed size). Returns canvas px per mark px. */
  private fit(): number {
    const dpr = this.big ? Math.min(2, devicePixelRatio || 1) : 1;
    const want = this.big ? Math.max(SIZE, Math.round((this.canvas.clientWidth || SIZE) * dpr)) : SIZE;
    if (this.canvas.width !== want) this.canvas.width = this.canvas.height = want;
    return dpr;
  }

  /** Step 17d: alert flashes (a place, a colour, when), drawn as rings (step 102: for 6 s). */
  private readonly pings: { p: number[]; colour: string; t: number }[] = [];
  private nowMs = 0;
  ping(dir: readonly number[], colour: string): void {
    this.pings.push({ p: [dir[0], dir[1], dir[2]], colour, t: this.nowMs });
    if (this.pings.length > 12) this.pings.shift();
  }

  /** The land changed (a spell): redraw the ground picture. */
  invalidate(): void {
    this.dirty = true;
  }

  /**
   * Per frame: centre and forward of the camera (world vectors), the ground outline on screen (up to 4 points, or
   * fewer when the sky shows) and the dots: both functions, only called when the dots are redrawn (10 times a second).
   */
  update(centre: readonly number[], forward: readonly number[], footprint: () => readonly (readonly number[])[], dots: () => readonly MapDot[], nowMs: number): void {
    const t0 = performance.now();
    this.nowMs = nowMs;
    this.frame = mapFrame(centre, forward);
    // Start a new picture when the view moved enough from the shown one (or the land changed).
    if (!this.drawFrame) {
      const s = this.shownFrame;
      const moved = !s || this.dirty || dot(s.c, this.frame.c) < Math.cos((1.2 * Math.PI) / 180) || dot(s.f, this.frame.f) < Math.cos((2.5 * Math.PI) / 180);
      if (moved) {
        this.drawFrame = { c: [...this.frame.c] as V3, f: [...this.frame.f] as V3, r: [...this.frame.r] as V3 };
        this.row = 0;
        this.dirty = false;
      }
    }
    if (this.drawFrame) this.rasterRows();
    if (this.drawFrame || nowMs - this.lastDots > 100) {
      this.lastDots = nowMs;
      this.compose(footprint(), dots());
    }
    this.ms = performance.now() - t0;
  }

  private rasterRows(): void {
    const F = this.drawFrame!;
    const d = this.img.data, RES = this.res;
    const end = Math.min(RES, this.row + (this.big ? BIG_ROWS : ROWS_PER_FRAME));
    for (let y = this.row; y < end; y++) {
      const my = 1 - ((y + 0.5) / RES) * 2;
      let prev = NaN;
      for (let x = 0; x < RES; x++) {
        const mx = ((x + 0.5) / RES) * 2 - 1;
        const o = (y * RES + x) * 4;
        const dir = mapToDir(F, mx, my, this.tmp, this.cap);
        if (!dir) {
          d[o + 3] = 0;
          prev = NaN;
          continue;
        }
        const h = this.ground(dir[0], dir[1], dir[2]);
        // Light from the upper left: compare with the left and upper neighbours.
        const left = Number.isNaN(prev) ? h : prev;
        const up = y > 0 && !Number.isNaN(this.hRow[x]) ? this.hRow[x] : h;
        const shade = Math.max(0.55, Math.min(1.3, 1 + ((h - left) + (h - up)) * 0.12));
        prev = h;
        this.hRow[x] = h;
        const fog = this.fogAt ? this.fogAt(dir[0], dir[1], dir[2]) : 1;
        // Step 219: never seen: only the shape of land and sea. Darker towards the rim (the far side of the planet).
        const c = fog > 0.2 ? groundColour(h, shade) : unknownColour(h, shade);
        const fk = fog > 0.7 || fog <= 0.2 ? 1 : 0.55;
        const rim = fk - 0.35 * fk * Math.min(1, Math.max(0, (Math.hypot(mx, my) - 0.6) / 0.4));
        d[o] = ((c >> 16) & 255) * rim;
        d[o + 1] = ((c >> 8) & 255) * rim;
        d[o + 2] = (c & 255) * rim;
        d[o + 3] = 255;
      }
    }
    this.row = end;
    if (this.row >= RES) {
      this.backCtx.putImageData(this.img, 0, 0);
      // (Setting its size clears it.)
      this.shown.width = this.shown.height = RES;
      this.shownCap = this.cap;
      this.shownCtx.drawImage(this.back, 0, 0);
      this.shownFrame = this.drawFrame;
      this.drawFrame = null;
      this.hRow.fill(NaN);
    }
  }

  /** The marks on the small map: buildings, then people, then the Spiritcallers on top. */
  private smallDots(dots: readonly MapDot[], P: Place, h: number): void {
    const g = this.ctx;
    for (const pass of ['building', 'unit', 'caller'] as const)
      for (const dt of dots) {
        const k = dt.kind === 'warrior' ? 'unit' : dt.kind === 'unit' || dt.kind === 'caller' ? dt.kind : 'building';
        if (k !== pass) continue;
        const q = P(dt.p);
        if (!q.inside) continue;
        const col = dt.tribe >= 0 ? this.dyes[dt.tribe % this.dyes.length] : '#c8c0a8';
        if (dt.kind === 'building') {
          g.fillStyle = col;
          g.strokeStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(q.x - 2.5, q.y - 2.5, 5, 5);
          g.strokeRect(q.x - 2.5, q.y - 2.5, 5, 5);
        } else if (dt.kind === 'food') {
          // Step 144: a Food Source found. Step 270: its painted token.
          stampToken(g, (dt.type ?? MARK_FOOD) - MARK_FOOD, q.x, q.y, TOKEN.small);
        } else if (dt.kind === 'herd') {
          // Step 146: a herd in sight: a pale hide. Step 182: one lost sight of: only its outline, where it was last seen.
          g.fillStyle = '#d8b27a';
          g.strokeStyle = dt.lost ? 'rgba(216,178,122,0.9)' : 'rgba(0,0,0,0.75)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(q.x - 3.4, q.y - 2.4);
          g.lineTo(q.x + 3.4, q.y - 2.4);
          g.lineTo(q.x, q.y + 3.4);
          g.closePath();
          if (!dt.lost) g.fill();
          g.stroke();
        } else if (dt.kind === 'camp') {
          // Step 209: a camp of Wanderers: a pale grey shelter; only its outline where one was last seen.
          g.fillStyle = '#d9d4ca';
          g.strokeStyle = dt.lost ? 'rgba(217,212,202,0.9)' : 'rgba(0,0,0,0.8)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(q.x, q.y - 4.2);
          g.lineTo(q.x + 4.2, q.y + 3);
          g.lineTo(q.x - 4.2, q.y + 3);
          g.closePath();
          if (!dt.lost) g.fill();
          g.stroke();
        } else if (dt.kind === 'goods') {
          // Step 182: goods on the ground: a small brown bundle.
          g.fillStyle = '#b08a55';
          g.strokeStyle = 'rgba(0,0,0,0.75)';
          g.lineWidth = 1;
          g.fillRect(q.x - 1.8, q.y - 1.8, 3.6, 3.6);
          g.strokeRect(q.x - 1.8, q.y - 1.8, 3.6, 3.6);
        } else if (dt.kind === 'spring') {
          // Step 280: a Spirit Spring: a drop of light in a ring, in its holder's colour.
          g.beginPath();
          g.arc(q.x, q.y, 4.4, 0, Math.PI * 2);
          g.fillStyle = dt.tribe >= 0 ? col : '#0d3b46';
          g.fill();
          g.lineWidth = 3;
          g.strokeStyle = 'rgba(0,0,0,0.8)';
          g.stroke();
          g.lineWidth = 1.4;
          g.strokeStyle = '#8ff0ff';
          g.stroke();
          g.beginPath();
          g.arc(q.x, q.y, 1.5, 0, Math.PI * 2);
          g.fillStyle = '#d8fbff';
          g.fill();
        } else if (dt.kind === 'sky') {
          // Step 182: the Sky Stone: a pale violet star.
          g.fillStyle = '#c9b3ff';
          g.strokeStyle = 'rgba(0,0,0,0.8)';
          g.lineWidth = 1;
          g.beginPath();
          for (let n = 0; n < 8; n++) {
            const a = (n / 8) * Math.PI * 2, r = n % 2 ? 1.7 : 4.6;
            g.lineTo(q.x + Math.sin(a) * r, q.y - Math.cos(a) * r);
          }
          g.closePath();
          g.fill();
          g.stroke();
        } else if (dt.kind === 'village') this.villageRing(q, col, h);
        else if (dt.lost) {
          // Step 246: enemies a scout saw here: only their outline.
          g.strokeStyle = 'rgba(0,0,0,0.75)';
          g.lineWidth = 3.4;
          g.strokeRect(q.x - 3, q.y - 3, 6, 6);
          g.strokeStyle = col;
          g.lineWidth = 1.6;
          g.strokeRect(q.x - 3, q.y - 3, 6, 6);
        } else if (dt.kind === 'caller') {
          g.strokeStyle = '#9ff3ea';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(q.x, q.y, 3.5, 0, Math.PI * 2);
          g.stroke();
        } else {
          g.fillStyle = col;
          const r = dt.kind === 'warrior' ? 2.2 : 1.6;
          g.fillRect(q.x - r, q.y - r, r * 2, r * 2);
        }
        if (dt.marked) this.markRing(q, 4.6);
      }
    for (const dt of dots) if (dt.last) this.lastRing(P(dt.p), this.dyes[dt.tribe % this.dyes.length], 6.5);
  }

  /** Step 276: round a Storehouse everyone is shown: a breathing ring in its tribe's colour, edged light. */
  private lastRing(q: { x: number; y: number; inside: boolean }, col: string, r: number): void {
    if (!q.inside) return;
    const g = this.ctx, a = r * (1 + 0.14 * Math.sin(performance.now() / 260));
    for (const [w, c] of [[4.6, 'rgba(0,0,0,0.7)'], [3, '#fff3cf'], [1.6, col]] as const) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.beginPath();
      g.arc(q.x, q.y, a, 0, Math.PI * 2);
      g.stroke();
    }
  }

  private villageRing(q: { x: number; y: number }, col: string, h: number): void {
    const g = this.ctx;
    g.strokeStyle = col;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(q.x, q.y, (45 / PLANET_RADIUS_M / this.cap) * h, 0, Math.PI * 2);
    g.stroke();
  }

  private markRing(q: { x: number; y: number }, r: number): void {
    const g = this.ctx;
    g.strokeStyle = '#fff3cf';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(q.x, q.y, r, 0, Math.PI * 2);
    g.stroke();
  }

  /**
   * Step 182: the marks on the big map: the same badges as over the land, each building with its own picture, warriors as
   * shields and bands of them as one shield with a number. Only what the chosen filter lets through.
   */
  private bigDots(dots: readonly MapDot[], P: Place, h: number): void {
    const g = this.ctx, art = this.art;
    const at = dots.filter((d) => passes(this.filter, d)).map((d) => ({ d, q: P(d.p) })).filter((x) => x.q.inside);
    const stamp = (pic: HTMLCanvasElement | null, q: { x: number; y: number }, size: number): void => {
      if (pic) g.drawImage(pic, q.x - size / 2, q.y - size / 2, size, size);
    };
    for (const { d, q } of at) if (d.kind === 'village') this.villageRing(q, this.dyes[d.tribe % this.dyes.length], h);
    // Huts first and small, the other buildings larger over them; Campfires and woodpiles have no badge.
    for (const huts of [true, false])
      for (const { d, q } of at) if (d.kind === 'building' && (d.type === 0) === huts) stamp(art.badge(d.type ?? 0, d.tribe, !!d.mine, d.done), q, huts ? 13 : 19);
    for (const { d, q } of at) {
      if (d.kind !== 'food' && d.kind !== 'goods' && d.kind !== 'herd' && d.kind !== 'sky' && d.kind !== 'camp' && d.kind !== 'spring') continue;
      const size = d.kind === 'goods' ? 16 : d.kind === 'sky' || d.kind === 'spring' ? 24 : 20;
      g.globalAlpha = d.lost ? 0.55 : 1;
      if (d.kind === 'food') stampToken(g, (d.type ?? MARK_FOOD) - MARK_FOOD, q.x, q.y, TOKEN.big);
      else stamp(art.badge(d.type ?? 0, d.kind === 'spring' ? d.tribe : -1, true), q, size);
      if (d.lost) drawLost(g, q.x, q.y, size, 1);
      g.globalAlpha = 1;
    }
    // Step 246: enemies where a scout last saw them.
    for (const { d, q } of at) if (d.ids) drawSighting(g, art, q.x, q.y, 20, { ids: d.ids, tribe: d.tribe, role: d.role ?? 0, caller: d.kind === 'caller' }, 0.6);
    for (const { d, q } of at) {
      if (d.kind !== 'unit' || d.ids) continue;
      g.fillStyle = d.tribe >= 0 ? this.dyes[d.tribe % this.dyes.length] : '#c8c0a8';
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(q.x, q.y, 2.4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    const war = at.filter((x) => x.d.kind === 'warrior' && x.d.id !== undefined);
    const bands = this.bands.regroup(war.map(({ d, q }) => ({ id: d.id!, side: d.tribe * 2 + (d.mine ? 1 : 0), role: d.role ?? 1, x: q.x, y: q.y })), 20);
    const alone = new Set<number>();
    for (const b of bands) if (b.ids.length < ARMY_LEAST) for (const id of b.ids) alone.add(id);
    for (const { d, q } of war) if (alone.has(d.id!)) stamp(art.shield(d.role ?? 1, d.tribe, !!d.mine), q, 14);
    for (let k = bands.length - 1; k >= 0; k--) {
      const b = bands[k];
      if (b.ids.length >= ARMY_LEAST) art.drawArmy(g, b, 20 + Math.min(8, Math.sqrt(b.ids.length) * 1.5), b.side >> 1, (b.side & 1) === 1, 0);
    }
    for (const { d, q } of at) if (d.kind === 'caller' && !d.ids) stamp(art.shield(0, d.tribe, !!d.mine, true), q, 24);
    for (const { d, q } of at) if (d.marked) this.markRing(q, 9);
    // (Whatever the filter.)
    for (const d of dots) if (d.last) this.lastRing(P(d.p), this.dyes[d.tribe % this.dyes.length], 14);
  }

  private compose(footprint: readonly (readonly number[])[], dots: readonly MapDot[]): void {
    const g = this.ctx, u = this.fit(), S = this.canvas.width / u, h = S / 2, cap = this.cap;
    g.setTransform(u, 0, 0, u, 0, 0);
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.arc(h, h, h - 1, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#15130f';
    g.fillRect(0, 0, S, S);
    // The ground picture, turned from the frame it was drawn in to the camera's frame now.
    const s = this.shownFrame;
    if (s) {
      const a = dirToMap(this.frame, s.c, cap);
      const fy = dirToMap(this.frame, offset(s.c, s.f, 0.05), cap);
      const ang = Math.atan2(fy.x - a.x, fy.y - a.y);
      g.save();
      g.translate(h + a.x * h, h - a.y * h);
      g.rotate(ang);
      g.imageSmoothingEnabled = true;
      const e = (h * this.shownCap) / cap;
      g.drawImage(this.shown, -e, -e, e * 2, e * 2);
      g.restore();
    }
    // Step 100: the weather fronts, soft at the rim like their shadows.
    for (const f of this.fronts) {
      const m = dirToMap(this.frame, f.dir, cap), r = (f.radiusM / PLANET_RADIUS_M / cap) * h;
      const x = h + m.x * h, y = h - m.y * h;
      if (f.strength <= 0 || Math.hypot(x - h, y - h) > h + r) continue;
      const soft = g.createRadialGradient(x, y, r * 0.35, x, y, r);
      // (Step 156: a thunderstorm is a darker patch with a small lightning mark. Step 281: a wall of sand is a brown one. Step 285: northern lights are green. An ash storm is near black, and red; a blizzard is white, a monsoon a deep blue-green, dry lightning violet, ghost fog a pale green, a leaf gale orange, a hailstorm an icy blue, a squall slate.)
      const wall = f.rare * f.sand > 0.2, grey = f.storm > 0.3 ? '92,100,124' : wall ? '196,132,70' : f.north > 0.3 ? '96,220,150' : f.soot > 0.3 ? '92,34,24' : f.white > 0.3 ? '246,250,255' : f.pour > 0.3 ? '54,104,118' : f.dry > 0.3 ? '104,84,138' : f.ghost > 0.3 ? '176,212,198' : f.gale > 0.3 ? '226,120,36' : f.hail > 0.3 ? '150,190,232' : f.squall > 0.3 ? '58,78,98' : '196,204,214';
      soft.addColorStop(0, `rgba(${grey},${((f.storm > 0.3 || wall || f.soot > 0.3 || f.white > 0.3 || f.pour > 0.3 || f.dry > 0.3 || f.ghost > 0.3 || f.gale > 0.3 || f.hail > 0.3 || f.squall > 0.3 ? 0.85 : 0.7) * f.strength).toFixed(3)})`);
      soft.addColorStop(1, `rgba(${grey},0)`);
      g.fillStyle = soft;
      g.fillRect(x - r, y - r, r * 2, r * 2);
      if (f.storm > 0.3 && m.inside) {
        g.beginPath();
        for (const [k, [a, b]] of ([[1.5, -7], [-4, 1], [-0.5, 1], [-1.5, 7], [4, -1.5], [0.5, -1.5]] as const).entries()) g[k ? 'lineTo' : 'moveTo'](x + a, y + b);
        g.closePath();
        g.fillStyle = '#ffe9a0';
        g.strokeStyle = 'rgba(0,0,0,0.75)';
        g.lineWidth = 1.5;
        g.stroke();
        g.fill();
      }
    }
    const P: Place = (p) => {
      const m = dirToMap(this.frame, p, cap);
      return { x: h + m.x * h, y: h - m.y * h, inside: m.inside };
    };
    if (this.big) this.bigDots(dots, P, h);
    else this.smallDots(dots, P, h);
    // Step 233: your buildings under attack pulse red until they are let be.
    for (const d of dots) {
      const q = d.hit ? P(d.p) : null;
      if (!q?.inside) continue;
      const beat = 0.5 + 0.5 * Math.sin(this.nowMs / 110), r = this.big ? 13 : 5.5;
      g.fillStyle = `rgba(255,48,28,${(0.25 + 0.5 * beat).toFixed(2)})`;
      g.strokeStyle = '#ff3a22';
      g.lineWidth = this.big ? 2.5 : 1.6;
      g.beginPath();
      g.arc(q.x, q.y, r + beat * (this.big ? 5 : 3), 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    // Step 17d: alert flashes: two rings closing in on the place, then fading. Step 102: longer, with a bright spot in
    // the middle that blinks, and one beyond the map's rim (the far side) as an arrow on the rim pointing the way.
    for (let k = this.pings.length - 1; k >= 0; k--) {
      const pg = this.pings[k], age = (this.nowMs - pg.t) / 1000;
      if (age > PING_S) {
        this.pings.splice(k, 1);
        continue;
      }
      const q = P(pg.p);
      const fade = Math.min(1, (PING_S - age) / 1.5);
      g.strokeStyle = g.fillStyle = pg.colour;
      if (!q.inside) {
        const dx = q.x - h, dy = q.y - h, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
        const r = h - 5 - 3 * Math.abs(Math.sin(age * 5));
        g.globalAlpha = fade;
        g.beginPath();
        g.moveTo(h + ux * r, h + uy * r);
        g.lineTo(h + ux * (r - 10) - uy * 7, h + uy * (r - 10) + ux * 7);
        g.lineTo(h + ux * (r - 10) + uy * 7, h + uy * (r - 10) - ux * 7);
        g.closePath();
        g.fill();
        g.globalAlpha = 1;
        continue;
      }
      g.globalAlpha = fade * (0.55 + 0.45 * Math.sin(age * 9));
      g.beginPath();
      g.arc(q.x, q.y, 3, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = fade;
      g.lineWidth = 2;
      for (const ph of [0, 0.5]) {
        const f = ((age + ph) % 1);
        g.beginPath();
        g.arc(q.x, q.y, 4 + (1 - f) * 18, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    // The land on screen.
    if (footprint.length >= 2) {
      g.strokeStyle = 'rgba(245,235,205,0.9)';
      g.lineWidth = 1.2;
      g.beginPath();
      footprint.forEach((p, i) => {
        const q = P(p);
        if (i === 0) g.moveTo(q.x, q.y);
        else g.lineTo(q.x, q.y);
      });
      g.closePath();
      g.stroke();
    }
    g.restore();
    // Rim.
    g.strokeStyle = 'rgba(70,52,34,0.95)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(h, h, h - 1.5, 0, Math.PI * 2);
    g.stroke();
  }
}

const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const offset = (c: readonly number[], f: readonly number[], k: number): number[] => [c[0] + f[0] * k, c[1] + f[1] * k, c[2] + f[2] * k];
