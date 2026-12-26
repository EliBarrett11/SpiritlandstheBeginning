import type { FrontNow } from '../render/weatherLook';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { CAP_RAD, dirToMap, groundColour, mapFrame, mapToDir, type MapFrame, type V3 } from './minimapMath';

/** A dot on the minimap: a direction (any length), its tribe (-1 none), and its kind. */
export interface MapDot {
  p: readonly number[];
  tribe: number;
  /** Step 154: marked by your Shades. */
  marked?: boolean;
  kind: 'unit' | 'warrior' | 'caller' | 'building' | 'village' | 'food' | 'herd';
}

const SIZE = 196;
const RES = 128;
/** Rows of the ground picture redrawn a frame (the picture is swapped in once whole: no tearing). */
const ROWS_PER_FRAME = 16;

/**
 * Step 14b: the minimap, bottom left. A round view of the planet round the camera, turned so the camera looks up the
 * map: land and sea shaded by height, Huts and lodges as squares, people as dots in their tribe's dye, the
 * Spiritcallers as rings, and the part of the land on screen as a light outline. Click or drag on it to fly there.
 * The ground picture is redrawn a few rows a frame whenever the view has moved (or the land changed), into a hidden
 * canvas that is shown once complete. The dots are redrawn 10 times a second.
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
  private readonly img: ImageData;
  private readonly hRow = new Float32Array(RES + 1);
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
      const d = mapToDir(this.frame, x, y);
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
    const d = this.img.data;
    const end = Math.min(RES, this.row + ROWS_PER_FRAME);
    for (let y = this.row; y < end; y++) {
      const my = 1 - ((y + 0.5) / RES) * 2;
      let prev = NaN;
      for (let x = 0; x < RES; x++) {
        const mx = ((x + 0.5) / RES) * 2 - 1;
        const o = (y * RES + x) * 4;
        const dir = mapToDir(F, mx, my, this.tmp);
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
        const c = groundColour(h, shade);
        // Darker towards the rim (the far side of the planet).
        const fog = this.fogAt ? this.fogAt(dir[0], dir[1], dir[2]) : 1;
        const fk = fog > 0.7 ? 1 : fog > 0.2 ? 0.55 : 0.13;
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
      this.shownCtx.clearRect(0, 0, RES, RES);
      this.shownCtx.drawImage(this.back, 0, 0);
      this.shownFrame = this.drawFrame;
      this.drawFrame = null;
      this.hRow.fill(NaN);
    }
  }

  private compose(footprint: readonly (readonly number[])[], dots: readonly MapDot[]): void {
    const g = this.ctx, S = SIZE, h = S / 2;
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
      const a = dirToMap(this.frame, s.c);
      const fy = dirToMap(this.frame, offset(s.c, s.f, 0.05));
      const ang = Math.atan2(fy.x - a.x, fy.y - a.y);
      g.save();
      g.translate(h + a.x * h, h - a.y * h);
      g.rotate(ang);
      g.imageSmoothingEnabled = true;
      g.drawImage(this.shown, -h, -h, S, S);
      g.restore();
    }
    // Step 100: the weather fronts, soft at the rim like their shadows.
    for (const f of this.fronts) {
      const m = dirToMap(this.frame, f.dir), r = (f.radiusM / PLANET_RADIUS_M / CAP_RAD) * h;
      const x = h + m.x * h, y = h - m.y * h;
      if (f.strength <= 0 || Math.hypot(x - h, y - h) > h + r) continue;
      const soft = g.createRadialGradient(x, y, r * 0.35, x, y, r);
      // (Step 156: a thunderstorm is a darker patch with a small lightning mark.)
      const grey = f.storm > 0.3 ? '92,100,124' : '196,204,214';
      soft.addColorStop(0, `rgba(${grey},${((f.storm > 0.3 ? 0.85 : 0.7) * f.strength).toFixed(3)})`);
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
    const P = (p: readonly number[]): { x: number; y: number; inside: boolean } => {
      const m = dirToMap(this.frame, p);
      return { x: h + m.x * h, y: h - m.y * h, inside: m.inside };
    };
    // Buildings, then people, then the Spiritcallers on top.
    for (const pass of ['building', 'unit', 'caller'] as const)
      for (const dt of dots) {
        const k = dt.kind === 'warrior' ? 'unit' : dt.kind === 'village' || dt.kind === 'food' || dt.kind === 'herd' ? 'building' : dt.kind;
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
          // Step 144: a grove found: a ripe fruit.
          g.fillStyle = '#e2622b';
          g.strokeStyle = 'rgba(0,0,0,0.7)';
          g.lineWidth = 1;
          g.beginPath();
          g.arc(q.x, q.y, 2.8, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        } else if (dt.kind === 'herd') {
          // Step 146: a herd in sight: a pale hide.
          g.fillStyle = '#d8b27a';
          g.strokeStyle = 'rgba(0,0,0,0.75)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(q.x - 3.4, q.y - 2.4);
          g.lineTo(q.x + 3.4, q.y - 2.4);
          g.lineTo(q.x, q.y + 3.4);
          g.closePath();
          g.fill();
          g.stroke();
        } else if (dt.kind === 'village') {
          g.strokeStyle = col;
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(q.x, q.y, (45 / 200 / CAP_RAD) * h, 0, Math.PI * 2);
          g.stroke();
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
        if (dt.marked) {
          g.strokeStyle = '#fff3cf';
          g.lineWidth = 1.2;
          g.beginPath();
          g.arc(q.x, q.y, 4.6, 0, Math.PI * 2);
          g.stroke();
        }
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
