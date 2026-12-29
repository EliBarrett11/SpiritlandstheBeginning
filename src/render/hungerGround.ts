/**
 * Sea's Hunger as the ground, the grass and the sea show it: the wet shape that runs under the turf with its own light,
 * the ring of cracks that well up with sea, bare torn earth where the land goes down, the wet land round it; and on the
 * water the whirlpool with its dark throat and turning foam, the light in the deep and the eye far down. The effect
 * (hungerWorld.ts) fills a slot per bite each frame. Only a look: the rules' land and sea are not changed.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { spellSight } from './spellSight';
import { uniform } from './sharedUniforms';
import { BITES, biteRow, biteRows } from './swell';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, If, abs, atan, cos, cross, dot, exp, float, fract, length, log, mat3, mat4, max, min, mix, mx_noise_float, normalize, sin, smoothstep, vec2, vec3, vec4 } = tsl as any;

export interface BiteNow {
  /** Its middle at sea level (m), a direction along the ground there, how far out its rim is (m), s since the land began to sink. */
  at: THREE.Vector3; e1: THREE.Vector3; r: number; t: number;
  cracks: number; torn: number; wet: number;
  /** The shape under the turf: where its head and its tail are (m), how plain it is. */
  head: THREE.Vector3; tail: THREE.Vector3; shape: number;
  /** The water: how fast it turns, how far it has turned (rad), foam, light from below, rain on it, how far the eye is open. */
  whirl: number; turn: number; foam: number; light: number; rain: number; eye: number;
}

const uOn: N = uniform(0), uT: N = uniform(0);
const uGlow: N = uniform(new THREE.Color(0.1, 0.7, 1)), uSoil: N = uniform(new THREE.Color(0.05, 0.035, 0.022)), uIris: N = uniform(new THREE.Color(0.8, 0.85, 0.5));

export function setBites(all: readonly BiteNow[], time: number, glow: THREE.Color, soil: THREE.Color, iris: THREE.Color): void {
  const list = all.filter((b) => spellSight.sees(b.at)), from = Math.max(0, list.length - BITES);
  uOn.value = list.length ? 1 : 0;
  uT.value = time % 1000;
  for (let i = 0; i < BITES; i++) {
    const b = list[from + i], [r0, r1, r2, r3, r4, r5] = biteRows.slice(i * 6);
    if (!b) { for (const q of [r0, r1, r2, r3, r4, r5]) q.set(0, 0, 0, 0); continue; }
    r0.set(b.at.x, b.at.y, b.at.z, b.t);
    r1.set(b.e1.x, b.e1.y, b.e1.z, b.r);
    r2.set(b.cracks, b.torn, b.wet, b.whirl);
    r3.set(b.head.x, b.head.y, b.head.z, b.shape);
    r4.set(b.tail.x, b.tail.y, b.tail.z, b.rain);
    r5.set(b.turn, b.eye, b.foam, b.light);
  }
  (uGlow.value as THREE.Color).copy(glow);
  (uSoil.value as THREE.Color).copy(soil);
  (uIris.value as THREE.Color).copy(iris);
}

/** Where p lies on bite i: along its own two directions (m). */
function onBite(p: N, i: number): N {
  const a: N = biteRow(i, 0).xyz, e: N = biteRow(i, 1).xyz, off: N = p.sub(a);
  return vec2(dot(off, e), dot(off, cross(normalize(a), e)));
}
const near = (p: N, i: number, more: number): N => biteRow(i, 1).w.greaterThan(0).and(length(normalize(p).mul(length(biteRow(i, 0).xyz)).sub(biteRow(i, 0).xyz)).lessThan(biteRow(i, 1).w.mul(1.5).add(more)));

/** How far p is from the shape (m), and how far along it (0 head, 1 tail). */
function fromShape(p: N, i: number): { d: N; s: N } {
  const h: N = biteRow(i, 3).xyz, ab: N = biteRow(i, 4).xyz.sub(h), q: N = normalize(p).mul(length(h)).sub(h), s: N = dot(q, ab).div(max(dot(ab, ab), 0.01)).clamp(0, 1);
  return { d: length(q.sub(ab.mul(s))), s };
}

const look: (p: N) => N = Fn(([p]: N[]) => {
  const o: N = vec3(0).toVar(), lean: N = vec3(0).toVar(), col: N = vec3(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    const n1: N = mx_noise_float(p.mul(0.62)).toVar(), n2: N = mx_noise_float(p.mul(2.3)).toVar(), n3: N = mx_noise_float(p.mul(8.5)).toVar();
    for (let i = 0; i < BITES; i++) {
      const r2: N = biteRow(i, 2), r3: N = biteRow(i, 3), R0: N = biteRow(i, 1).w;
      // The shape: long, blunt in front, its light broken by the roots and stones over it.
      If(R0.greaterThan(0).and(r3.w.greaterThan(0.01)), () => {
        const { d, s } = fromShape(p, i), wide: N = mix(float(1.15), float(0.25), s.pow(0.8)).add(n2.mul(0.22));
        const body: N = smoothstep(wide.add(0.5), wide.mul(0.55), d).mul(r3.w).toVar();
        const veins: N = smoothstep(0.16, 0.015, abs(n2.add(n1.mul(0.6)).add(n3.mul(0.12))));
        o.x.assign(max(o.x, smoothstep(wide.add(1.1), wide.mul(0.7), d).mul(r3.w)));
        o.y.addAssign(body.mul(veins.mul(1.3).add(smoothstep(0.75, 0, d.div(wide)).mul(0.32))).mul(s.oneMinus().mul(0.75).add(0.25)));
      });
      If(near(p, i, 6), () => {
        const v: N = onBite(p, i).toVar(), r: N = length(v).toVar(), a: N = atan(v.y, v.x);
        const f: N = r.div(R0).toVar();
        // Cracks: a crooked ring at the rim, more that run in to the middle.
        const ring: N = abs(f.sub(0.98).add(n1.mul(0.055)).add(n2.mul(0.022)).add(sin(a.mul(5)).mul(0.012))).mul(R0);
        const spoke: N = abs(n1.add(n2.mul(0.35)).add(n3.mul(0.06)));
        const cr: N = max(smoothstep(0.3, 0.05, ring), smoothstep(0.055, 0.012, spoke).mul(smoothstep(1.0, 0.9, f))).mul(r2.x).toVar();
        const well: N = max(smoothstep(1.5, 0.1, ring), smoothstep(0.2, 0.03, spoke).mul(smoothstep(1.02, 0.9, f))).mul(r2.x);
        o.y.addAssign(cr.mul(1.2).add(well.mul(0.1)).mul(sin(uT.mul(5).add(n1.mul(9))).mul(0.2).add(0.85)));
        // Wet: where the water wells up, and all round after the wave.
        const far: N = smoothstep(1.62, 1.12, f.add(n1.mul(0.16)));
        o.x.assign(max(o.x, max(well, far.mul(r2.z).mul(smoothstep(-0.75, 0.2, n2.add(r2.z.mul(0.9)))))));
        // Torn: dark earth, lumpy, with paler stones and roots in it, streaked down toward the middle.
        const gone: N = smoothstep(1.34, 1.24, f.add(n1.mul(0.08)).add(n2.mul(0.05))).mul(smoothstep(0, 0.35, r2.y.mul(1.35).sub(n1.mul(0.35).add(n2.mul(0.2)).add(0.5).mul(r2.y.oneMinus())))).toVar();
        const streak: N = mx_noise_float(vec3(a.mul(9), length(p).mul(0.5), n1.mul(2)));
        col.assign(mix(col, uSoil.mul(n2.mul(0.7).add(n3.mul(0.7)).add(streak.mul(0.5)).add(1).max(0.25)).mul(mix(vec3(1), vec3(2.6, 2.5, 2.4), smoothstep(0.42, 0.56, n3.add(n2.mul(0.4))))), gone));
        o.z.assign(max(o.z, gone));
        lean.addAssign(vec3(n3, n2, n3.negate()).mul(0.5).mul(gone));
      });
    }
  });
  return mat3(o, lean, col);
});

/** For the ground at p (world): how wet it is, its light, its torn earth (0..1), how its normal leans, that earth's colour. */
export function biteGround(p: N): { wet: N; light: N; soil: N; lean: N; earth: N; glow: N } {
  const m: N = look(p).toVar('biteLook');
  return { wet: m.element(0).x.clamp(0, 1), light: m.element(0).y, soil: m.element(0).z, lean: m.element(1), earth: m.element(2), glow: uGlow };
}

/** How bare the ground is of grass at p, 0..1: its turf is on the slabs that go down (hungerSlabs.ts). */
export const biteBare: (p: N) => N = Fn(([p]: N[]) => {
  const o: N = float(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < BITES; i++) If(near(p, i, 6), () => {
      // (Where the land is going down, until it lies still: the plants are set on it anew then.)
      const f: N = length(onBite(p, i)).div(biteRow(i, 1).w);
      o.assign(max(o, max(smoothstep(1.04, 0.98, f).mul(biteRow(i, 0).w.greaterThan(0.02).select(1, 0)), smoothstep(1.95, 1.85, f).mul(biteRow(i, 0).w.greaterThan(f.mul(1.71).add(0.1)).and(biteRow(i, 0).w.lessThan(4.6)).select(1, 0)))));
    });
  });
  return o;
});

/** The eye far down, seen through the water: q in its own size (1 its half width), open 0..1, look: which way it looks. */
const eyeAt: (q: N, open: N, way: N) => N = Fn(([q, open, way]: N[]) => {
  const x: N = q.x, y: N = q.y, n: N = mx_noise_float(vec3(q.mul(3), 2)), lid: N = float(0.6).mul(x.mul(x).oneMinus().max(0)).mul(open);
  const inside: N = smoothstep(0, 0.07, lid.sub(abs(y).add(n.mul(0.03)))).mul(smoothstep(1, 0.93, abs(x)));
  const c: N = q.sub(way.mul(0.16)).toVar(), r: N = length(c), a: N = atan(c.y, c.x);
  // Threads in the iris, a dark rim, a long slit for a pupil that narrows as it looks.
  const thread: N = mx_noise_float(vec3(cos(a).mul(7), sin(a).mul(7), r.mul(2.2))).mul(0.5).add(0.6);
  const iris: N = smoothstep(0.5, 0.46, r), rim: N = smoothstep(0.34, 0.5, r);
  const slit: N = smoothstep(1, 0.8, length(vec2(c.x.div(0.1), c.y.div(0.42))));
  const white: N = vec3(0.34, 0.44, 0.42).mul(n.mul(0.35).add(0.75)).mul(smoothstep(1.1, 0.4, abs(x)));
  const col: N = mix(white, uIris.mul(thread.add(smoothstep(0.3, 0.12, r).mul(0.7))).mul(rim.mul(0.82).oneMinus()), iris).mul(slit.oneMinus());
  const glint: N = smoothstep(0.085, 0.03, length(c.sub(vec2(-0.16, 0.17))));
  return vec4(col.add(glint.mul(0.8)), inside);
});

/**
 * The sea at p (world, on its surface), looked at along `view` (from p to the eye): columns: how far it is lifted (m), foam,
 * how dark its deep is, rain on it (0..1); the slope of its surface; light from below (rgb).
 */
export const biteSea: (p: N, view: N) => N = Fn(([p, view]: N[]) => {
  const o: N = vec4(0).toVar(), slope: N = vec3(0).toVar(), shine: N = vec3(0).toVar();
  If(uOn.greaterThan(0.5), () => {
    for (let i = 0; i < BITES; i++) If(near(p, i, 3), () => {
      const r0: N = biteRow(i, 0), r1: N = biteRow(i, 1), r5: N = biteRow(i, 5), k: N = biteRow(i, 2).w, R0: N = r1.w;
      const up: N = normalize(r0.xyz), e2: N = cross(up, r1.xyz), v: N = onBite(p, i).toVar(), r: N = max(length(v), 0.05).toVar(), a: N = atan(v.y, v.x);
      const f: N = r.div(R0).toVar(), q: N = f.div(0.2), out: N = r1.xyz.mul(v.x).add(e2.mul(v.y)).div(r);
      // (dip() in hungerRun.ts: the same sum.)
      const bank: N = smoothstep(0.35, 0.75, f).mul(smoothstep(1.1, 0.8, f)).mul(0.3);
      // Three arms wind in to the throat, each a low ridge with foam on it.
      const wind: N = a.mul(3).add(log(f.max(0.03)).mul(5.2)).add(r5.x.mul(3));
      const ridge: N = sin(wind).mul(0.5).add(0.5).toVar(), arm: N = ridge.mul(ridge).mul(smoothstep(1.05, 0.7, f)).mul(smoothstep(0.02, 0.2, f)).toVar();
      o.x.addAssign(k.mul(q.mul(q).add(1).reciprocal().mul(-3.3).add(bank).add(arm.mul(0.22))));
      slope.addAssign(out.mul(k.mul(q.mul(6.6).div(q.mul(q).add(1).pow(2)).div(R0.mul(0.2)))).add(out.mul(cos(wind)).mul(k.mul(0.34)).mul(smoothstep(0.03, 0.2, f))));
      // Foam turns with it: drawn out along its way, thick where the waves met, torn by finer noise.
      // (Two layers in turn, each wound up only so far: one that turned for ever would be drawn out into threads.)
      const P = 3.2, m1: N = float(0).toVar(), m2: N = float(0).toVar(), m3: N = float(0).toVar();
      for (const from of [0, 0.5]) {
        const ph: N = fract(r5.x.div(P).add(from)), share: N = abs(ph.mul(2).sub(1)).oneMinus();
        const spin: N = r5.x.mul(0.7).add(ph.add(0.7).mul(P).mul(float(0.5).div(f.add(0.2)).sub(0.5))), ca: N = cos(spin), sa: N = sin(spin);
        const w: N = vec2(v.x.mul(ca).sub(v.y.mul(sa)), v.x.mul(sa).add(v.y.mul(ca)));
        m1.addAssign(mx_noise_float(vec3(w.mul(0.62), uT.mul(0.25).add(from * 40))).mul(share));
        m2.addAssign(mx_noise_float(vec3(w.mul(2.1), uT.mul(0.5).add(4 + from * 40))).mul(share));
        m3.addAssign(mx_noise_float(vec3(w.mul(7), uT.mul(0.8).add(from * 40))).mul(share));
      }
      const web: N = smoothstep(0.11, 0.015, abs(m1.add(m2.mul(0.5)))).mul(m3.mul(0.6).add(0.75));
      const mass: N = smoothstep(0.1, 0.55, r5.z.mul(1.1).sub(0.68).add(m2.mul(0.5)).add(m1.mul(0.42)).add(m3.mul(0.3)).add(smoothstep(0.5, 1, f).mul(0.12)));
      const white: N = max(mass, max(web.mul(smoothstep(0, 0.35, r5.z)), arm.mul(k).mul(smoothstep(-0.35, 0.3, m2.add(m3.mul(0.6)))))).mul(smoothstep(1.45, 1.15, f)).mul(min(1, r5.z.mul(3)));
      const throat: N = smoothstep(0.32, 0.05, f).mul(k);
      const looking: N = smoothstep(0.78, 0.4, f).mul(r5.y);
      o.y.assign(max(o.y, white.mul(throat.mul(0.85).oneMinus()).mul(looking.mul(0.8).oneMinus())));
      o.z.assign(max(o.z, throat.mul(0.8).add(k.mul(0.35).mul(smoothstep(1, 0.3, f)))));
      o.w.assign(max(o.w, biteRow(i, 4).w.mul(smoothstep(1.5, 0.9, f))));
      // Light in the deep, moving as light does through water; brightest down the throat.
      const thread: N = smoothstep(0.3, 0, abs(m2.add(m1.mul(0.5)))).pow(2);
      shine.addAssign(uGlow.mul(r5.w).mul(thread.mul(0.5).add(0.12)).mul(smoothstep(1.05, 0.1, f)).mul(white.oneMinus()));
      If(r5.y.greaterThan(0.01), () => {
        // Down along the bent line of sight to where the eye lies; it is turned to the one who looks.
        const down: N = normalize(view.negate().sub(up.mul(0.3))), side: N = normalize(cross(up, view.add(r1.xyz.mul(0.001)))), over: N = cross(view, side);
        const from: N = p.sub(r0.xyz.sub(up.mul(3.4))), at: N = from.add(down.mul(dot(from, view).div(max(dot(down, view).negate(), 0.2)))).add(vec3(m2, m1, m2.negate()).mul(0.12));
        const e: N = eyeAt(vec2(dot(at, side), dot(at, over)).div(R0.mul(0.36)), r5.y, vec2(sin(uT.mul(0.9)).mul(0.5), sin(uT.mul(0.63)).mul(0.25))).toVar();
        shine.assign(mix(shine, e.rgb, e.w.mul(white.mul(0.9).oneMinus()).mul(0.95)));
        o.z.assign(max(o.z, e.w.mul(0.9)));
      });
    });
  });
  return mat4(o, vec4(slope, 0), vec4(shine, 0), vec4(0));
});
void exp; void fract;
