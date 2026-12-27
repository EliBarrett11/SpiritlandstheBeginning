/**
 * The under-attack ping (step 11a), drawn on a 2D canvas over the game: when a unit or building of yours is hit off
 * screen, a short ping on the screen edge pointing at it, at most one every 5 s per place (places within 25 m count as
 * one). (Step 194, Elliott 2026-12-27: no health is shown anywhere; a damaged building says so in words, marks.ts.)
 */
import * as THREE from 'three/webgpu';
import { ROLE_WANDERER, type Unit } from '../sim/units';
import type { Building } from '../sim/buildings';

export interface OverlaySources {
  units: () => readonly Unit[];
  buildings: () => readonly Building[];
  /** A unit's drawn head (world, null when not drawn), a building's top (world). */
  headOf: (id: number, out: THREE.Vector3) => THREE.Vector3 | null;
  buildingTop: (b: Building, out: THREE.Vector3) => THREE.Vector3;
  villageOf: (b: Building) => number;
  player: () => number;
  /** The rules' tick and each building's last hit tick. */
  tick: () => number;
  buildingHurt: () => ReadonlyMap<number, number>;
}

interface Ping {
  at: THREE.Vector3;
  t: number;
}

export class CombatOverlay {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly v = new THREE.Vector3();
  private readonly pings: Ping[] = [];
  /** Places pinged lately (5 s each). */
  private readonly recent: Ping[] = [];
  ms = 0;

  constructor(private readonly src: OverlaySources) {
    Object.assign(this.canvas.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '5' });
    this.canvas.className = 'combat-overlay';
    document.body.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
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
    const me = this.src.player();
    const T = this.src.tick();
    const off = (p: THREE.Vector3): boolean => {
      const q = this.v.copy(p).project(camera);
      return !(q.z < 1 && q.x > -1 && q.x < 1 && q.y > -1 && q.y < 1);
    };
    const at = new THREE.Vector3();
    for (const u of this.src.units())
      if (u.village === me && u.role !== ROLE_WANDERER && u.hurt >= 0 && T - u.hurt < 2 && (u.state === 0 || u.state === 2) && this.src.headOf(u.id, at) && off(at)) this.ping(at, now);
    const hurtB = this.src.buildingHurt();
    for (const b of this.src.buildings()) {
      const hit = hurtB.get(b.id) ?? -1;
      if (hit >= 0 && T - hit < 2 && b.state !== 4 && this.src.villageOf(b) === me && off(this.src.buildingTop(b, at))) this.ping(at, now);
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
