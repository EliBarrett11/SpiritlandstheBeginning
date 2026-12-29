import { rowOf, type Row } from './rowing';
import * as THREE from 'three/webgpu';
import type { Vessels, Vessel } from '../sim/vessels';
import { BALLOON } from '../sim/vessels';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { BALLOON_T, CANOE_T, type HutTarget } from './buildings';
import { VK } from './vesselKit';
import { pickVessel, type VesselItem } from '../input/vesselPick';

/**
 * Step 16a: draws the rules' canoes and balloons through the building kit (moving targets), smoothly between ticks,
 * and picks one under the pointer. A canoe floats a little low in the water; a wreck sinks (a canoe) or slumps (a
 * balloon) and is gone when the rules drop it.
 */

const R = PLANET_RADIUS_M;
/** A canoe's model origin (its waterline) sits this far above the sea (m); its raised inner floor stays dry. */
const CANOE_LEVEL = 0.02;
/** People sit this far above the vessel's floor (m). */
export const SEAT_FLOOR = { canoe: VK.canoeSeatY, balloon: VK.balloonSeatY } as const;

interface Track {
  /** The tick it last moved (step 238: the rowers). */
  moved: number;
  prevTick: number;
  tick: number;
  prev: number[];
  cur: number[];
  prevH: number[];
  curH: number[];
  prevAlt: number;
  curAlt: number;
}

const norm = (a: readonly number[]): number[] => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class VesselView {
  private readonly tracks = new Map<number, Track>();
  private readonly out: HutTarget[] = [];
  private readonly v = new THREE.Vector3();
  /** Smoothed place of each vessel (by id) this frame: dir, forward, floor height (m). */
  readonly frame = new Map<number, { dir: number[]; fwd: number[]; levelM: number; kind: number }>();

  /** The vessels as building-kit targets for this frame (alpha: 0..1 between the last tick and the next). */
  targets(vessels: Vessels, tick: number, alpha: number): HutTarget[] {
    this.out.length = 0;
    this.frame.clear();
    const seen = new Set<number>();
    for (const vs of vessels.list) {
      seen.add(vs.id);
      const t = this.track(vs, tick);
      const a = t.tick === t.prevTick ? 1 : alpha;
      const dir = norm([0, 1, 2].map((k) => t.prev[k] + (t.cur[k] - t.prev[k]) * a));
      const fwd = norm([0, 1, 2].map((k) => t.prevH[k] + (t.curH[k] - t.prevH[k]) * a));
      const balloon = vs.kind === BALLOON;
      let levelM = balloon ? (t.prevAlt + (t.curAlt - t.prevAlt) * a) / 100 : CANOE_LEVEL;
      let damage = 0, ruinS = -1;
      if (vs.gone >= 0) {
        const s = (tick - vs.gone + alpha) / 10;
        ruinS = s;
        damage = 3;
        levelM -= balloon ? Math.min(0.5, s * 0.2) : Math.min(1.2, s * 0.25);
      }
      this.frame.set(vs.id, { dir, fwd, levelM, kind: vs.kind });
      this.out.push({
        key: -1000000 - vs.id, type: balloon ? BALLOON_T : CANOE_T, dir, fwd, levelM, size: 0, fromSize: -1, progress: 1,
        finished: true, damage, fire: 0, ruinS, tribe: vs.village % 4, use: vs.speed > 0 || vs.emptySince < 0 ? 1 : 0.3,
        scale: [1, 1], moving: true,
      });
    }
    for (const id of [...this.tracks.keys()]) if (!seen.has(id)) this.tracks.delete(id);
    return this.out;
  }

  private track(vs: Vessel, tick: number): Track {
    let t = this.tracks.get(vs.id);
    const p = [vs.p[0], vs.p[1], vs.p[2]];
    const h = vs.h[0] || vs.h[1] || vs.h[2] ? [vs.h[0], vs.h[1], vs.h[2]] : [0, 0, 1];
    if (!t) {
      t = { prevTick: tick, tick, prev: p, cur: p, prevH: h, curH: h, prevAlt: vs.altCm, curAlt: vs.altCm, moved: -1e6 };
      this.tracks.set(vs.id, t);
    } else if (t.tick !== tick) {
      t.prevTick = t.tick; t.tick = tick;
      t.prev = t.cur; t.cur = p;
      t.prevH = t.curH; t.curH = h;
      t.prevAlt = t.curAlt; t.curAlt = vs.altCm;
    }
    if (vs.speed > 0) t.moved = tick;
    return t;
  }

  /** Step 238: how seat k of canoe `id` rows, or undefined in a balloon; `now` in ticks. */
  row(id: number, k: number, now: number): Row | undefined {
    const f = this.frame.get(id), t = this.tracks.get(id);
    return f && t && f.kind !== BALLOON ? rowOf(id, k, t.moved, now) : undefined;
  }

  /** Where a seated person's feet go (unit direction and height in m) for seat k of vessel id; null if not drawn. */
  seat(id: number, k: number): { dir: THREE.Vector3; groundM: number } | null {
    const f = this.frame.get(id);
    if (!f) return null;
    const balloon = f.kind === BALLOON;
    // Front to back: the canoe's five a seat gap apart, the basket's two side by side front and back.
    const off = ((balloon ? VK.basketSeatGap : VK.seatGap) * ((balloon ? 1 : 4) - 2 * k)) / 2 / R;
    const d = new THREE.Vector3(f.dir[0] + f.fwd[0] * off, f.dir[1] + f.fwd[1] * off, f.dir[2] + f.fwd[2] * off).normalize();
    return { dir: d, groundM: f.levelM + (f.kind === BALLOON ? SEAT_FLOOR.balloon : SEAT_FLOOR.canoe) };
  }

  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  /**
   * The vessel under a screen point and how far off it is (m), or null: the one whose hull, basket or envelope the mouse
   * is on (step 212; before, only its middle counted); from far away, the nearest within 20 px. ok: those that can be picked.
   */
  vesselAt(x: number, y: number, camera: THREE.Camera, ok: (id: number) => boolean): { id: number; t: number } | null {
    if (!this.frame.size) return null;
    const w = window.innerWidth, h = window.innerHeight, items: VesselItem[] = [];
    for (const [id, f] of this.frame) if (ok(id)) items.push({ id, kind: f.kind, up: f.dir, fwd: f.fwd, base: f.levelM });
    this.ray.setFromCamera(this.ndc.set((x / w) * 2 - 1, 1 - (y / h) * 2), camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    const hit = pickVessel([o.x, o.y, o.z], [d.x, d.y, d.z], items, R);
    if (hit) return hit;
    let best = 0, bestD = 20 * 20, bestT = 0;
    for (const { id } of items) {
      const f = this.frame.get(id)!;
      const lift = f.kind === BALLOON ? 1.2 : 0.3;
      this.v.set(f.dir[0], f.dir[1], f.dir[2]).multiplyScalar(R + f.levelM + lift);
      const t = this.v.distanceTo(camera.position);
      this.v.project(camera);
      if (this.v.z > 1) continue;
      const sx = (this.v.x * 0.5 + 0.5) * w, sy = (-this.v.y * 0.5 + 0.5) * h;
      const d = (sx - x) ** 2 + (sy - y) ** 2;
      if (d < bestD) { bestD = d; best = id; bestT = t; }
    }
    return best ? { id: best, t: bestT } : null;
  }
}
