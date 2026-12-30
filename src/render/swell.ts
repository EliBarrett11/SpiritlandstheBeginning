/**
 * Level Ground's rolling earth: slow swells of real ground that run out from the middle of the spell while the rules'
 * ground flows to its new height. The terrain's own surface rises with them (terrainMaterial.ts), the grass rides and
 * bends over them (groundcover.ts) and people are carried up and down (`swellAt`, the same sums here and in the shader).
 * With them: the seams of light in the turf as the ground wakes, fresh earth along each crest, and the pattern pressed
 * into the new flat ground. The effect that owns a swell (levelFx.ts) fills its slot each frame. Only a look: the rules'
 * heights never change by it.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { spellSight } from './spellSight';
import { uniform, uniformArray } from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, If, abs, atan, cos, dot, float, floor, fract, length, mat3, max, mix, mx_noise_float, normalize, sin, smoothstep, vec2, vec3, vec4 } = tsl as any;

export const SWELLS = 4;
export const WAVES = 3;
/** Rising Paths drawn as fresh at once. */
export const PATHS = 3;
/** Sea's Hungers drawn at once. */
export const BITES = 3;

export interface Swell {
  at: THREE.Vector3;
  /** A direction along the ground there (the pattern's own x). */
  e1: THREE.Vector3;
  /** How far the spell reaches, and its flat middle (m). */
  outer: number;
  flat: number;
  /** Each wave: how far out its crest is now (m), and how high (m). */
  rings: [number, number][];
  /** Light in the turf's seams, 0..1, and how the grass shivers, 0..1. */
  seams: number;
  shiver: number;
  /** The pattern: how strongly it glows and how far the turf is pressed (0..1), and how far out it has been drawn (0..1). */
  mark: number;
  press: number;
  drawn: number;
}

const zeros = (): THREE.Vector4[] => Array.from({ length: SWELLS }, () => new THREE.Vector4());
const A = zeros(), B = zeros(), C = zeros(), D = zeros(), E = zeros();
/** Middle and reach; crests (m) and flat; their heights (m) and seams; pattern's x and glow; press, drawn, shiver. */
/** (One list for them all: the ground's shader may read only twelve uniform buffers.) */
/** Rising Paths' numbers share it (pathGround.ts): four of these for each path. */
export const pathRows = Array.from({ length: PATHS * 4 }, () => new THREE.Vector4());
/** And Sea's Hunger's (hungerGround.ts): six for each bite; the fourth and fifth are the shape that runs under the turf. */
export const biteRows = Array.from({ length: BITES * 6 }, () => new THREE.Vector4());
/** And Earthshake's (quakeGround.ts): three for each quake and one for each of its plates; then where the plates lie, the same for all. */
export const QUAKES = 3, PLATES = 62;
const V4 = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());
/** And Ember Rain's (emberGround.ts): two for each burnt place. */
export const BURNS = 5;
export const burnRows = V4(BURNS * 2);
export const quakeRows = V4(QUAKES * (3 + PLATES)), quakeSeed = V4(PLATES);
const uAll: N = uniformArray([...A, ...B, ...C, ...D, ...E, ...pathRows, ...biteRows, ...quakeRows, ...quakeSeed, ...burnRows], 'vec4');
const Q0 = 5 * SWELLS + PATHS * 4 + BITES * 6;
export const quakeRow = (quake: number, k: number, plate?: N): N => uAll.element(plate ? plate.add(Q0 + quake * (3 + PLATES) + k) : Q0 + quake * (3 + PLATES) + k);
export const quakeSeedRow = (plate: N): N => uAll.element(plate.add(Q0 + quakeRows.length));
export const burnRow = (burn: number, k: number): N => uAll.element(Q0 + quakeRows.length + PLATES + burn * 2 + k);
export const biteRow = (bite: number, k: number): N => uAll.element(5 * SWELLS + PATHS * 4 + bite * 6 + k);
export const pathRow = (path: number, k: number): N => uAll.element(5 * SWELLS + path * 4 + k);
const part = (k: number): { element: (i: number) => N } => ({ element: (i) => uAll.element(k * SWELLS + i) });
const uA = part(0), uB = part(1), uC = part(2), uD = part(3), uE = part(4);
const uOn: N = uniform(0), uT: N = uniform(0);
const uGlow: N = uniform(new THREE.Color(0, 0.8, 0.65)), uSoil: N = uniform(new THREE.Color(0.1, 0.07, 0.045));
let on = 0;

/** A swell is steeper in front than behind (m from its crest to its foot). */
export const FRONT = 1.7, BACK = 3;

/** Swells of other spells (Earthshake's shocks and the back that rolls to it), drawn with Level Ground's. */
export const otherSwells: Swell[] = [];
export function setSwells(own: readonly Swell[], time: number, glow: THREE.Color, soil: THREE.Color): void {
  const all = [...own, ...otherSwells], list = all.filter((s) => spellSight.sees(s.at)), from = Math.max(0, list.length - SWELLS);
  on = 0;
  for (let i = 0; i < SWELLS; i++) {
    const s = list[from + i];
    if (!s) { A[i].set(0, 0, 0, 0); continue; }
    on++;
    A[i].set(s.at.x, s.at.y, s.at.z, s.outer);
    const r = (k: number, j: number): number => s.rings[k]?.[j] ?? 0;
    B[i].set(r(0, 0), r(1, 0), r(2, 0), s.flat);
    C[i].set(r(0, 1), r(1, 1), r(2, 1), s.seams);
    D[i].set(s.e1.x, s.e1.y, s.e1.z, s.mark);
    E[i].set(s.press, s.drawn, s.shiver, 0);
  }
  uOn.value = on ? 1 : 0;
  uT.value = time;
  (uGlow.value as THREE.Color).copy(glow);
  (uSoil.value as THREE.Color).copy(soil);
}

/** For a picture of the ground as it lies (groundPhoto.ts). */
export function swellsOff(off: boolean): void { uOn.value = off || !on ? 0 : 1; }

const VX = 0.83, VY = 1.21, VZ = 0.97;
/** How much the swells lift the ground at a direction from the planet's centre (m); radius: about how far out it is. */
export function swellAt(x: number, y: number, z: number, radius: number): number {
  if (!on) return 0;
  const l = radius / Math.hypot(x, y, z), px = x * l, py = y * l, pz = z * l;
  let h = 0;
  for (let i = 0; i < SWELLS; i++) {
    const a = A[i];
    if (a.w <= 0) continue;
    const k = 1 / Math.hypot(a.x, a.y, a.z), ox = px - a.x, oy = py - a.y, oz = pz - a.z, u = (ox * a.x + oy * a.y + oz * a.z) * k;
    const d = Math.sqrt(Math.max(0, ox * ox + oy * oy + oz * oz - u * u));
    if (d > a.w + BACK) continue;
    for (const [r, amp, n] of [[B[i].x, C[i].x, 0], [B[i].y, C[i].y, 1], [B[i].z, C[i].z, 2]]) {
      if (amp <= 0) continue;
      const v = d - r, s = Math.min(1, Math.abs(v) / (v > 0 ? FRONT : BACK));
      h += amp * (1 - s * s) ** 2 * (1 + 0.22 * Math.sin(px * VX + py * VY + pz * VZ + n * 2.1));
    }
  }
  return h;
}

/** The same at a point p (world) for slot i: its lift (x) and slope outward (y, m a metre), its distance (z) and which way out. */
function waves(p: N, i: number): { lift: N; slope: N; d: N; out: N } {
  const a: N = uA.element(i), b: N = uB.element(i), c: N = uC.element(i);
  const up: N = normalize(a.xyz), off: N = p.sub(a.xyz), flat: N = off.sub(up.mul(dot(off, up)));
  const d: N = length(flat).toVar();
  let lift: N = float(0), slope: N = float(0);
  const turn: N = dot(p, vec3(VX, VY, VZ)).toVar();
  for (const [r, amp, n] of [[b.x, c.x, 0], [b.y, c.y, 1], [b.z, c.z, 2]] as [N, N, number][]) {
    const v: N = d.sub(r), w: N = mix(float(BACK), float(FRONT), v.greaterThan(0).select(1, 0)), s: N = v.div(w).clamp(-1, 1);
    const q: N = s.mul(s).oneMinus(), k: N = amp.mul(sin(turn.add(n * 2.1)).mul(0.22).add(1));
    lift = lift.add(k.mul(q).mul(q));
    slope = slope.sub(k.mul(4).mul(s).mul(q).div(w));
  }
  return { lift, slope, d, out: flat.div(max(d, 1e-3)) };
}

/** What runs under the turf (Sea's Hunger): how much it lifts the ground at p, 0..1, for bite i. */
function under(p: N, i: number): N {
  const h: N = biteRow(i, 3), ab: N = biteRow(i, 4).xyz.sub(h.xyz), q: N = normalize(p).mul(length(h.xyz)).sub(h.xyz), s: N = dot(q, ab).div(max(dot(ab, ab), 0.01)).clamp(0, 1);
  return smoothstep(mix(float(1.7), float(0.5), s), 0, length(q.sub(ab.mul(s)))).mul(s.oneMinus().mul(0.8).add(0.2)).mul(h.w);
}

/** The lift of the ground's surface at p (world), m. */
export const swellLift: (p: N) => N = Fn(([p]: N[]) => {
  const h: N = float(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < SWELLS; i++) If(length(p.sub(uA.element(i).xyz)).lessThan(uA.element(i).w.add(BACK)).and(uA.element(i).w.greaterThan(0)), () => { h.addAssign(waves(p, i).lift); });
  });
  for (let i = 0; i < BITES; i++) If(biteRow(i, 3).w.greaterThan(0.01), () => { h.addAssign(under(p, i).mul(0.5)); });
  return h;
});

const line = (x: N, w: number): N => smoothstep(w, w * 0.4, abs(x));
/** The pattern in the turf: v in units of the flat middle's radius. Rings, a zigzag, a trail of paw prints walking round, a sun. */
const pattern: (v: N) => N = Fn(([v]: N[]) => {
  const r: N = length(v), a: N = atan(v.y, v.x).div(Math.PI * 2).add(0.5);
  const tooth: N = abs(fract(a.mul(28)).sub(0.5)).mul(2);
  let k: N = max(line(r.sub(0.96), 0.016), line(r.sub(0.915), 0.009));
  k = max(k, line(r.sub(0.79).sub(tooth.mul(0.08)), 0.015));
  k = max(k, line(r.sub(0.745), 0.01));
  // Fourteen prints, left and right in turn, walking round it.
  const n = 14, sec: N = a.mul(n), s: N = fract(sec).sub(0.5).mul((Math.PI * 2) / n), side: N = fract(floor(sec).mul(0.5)).mul(4).sub(1);
  const q: N = vec2(r.mul(sin(s)), r.mul(cos(s)).sub(0.57).sub(side.mul(0.045)));
  const blob = (x: number, y: number, rx: number, ry: number): N => smoothstep(1, 0.72, length(q.sub(vec2(x, y)).div(vec2(rx, ry))));
  k = max(k, max(blob(-0.018, 0, 0.034, 0.042), max(max(blob(0.022, -0.05, 0.02, 0.016), blob(0.044, -0.018, 0.021, 0.016)), max(blob(0.044, 0.018, 0.021, 0.016), blob(0.022, 0.05, 0.02, 0.016)))));
  k = max(k, max(line(r.sub(0.4), 0.014), line(r.sub(0.365), 0.007)));
  // The sun: twelve rays about a ring, and three arms winding in to the middle.
  const ray: N = abs(fract(a.mul(12)).sub(0.5)).mul((Math.PI * 2) / 12).mul(r);
  k = max(k, smoothstep(0.012, 0, ray.sub(float(0.33).sub(r).mul(0.3))).mul(smoothstep(0.2, 0.21, r)).mul(smoothstep(0.33, 0.32, r)));
  k = max(k, line(r.sub(0.175), 0.014));
  k = max(k, smoothstep(0.45, 0.75, sin(a.mul(Math.PI * 6).sub(r.mul(38)))).mul(smoothstep(0.145, 0.13, r)));
  return k;
});

/** Where p lies on slot i's pattern (units of the flat middle's radius). */
function onPattern(p: N, i: number): N {
  const a: N = uA.element(i), e: N = uD.element(i).xyz, off: N = p.sub(a.xyz), up: N = normalize(a.xyz);
  return vec2(dot(off, e), dot(off, up.cross(e))).div(uB.element(i).w);
}

/** For a plant standing at p: which way it is pushed (xyz, for its own height), and how far it is pressed down (w, 0..1). */
export const swellGrass: (p: N) => N = Fn(([p]: N[]) => {
  const o: N = vec4(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < SWELLS; i++) If(length(p.sub(uA.element(i).xyz)).lessThan(uA.element(i).w.add(BACK)).and(uA.element(i).w.greaterThan(0)), () => {
      const w = waves(p, i), e: N = uE.element(i);
      // Thrown outward by the front, dragged back behind it; before that it trembles.
      const own: N = fract(sin(dot(p, vec3(12.99, 78.23, 37.72))).mul(437.58));
      const tremble: N = sin(uT.mul(46).add(own.mul(6.28))).mul(e.z).mul(0.16).mul(smoothstep(uA.element(i).w, uA.element(i).w.mul(0.7), w.d));
      o.xyz.addAssign(w.out.mul(w.slope.mul(-1.5).clamp(-0.8, 0.8).add(tremble)));
      const v: N = onPattern(p, i);
      const inside: N = smoothstep(1.04, 0.98, length(v)).mul(smoothstep(e.y, e.y.sub(0.08), length(v)));
      o.w.assign(max(o.w, max(w.lift.mul(1.1).clamp(0, 0.6), e.x.mul(inside).mul(pattern(v).mul(0.24).add(0.74)))));
    });
  });
  for (let i = 0; i < BITES; i++) If(biteRow(i, 3).w.greaterThan(0.01), () => { o.w.assign(max(o.w, smoothstep(0.05, 0.5, under(p, i)).mul(0.85))); });
  return o;
});

/** Fresh earth, light, pressed turf; the normal's lean; the earth's colour: one column each. */
const look: (p: N) => N = Fn(([p]: N[]) => {
    const o: N = vec3(0).toVar(), lean: N = vec3(0).toVar(), earth: N = vec3(0).toVar();
    If(uOn.greaterThan(0.5), () => {
      for (let i = 0; i < SWELLS; i++) {
        const a: N = uA.element(i);
        If(length(p.sub(a.xyz)).lessThan(a.w.add(BACK)).and(a.w.greaterThan(0)), () => {
          const w = waves(p, i), q: N = p.sub(normalize(p).mul(w.lift)).toVar();
          const n1: N = mx_noise_float(q.mul(0.75)).toVar(), n2: N = mx_noise_float(q.mul(2.9)).toVar(), n3: N = mx_noise_float(q.mul(9)).toVar();
          lean.subAssign(w.out.mul(w.slope));
          // The turf tears along a crest and dark earth shows, lumpy.
          const torn: N = smoothstep(0.34, 0.62, w.lift.add(n1.mul(0.3)).add(n2.mul(0.24)));
          o.x.assign(max(o.x, torn));
          earth.assign(uSoil.mul(n2.mul(0.7).add(n3.mul(0.6)).add(1)));
          lean.addAssign(vec3(n3, n2, n3.negate()).mul(torn).mul(0.5));
          // Seams: thin crooked lines, that beat slowly; brightest in the torn earth.
          const seam: N = abs(n1.add(n2.mul(0.3))), reach: N = smoothstep(a.w, a.w.mul(0.6), w.d);
          const beat: N = sin(uT.mul(3.4).sub(w.d.mul(0.9))).mul(0.3).add(0.7);
          const lit: N = smoothstep(0.045, 0.008, seam).add(smoothstep(0.2, 0, seam).mul(0.16));
          o.y.addAssign(lit.mul(uC.element(i).w).mul(reach).mul(beat).mul(torn.mul(0.9).add(0.55)));
          // The pattern, drawn from the middle out.
          const e: N = uE.element(i), glow: N = uD.element(i).w;
          If(e.x.greaterThan(0.004), () => {
            const v: N = onPattern(q, i).toVar(), r: N = length(v);
            const there: N = smoothstep(e.y, e.y.sub(0.08), r), k: N = pattern(v).mul(there).toVar();
            // (It breaks up as it goes, blade by blade.)
            const left: N = smoothstep(0, 0.35, glow.sub(n3.mul(0.35).add(0.35).mul(glow.oneMinus())));
            const edge: N = smoothstep(0.09, 0, abs(r.sub(e.y))).mul(smoothstep(1.02, 0.98, r)).mul(e.y.lessThan(1.1).select(1, 0));
            // A slow pulse walks out through it, and its edges are uneven, as if rubbed into the turf.
            const pulse: N = sin(r.mul(9).sub(uT.mul(3))).mul(0.18).add(0.85).mul(n3.mul(0.4).add(1));
            o.y.addAssign(k.mul(left).mul(pulse).mul(1.2).add(edge.mul(0.5).mul(there)));
            o.z.assign(max(o.z, e.x.mul(smoothstep(1.03, 0.97, r)).mul(there).mul(k.mul(0.45).add(0.22))));
          });
        });
      }
    });
    return mat3(o, lean, earth);
});

/**
 * For the ground's surface at p (world, lifted): fresh earth (x) and light (y), 0.., how dark the pressed turf is (z);
 * and how its normal leans (added to it).
 */
export function swellGround(p: N): { soil: N; light: N; dark: N; lean: N; glow: N; earth: N } {
  const m: N = look(p).toVar('swellLook'), o: N = m.element(0);
  return { soil: o.x, light: o.y, dark: o.z, lean: m.element(1), glow: uGlow, earth: m.element(2) };
}
