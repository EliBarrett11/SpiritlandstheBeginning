/**
 * Ember Rain in the grass: fire that creeps outward from every place a coal lies, as a thin bright line that leaves the
 * ground black behind it; coals that glimmer in the black, pale ash on it, and the green that comes back in patches. When
 * the fire reaches each place is kept in one small picture (emberRun.ts Burn) that the ground sheet and the plants read.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { across } from './callGround';
import { Burn, CREEP, FIRE_OUT, NEVER, green, smooth } from './emberRun';
import { EMBER_LOOK, lookColour, lookNum } from './spellLooks';
import { spellSight } from './spellSight';
import { Sheet, type Ground } from './swarmGround';
import { BURNS, burnRow, burnRows } from './swell';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, If, abs, cross, dot, float, floor, fract, length, max, min, mix, mx_noise_float, normalize, sin, smoothstep, texture, vec2, vec3, vec4 } = tsl as any;
const SIDE = 64;
const c3 = (k: string): N => { const c = lookColour(EMBER_LOOK[k]); return vec3(c.r, c.g, c.b); };
/** An ember's colour from cold (0) to hottest (1). */
export const emberColour = (h: N): N => mix(mix(c3('deepColour'), c3('flameColour'), smoothstep(0, 0.5, h)), c3('hotColour'), smoothstep(0.55, 1.1, h)).mul(smoothstep(0, 0.14, h));

const pixels = new Uint16Array(SIDE * SIDE * BURNS).fill(THREE.DataUtils.toHalfFloat(NEVER));
const map = new THREE.DataTexture(pixels, SIDE, SIDE * BURNS, THREE.RedFormat, THREE.HalfFloatType);
map.minFilter = map.magFilter = THREE.LinearFilter;
map.needsUpdate = true;
/** When fire reaches v (-1..1 over the square) of slot i. */
const when = (v: N, i: N): N => texture(map, vec2(v.x.mul(0.5).add(0.5).clamp(0.01, 0.99), v.y.mul(0.5).add(0.5).clamp(0.01, 0.99).add(i).div(BURNS))).level(0).r;

/** For a plant that stands at ip (world): how far it is burnt away (0..1). */
export const plantBurnt: (ip: N) => N = Fn(([ip]: N[]) => {
  const o: N = float(0).toVar();
  for (let i = 0; i < BURNS; i++) {
    const a: N = burnRow(i, 0), b: N = burnRow(i, 1);
    If(a.w.greaterThan(0).and(length(ip.sub(a.xyz)).lessThan(a.w.mul(1.3))), () => {
      const q: N = ip.sub(a.xyz), odd: N = fract(sin(dot(ip, vec3(12.99, 78.23, 37.72))).mul(437.58)), v: N = vec2(dot(q, b.xyz), dot(q, cross(normalize(a.xyz), b.xyz))).div(a.w);
      const T: N = when(v, float(i)).add(odd.mul(0.7)).toVar(), t: N = fract(b.w.div(100)).mul(100), back: N = floor(b.w.div(100)).div(100);
      const inside: N = smoothstep(1, 0.96, max(abs(v.x), abs(v.y)));
      o.assign(max(o, smoothstep(0, 0.9, min(t, FIRE_OUT).sub(T)).mul(smoothstep(odd.mul(0.7).add(0.3), odd.mul(0.7), back)).mul(inside)));
    });
  }
  return o;
});

/** k: which slot, light of day, its own number, how far green again; t: seconds of the storm. */
const paint = (half: number) => (P: N, k: N, t: N): N => Fn(() => {
  const edge: N = smoothstep(half * 0.62, half * 0.98, length(P)).toVar(), n1: N = mx_noise_float(vec3(P.mul(0.75), k.z)).toVar(), n2: N = mx_noise_float(vec3(P.mul(2.7), k.z.add(3))).toVar(), n3: N = mx_noise_float(vec3(P.mul(8.5), k.z.add(7))).toVar();
  const T: N = when(P.div(half), k.x).add(n1.mul(1.1)).add(n2.mul(0.75)).add(n3.mul(0.3)).add(edge.mul(mx_noise_float(vec3(P.mul(0.27), k.z.add(20))).mul(11).add(n1.abs().mul(4)))).toVar(), age: N = min(t, FIRE_OUT).sub(T).toVar(), since: N = t.sub(T).toVar();
  const black: N = smoothstep(-0.05, 0.35, age).mul(smoothstep(0.0, 0.3, k.w.oneMinus().mul(1.35).sub(n2.mul(0.4).add(n1.mul(0.35)).add(0.5)).add(0.05))).toVar();
  // The line itself: thin, broken, brightest where the blades are thick; out once the fire is.
  const line: N = smoothstep(-0.12, 0.04, age).mul(smoothstep(0.62, 0.08, age)).mul(n3.mul(0.8).add(0.85).clamp(0.15, 1.3)).mul(smoothstep(FIRE_OUT + 1.2, FIRE_OUT - 0.4, t)).toVar();
  // Coals in the black: single ones that glimmer, each in its own time, fewer and fewer.
  const q: N = P.mul(5.5).add(n2.mul(0.6)), id: N = floor(q), h: N = fract(sin(dot(id, vec2(127.1, 311.7)).add(k.z)).mul(43758.5)).toVar(), h2: N = fract(h.mul(91.7)).toVar(), h3: N = fract(h.mul(53.3)), bunch: N = smoothstep(-0.2, 0.3, n1.add(n2.mul(0.5)));
  const dotted: N = smoothstep(1, 0.2, length(fract(q).sub(vec2(h2, h3).mul(0.5).add(0.25))).div(h2.mul(h2).mul(0.2).add(0.06))).mul(bunch);
  const left: N = smoothstep(h.mul(24).add(9), h.mul(10).add(3), since), glim: N = sin(t.mul(h.mul(2.5).add(1.2)).add(h.mul(50))).mul(0.4).add(0.6).mul(left);
  const veins: N = smoothstep(0.09, 0, abs(n2.add(n3.mul(0.4)))).mul(smoothstep(5, 0.4, since));
  const hot: N = line.mul(1.05).add(dotted.mul(h.greaterThan(0.3).select(1, 0)).mul(glim).mul(0.8).mul(black)).add(veins.mul(black).mul(0.5)).toVar();
  // Char with pale ash on it that gathers in the lumps, a brown singed rim outside.
  const pale: N = smoothstep(-0.05, 0.75, n1.mul(0.7).add(n2.mul(0.45)).add(n3.mul(0.3))).mul(smoothstep(1.5, 11, since)).mul(0.5);
  const char: N = mix(vec3(0.009, 0.008, 0.008), vec3(0.2, 0.195, 0.19), pale).mul(mix(vec3(0.12, 0.16, 0.26), vec3(1), k.y));
  const rim: N = smoothstep(-2.6, -0.1, age.add(n2.mul(0.5))).mul(black.oneMinus()).mul(smoothstep(0.0, 0.2, k.w.oneMinus())).mul(smoothstep(-0.5, 2, t)).mul(0.72);
  const cov: N = max(black.mul(0.985), max(rim, line)).toVar();
  const under: N = mix(mix(vec3(0.05, 0.03, 0.013), vec3(0.13, 0.09, 0.035), n3.mul(0.5).add(0.5)).mul(k.y.mul(0.92).add(0.08)), char, black);
  return vec4(under.mul(cov).add(emberColour(hot).mul(hot).mul(lookNum(EMBER_LOOK, 'creepGlow')).mul(k.y.mul(0.4).add(0.6))), cov);
})();

/** One burnt place. */
export class EmberGround {
  readonly group = new THREE.Group();
  private readonly sheets: Sheet[];
  readonly burns: Burn[] = Array.from({ length: BURNS }, () => new Burn(SIDE));
  constructor(private readonly ground: Ground, readonly half: number) {
    this.sheets = Array.from({ length: BURNS }, () => new Sheet('ember-burnt', half, 0.06, paint(half), ground, 48));
    for (const s of this.sheets) this.group.add(s.mesh);
    this.group.name = 'ember-ground';
  }
  /** Before the frame's places. */
  begin(warm: boolean): void {
    for (const s of this.sheets) s.mesh.visible = warm;
    for (const r of burnRows) r.set(0, 0, 0, 0);
  }
  clear(i: number): void { this.burns[i].clear(); this.send(i); }
  private send(i: number): void {
    const a = this.burns[i].at, o = i * SIDE * SIDE;
    for (let k = 0; k < a.length; k++) pixels[o + k] = THREE.DataUtils.toHalfFloat(a[k]);
    map.needsUpdate = true;
  }
  light(i: number, at: THREE.Vector3, p: THREE.Vector3, t: number, r: number, reach: number): void {
    const [e1, e2] = across(at.clone().normalize()), q = p.clone().sub(at);
    this.burns[i].light(q.dot(e1), q.dot(e2), t, r, this.half, reach);
    this.send(i);
  }
  put(i: number, at: THREE.Vector3, t: number, day: number, seed: number): void {
    const s = this.sheets[i], g = green(t);
    if (spellSight.sees(at)) {
      const [e1] = across(at.clone().normalize());
      burnRows[i * 2].set(at.x, at.y, at.z, this.half);
      burnRows[i * 2 + 1].set(e1.x, e1.y, e1.z, Math.min(99, t) + 100 * Math.floor(g * 100));
    }
    if (g >= 0.999) return;
    s.k.value.set(i, day, seed, g); s.t.value = t; s.lay(at);
  }
  /** A place on the burning line now (world, on the ground), or null: one try. */
  front(i: number, at: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 | null {
    if (t > FIRE_OUT) return null;
    const k = Math.floor(Math.random() * SIDE * SIDE), late = t - this.burns[i].at[k];
    if (late < -0.35 || late > 0.55) return null;
    const step = (2 * this.half) / SIDE, [e1, e2] = across(out.copy(at).normalize());
    out.copy(at).addScaledVector(e1, -this.half + ((k % SIDE) + Math.random()) * step).addScaledVector(e2, -this.half + (Math.floor(k / SIDE) + Math.random()) * step);
    const u = out.clone().normalize();
    return out.setLength(at.length()).setLength(this.high(u));
  }
  private high(u: THREE.Vector3): number { return this.R + Math.max(0, this.ground(u.x, u.y, u.z)); }
  R = 200;
}
void CREEP; void smooth;
