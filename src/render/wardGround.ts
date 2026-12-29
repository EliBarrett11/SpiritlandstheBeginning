/** Spirit Ward's ring on the ground: a great circle of beadwork made of beads of light, in the tribe's pattern. Graphics only. */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { Sheet, type Ground } from './swarmGround';
import { WARD_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, float, floor, fract, length, max, min, mix, mx_noise_float, select, sin, smoothstep, uniform, vec2, vec3, vec4 } = tsl as any;
export const RING_HALF = 6.4;

/**
 * The tribes' beadwork (0: ground colour, 1: the tribe's, 2: pale), from a bead's place in a band: x along (0..1 of a
 * repeat), y across (0..1). Bison: horned triangles; lion: three claw strokes; serpent: a wave; owl: ringed eyes.
 */
export function beadwork(x: N, y: N, tribe: N): N {
  const a: N = abs(x.sub(0.5)).mul(2), b: N = abs(y.sub(0.5)).mul(2);
  const bison: N = select(a.lessThan(y.oneMinus()), select(a.lessThan(y.oneMinus().sub(0.42)), float(2), float(1)), float(0));
  const claw: N = fract(x.mul(3).add(y.mul(0.8))), lion: N = select(claw.lessThan(0.5).and(b.lessThan(0.82)), select(claw.lessThan(0.17), float(2), float(1)), float(0));
  const w: N = abs(y.sub(0.5).sub(sin(x.mul(6.2832)).mul(0.27))), snake: N = select(w.lessThan(0.22), select(w.lessThan(0.09), float(2), float(1)), float(0));
  const e: N = length(vec2(a.mul(1.25), b)), owl: N = select(e.lessThan(0.32), float(2), select(e.lessThan(0.62), float(0), select(e.lessThan(0.95), float(1), float(0))));
  return select(tribe.lessThan(0.5), bison, select(tribe.lessThan(1.5), lion, select(tribe.lessThan(2.5), snake, owl)));
}

export class WardGround {
  readonly group = new THREE.Group();
  private readonly rings: { sheet: Sheet; tint: N }[] = [];
  constructor(ground: Ground, count: number) {
    this.group.name = 'ward-ground';
    const c = (k: string): N => { const v = lookColour(WARD_LOOK[k]); return vec3(v.r, v.g, v.b); };
    for (let i = 0; i < count; i++) {
      const tint: N = uniform(new THREE.Color());
      // k: how far it is drawn, how bright, light of day, tribe.
      const paint = (P: N, k: N, t: N): N => Fn(() => {
        const r: N = length(P).toVar(), a: N = atan(P.y, P.x).div(6.283185).add(0.5).toVar();
        const band = (r0: number, rows: number, size: number, repeat: number): N => {
          const round = Math.round((6.283185 * (r0 + (rows * size) / 2)) / size / repeat) * repeat, q: N = vec2(a.mul(round), r.sub(r0).div(size)), id: N = floor(q), d: N = length(fract(q).sub(0.5));
          const inside: N = select(id.y.greaterThanEqual(0).and(id.y.lessThan(rows)), float(1), float(0));
          const kind: N = beadwork(fract(id.x.add(0.5).div(repeat)), id.y.add(0.5).div(rows), k.w), own: N = fract(sin(id.x.mul(12.9898).add(id.y.mul(78.233))).mul(43758.5));
          // Drawn both ways round from where the first thread came in, bead by bead.
          const turn: N = abs(id.x.div(round).sub(0.5)).mul(2), on: N = smoothstep(0, 0.05, k.x.mul(1.12).sub(turn).sub(own.mul(0.05))), fresh: N = on.mul(smoothstep(0.2, 0.0, k.x.mul(1.12).sub(turn)));
          const bead: N = smoothstep(0.5, 0.34, d), shine: N = smoothstep(0.24, 0.02, length(fract(q).sub(vec2(0.38, 0.62))));
          const hue: N = select(kind.greaterThan(1.5), c('paleColour'), select(kind.greaterThan(0.5), tint, c('deepColour').mul(0.55)));
          const twinkle: N = sin(t.mul(3).add(own.mul(40))).mul(0.15).add(0.9);
          return vec4(hue.mul(twinkle).mul(shine.mul(0.6).add(0.85)).add(c('paleColour').mul(fresh.mul(1.4))), bead.mul(inside).mul(on));
        };
        const big: N = band(4.62, 9, 0.082, 18).toVar(), small: N = band(3.72, 3, 0.07, 6).toVar(), outer: N = band(5.52, 2, 0.07, 4).toVar();
        const cover: N = max(max(big.w, small.w), outer.w), light: N = big.xyz.mul(big.w).add(small.xyz.mul(small.w)).add(outer.xyz.mul(outer.w));
        // Fine threads laid between the bands, and a soft glow round it all.
        const spoke: N = smoothstep(0.42, 0.5, abs(fract(a.mul(72).add(sin(r.mul(3)).mul(0.12))).sub(0.5))).mul(smoothstep(3.9, 4.1, r)).mul(smoothstep(4.62, 4.4, r)).mul(smoothstep(0.1, 0.3, k.x));
        const haze: N = smoothstep(1.3, 0.1, abs(r.sub(4.95))).mul(mx_noise_float(vec3(P.mul(0.8), t.mul(0.5))).mul(0.4).add(0.6)).mul(k.x), heart: N = smoothstep(4.6, 0, r).mul(k.x);
        const veil: N = tint.mul(haze.mul(0.2).add(heart.mul(0.12)).add(spoke.mul(0.8)));
        const shade: N = min(cover.mul(0.9).add(haze.mul(0.16)), 0.95).mul(k.y.min(1));
        return vec4(light.mul(lookNum(WARD_LOOK, 'beads')).add(veil.mul(mix(float(0.8), float(1.3), k.z))).mul(mix(float(0.5), float(1), k.z)).mul(k.y), shade);
      })();
      const sheet = new Sheet('ward-ring', RING_HALF, 0.075, paint, ground, 28);
      this.rings.push({ sheet, tint });
      this.group.add(sheet.mesh);
    }
  }
  begin(warm = false): void { for (const r of this.rings) r.sheet.mesh.visible = warm; }
  put(i: number, at: THREE.Vector3, drawn: number, glow: number, day: number, tribe: number, tint: THREE.Color, t: number): void {
    const r = this.rings[i];
    if (!r || glow <= 0.01) return;
    r.tint.value.copy(tint);
    r.sheet.k.value.set(drawn, glow, day, tribe);
    r.sheet.t.value = t % 3600;
    r.sheet.lay(at);
  }
}
