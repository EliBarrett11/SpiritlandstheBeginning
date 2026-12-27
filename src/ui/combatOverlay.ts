/**
 * Step 11a: health bars and the under-attack ping, drawn on a 2D canvas over the game (cheap: only the hurt and the
 * selected get a bar).
 *  - Health bars: over a unit that is hurt or selected (yours and enemies), in its tribe's colour; over a building
 *    that is damaged or selected, wider, with a flame mark while it burns.
 *  - Under attack: when a unit or building of yours is hit off screen, a short ping on the screen edge pointing at
 *    it, at most one every 5 s per place (places within 25 m count as one).
 */
import * as THREE from 'three/webgpu';
import { ROLE_WANDERER, type Unit } from '../sim/units';
import type { Building } from '../sim/buildings';
import { vehicleShapes } from './yardPanel';

/** The tribes' bar colours (Bison red, Lion blue, Serpent green, Owl ochre: the style bible's dyes, brightened). */
const TRIBE_BAR = ['#c8402c', '#3d6fc4', '#3f9a52', '#d2a234'];

export interface OverlaySources {
  units: () => readonly Unit[];
  buildings: () => readonly Building[];
  hpMax: (u: Unit) => number;
  /** Building health 0..1000 is drawn as a fraction. */
  selected: () => ReadonlySet<number>;
  selectedBuilding: () => number;
  /** A unit's drawn head (world, null when not drawn), a building's top (world). */
  headOf: (id: number, out: THREE.Vector3) => THREE.Vector3 | null;
  buildingTop: (b: Building, out: THREE.Vector3) => THREE.Vector3;
  /** The tribe a unit shows to the player (a disguised Shade: the imitated tribe), a building's village. */
  shownTribe: (u: Unit) => number;
  villageOf: (b: Building) => number;
  player: () => number;
  /** The rules' tick and each building's last hit tick. */
  tick: () => number;
  buildingHurt: () => ReadonlyMap<number, number>;
  /** Step 189: your finished Dock or Balloon Hut under the pointer (null: none). */
  yard?: () => YardSign | null;
}

/** Step 189: what floats over a hovered Dock or Balloon Hut: how far on the first is (0..100), how many in work and ready. */
export interface YardSign { b: Building; boat: boolean; dye: string; part: number; wait: boolean; jobs: number; ready: number }

interface Ping {
  at: THREE.Vector3;
  t: number;
}

export class CombatOverlay {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly v = new THREE.Vector3();
  private readonly pings: Ping[] = [];
  /** Step 189: the signs over yards, with how far each has faded in (under 0: waiting to). */
  private readonly signs = new Map<number, { s: YardSign; a: number }>();
  private signAt = 0;
  /** Places pinged lately (5 s each). */
  private readonly recent: Ping[] = [];
  ms = 0;
  /** Step 17b: Alt held: every unit's and building's bar, not only the hurt and the selected. */
  allBars = false;

  constructor(private readonly src: OverlaySources) {
    Object.assign(this.canvas.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '5' });
    this.canvas.className = 'combat-overlay';
    document.body.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
  }

  private bar(x: number, y: number, w: number, frac: number, colour: string): void {
    const g = this.g, h = Math.max(3, Math.round(w / 9));
    g.fillStyle = 'rgba(12,8,6,0.75)';
    g.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
    g.fillStyle = colour;
    g.fillRect(x - w / 2, y, Math.max(0, w * frac), h);
  }

  /**
   * Step 189 (Elliott 2026-12-27: what appears in the world is in the world, not in a box; it floats over the building
   * when hovered and fades in and out): the vehicle itself over a hovered Dock or Balloon Hut, a ghost that fills with
   * colour as it is built, with a mark for each one more in work or ready below it. a: 0..1 how far it has faded in.
   */
  private yardSign(x: number, y: number, size: number, a: number, now: number, s: YardSign): void {
    const g = this.g, k = size / 160, v = vehicleShapes(s.boat);
    g.save();
    // It rises a little as it appears, and then rides the air.
    g.translate(x - size / 2, y - size * 0.8 + (1 - a) * size * 0.12 + Math.sin(now * 1.4) * size * 0.015);
    g.scale(k, k);
    g.lineJoin = g.lineCap = 'round';
    g.shadowColor = 'rgba(0,0,0,0.7)';
    g.shadowBlur = 5;
    g.globalAlpha = a * 0.75;
    g.strokeStyle = '#f1dfb8';
    g.lineWidth = 1.6 / Math.min(1, k);
    for (const p of v.line) g.stroke(p);
    if (s.part > 0) {
      const top = 118 - 1.14 * s.part;
      g.save();
      g.beginPath();
      g.rect(-10, top, 180, 124);
      g.clip();
      g.shadowBlur = 0;
      g.globalAlpha = a * 0.95;
      g.fillStyle = s.boat ? '#8a5f38' : '#c9a777';
      for (const p of v.body) g.fill(p);
      g.fillStyle = s.dye;
      g.fill(v.dye[0]);
      g.strokeStyle = '#1e120a';
      for (const p of v.line) g.stroke(p);
      g.restore();
    }
    // One mark for each: ready (bright), in work (amber, breathing while it waits for wood).
    const marks = s.ready + s.jobs;
    for (let n = 0; n < marks; n++) {
      const done = n < s.ready;
      g.globalAlpha = a * (!done && s.wait && n === s.ready ? 0.55 + 0.45 * Math.sin(now * 4) : 1);
      g.fillStyle = done ? '#fff0d0' : '#f0a040';
      g.beginPath();
      const mx = 80 + (n - (marks - 1) / 2) * 15;
      g.moveTo(mx, 129);
      g.lineTo(mx + 4.5, 135);
      g.lineTo(mx, 141);
      g.lineTo(mx - 4.5, 135);
      g.fill();
    }
    g.restore();
  }

  update(camera: THREE.Camera, now: number): void {
    const t0 = performance.now();
    const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
    }
    const g = this.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const sel = this.src.selected();
    const me = this.src.player();
    const T = this.src.tick();
    const camPos = camera.position;
    const proj = (p: THREE.Vector3): { x: number; y: number; on: boolean; d: number } => {
      const d = p.distanceTo(camPos);
      const q = this.v.copy(p).project(camera);
      return { x: ((q.x + 1) / 2) * W, y: ((1 - q.y) / 2) * H, on: q.z < 1 && q.x > -1 && q.x < 1 && q.y > -1 && q.y < 1, d };
    };
    const head = new THREE.Vector3();
    for (const u of this.src.units()) {
      if (u.state !== 0 && u.state !== 2) continue;
      const max = this.src.hpMax(u);
      const isSel = sel.has(u.id);
      // Hurt (or selected); and a fresh hit on one of yours off screen pings.
      if (u.hp >= max && !isSel && T - u.hurt > 30 && !this.allBars) continue;
      if (!this.src.headOf(u.id, head)) continue;
      const s = proj(head);
      if (u.village === me && u.role !== ROLE_WANDERER && u.hurt >= 0 && T - u.hurt < 2 && !s.on) this.ping(head, now);
      if (!s.on || s.d > (this.allBars ? 260 : 160) || (u.hp >= max && !isSel && !this.allBars)) continue;
      const w = Math.max(18, Math.min(44, 1400 / s.d));
      this.bar(s.x, s.y - w * 0.5, w, Math.max(0, u.hp) / max, TRIBE_BAR[this.src.shownTribe(u) & 3]);
    }
    const selB = this.src.selectedBuilding();
    const hurtB = this.src.buildingHurt();
    for (const b of this.src.buildings()) {
      if (b.state === 4 || b.progress <= 0) continue;
      const hit = hurtB.get(b.id) ?? -1;
      if (b.health >= 1000 && b.fire === 0 && b.id !== selB && !this.allBars) continue;
      const top = this.src.buildingTop(b, head);
      const s = proj(top);
      const mine = this.src.villageOf(b) === me;
      if (mine && hit >= 0 && T - hit < 2 && !s.on) this.ping(top, now);
      if (!s.on || s.d > 220) continue;
      const w = Math.max(36, Math.min(90, 3200 / s.d));
      this.bar(s.x, s.y - 14, w, b.health / 1000, TRIBE_BAR[this.src.villageOf(b) & 3]);
      if (b.fire > 0) {
        g.fillStyle = '#ffb347';
        g.font = '600 12px sans-serif';
        g.fillText('🔥', s.x + w / 2 + 3, s.y - 4);
      }
    }
    // Step 189: the vehicle over a hovered yard: it comes after a moment's rest there, and goes slowly.
    const over = this.src.yard?.() ?? null;
    const dt = Math.min(0.1, Math.max(0, now - this.signAt));
    this.signAt = now;
    if (over && !this.signs.has(over.b.id)) this.signs.set(over.b.id, { s: over, a: -0.35 });
    for (const [id, f] of this.signs) {
      const on = over?.b.id === id;
      if (on) f.s = over;
      f.a = on ? Math.min(1, f.a + dt / 0.35) : Math.min(f.a, 1) - dt / 0.55;
      if (f.a <= 0 && !on) {
        this.signs.delete(id);
        continue;
      }
      if (f.a <= 0) continue;
      const p = proj(this.src.buildingTop(f.s.b, head));
      if (p.on && p.d <= 260) this.yardSign(p.x, p.y, Math.max(56, Math.min(150, 6500 / p.d)), f.a * f.a * (3 - 2 * f.a), now, f.s);
    }
    // Edge pings: an arrow on the screen's edge towards the place, fading over 2.5 s.
    for (let k = this.pings.length - 1; k >= 0; k--) {
      const p = this.pings[k];
      const age = now - p.t;
      if (age > 2.5) {
        this.pings.splice(k, 1);
        continue;
      }
      const q = this.v.copy(p.at).project(camera);
      let x = q.x, y = q.y;
      if (q.z > 1) {
        x = -x;
        y = -y;
      }
      const m = Math.max(Math.abs(x), Math.abs(y), 1e-3);
      x /= m;
      y /= m;
      const sx = ((x * 0.94 + 1) / 2) * W, sy = ((1 - y * 0.9) / 2) * H;
      const a = Math.atan2(-y, x);
      const alpha = Math.min(1, (2.5 - age) * 1.5) * (0.6 + 0.4 * Math.sin(age * 12));
      g.save();
      g.translate(sx, sy);
      g.rotate(a);
      g.globalAlpha = alpha;
      g.fillStyle = '#e0452f';
      g.strokeStyle = 'rgba(20,10,5,0.9)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(16, 0);
      g.lineTo(-10, -11);
      g.lineTo(-5, 0);
      g.lineTo(-10, 11);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }
    g.globalAlpha = 1;
    this.ms = performance.now() - t0;
  }

  /** Under attack (or, step 133, a big spell coming) at a place (world): a ping unless that place had one in the last 5 s. */
  ping(at: THREE.Vector3, now: number): void {
    for (let k = this.recent.length - 1; k >= 0; k--) if (now - this.recent[k].t > 5) this.recent.splice(k, 1);
    if (this.recent.some((r) => r.at.distanceTo(at) < 25)) return;
    const p = { at: at.clone(), t: now };
    this.recent.push(p);
    this.pings.push(p);
  }
}
