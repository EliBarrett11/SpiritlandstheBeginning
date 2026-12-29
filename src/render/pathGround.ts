/**
 * A fresh Rising Path as the ground, the grass and the sea show it, and where its slabs of rock lie (pathSlabs.ts draws
 * those). A crooked line of light runs ahead of it; where it has risen its top is stone, laid in rows of three slabs with
 * hot seams that cool, and signs carved along both edges light up from the far end back to her. Then the stone breaks up
 * and the ground shows through. The sea swells and glows over it before it breaks the surface, and is thrown back in waves.
 * The rules' ground and its drawn shape (ramps.ts) are not changed. The effect (riseFx.ts) fills a slot per path each frame.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { spellSight } from './spellSight';
import { PLANET_RADIUS_M as R } from '../sim/planetConstants';
import { LAND } from '../sim/spells';
import { uniform } from './sharedUniforms';
import { PATHS, pathRow, pathRows } from './swell';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, If, abs, atan, cos, dot, exp, float, floor, fract, length, mat3, max, min, mix, mx_noise_float, normalize, sin, smoothstep, sqrt, vec2, vec3 } = tsl as any;

const B = LAND.bridge;
/** Half its width (m); its rise: how long the front takes from her end to the far one, and each spot, s. */
export const HALF = B.halfWidthCm / 100, RUN = (B.riseTicks - B.eachTicks) / 10, EACH = B.eachTicks / 10;
/** Slabs across it, and about how long each row is (m). */
export const ACROSS = 3, ROW = 2.7;
/** Seconds until rock from the sea is dry. */
export const DRY = 11;

export interface PathNow {
  /** Its ends, on the sphere of the planet's radius (m), and the ground's height there (m). */
  a: THREE.Vector3;
  b: THREE.Vector3;
  ha: number;
  hb: number;
  /** Seconds since it began to rise. */
  t: number;
  /** How much of the stone still shows, 0..1. */
  stone: number;
  /** From where to where along it came up out of the sea (m); the same twice: nowhere. */
  wet: [number, number];
  /** How far along it the line of light has run (m), and how bright. */
  head: number;
  crack: number;
  /** The signs: how far back from the far end they are lit (0..1), and how bright. */
  drawn: number;
  signs: number;
  /** The brightness of the seams. */
  embers: number;
}

const uOn: N = uniform(0), uT: N = uniform(0), uEmber: N = uniform(1);
const uGlow: N = uniform(new THREE.Color(1, 0.6, 0.15)), uRock: N = uniform(new THREE.Color(0.2, 0.17, 0.14));

export function setPaths(all: readonly PathNow[], time: number, glow: THREE.Color, rock: THREE.Color): void {
  const list = all.filter((p) => spellSight.sees(p.a) || spellSight.sees(p.b));
  const from = Math.max(0, list.length - PATHS);
  uOn.value = list.length ? 1 : 0;
  uT.value = time;
  if (list.length) uEmber.value = list[0].embers;
  for (let i = 0; i < PATHS; i++) {
    const p = list[from + i], [r0, r1, r2, r3] = pathRows.slice(i * 4);
    if (!p) { r1.set(0, 0, 0, 0); r0.set(0, 0, 0, -1); r2.set(0, 0, 0, 0); r3.set(0, 0, 0, 0); continue; }
    r0.set(p.a.x, p.a.y, p.a.z, p.t);
    r1.set(p.b.x, p.b.y, p.b.z, p.a.distanceTo(p.b));
    r2.set(p.stone, Math.round(p.wet[0] * 10) * 1000 + Math.round(p.wet[1] * 10), p.signs, p.drawn);
    r3.set(p.head, p.crack, p.ha, p.hb);
  }
  (uGlow.value as THREE.Color).copy(glow);
  (uRock.value as THREE.Color).copy(rock);
}

// ---- its layout, the same here and in the shaders

/** Its rows of slabs: how many, for a path L m long. */
export const rowsOf = (L: number): number => Math.max(1, Math.round(L / ROW));
/** Half its width s m along: its line is straight and the planet round, so a long one is a little narrower in the middle. */
export function halfAt(s: number, L: number): number {
  const sag = (s * (L - s)) / (2 * R);
  return Math.sqrt(Math.max(1, HALF * HALF - sag * sag));
}
/** Where it is split across, -1..1; and how far each of the three lanes is set along from the first (of a row). */
export const SPLITS = [-0.37, 0.31], SET = [0, 0.55, 0.24];
/** Where lane c's cross seam i lies (m along), its rows `len` long: unevenly, so no two slabs are alike. */
export const seamAt = (i: number, c: number, len: number): number => (i + SET[c] + 0.17 * Math.sin(i * 2.4 + c * 2.1)) * len;

/** The point s m along and w m to the side of a path, on the sphere of the planet's radius. */
export function pointOn(p: { a: THREE.Vector3; b: THREE.Vector3 }, s: number, w: number, out: THREE.Vector3): THREE.Vector3 {
  const L = p.a.distanceTo(p.b);
  out.copy(p.a).lerp(p.b, s / L);
  return out.addScaledVector(sideOf(p, side), w).normalize().multiplyScalar(R);
}
const side = new THREE.Vector3();
/** Which way is across it. */
export function sideOf(p: { a: THREE.Vector3; b: THREE.Vector3 }, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(p.a).cross(p.b).normalize();
}

/** Where a point of the world lies on slot i's path: m along, m to the side, half its width there, its length. */
function onPath(p: N, i: number): { s: N; w: N; half: N; L: N } {
  const a: N = pathRow(i, 0).xyz, b: N = pathRow(i, 1).xyz, L: N = pathRow(i, 1).w.max(0.1);
  const mid: N = normalize(a.add(b)), q: N = p.mul(dot(a, mid).div(dot(p, mid)));
  const s: N = dot(q.sub(a), b.sub(a)).div(L).toVar(), k: N = s.clamp(0, L), sag: N = k.mul(L.sub(k)).div(2 * R);
  return { s, w: dot(normalize(p).mul(R), normalize(a.cross(b))).toVar(), half: sqrt(max(1, float(HALF * HALF).sub(sag.mul(sag)))).toVar(), L };
}

/** Seconds since the path came to rest s m along (below 0: still to come). */
const since = (i: number, s: N, L: N): N => pathRow(i, 0).w.sub(s.div(L).clamp(0, 1).mul(RUN)).sub(EACH);

/** Rock at q (m, its own frame): dark and pale beds, grit, a lighter bloom in patches. */
export const rock: (q: N) => N = Fn(([q]: N[]) => {
  const n1: N = mx_noise_float(q.mul(0.55)), n2: N = mx_noise_float(q.mul(vec3(1.7, 4.2, 1.7)).add(n1)), n3: N = mx_noise_float(q.mul(8.5));
  // Old hairline cracks run through it.
  const vein: N = smoothstep(0.05, 0.012, abs(mx_noise_float(q.mul(1.25).add(n2.mul(0.35)).add(7))));
  return uRock.mul(n1.mul(0.6).add(n2.mul(0.7)).add(n3.mul(0.55)).add(1).max(0.2)).mul(vein.mul(0.34).mul(smoothstep(-0.1, 0.25, n1)).oneMinus()).mul(mix(vec3(0.94, 0.98, 1.04), vec3(1.14, 1, 0.8), smoothstep(-0.25, 0.4, n1)));
});

const line = (x: N, w: number): N => smoothstep(w, w * 0.35, abs(x));
/** The signs along an edge at s m along, x m in from the edge: a sun, a paw print, a peak and a coil in turn, between two lines. */
export const signs: (s: N, x: N) => N = Fn(([s, x]: N[]) => {
  const len = 1.3, high = 0.36;
  const n: N = floor(s.div(len)), kind: N = fract(n.div(4)).mul(4).add(0.5).floor();
  const q: N = vec2(fract(s.div(len)).sub(0.5).mul(len / high), x.sub(0.62).div(high)).toVar(), r: N = length(q), a: N = atan(q.y, q.x);
  const blob = (px: number, py: number, rx: number, ry: number): N => smoothstep(1, 0.7, length(q.sub(vec2(px, py)).div(vec2(rx, ry))));
  const sun: N = max(line(r.sub(0.42), 0.13), smoothstep(0.1, 0.35, cos(a.mul(8))).mul(smoothstep(0.62, 0.68, r)).mul(smoothstep(1, 0.93, r)));
  const paw: N = max(blob(-0.22, 0, 0.46, 0.52), max(max(blob(0.32, -0.62, 0.24, 0.2), blob(0.62, -0.23, 0.26, 0.2)), max(blob(0.62, 0.23, 0.26, 0.2), blob(0.32, 0.62, 0.24, 0.2))));
  const peak: N = max(line(abs(q.x).mul(1.25).add(q.y).sub(0.62), 0.17), line(abs(q.x).mul(1.25).add(q.y).add(0.18), 0.17)).mul(smoothstep(1, 0.9, abs(q.y)));
  const coil: N = smoothstep(0.25, 0.55, sin(a.sub(r.mul(8.5)))).mul(smoothstep(1, 0.92, r));
  const k: N = kind.lessThan(0.5).select(sun, kind.lessThan(1.5).select(paw, kind.lessThan(2.5).select(peak, coil)));
  return max(k, max(line(x.sub(0.13), 0.04), line(x.sub(1.11), 0.03)));
});

/** How bright the signs are at s: they are lit from the far end (drawn 0..1), brightest where they are being lit. */
export const signLight: (s: N, L: N, drawn: N) => N = Fn(([s, L, drawn]: N[]) => {
  const from: N = L.add(2).mul(drawn.oneMinus()).sub(1);
  return smoothstep(from, from.add(0.7), s).add(exp(s.sub(from.add(0.5)).div(1.6).pow(2).negate()).mul(1.4).mul(drawn.greaterThan(0.001).select(1, 0)).mul(drawn.lessThan(0.999).select(1, 0)));
});

/** How hot the seams are, `age` s after the stone came to rest. */
export const heat: (age: N) => N = Fn(([age]: N[]) => mix(exp(age.max(0).div(-1.1)), exp(age.max(0).div(-4)), 0.3).mul(smoothstep(-EACH, -EACH * 0.5, age)));

const look: (p: N) => N = Fn(([p]: N[]) => {
  const o: N = vec3(0).toVar(), lean: N = vec3(0).toVar(), col: N = vec3(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < PATHS; i++) {
      const r0: N = pathRow(i, 0), L0: N = pathRow(i, 1).w;
      If(L0.greaterThan(0).and(length(p.sub(r0.xyz.add(pathRow(i, 1).xyz).mul(0.5))).lessThan(L0.mul(0.5).add(12))), () => {
        const { s, w, half, L } = onPath(p, i), r2: N = pathRow(i, 2), r3: N = pathRow(i, 3);
        const n1: N = mx_noise_float(p.mul(0.8)).toVar(), n2: N = mx_noise_float(p.mul(3.1)).toVar(), n3: N = mx_noise_float(p.mul(9)).toVar();
        const age: N = since(i, s, L).toVar(), far: N = max(s.negate(), s.sub(L)).toVar(), aw: N = abs(w).toVar();
        // The line of light that runs ahead, with side cracks; gone once the stone is there.
        const wob: N = sin(s.mul(0.9)).mul(0.28).add(sin(s.mul(2.3).add(1)).mul(0.16)).add(n2.mul(0.22)).mul(smoothstep(0, 3, s));
        const seam: N = abs(n1.add(n2.mul(0.3)));
        const cracks: N = smoothstep(0.16, 0.03, abs(w.sub(wob))).mul(1.6).add(smoothstep(0.05, 0.008, seam).mul(smoothstep(3.4, 0.6, aw)))
          .mul(smoothstep(r3.x, r3.x.sub(1.2), s)).mul(smoothstep(0.4, -0.2, far)).mul(r3.y).mul(smoothstep(-0.5, -1.1, age));
        // Its stone, down over its steep sides too, breaking up in patches at the end.
        // (Beside it only where the ground was built up or cut to it.)
        const bank: N = smoothstep(0.2, 0.7, abs(mix(r3.z, r3.w, s.div(L).clamp(0, 1)).max(B.minCm / 100).sub(length(p).sub(R)))), wide: N = half.add(0.25).add(bank.mul(1.2));
        const here: N = smoothstep(-EACH * 0.75, -EACH * 0.4, age).mul(smoothstep(0.9, 0.3, far.add(n1.mul(0.7)))).mul(smoothstep(wide.add(0.3), wide.sub(0.1), aw.add(n2.mul(0.3))));
        const patch: N = smoothstep(0, 0.4, r2.x.mul(1.4).sub(n1.mul(0.4).add(n2.mul(0.2)).add(0.7).mul(r2.x.oneMinus())));
        const stone: N = here.mul(patch).toVar();
        If(stone.greaterThan(0.01), () => {
          const rows: N = L.div(ROW).add(0.5).floor().max(1), len: N = L.div(rows), sw: N = s.add(n2.mul(0.07)), u: N = w.add(n2.mul(0.06)).div(half);
          const lane: N = u.greaterThan(SPLITS[1]).select(float(2), u.greaterThan(SPLITS[0]).select(float(1), float(0))).toVar();
          const set: N = lane.greaterThan(1.5).select(float(SET[2]), lane.greaterThan(0.5).select(float(SET[1]), float(SET[0])));
          const row: N = floor(sw.div(len).sub(set)).toVar(), seamOf = (k: number): N => row.add(k).add(set).add(sin(row.add(k).mul(2.4).add(lane.mul(2.1))).mul(0.17)).mul(len);
          const over: N = sw.sub(seamOf(0)).toVar(), under: N = seamOf(1).sub(sw).toVar();
          const gap: N = min(min(min(abs(over), abs(under)), min(abs(sw.sub(seamOf(-1))), abs(seamOf(2).sub(sw)))), min(abs(u.sub(SPLITS[0])), abs(u.sub(SPLITS[1]))).mul(half));
          const top: N = smoothstep(half.add(0.25), half.sub(0.05), aw), joint: N = smoothstep(0.085, 0.02, gap).mul(top);
          const id: N = row.add(over.lessThan(0).select(-1, 0)).add(under.lessThan(0).select(1, 0));
          const own: N = sin(id.mul(12.9).add(lane.mul(4.1))).mul(0.14).add(1);
          const w0: N = floor(r2.y.div(1000)).mul(0.1), w1: N = fract(r2.y.div(1000)).mul(100);
          const damp: N = smoothstep(w0.sub(0.5), w0.add(0.5), s).mul(smoothstep(w1.add(0.5), w1.sub(0.5), s)).mul(smoothstep(DRY, 1, age));
          o.z.assign(damp);
          const cut: N = signs(s, half.sub(aw)).mul(top).mul(smoothstep(0.2, -0.1, far)).toVar();
          const q: N = vec3(s, length(p).sub(R).mul(top.oneMinus()), w);
          col.assign(rock(q).mul(own).mul(joint.mul(0.75).oneMinus()).mul(cut.mul(0.5).oneMinus()).mul(damp.mul(0.5).oneMinus()));
          o.y.addAssign(joint.mul(heat(age)).mul(uEmber).mul(n1.mul(0.5).add(0.9)).mul(patch));
          o.y.addAssign(cut.mul(signLight(s, L, r2.w)).mul(r2.z).mul(sin(uT.mul(2.6).sub(s.mul(0.5))).mul(0.15).add(0.9)).mul(patch));
          lean.addAssign(vec3(n3, n2, n3.negate()).mul(0.28).mul(stone));
          o.x.assign(max(o.x, stone));
        });
        o.y.addAssign(cracks.mul(stone.oneMinus()));
      });
    }
  });
  return mat3(o, lean, col);
});

/** For the ground's surface at p (world): its stone (0..1), how wet that is, its colour, light, and how its normal leans. */
export function pathGround(p: N): { stone: N; wet: N; light: N; lean: N; colour: N; glow: N } {
  const m: N = look(p).toVar('pathLook');
  return { stone: m.element(0).x, wet: m.element(0).z, light: m.element(0).y, lean: m.element(1), colour: m.element(2), glow: uGlow };
}

/** How bare the ground is of grass at p, 0..1: none grows through fresh stone. */
export const pathBare: (p: N) => N = Fn(([p]: N[]) => {
  const o: N = float(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < PATHS; i++) If(pathRow(i, 1).w.greaterThan(0).and(length(p.sub(pathRow(i, 0).xyz.add(pathRow(i, 1).xyz).mul(0.5))).lessThan(pathRow(i, 1).w.mul(0.5).add(12))), () => {
      const { s, w, half, L } = onPath(p, i), far: N = max(s.negate(), s.sub(L));
      // (It comes back blade by blade.)
      const own: N = fract(sin(dot(p, vec3(12.99, 78.23, 37.72))).mul(437.58)), left: N = smoothstep(0, 0.3, pathRow(i, 2).x.mul(1.3).sub(own));
      o.assign(max(o, smoothstep(-EACH * 0.9, -EACH * 0.6, since(i, s, L)).mul(smoothstep(0.7, 0.2, far)).mul(smoothstep(half.add(0.6), half.add(0.1), abs(w))).mul(left)));
    });
  });
  return o;
});

/**
 * The sea at p (world, on its surface): how far it is lifted (m, x); foam (y, 0..1); light from below (z).
 * It swells over the line before the rock breaks through, then waves run out from both sides.
 */
export const pathSea: (p: N) => N = Fn(([p]: N[]) => {
  const o: N = vec3(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < PATHS; i++) If(pathRow(i, 1).w.greaterThan(0).and(length(p.sub(pathRow(i, 0).xyz.add(pathRow(i, 1).xyz).mul(0.5))).lessThan(pathRow(i, 1).w.mul(0.5).add(30))), () => {
      const { s, w, half, L } = onPath(p, i), r3: N = pathRow(i, 3), far: N = max(max(s.negate(), s.sub(L)), 0);
      const out: N = length(vec2(max(abs(w).sub(half), 0), far)).toVar(), age: N = since(i, s, L).add(EACH).toVar();
      const n1: N = mx_noise_float(p.mul(0.7).add(uT.mul(0.4))).toVar(), n2: N = mx_noise_float(p.mul(2.6).sub(uT.mul(0.7))).toVar();
      const n3: N = mx_noise_float(p.mul(8).add(uT)).toVar();
      // The light shines up through it, and the water domes.
      const near: N = exp(w.div(1.5).pow(2).negate()).mul(smoothstep(1, 0, far)).mul(smoothstep(r3.x, r3.x.sub(2), s));
      const before: N = near.mul(smoothstep(0.75, 0.2, age));
      // (In moving threads, as light comes through water.)
      const thread: N = smoothstep(0.3, 0, abs(n2.add(n1.mul(0.5)))).pow(2);
      o.z.addAssign(before.mul(r3.y).mul(thread.mul(0.75).add(0.16)));
      o.x.addAssign(exp(w.div(3).pow(2).negate()).mul(smoothstep(2, 0, far)).mul(smoothstep(-0.9, 0.3, age)).mul(smoothstep(1.1, 0.5, age)).mul(0.75));
      // Three waves, each lower than the last.
      const fade: N = smoothstep(26, 6, out);
      for (let k = 0; k < 3; k++) {
        const v: N = age.sub(0.45 + k * 0.75).mul(3.4).sub(out), on: N = smoothstep(0, 0.4, age.sub(0.45 + k * 0.75)), ridge: N = exp(v.div(0.9).pow(2).negate()).mul(on).mul(fade).mul(1 - k * 0.24);
        o.x.addAssign(ridge.mul(0.42));
        o.y.assign(max(o.y, ridge.mul(smoothstep(-0.12, 0.38, n2.add(n1.mul(0.7)).add(n3.mul(0.55)))).mul(0.95)));
      }
      // It boils along the foot of the rock, and torn foam drifts after.
      const boil: N = smoothstep(3.6, 0.2, out.add(n1.mul(1.4))).mul(smoothstep(0.1, 0.6, age)).mul(smoothstep(6.5, 1.8, age));
      const drift: N = smoothstep(9, 1, out).mul(smoothstep(1, 2.2, age)).mul(smoothstep(10, 4, age)).mul(smoothstep(0.12, 0.02, abs(n1.add(n2.mul(0.35)))));
      o.y.assign(max(o.y, max(boil.mul(smoothstep(-0.35, 0.25, n2.add(n3.mul(0.55)).add(boil.mul(0.4)))), drift.mul(0.7))));
    });
  });
  return o;
});
export const pathGlow: N = uGlow;
