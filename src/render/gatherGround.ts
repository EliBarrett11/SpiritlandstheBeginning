/**
 * Last Gathering on the ground: the great sign burnt into the floor of the ring (and a small one round her feet as she
 * calls), its bands of runes drawn in from the stones to the middle, and the wall of fire between the stones. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { GATHER_LOOK, lookColour, lookNum } from './spellLooks';
import { Sheet, type Ground } from './swarmGround';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cos, float, floor, fract, length, max, min, mix, mx_noise_float, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(GATHER_LOOK[k]); return vec3(c.r, c.g, c.b); };
const hash = (x: N, y: number): N => fract(sin(x.mul(127.1).add(y * 311.7)).mul(43758.5453));

/** k: the ring's radius (m), how far it is drawn (0..1; from 1 to 2 its light runs in to the middle), how red, how bright. */
const paint = (P: N, k: N, t: N): N => Fn(() => {
  const r: N = length(P).toVar(), a: N = atan(P.y, P.x).toVar(), q: N = r.div(k.x).toVar(), px: N = float(0.055).add(k.x.mul(0.004)).toVar();
  const n: N = mx_noise_float(vec3(P.mul(0.8), 3)).toVar(), n2: N = mx_noise_float(vec3(P.mul(3.7), 7)).toVar(), m: N = r.add(n2.mul(0.05)).toVar();
  /** A line d m off, w times as wide as the finest. */
  const line = (d: N, w: number): N => smoothstep(px.mul(w), px.mul(w * 0.35), abs(d));
  const band = (f: number, w: number): N => line(m.sub(k.x.mul(f)), w);
  // Two bands of runes: each its own few strokes.
  const runes = (from: number, to: number, count: number, salt: number, spin: number): N => {
    const x: N = a.add(t.mul(spin)).div(Math.PI * 2).add(0.5).mul(count), id: N = floor(x).mod(count).add(salt), u: N = fract(x).sub(0.5).mul(Math.PI * 2 / count).mul(r).toVar(), high: N = k.x.mul(to - from), v: N = m.sub(k.x.mul((from + to) / 2)).toVar(), s: N = high.mul(0.36).toVar();
    const h1: N = hash(id, 1).toVar(), h2: N = hash(id, 2).toVar(), h3: N = hash(id, 3).toVar();
    const inside = (d: N, x0: N, l: N): N => max(abs(d), abs(x0).sub(l).max(0));
    const stave: N = inside(u.add(h1.sub(0.5).mul(s)), v, s), arm: N = inside(v.sub(u.mul(h2.sub(0.5).mul(2.6))).add(h3.sub(0.5).mul(s)), u, s.mul(0.75));
    const arc: N = abs(length(vec2(u, v.sub(h1.sub(0.5).mul(s)))).sub(s.mul(h2.mul(0.35).add(0.3)))), dot_: N = length(vec2(u.sub(h2.sub(0.5).mul(s)), v.add(s.mul(0.55)))).sub(px);
    const d: N = min(min(stave, select(h3.greaterThan(0.3), arm, arm.mul(0).add(9))), min(select(h1.greaterThan(0.45), arc, arc.mul(0).add(9)), dot_));
    return smoothstep(px.mul(1.5), px.mul(0.5), d);
  };
  const outer: N = max(max(band(0.985, 2.2), band(0.845, 1.3)), runes(0.85, 0.98, 52, 11, 0.012));
  const mid: N = max(max(band(0.56, 1.3), band(0.475, 1)), runes(0.48, 0.555, 30, 77, -0.03));
  // Between them two braided bands of twelve waves, and a sun of long rays in the middle.
  const wave: N = min(abs(q.sub(0.7).sub(cos(a.mul(12)).mul(0.11))), abs(q.sub(0.7).add(cos(a.mul(12)).mul(0.11)))).mul(k.x);
  const beam: N = abs(sin(a.mul(8))).mul(r).mul(0.125).add(smoothstep(0.17, 0.12, q).mul(9)).add(smoothstep(0.36, 0.45, q).mul(9));
  const sun: N = max(max(band(0.155, 1.6), band(0.115, 1)), smoothstep(px.mul(5).mul(float(0.46).sub(q).mul(3)).max(0.02), 0, beam));
  const mark: N = max(max(outer, mid), max(line(wave, 1.1), sun)).mul(n2.mul(0.5).add(0.95).clamp(0, 1)).toVar();
  // Drawn from the stones inward with a burning edge; at the end the light runs the same way and leaves the lines dark.
  const drawn: N = min(k.y, 1), run: N = k.y.sub(1).max(0), edge: N = float(1.06).sub(drawn.mul(1.16)), shown: N = smoothstep(edge, edge.add(0.05), q.add(n.mul(0.03))).toVar();
  const lip: N = smoothstep(0.07, 0, abs(q.add(n.mul(0.03)).sub(edge))).mul(smoothstep(1, 0.96, drawn)), wake: N = smoothstep(float(1.05).sub(run.mul(1.2)), float(0.95).sub(run.mul(1.2)), q).toVar();
  const rush: N = smoothstep(0.13, 0, abs(q.sub(float(1.02).sub(run.mul(1.12))))).mul(smoothstep(0, 0.1, run)).toVar();
  // Light runs along the lines, and all of it breathes.
  const flow: N = sin(q.mul(19).add(t.mul(2.1)).add(n.mul(2))).mul(0.5).add(0.5).toVar(), beat: N = flow.mul(flow).mul(0.75).add(0.5);
  const lit: N = mark.mul(shown).mul(wake).mul(beat).add(lip.mul(0.55).mul(n2.mul(0.6).add(0.6))).add(rush.mul(mark.mul(2.2).add(0.45))).mul(k.w).mul(smoothstep(1.04, 1, q)).toVar();
  const haze: N = smoothstep(px.mul(9), 0, abs(m.sub(k.x.mul(0.91)))).mul(0.1).add(smoothstep(0.3, 0, q).mul(0.09)).mul(shown).mul(wake).mul(k.w);
  const glow: N = mix(c3('lightColour'), c3('wearColour'), k.z), hot: N = mix(c3('coreColour'), c3('wearColour').mul(1.6), k.z.mul(0.7));
  const cov: N = max(mark.mul(shown).mul(0.72), smoothstep(px.mul(9), 0, abs(m.sub(k.x.mul(0.985)))).mul(shown).mul(0.45)).mul(smoothstep(1.06, 1, q)).mul(smoothstep(0, 0.2, k.w.add(run)));
  return vec4(mix(glow, hot, lit.mul(0.7).clamp(0, 1)).mul(lit).mul(lookNum(GATHER_LOOK, 'floorGlow')).add(glow.mul(haze)), cov.clamp(0, 1));
})();

export class Sign {
  readonly sheet: Sheet;
  constructor(name: string, half: number, ground: Ground, cells: number) { this.sheet = new Sheet(name, half, 0.1, paint, ground, cells); }
  put(at: THREE.Vector3, r: number, drawn: number, red: number, bright: number, t: number): void {
    if (drawn <= 0.001) return;
    this.sheet.k.value.set(r, drawn, red, bright); this.sheet.t.value = t; this.sheet.lay(at);
  }
}

export const WALL_HIGH = 13;
const WALL_N = 192, SKINS = 3;
/** The wall of fire between the stones: three skins of tongues a little apart, so it has depth. k: strength, how high (m), how red. */
export function wallMaterial(k: N, t: N): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const w: N = varying(attribute('wU', 'vec4')), x: N = w.x, y: N = w.y, s: N = w.z.mul(17.3);
  const made: N = Fn(() => {
    const bend: N = mx_noise_float(vec3(x.mul(0.5), y.mul(0.35).sub(t.mul(0.9)), s)).toVar(), X: N = x.add(bend.mul(0.9)).toVar();
    const slow: N = mx_noise_float(vec3(X.mul(0.22), t.mul(0.16), s.add(3))).toVar(), tongue: N = mx_noise_float(vec3(X.mul(0.95), y.mul(0.24).sub(t.mul(1.25)), s.add(7))).toVar(), fine: N = mx_noise_float(vec3(X.mul(3.1), y.mul(0.7).sub(t.mul(2.6)), s.add(11))).toVar();
    const high: N = k.y.mul(slow.mul(0.75).add(tongue.mul(0.55)).add(0.95)).max(0.12), h: N = y.div(high).toVar();
    const body: N = smoothstep(1, 0.05, h.add(fine.mul(0.3))).toVar(), rays: N = smoothstep(0.1, 0.75, mx_noise_float(vec3(X.mul(1.5), t.mul(0.35), s.add(19)))).mul(smoothstep(WALL_HIGH, 1, y)).mul(0.1).toVar();
    const root: N = smoothstep(0.55, 0, y).mul(fine.mul(0.5).add(0.8)), lit: N = body.mul(body).mul(fine.mul(0.7).add(0.62).max(0)).add(rays).add(root.mul(0.6)).mul(k.x).mul(smoothstep(WALL_HIGH, WALL_HIGH * 0.7, y)).toVar();
    const glow: N = mix(c3('lightColour'), c3('wearColour'), k.z), hot: N = mix(c3('coreColour'), c3('wearColour').mul(2), k.z.mul(0.75));
    return vec4(mix(c3('deepColour'), mix(glow, hot, smoothstep(0.35, 1.05, lit)), smoothstep(0, 0.35, lit)).mul(lit).mul(1.15).mul(mix(vec3(1), mix(vec3(1.05, 0.72, 0.4), vec3(0.62, 0.5, 0.3), k.z), k.w)), lit.mul(k.w.mul(0.75).add(0.42)).clamp(0, k.w.mul(0.32).add(0.6)));
  })();
  m.colorNode = made.xyz; m.opacityNode = made.w; m.fog = false; m.name = 'gathering-curtain';
  return m;
}

/** Its shape: `at(a, out)` gives the ground at an angle, `out` m outside the ring. */
export function wallShape(r: number, at: (a: number, out: number) => THREE.Vector3): THREE.BufferGeometry {
  const ROWS = 4, per = (WALL_N + 1) * ROWS, pos = new Float32Array(per * SKINS * 3), info = new Float32Array(per * SKINS * 4), idx: number[] = [];
  for (let s = 0; s < SKINS; s++) for (let i = 0; i <= WALL_N; i++) {
    const a = (i / WALL_N) * Math.PI * 2, x = at(a, s * 0.38), u = x.clone().normalize();
    for (let v = 0; v < ROWS; v++) {
      const o = s * per + i * ROWS + v, h = (v / (ROWS - 1)) * WALL_HIGH;
      pos.set([x.x + u.x * h, x.y + u.y * h, x.z + u.z * h], o * 3);
      // (Its two ends meet out of sight behind a stone.)
      info.set([a * r, h, s, 0], o * 4);
      if (i && v) idx.push(o - ROWS - 1, o - 1, o - ROWS, o - ROWS, o - 1, o);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('wU', new THREE.BufferAttribute(info, 4));
  g.setIndex(idx);
  return g;
}
void uniform;
