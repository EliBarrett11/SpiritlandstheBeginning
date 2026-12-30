/**
 * Earthshake as the ground and the grass show it: dark broken earth between the plates, cracks that run out past them, the
 * heat far down in the rifts, and after it the lines where the plates lay. The grass stands on the plates and goes up and
 * down with them. The effect (quakeFx.ts) fills a slot per quake each frame. Only a look: the rules' land is not changed.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { spellSight } from './spellSight';
import { uniform } from './sharedUniforms';
import { PLATES, QUAKES, quakeRow, quakeRows, quakeSeed, quakeSeedRow } from './swell';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, If, Loop, abs, atan, cross, dot, float, length, mat3, max, min, mix, mx_noise_float, normalize, smoothstep, vec2, vec3, vec4 } = tsl as any;

export interface QuakeLand {
  /** Its middle on the ground (m), a direction along the ground there, how far it reaches (m). */
  at: THREE.Vector3; e1: THREE.Vector3; r: number;
  /** How far out it has cracked (of r), how bare it is between the plates, the lines they leave, the heat in the rifts (0..1). */
  cracked: number; bare: number; scars: number; heat: number;
  /** How the land leaned here before (m a metre, along e1 and e1 x up). */
  gx: number; gz: number;
  /** Every plate: how it leans (m a metre), how high its plane is at the middle (m from the planet's), 1 there, 0 none, -1 fallen in. */
  plates: Float32Array;
}
const uOn: N = uniform(0), uGlow: N = uniform(new THREE.Color(1, 0.2, 0.03)), uSoil: N = uniform(new THREE.Color(0.06, 0.043, 0.027));
let live: QuakeLand[] = [];

export function setQuakes(all: readonly QuakeLand[], glow: THREE.Color, soil: THREE.Color): void {
  live = all.filter((q) => spellSight.sees(q.at)).slice(-QUAKES);
  uOn.value = live.length ? 1 : 0;
  for (let i = 0; i < QUAKES; i++) {
    const q = live[i], rows = quakeRows.slice(i * (3 + PLATES), (i + 1) * (3 + PLATES));
    if (!q) { for (const r of rows.slice(0, 3)) r.set(0, 0, 0, 0); continue; }
    rows[0].set(q.at.x, q.at.y, q.at.z, q.r);
    rows[1].set(q.e1.x, q.e1.y, q.e1.z, q.cracked);
    rows[2].set(q.gx, q.gz, 0, 0).setZ(q.bare).setW(q.scars + 2 * Math.floor(q.heat * 500));
    for (let k = 0; k < PLATES; k++) rows[3 + k].fromArray(q.plates, k * 4);
  }
  (uGlow.value as THREE.Color).copy(glow);
  (uSoil.value as THREE.Color).copy(soil);
}

const e2v = new THREE.Vector3(), off = new THREE.Vector3();
let seeds: readonly (readonly [number, number])[] = [];
export function setSeeds(s: readonly (readonly [number, number])[]): void { seeds = s; s.forEach(([x, z], k) => quakeSeed[k].set(x, z, 0, 0)); }
/** How high a plate stands at a direction from the planet's middle (m from it), or 0 where there is none. */
export function plateAt(x: number, y: number, z: number, radius: number): number {
  for (const q of live) {
    const l = radius / Math.hypot(x, y, z);
    off.set(x * l, y * l, z * l).sub(q.at);
    if (off.lengthSq() > q.r * q.r * 1.1) continue;
    e2v.copy(q.at).normalize(); e2v.crossVectors(q.e1, e2v);
    const a = off.dot(q.e1), b = off.dot(e2v), u = a / q.r, v = b / q.r;
    let best = 9, k = 0;
    for (let i = 0; i < seeds.length; i++) { const d = (seeds[i][0] - u) ** 2 + (seeds[i][1] - v) ** 2; if (d < best) { best = d; k = i; } }
    if (u * u + v * v > 1.02 || q.plates[k * 4 + 3] < 0.5) continue;
    return q.plates[k * 4 + 2] + q.plates[k * 4] * a + q.plates[k * 4 + 1] * b;
  }
  return 0;
}

const at = (i: number): N => quakeRow(i, 0);
/** Where p lies on quake i: along its own two directions (m). */
function onQuake(p: N, i: number): N {
  const o: N = p.sub(at(i).xyz), e: N = quakeRow(i, 1).xyz;
  return vec2(dot(o, e), dot(o, cross(e, normalize(at(i).xyz))));
}
const near = (p: N, i: number, k: number): N => at(i).w.greaterThan(0).and(length(p.sub(at(i).xyz)).lessThan(at(i).w.mul(k).add(1)));

/** The plate that u (of the reach) is on: its number, and how far u is from the plate's edge. */
const which: (u: N) => N = Fn(([u]: N[]) => {
  const best: N = vec4(9, 0, 0, 0).toVar(), next: N = vec3(9, 0, 0).toVar();
  Loop(PLATES, ({ i }: N) => {
    const s: N = quakeSeedRow(i).xy, d: N = dot(s.sub(u), s.sub(u)).toVar();
    If(d.lessThan(best.x), () => { next.assign(best.xyz); best.assign(vec4(d, s, float(i))); }).ElseIf(d.lessThan(next.x), () => { next.assign(vec3(d, s)); });
  });
  return vec2(best.w, next.x.sub(best.x).div(length(next.yz.sub(best.yz)).mul(2).max(0.001)));
});

/** For a plant that stands at ip (world): how far it is lifted by its plate (m), how far gone it is (0..1), 1 on a plate. */
export const quakePlant: (ip: N) => N = Fn(([ip]: N[]) => {
  const o: N = vec3(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < QUAKES; i++) If(near(ip, i, 1.02), () => {
      const v: N = onQuake(ip, i).toVar(), R0: N = at(i).w, w: N = which(v.div(R0)).toVar(), P: N = quakeRow(i, 3, w.x.add(0.5).toInt()).toVar();
      If(length(v).lessThan(R0.mul(1.01)), () => {
        const lift: N = P.z.add(dot(P.xy, v)).sub(length(ip)).max(0);
        const on: N = P.w.greaterThan(0.5).select(1, 0), gone: N = P.w.lessThan(-0.5).select(1, 0);
        // (In a gap, or over a rift, none.)
        o.assign(vec3(lift.mul(on), max(gone, on.mul(smoothstep(0.012, 0.004, w.y)).mul(smoothstep(0.02, 0.1, lift))), on));
      });
    });
  });
  return o;
});

const look: (p: N) => N = Fn(([p]: N[]) => {
  const o: N = vec3(0).toVar(), lean: N = vec3(0).toVar(), col: N = vec3(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < QUAKES; i++) If(near(p, i, 1.6), () => {
      const R0: N = at(i).w, q1: N = quakeRow(i, 1), q2: N = quakeRow(i, 2), v: N = onQuake(p, i).toVar(), f: N = length(v).div(R0).toVar();
      const heat: N = q2.w.div(2).floor().div(500).toVar(), scar: N = q2.w.sub(q2.w.div(2).floor().mul(2)).toVar();
      const n1: N = mx_noise_float(p.mul(0.7)).toVar(), n2: N = mx_noise_float(p.mul(2.6)).toVar(), n3: N = mx_noise_float(p.mul(9)).toVar();
      const e: N = f.add(n1.mul(0.05)).add(n2.mul(0.03)), out: N = smoothstep(q1.w, q1.w.sub(0.12), e);
      // Between the plates: dark lumpy earth, paler stones in it.
      const open: N = smoothstep(1.0, 0.93, e).mul(out).mul(smoothstep(0, 0.4, q2.z.mul(1.5).sub(n2.mul(0.3).add(n1.mul(0.2)).add(0.5).mul(q2.z.oneMinus())))).toVar();
      // Cracks that run on past them, thinner the further out.
      const ray: N = abs(mx_noise_float(vec3(atan(v.y, v.x).mul(3.2), n1.mul(0.5), float(i).mul(7).add(R0))).add(n2.mul(0.11)).add(n3.mul(0.02)));
      const far: N = smoothstep(1.55, 0.95, f), line: N = smoothstep(far.mul(0.05), 0, ray).mul(far).mul(smoothstep(0.85, 0.95, f)).mul(smoothstep(q1.w.mul(1.4), q1.w.mul(1.4).sub(0.2), f)).toVar();
      If(q2.z.lessThan(0.98).and(f.lessThan(1)), () => {
        // Where the plates lay, once they have gone back in: crooked dark lines.
        const w: N = which(v.div(R0).add(vec2(n2, n3).mul(0.004)));
        line.assign(max(line, smoothstep(0.011, 0.003, w.y.add(n3.mul(0.002))).mul(out)));
      });
      line.mulAssign(scar);
      const earth: N = uSoil.mul(n2.mul(0.7).add(n3.mul(0.7)).add(1.05).max(0.25)).mul(mix(vec3(1), vec3(2.7, 2.6, 2.5), smoothstep(0.4, 0.55, n3.add(n2.mul(0.45)))));
      // The rifts: how far below the land's own plane; dark walls, and at the bottom crooked veins of heat.
      const deep: N = at(i).w.mul(0).add(length(at(i).xyz)).add(dot(q2.xy, v)).sub(length(p)).toVar(), pit: N = smoothstep(0.7, 2, deep).mul(smoothstep(1.2, 1.05, f)).mul(heat.greaterThan(0).select(1, 0)).toVar();
      const vein: N = smoothstep(0.1, 0.0, abs(n2.mul(0.7).add(n1.mul(0.8)).add(n3.mul(0.22))));
      const hot: N = pit.mul(heat).mul(smoothstep(2.2, 4.4, deep).pow(1.6)).mul(vein.mul(vein).mul(0.4).mul(smoothstep(-0.1, 0.35, n1)).add(0.13)).add(pit.mul(heat).mul(smoothstep(0.8, 4, deep)).mul(0.03));
      const k: N = max(max(open, line.mul(0.9)), pit.mul(0.8)).toVar();
      col.assign(mix(col, mix(earth, uSoil.mul(0.35), max(line, pit.mul(0.5))), k));
      o.assign(vec3(max(o.x, k), o.y.add(hot), max(o.z, open)));
      lean.addAssign(vec3(n3, n2, n3.negate()).mul(0.55).mul(open));
    });
  });
  void min;
  return mat3(o, lean, col);
});
/** For the ground at p (world): how much of it is torn earth, its heat, how its normal leans, that earth's colour. */
export function quakeGround(p: N): { soil: N; light: N; lean: N; earth: N; glow: N } {
  const m: N = look(p).toVar('quakeLook');
  return { soil: m.element(0).x.clamp(0, 1), light: m.element(0).y, lean: m.element(1), earth: m.element(2), glow: uGlow };
}
