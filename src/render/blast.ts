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
const POOLS = 4, HOLLOW_WAYS = 2, WHIRL0 = POOLS + HOLLOW_WAYS * 3, WHIRLS = 5, TRACK0 = WHIRL0 + WHIRLS * 2 + 1, TRACKS = 26, H = Array.from({ length: TRACK0 + TRACKS }, () => new THREE.Vector4()), uH: N = uniformArray(H, 'vec4'), uHollow: N = uniform(0);
export function setHollows(pools: readonly Hollow[], ways: readonly HollowWay[]): void {
  uHollow.value = pools.length || ways.length ? 1 : 0;
  for (let i = 0; i < POOLS; i++) { const p = pools[i]; if (p && spellSight.sees(p.at)) H[i].set(p.at.x, p.at.y, p.at.z, p.r); else H[i].set(0, 0, 0, 0); }
  for (let i = 0; i < HOLLOW_WAYS; i++) {
    const w = ways[i], k = POOLS + i * 3;
    if (!w) { H[k + 2].z = 0; continue; }
    H[k].set(w.side.x, w.side.y, w.side.z, 0); H[k + 1].set(w.a.x, w.a.y, w.a.z, 0); H[k + 2].set(w.from, w.to, w.half, w.long);
  }
}

/** Wind that turns (Whirlwind): plants and trees within `out` m lean in and round (spin 0..1: how much round; below 0: they are blown outward). `track`: places it has gone over (world; w: how flat, 0..1). */
export interface Whirl { at: THREE.Vector3; out: number; push: number; spin: number }
const uWhirl: N = uniform(0), uTrack: N = uniform(0), uWind0: N = uniform(0);
/** Other spells' (an Earthshake whips the trees). */
export const otherWhirls: Whirl[] = [];
export function setWhirls(own: readonly Whirl[], track: readonly THREE.Vector4[], t: number): void {
  const list = [...own, ...otherWhirls], seen = list.filter((w) => w.push > 0.01 && spellSight.sees(w.at)).slice(0, WHIRLS), b = H[TRACK0 - 1];
  uWhirl.value = seen.length; uWind0.value = t % 1000;
  for (let i = 0; i < WHIRLS; i++) { const w = seen[i]; if (w) { H[WHIRL0 + i * 2].set(w.at.x, w.at.y, w.at.z, w.out); H[WHIRL0 + i * 2 + 1].set(w.push, w.spin, 0, 0); } else { H[WHIRL0 + i * 2].set(0, 0, 0, 1); H[WHIRL0 + i * 2 + 1].set(0, 0, 0, 0); } }
  const at = track.filter((p) => p.w > 0.01 && spellSight.sees(v.set(p.x, p.y, p.z))).slice(0, TRACKS);
  uTrack.value = at.length;
  b.set(0, 0, 0, 0);
  for (const p of at) { b.x += p.x / at.length; b.y += p.y / at.length; b.z += p.z / at.length; }
  for (const p of at) b.w = Math.max(b.w, Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) + 3);
  for (let i = 0; i < TRACKS; i++) { const p = at[i]; if (p) H[TRACK0 + i].copy(p); else H[TRACK0 + i].set(0, 0, 0, 0); }
}
/** The way such wind pulls at a place (world), 0..1. */
export const whirlPull: (ip: N) => N = Fn(([ip]: N[]) => {
  const out: N = vec3(0).toVar();
  If(uWhirl.greaterThan(0.5), () => {
    for (let i = 0; i < WHIRLS; i++) {
      const a: N = uH.element(WHIRL0 + i * 2), b: N = uH.element(WHIRL0 + i * 2 + 1), off: N = a.xyz.sub(ip), d: N = length(off).toVar();
      If(d.lessThan(a.w), () => {
        const way: N = off.div(max(d, 0.05)), round: N = normalize(ip).cross(way), beat: N = sin(uWind0.mul(8).add(d.mul(1.4)).add(ip.x.mul(2.1))).mul(0.2).add(0.85);
        out.addAssign(way.mul(abs(b.y).oneMinus()).mul(b.y.lessThan(0).select(-1, 1)).add(round.mul(b.y.max(0))).mul(smoothstep(a.w, a.w.mul(0.2), d).mul(b.x).mul(beat)));
      });
    }
  });
  return out;
});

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
  out.xyz.addAssign(whirlPull(ip));
  If(uTrack.greaterThan(0.5), () => {
    const all: N = uH.element(TRACK0 - 1);
    If(length(ip.sub(all.xyz)).lessThan(all.w), () => {
      // Where the storm's foot went: pressed flat, round it, and here and there torn out.
      const odd: N = fract(sin(ip.x.mul(12.99).add(ip.y.mul(78.23)).add(ip.z.mul(37.72))).mul(437.58)), best: N = float(0).toVar(), way: N = vec3(0).toVar();
      for (let i = 0; i < TRACKS; i++) { const p: N = uH.element(TRACK0 + i), off: N = ip.sub(p.xyz), k: N = smoothstep(2.7, 1.1, length(off).add(odd.mul(0.9))).mul(p.w); If(k.greaterThan(best), () => { best.assign(k); way.assign(off); }); }
      out.assign(vec4(out.xyz.add(normalize(way.cross(normalize(ip)).add(vec3(1e-4))).mul(best.mul(0.95))), max(out.w, best.mul(odd.lessThan(0.5).select(0.96, 0.25)))));
    });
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
