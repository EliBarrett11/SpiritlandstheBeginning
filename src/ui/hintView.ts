/**
 * Step 297 (Elliott): the hint that is up, floating in the world over what it speaks of, as the other words in the world
 * do (marks.ts): a thread of light down to its place, soft in and out, with Close and Turn off hints under it. While its
 * place is out of view or behind the planet, its name waits at the window's edge with an arrow that way; clicked, the
 * view flies there. Which hint, and over what: hints.ts and `updateHints` in main.ts.
 */
import * as THREE from 'three/webgpu';
import { fit } from './fit';
import type { Hint } from './hints';
import { ic } from './icons';
import { taughtHtml } from './names';

export interface HintHost { close(): void; off(): void; fly(p: THREE.Vector3): void }

/** How long one is on its way out (s). */
const GONE = 0.75;

export class HintView {
  readonly el = document.createElement('div');
  private readonly at = document.createElement('div');
  private readonly mk = document.createElement('div');
  private readonly body = document.createElement('div');
  private readonly arrow: HTMLElement;
  private up: Hint | null = null;
  private next: Hint | null = null;
  private done = false;
  private since = 0;
  private edge = false;
  private w = 0;
  private h = 0;
  private z = 0;
  private placed = false;
  private readonly p = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();

  constructor(private readonly host: HintHost) {
    this.el.className = 'lk world-marks world-hint';
    this.at.className = 'mk-at';
    this.mk.className = 'mk hint';
    this.mk.setAttribute('role', 'status');
    this.mk.innerHTML = '<span class="veil"></span><div class="mk-in"><div class="hint-body"></div><div class="hint-acts"></div></div><span class="thread"><i></i><i></i><i></i></span><svg class="hint-arrow" viewBox="-20 -20 40 40" width="40" height="40"><path d="M-9 -11 L9 0 L-9 11 L-4 0 Z"/></svg>';
    this.body = this.mk.querySelector('.hint-body')!;
    this.arrow = this.mk.querySelector<HTMLElement>('.hint-arrow')!;
    const button = (label: string, tip: string, does: () => void): void => {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = tip;
      b.addEventListener('click', (e) => { e.stopPropagation(); b.blur(); does(); });
      this.mk.querySelector('.hint-acts')!.append(b);
    };
    button('Close', 'Not again in this match', () => this.host.close());
    button('Turn off hints', 'No more hints, until you switch them on again in Settings (Esc)', () => this.host.off());
    this.body.addEventListener('click', () => { if (this.edge) this.host.fly(this.goal); });
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    this.at.append(this.mk);
    this.at.style.display = 'none';
    this.el.append(this.at);
    document.body.append(this.el);
  }

  /** Which hint should show (`done`: it was just followed). */
  set(h: Hint | null, done: boolean): void {
    this.next = h;
    this.done = done;
  }

  /** Per frame. `at`: what it floats over; `back`: something there is being read; `aims`: the player is pointing at the land (its buttons let clicks through). */
  place(at: THREE.Vector3 | null, camera: THREE.Camera, under: THREE.Vector3, back: boolean, aims: boolean): void {
    const now = performance.now() / 1000;
    if (this.next !== this.up) {
      // The one that was up goes first, where it is.
      if (this.up && this.mk.classList.contains('on')) {
        this.mk.classList.remove('on');
        this.since = now;
      }
      if (this.up && now - this.since < GONE) return;
      this.up = this.next;
      this.placed = false;
      this.at.style.display = this.up ? '' : 'none';
      if (!this.up) return;
      this.body.innerHTML = `<div class="hint-title">${ic(this.up.icon, 30)}<b>${taughtHtml(this.up.title)}</b></div><div class="hint-text">${taughtHtml(this.up.text)}</div>`;
      this.edge = false;
      this.measure();
    }
    if (!this.up || !at) return;
    this.mk.classList.toggle('followed', this.done);
    this.at.classList.toggle('back', back && !this.edge);
    this.mk.classList.toggle('aims', aims || back);
    this.goal.copy(at);
    const W = innerWidth, H = innerHeight, z = fit().z, L = fit().colW + 8;
    if (z !== this.z) this.measure();
    // (Nothing shows through the planet.)
    const faces = this.a.copy(at).normalize().dot(this.b.copy(camera.position).sub(at)) > 0;
    const p = this.p.copy(at).project(camera), px = ((p.x + 1) / 2) * W, py = ((1 - p.y) / 2) * H, slack = this.edge ? 30 : -30;
    const out = !faces || p.z >= 1 || px < L + slack || px > W - slack || py < slack || py > H - slack;
    if (out !== this.edge) {
      this.edge = out;
      this.mk.classList.toggle('edge', out);
      this.measure();
    }
    const d = camera.position.distanceTo(at), k = z * (out ? 0.9 : Math.max(0.82, Math.min(1, 60 / d + 0.5))), half = (this.w * k) / 2, tall = this.h * k;
    let x = px, y = py;
    if (out) {
      // Towards it over the ground, as seen from here.
      const mid = this.p.copy(under).normalize().multiplyScalar(at.length()), way = this.a.copy(at).addScaledVector(this.b.copy(mid).normalize(), -at.dot(this.b)).normalize();
      const q = this.b.copy(mid).addScaledVector(way, 4).project(camera), qx = q.x * W, qy = -q.y * H, m = mid.project(camera);
      let dx = qx - m.x * W, dy = qy + m.y * H;
      const n = Math.hypot(dx, dy) || 1;
      dx /= n;
      dy /= n;
      const x0 = L + half + 30 * k, x1 = W - half - 30 * k, y0 = tall + 24 * k, y1 = H - 190 * z, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const far = Math.min(Math.abs(dx) > 1e-4 ? (x1 - x0) / 2 / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-4 ? (y1 - y0) / 2 / Math.abs(dy) : Infinity);
      x = cx + dx * far;
      y = cy + dy * far;
      // The arrow stands at the side of the words that looks that way.
      const r = Math.min((this.w / 2 + 16) / Math.max(1e-4, Math.abs(dx)), (this.h / 2 + 16) / Math.max(1e-4, Math.abs(dy)));
      this.arrow.style.transform = `translate(-50%, -50%) translate(${(dx * r).toFixed(1)}px, ${(dy * r).toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`;
    }
    // Kept inside the window, clear of the left panel and the map.
    const map = fit().mapD + 60 * z;
    x = Math.max(L + half, Math.min(W - half - 8, x));
    y = Math.max(tall + 8, Math.min(H - 6, y));
    if (y - tall < map && x + half > W - map) x = Math.max(L + half, W - map - half);
    this.at.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(3)})`;
    if (!this.placed) {
      this.placed = true;
      void this.mk.offsetWidth;
      this.mk.classList.add('on');
    }
  }

  /** Its size at full scale: read only when its words or the window change. */
  private measure(): void {
    this.z = fit().z;
    this.w = this.at.offsetWidth;
    this.h = this.at.offsetHeight;
  }
}
