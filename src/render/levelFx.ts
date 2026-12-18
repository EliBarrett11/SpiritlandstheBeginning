/**
 * Level Ground's look (step 47, the coordinator's design; Elliott: "It's perfect"). Peaceful, the opposite of
 * Earthshake: no shake.
 * As it lands, a pale turquoise ring of spirit light spreads out over the 16 m and settles there as a low mist; under
 * it the ground (the rules' morph) flows to its new height in rolling waves from the middle out, a soft ring of light
 * riding each wave front; spirit motes drift up and fine dust hangs in the air. After, a faint glowing grid shows on
 * the new flat ground and fades over a few seconds: good building land.
 *
 * Rings and grid are flat glowing quads on the ground (the Ribbon from quakeFx.ts). Every number and colour is in
 * LEVEL_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { LEVEL_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import { Ribbon } from './quakeFx';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag: number, up: number) => void;

/** A Level Ground the rules have (id; centre; seconds since the ground began to move; when it is done (s); the flat
 *  middle's radius and the whole reach (m); seconds the wave front takes to reach the rim). */
export interface LevelNow { id: number; at: THREE.Vector3; t: number; last: number; r: number; outer: number; front: number }

interface Lev { id: number; at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; t: number; last: number; r: number; outer: number; front: number; mistT: number; moteT: number; dustT: number }

const DUST0 = new THREE.Color(0.5, 0.47, 0.4);
const DUST1 = new THREE.Color(0.62, 0.6, 0.55);
const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

export class LevelFx {
  readonly group = new THREE.Group();
  /** For the tools: glowing quads drawn last frame. */
  readonly counts = { glow: 0 };
  private readonly glow = new Ribbon(true, 'level-glow');
  private readonly levels = new Map<number, Lev>();
  private readonly cam = new THREE.Vector3();
  private readonly _a = new THREE.Vector3();
  private readonly _b = new THREE.Vector3();

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'level-ground';
    this.group.add(this.glow.mesh);
  }

  private n(k: string): number {
    return lookNum(LEVEL_LOOK, k);
  }

  private onGround(p: THREE.Vector3, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  private flat(L: Lev, x: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(L.at).addScaledVector(L.e1, x).addScaledVector(L.e2, y);
    return this.onGround(out, lift, out);
  }

  /** A glowing circle of radius r (m) on the ground. */
  private circle(L: Lev, r: number, w: number, c: THREE.Color, k: number): void {
    if (r < 0.2 || k < 0.01) return;
    const n = Math.max(16, Math.min(64, Math.round(r * 5)));
    const lift = this.n('lift');
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const a = this.flat(L, Math.cos(a0) * r, Math.sin(a0) * r, lift, this._a);
      const b = this.flat(L, Math.cos(a1) * r, Math.sin(a1) * r, lift, this._b);
      this.glow.quad(a, b, L.up, w, c, k, 1);
    }
  }

  /** dt: effect time (slowed with the game); realDt: wall time. */
  update(dt: number, camera: THREE.Camera, levels: LevelNow[], fireSrc: FireSource[], realDt = dt): void {
    this.cam.copy(camera.position);
    this.glow.n = 0;
    const seen = new Set<number>();
    for (const q of levels) {
      seen.add(q.id);
      let L = this.levels.get(q.id);
      if (!L) {
        const at = this.onGround(q.at, 0, new THREE.Vector3());
        const up = at.clone().normalize();
        const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
        L = { id: q.id, at, up, e1, e2, t: q.t, last: q.last, r: q.r, outer: q.outer, front: q.front, mistT: 0, moteT: 0, dustT: 0 };
        this.levels.set(q.id, L);
      }
      L.t = q.t;
      L.last = q.last;
    }
    const gridEnd = this.n('gridFade') + 0.6;
    for (const [id, L] of this.levels) {
      // The rules let it go when the ground is done: carry its clock on for the grid.
      if (!seen.has(id)) L.t += dt;
      if (L.t > L.last + gridEnd) {
        this.levels.delete(id);
        continue;
      }
      this.one(L, realDt, fireSrc);
    }
    this.glow.finish();
    this.counts.glow = this.glow.n;
  }

  private one(L: Lev, realDt: number, fireSrc: FireSource[]): void {
    const t = L.t, up = L.up;
    const d = this.cam.distanceTo(L.at);
    if (d > 260) return;
    const ring = lookColour(LEVEL_LOOK.ringColour), mist = lookColour(LEVEL_LOOK.mistColour), mist1 = lookColour(LEVEL_LOOK.mistColour1), grid = lookColour(LEVEL_LOOK.gridColour);
    const moving = t < L.last;
    const calm = smooth(0, 0.6, t) * (1 - smooth(L.last - 0.6, L.last + 1.2, t));
    // ---- the ring of spirit light: out over the whole reach, then settling as a soft rim while the ground flows
    const rt = this.n('ringTime');
    const out = smooth(0, rt, t) * L.outer;
    const flash = 1 - smooth(rt * 0.6, rt * 1.6, t);
    this.circle(L, out, this.n('ringWidth'), ring, this.n('ringGlow') * Math.max(flash, 0.35 * calm));
    if (t < rt) this.circle(L, out * 0.7, this.n('ringWidth') * 0.5, ring, this.n('ringGlow') * 0.4 * flash);
    // ---- the rolling waves: soft rings of light riding the ground's wave fronts from the middle out
    if (moving) {
      const ft = Math.max(0, t) / Math.max(0.1, L.front);
      for (let k = 0; k < this.n('waves'); k++) {
        const f = ft - k * 0.28;
        if (f <= 0 || f >= 1.05) continue;
        this.circle(L, f * L.outer, this.n('frontWidth'), ring, this.n('frontGlow') * Math.sin(Math.min(1, f) * Math.PI) * (1 - 0.3 * k));
      }
    }
    // ---- the mist settling over it, spirit motes drifting up, fine dust hanging
    if (moving && d < 200) {
      const rnd = (): number => Math.random() * 2 - 1;
      const inDisc = (lift: number): THREE.Vector3 => {
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * L.outer * 0.95;
        return this.flat(L, Math.cos(a) * rr, Math.sin(a) * rr, lift, new THREE.Vector3());
      };
      L.mistT += realDt * this.n('mistRate') * calm;
      while (L.mistT > 1) {
        L.mistT -= 1;
        this.fire.cloud(inDisc(0.3 + Math.random() * 0.4), new THREE.Vector3(rnd() * 0.3, rnd() * 0.3, rnd() * 0.3).addScaledVector(up, 0.05), 1.4, 1.1, 3.2, mist, mist1, 0, 0.6);
      }
      L.moteT += realDt * this.n('moteRate') * calm;
      while (L.moteT > 1) {
        L.moteT -= 1;
        this.spawn(inDisc(0.2 + Math.random() * 1.2), new THREE.Vector3(rnd() * 0.15, rnd() * 0.15, rnd() * 0.15).addScaledVector(up, 0.3 + Math.random() * 0.3), 2 + Math.random() * 1.5, 0.05, 0.02, ring.clone().multiplyScalar(this.n('moteGlow')), 0.4, 0.04);
      }
      L.dustT += realDt * this.n('dustRate') * calm;
      while (L.dustT > 1) {
        L.dustT -= 1;
        this.fire.cloud(inDisc(0.6 + Math.random()), up.clone().multiplyScalar(0.05), 0.4, 0.5, 4, DUST0, DUST1, -0.02, 0.3);
      }
      const s = this.n('light') * calm;
      if (s > 0.05) {
        const c = this.onGround(L.at, 2, this._a);
        fireSrc.push({ x: c.x, y: c.y, z: c.z, r: ring.r * s, g: ring.g * s, b: ring.b * s, range: L.outer + 6, flicker: 0, seed: L.id * 0.3 });
      }
    }
    // ---- after: a faint grid on the new flat ground, fading over a few seconds
    const since = t - L.last + 0.4;
    if (since > 0) {
      const k = this.n('gridGlow') * smooth(0, 0.6, since) * (1 - smooth(0.6, this.n('gridFade'), since));
      if (k > 0.01) {
        const step = this.n('gridStep'), r = L.r, lift = this.n('lift');
        for (let line = -Math.floor(r / step); line <= Math.floor(r / step); line++) {
          const o = line * step;
          const half = Math.sqrt(Math.max(0, r * r - o * o));
          const segs = Math.max(1, Math.ceil((half * 2) / 1.2));
          for (const across of [false, true]) {
            for (let i = 0; i < segs; i++) {
              const s0 = -half + (i / segs) * half * 2, s1 = -half + ((i + 1) / segs) * half * 2;
              // Faint toward the edge of the flat middle.
              const edge = 1 - smooth(0.6, 1, Math.hypot(o, (s0 + s1) / 2) / r);
              const a = across ? this.flat(L, s0, o, lift, this._a) : this.flat(L, o, s0, lift, this._a);
              const b = across ? this.flat(L, s1, o, lift, this._b) : this.flat(L, o, s1, lift, this._b);
              this.glow.quad(a, b, up, this.n('gridWidth'), grid, k * edge, 1);
            }
          }
        }
      }
    }
  }
}
