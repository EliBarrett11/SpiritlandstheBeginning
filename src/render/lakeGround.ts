import * as THREE from 'three/webgpu';
import { dot, float, smoothstep, uniform } from 'three/tsl';
import type { LakeSet } from '../sim/lakes';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N, PLANET_RADIUS_M } from '../sim/planetConstants';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Hill lakes the ground shader knows about (a planet has at most 3). */
const SLOTS = 4;
/** Per slot: centre direction (xyz) and the cos of the outer edge of its area (w; 2 = unused). */
const uA = Array.from({ length: SLOTS }, () => uniform(new THREE.Vector4(0, 0, 1, 2)));
/** Per slot: cos of the inner edge (x) and the water level in metres (y). */
const uB = Array.from({ length: SLOTS }, () => uniform(new THREE.Vector4(2, 0, 0, 0)));

/**
 * Step 65: how far the ground's own water level is above the sea at `up` (m): a hill lake's level inside its area
 * (fading out past its banks), else 0. The ground shader measures height from this, so a lake bed is drawn like the
 * sea bed (sand and mud, darkened and tinted through the water) and its shore gets wet sand like a beach.
 */
export function lakeShift(up: N): N {
  let s: N = float(0);
  for (let k = 0; k < SLOTS; k++) {
    const a = uA[k], b = uB[k];
    s = s.add(b.y.mul(smoothstep(a.w, b.x, dot(up, a.xyz))));
  }
  return s;
}

/** Inside the lakes' areas (0..1): they are fresh water (peaty tint) like the enclosed sea-level lakes. */
export function lakeArea(up: N): N {
  let s: N = float(0);
  for (let k = 0; k < SLOTS; k++) s = s.add(smoothstep(uA[k].w, uB[k].x, dot(up, uA[k].xyz)).mul(uB[k].y.greaterThan(0).select(1, 0)));
  return s.clamp(0, 1);
}

const seen: number[] = [];

/** Copies the lakes' centres, areas and levels into the shader (each frame: the levels move when one drains). */
export function updateLakeGround(lakes: LakeSet, heights: Int32Array[]): void {
  const cellRad = Math.PI / 2 / GRID_N;
  for (let k = 0; k < SLOTS; k++) {
    const l = lakes.list[k];
    if (!l) continue;
    const sig = l.level * 4096 + l.points.length;
    if (seen[k] === sig) continue;
    seen[k] = sig;
    const c = spherifyInt(cubePos(l.face, l.ci, l.cj));
    const len = Math.hypot(c[0], c[1], c[2]);
    // Inner edge: just past the farthest water point; the shift fades out over the next two cells (its shore).
    // (Not further: land beyond the rim can lie below the lake's level and must not be drawn as lake bed.)
    let ext = 0;
    const S = GRID_N + 1;
    for (const k of l.points) {
      if (!lakes.under(l.face, k, heights[l.face][k])) continue;
      const di = (k % S) - l.ci, dj = Math.floor(k / S) - l.cj;
      ext = Math.max(ext, Math.hypot(di, dj));
    }
    const inner = (ext + 0.6) * cellRad, outer = (ext + 2.4) * cellRad;
    uA[k].value.set(c[0] / len, c[1] / len, c[2] / len, Math.cos(outer));
    uB[k].value.set(Math.cos(inner), l.level / 100, 0, 0);
  }
  void PLANET_RADIUS_M;
}
