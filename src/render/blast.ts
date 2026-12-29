/**
 * Blasts on the ground (Spirit Bolt's new look): where a spell has just struck, the grass is pushed flat by the front as
 * it passes and is burnt away in the crater until that fades, and the picture bends a little along the front (post.ts).
 * The effect that owns a blast fills its slot each frame; the grass (groundcover.ts) and the picture read the slots.
 * Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { spellSight } from './spellSight';
import { SWAY } from './stepRun';
import { R } from './terrainMath';
import { uniform, uniformArray } from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, If, abs, atan, dot, float, fract, length, max, normalize, sin, smoothstep, vec2, vec3, vec4 } = tsl as any;

export const BLASTS = 4;
/** The planet's radius (m). */
const WAY_R = R;

export interface Blast {
  at: THREE.Vector3;
  /** Grass gone within this (m), and how far gone, 0..1. */
  crater: number;
  burn: number;
  /** The front: how far out it is now (m), how hard it pushes the grass 0..1, and how far it bends the picture (m). */
  front: number;
  push: number;
  bend: number;
}

const zeros = (): THREE.Vector4[] => Array.from({ length: BLASTS }, () => new THREE.Vector4());
const A = zeros(), B = zeros(), C = zeros();
/** Middle (world) and crater radius; front, push, burn, bend; middle on screen (uv) and metres to uv. */
const uA: N = uniformArray(A, 'vec4'), uB: N = uniformArray(B, 'vec4'), uC: N = uniformArray(C, 'vec4');
/** How many are at work, on the grass and on the picture: 0 costs one comparison. */
const uGrass: N = uniform(0), uBend: N = uniform(0);

/** Withered places (Wasting Fever): middle and how far out (m); how withered (0..1). */
export const BLIGHTS = 4;
export interface Blight { at: THREE.Vector3; out: number; there: number }
const W = zeros(), uW: N = uniformArray(W, 'vec4'), WS = zeros(), uWS: N = uniformArray(WS, 'vec4'), uDry: N = uniform(0);
export function setBlights(all: readonly Blight[]): void {
  const list = all.filter((b) => spellSight.sees(b.at));
  uDry.value = list.length ? 1 : 0;
  for (let i = 0; i < BLIGHTS; i++) { const b = list[i]; if (b) { W[i].set(b.at.x, b.at.y, b.at.z, b.out); WS[i].x = b.there; } else { W[i].set(0, 0, 0, 0); WS[i].x = 0; } }
}
/** For a plant standing at ip (world): how withered it is (0..1), ragged from one to the next. */
export const grassBlight: (ip: N) => N = Fn(([ip]: N[]) => {
  const out: N = float(0).toVar();
  If(uDry.greaterThan(0.5), () => {
    const odd: N = fract(sin(ip.x.mul(12.99).add(ip.y.mul(78.23)).add(ip.z.mul(37.72))).mul(437.58));
    for (let i = 0; i < BLIGHTS; i++) {
      const w: N = uW.element(i), d: N = length(ip.sub(w.xyz)).add(odd.mul(1.5)).sub(0.4);
      out.assign(max(out, smoothstep(w.w, w.w.sub(0.8), d).mul(uWS.element(i).x)));
    }
  });
  return out;
});

/** Half the width of the front (m), for the grass and for the picture. */
const WIDE = 1.5, THIN = 0.8;

const v = new THREE.Vector3();
/** Hands over this frame's blasts (the newest BLASTS of them). */
export function setBlasts(all: readonly Blast[], camera: THREE.PerspectiveCamera | THREE.Camera): void {
  const list = all.filter((b) => spellSight.sees(b.at));
  const from = Math.max(0, list.length - BLASTS);
  let grass = 0, bend = 0;
  for (let i = 0; i < BLASTS; i++) {
    const b = list[from + i];
    if (!b) {
      A[i].set(0, 0, 0, 0);
      B[i].set(0, 0, 0, 0);
      C[i].set(0, 0, 0, 0);
      continue;
    }
    A[i].set(b.at.x, b.at.y, b.at.z, b.crater);
    v.copy(b.at).applyMatrix4(camera.matrixWorldInverse);
    const far = -v.z, k = far > 0.5 ? b.bend : 0;
    B[i].set(b.front, b.push, b.burn, k);
    v.applyMatrix4(camera.projectionMatrix);
    C[i].set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5, (0.5 * camera.projectionMatrix.elements[5]) / Math.max(0.5, far), camera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[0]);
    if (b.burn > 0 || b.push > 0) grass = 1;
    if (k > 0) bend = 1;
  }
  uGrass.value = grass;
  uBend.value = bend;
}

/** Water a spell opens in the ground (Spirit Step): no plant stands in it. A round pool (m), or a way along a great circle: its side, where it begins (unit), from and to along it and half its width (m). */
export interface Hollow { at: THREE.Vector3; r: number }
export interface HollowWay { side: THREE.Vector3; a: THREE.Vector3; from: number; to: number; half: number; long: number }
const POOLS = 4, HOLLOW_WAYS = 2, H = Array.from({ length: POOLS + HOLLOW_WAYS * 3 }, () => new THREE.Vector4()), uH: N = uniformArray(H, 'vec4'), uHollow: N = uniform(0);
export function setHollows(pools: readonly Hollow[], ways: readonly HollowWay[]): void {
  uHollow.value = pools.length || ways.length ? 1 : 0;
  for (let i = 0; i < POOLS; i++) { const p = pools[i]; if (p && spellSight.sees(p.at)) H[i].set(p.at.x, p.at.y, p.at.z, p.r); else H[i].set(0, 0, 0, 0); }
  for (let i = 0; i < HOLLOW_WAYS; i++) {
    const w = ways[i], k = POOLS + i * 3;
    if (!w) { H[k + 2].z = 0; continue; }
    H[k].set(w.side.x, w.side.y, w.side.z, 0); H[k + 1].set(w.a.x, w.a.y, w.a.z, 0); H[k + 2].set(w.from, w.to, w.half, w.long);
  }
}

/** For a plant standing at ip (world): the way it is pushed (xyz, 0..1) and how far it is burnt away (w, 0..1). */
export const grassBlast: (ip: N) => N = Fn(([ip]: N[]) => {
  const out: N = vec4(0).toVar();
  If(uGrass.greaterThan(0.5), () => {
    // Each plant by its own chance, so the crater's edge is ragged.
    const odd: N = fract(sin(ip.x.mul(12.99).add(ip.y.mul(78.23)).add(ip.z.mul(37.72))).mul(437.58));
    for (let i = 0; i < BLASTS; i++) {
      const a: N = uA.element(i), b: N = uB.element(i);
      const off: N = ip.sub(a.xyz), d: N = length(off);
      const push: N = smoothstep(WIDE, 0, d.sub(b.x).abs()).mul(b.y);
      const burn: N = smoothstep(a.w, a.w.mul(0.72), d.add(odd.mul(a.w).mul(0.3))).mul(b.z);
      out.assign(vec4(out.xyz.add(normalize(off.add(vec3(1e-4))).mul(push)), max(out.w, burn)));
    }
  });
  If(uHollow.greaterThan(0.5), () => {
    for (let i = 0; i < POOLS; i++) { const h: N = uH.element(i); out.w.assign(max(out.w, smoothstep(h.w.add(0.02), h.w.sub(0.25), length(ip.sub(h.xyz))).mul(h.w.greaterThan(0.05).select(1, 0)))); }
    for (let i = 0; i < HOLLOW_WAYS; i++) {
      const k = POOLS + i * 3, side: N = uH.element(k).xyz, a: N = uH.element(k + 1).xyz, w: N = uH.element(k + 2);
      If(w.z.greaterThan(0.01), () => {
        const u: N = normalize(ip), s: N = atan(dot(u, side.cross(a)), dot(u, a)).mul(WAY_R).toVar(), L: N = w.w, off: N = dot(ip, side).sub(sin(s.mul(SWAY.a).add(1)).mul(SWAY.ka).add(sin(s.mul(SWAY.b).add(4)).mul(SWAY.kb)).mul(smoothstep(1, SWAY.in, s)).mul(smoothstep(L.sub(1), L.sub(SWAY.in), s)));
        out.w.assign(max(out.w, smoothstep(w.z.add(0.1), w.z.sub(0.15), abs(off)).mul(smoothstep(w.x, w.x.add(1.5), s)).mul(smoothstep(w.y, w.y.sub(1.5), s))));
      });
    }
  });
  return out;
});

/** How far to shift the picture (uv) at a point of the ground wp seen at uv. */
export const pictureBend: (wp: N, at: N) => N = Fn(([wp, at]: N[]) => {
  const out: N = vec2(0).toVar();
  If(uBend.greaterThan(0.5), () => {
    for (let i = 0; i < BLASTS; i++) {
      const b: N = uB.element(i), c: N = uC.element(i);
      const x: N = length(wp.sub(uA.element(i).xyz)).sub(b.x).div(THIN);
      // In at the front's back, out at its lip, as thick air bends light.
      const k: N = x.mul(float(1).sub(x.mul(x)).max(0).pow(2)).mul(b.w).mul(c.z);
      const way: N = at.sub(c.xy).mul(vec2(c.w, 1));
      out.addAssign(way.div(max(length(way), 1e-4)).mul(vec2(float(1).div(max(c.w, 0.01)), 1)).mul(k));
    }
  });
  return out;
});
