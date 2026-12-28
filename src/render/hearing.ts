/** Step 197: what can be heard where the camera looks (soundscape.ts): the sea, rivers, waterfalls and fires near it. Reads only. */
import type * as THREE from 'three';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N, PLANET_RADIUS_M as R } from '../sim/planetConstants';
import type { River } from '../sim/rivers';
import type { Near } from '../ui/soundscape';

type P = readonly [number, number, number];
const S = GRID_N + 1;
const unit = (v: readonly number[]): P => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The nearest of some places (unit directions) to where the camera looks: full within `full` m, gone at `gone` m. */
export function nearest(places: readonly P[], focus: P, right: readonly number[], full: number, gone: number): Near {
  let best = -2, at: P | null = null;
  for (const p of places) { const d = dot(p, focus); if (d > best) { best = d; at = p; } }
  if (!at) return { near: 0, pan: 0 };
  const m = Math.acos(Math.min(1, best)) * R, near = 1 - smooth(full, gone, m);
  // (Something you stand beside is all round you.)
  return { near, pan: near ? Math.max(-1, Math.min(1, (dot(at, right) * R) / Math.max(m, 1))) * smooth(2, 15, m) : 0 };
}

export class Hearing {
  private readonly rivers: P[] = [];
  private readonly falls: P[] = [];

  constructor(rivers: readonly River[], private readonly ground: (x: number, y: number, z: number) => number) {
    const dir = (face: number, k: number): P => unit(spherifyInt(cubePos(face, k % S, (k / S) | 0)));
    for (const r of rivers) {
      for (let n = 0; n < r.path.length; n += 2) this.rivers.push(dir(r.face, r.path[n]));
      for (const f of r.falls) this.falls.push(dir(r.face, r.path[f.foot]));
    }
  }

  /** Step 198: how far a place is from where the camera looks along the ground, and how much of that to the right (m). */
  where(p: { x: number; y: number; z: number }, focus: THREE.Vector3, right: THREE.Vector3): [along: number, side: number] {
    const a = unit([p.x, p.y, p.z]), f = unit(focus.toArray());
    return [Math.acos(Math.min(1, dot(a, f))) * R, dot(a, right.toArray()) * R];
  }

  /** The water and the fires round a place. `right`: the camera's right hand; `fires`: world positions the player can see. */
  at(focus: THREE.Vector3, right: THREE.Vector3, fires: readonly { x: number; y: number; z: number }[]): { sea: Near; river: Near; fall: Near; fire: Near } {
    const f = unit(focus.toArray()), r = right.toArray();
    return {
      sea: this.sea(f, r),
      river: nearest(this.rivers, f, r, 7, 42),
      fall: nearest(this.falls, f, r, 14, 95),
      fire: nearest(fires.map((p) => unit([p.x, p.y, p.z])), f, r, 6, 38),
    };
  }

  /** How much of the ground round here is sea, and on which side. */
  private sea(f: P, right: readonly number[]): Near {
    const a = unit(Math.abs(f[1]) < 0.9 ? [f[2], 0, -f[0]] : [0, -f[2], f[1]]);
    const b = [f[1] * a[2] - f[2] * a[1], f[2] * a[0] - f[0] * a[2], f[0] * a[1] - f[1] * a[0]];
    let wet = 0, all = 0, pan = 0;
    for (const [m, w] of [[0, 2], [10, 1], [24, 0.8], [42, 0.5]]) for (let k = 0; k < (m ? 8 : 1); k++) {
      const c = (Math.cos((k / 8) * Math.PI * 2) * m) / R, s = (Math.sin((k / 8) * Math.PI * 2) * m) / R;
      const p = unit([f[0] + a[0] * c + b[0] * s, f[1] + a[1] * c + b[1] * s, f[2] + a[2] * c + b[2] * s]);
      all += w;
      if (this.ground(p[0], p[1], p[2]) >= 0) continue;
      wet += w;
      if (m) pan += (w * dot(p, right) * R) / m;
    }
    const share = wet / all;
    // The surf is loudest where land and water meet; far out there is only a calm swell.
    return { near: smooth(0.02, 0.3, share) * (1 - 0.5 * smooth(0.7, 1, share)), pan: wet ? Math.max(-1, Math.min(1, pan / wet)) : 0 };
  }
}
