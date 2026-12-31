/**
 * Step 283 (weather step 5): Frostmoor's rare event on clear nights, the northern lights: curtains of green and violet
 * light that hang high over the land and sway, and their glow on the snow below. By day a rare front there is a common one.
 *
 * Marched inside the clouds' small picture (clouds.ts), as the wall of sand is: free while there are none, prepared with
 * the clouds. They only add light, so they hide nothing; near the line of sight they fade (sandWall.ts clearWidth). The
 * front's light snow goes on falling through them, as the rules have it, but there is no cloud. Looks only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import * as shared from './sharedUniforms';
import { clearWidth } from './sandWall';
import type { FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { Break, If, Loop, abs, clamp, dot, exp, float, interleavedGradientNoise, length, max, min, mix, screenCoordinate, smoothstep, sqrt, sin, vec3 } = TSL as any;
const { uniform } = shared as any;

/** Where the curtains hang (m above the sea): their hems, and as high as they reach. */
export const HEM_M = 47, HIGH_M = 104;
const R = PLANET_RADIUS_M;
const uAt = uniform(new THREE.Vector3(0, R, 0));
const uWay = uniform(new THREE.Vector3(1, 0, 0));
const uSide = uniform(new THREE.Vector3(0, 0, 1));
/** x: how bright (0..1), y: the front's radius (m), z: how bright in the picture (0 on Lowest). */
const uWhat = uniform(new THREE.Vector3(0, 75, 0));
const uClear = uniform(new THREE.Vector4(0, R, 0, 0));
const uSteps = uniform(44, 'int');
/** Seconds (the match's own clock). */
const uClock = uniform(0);
/** The three curtains: where each runs (m across the wind's line), how far it meanders, over what length, and its own phase. */
const CURTAINS = [[-36, 13, 27, 0], [0, 17, 34, 2.1], [37, 12, 23, 4.4]] as const;
const lineAt = (x: N, [at, a, w, s]: readonly number[]): N => sin(x.div(w).add(uClock.mul(0.07)).add(s)).mul(a).add(sin(x.div(w * 0.37).sub(uClock.mul(0.11)).add(s * 2)).mul(a * 0.27)).add(at);
/** The parts of the light the picture is smoothed for (post.ts). */
export const auroraU = { what: uWhat };

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How much of northern lights a front is now (0..1): a rare one, by how much Frostmoor lies under it, once the sun is down there. */
export function northOf(f: Pick<FrontNow, 'dir' | 'rare'>, frost: number, sun: { x: number; y: number; z: number }): number {
  const up = f.dir[0] * sun.x + f.dir[1] * sun.y + f.dir[2] * sun.z;
  return f.rare * smooth(0.1, 0.5, frost) * smooth(0, -0.14, up);
}

/** Per frame. `focus`: the ground looked at (m, world); `steps`: 0 leaves the curtains out (their glow on the land stays). */
export function setAurora(fronts: readonly FrontNow[], clock: number, camera: THREE.Vector3, focus: THREE.Vector3, altitude: number, steps: number): void {
  let f: FrontNow | null = null, most = 0.01;
  const l = camera.length() || 1;
  for (const g of fronts) {
    const near = (g.dir[0] * camera.x + g.dir[1] * camera.y + g.dir[2] * camera.z) / l, k = g.north * Math.min(1, Math.max(0, near + 0.8));
    if (k > most) { most = k; f = g; }
  }
  if (!f) { uWhat.value.set(0, 75, 0); return; }
  const k = f.north;
  uClock.value = clock;
  uWhat.value.set(k, f.radiusM, steps ? k : 0);
  uAt.value.set(f.dir[0], f.dir[1], f.dir[2]).multiplyScalar(R);
  uWay.value.set(f.way[0], f.way[1], f.way[2]);
  uSide.value.crossVectors(uWay.value, uAt.value).divideScalar(R);
  uClear.value.set(focus.x, focus.y, focus.z, clearWidth(altitude));
  uSteps.value = Math.max(1, steps);
}

/** The light they throw on the land at a world position (irradiance): green, in wide soft bands that follow the curtains above. */
export function auroraLight(p: N): N {
  const d = length(p.sub(uAt)).div(uWhat.y);
  const x = dot(p, uSide), y = dot(p, uWay);
  let band: N = float(0.3);
  for (const c of CURTAINS) { const q = y.sub(lineAt(x, c)).div(13); band = band.add(exp(q.mul(q).negate()).mul(0.85)); }
  const wave = band.mul(sin(x.mul(0.09).add(uClock.mul(0.3))).mul(0.2).add(0.8));
  return vec3(0.045, 0.3, 0.165).mul(uWhat.x).mul(wave).mul(smoothstep(1.15, 0.35, d));
}

/** Their light along a view ray. `land`: how far the ray goes before something solid (m); `noise`: the clouds' tiling billows (0..1). */
export function auroraMarch(o: N, rd: N, land: N, noise: (q: N) => N): N {
  const out = vec3(0).toVar();
  If(uWhat.z.greaterThan(0.01), () => {
    const m = dot(o, rd), oo = dot(o, o);
    const top = m.mul(m).sub(oo.sub((R + HIGH_M) ** 2)).toVar();
    // Only through the ball round the front, and between the hems and the tops.
    const ball = uWhat.y.mul(1.45), oc = o.sub(uAt), b = dot(oc, rd);
    const k = b.mul(b).sub(dot(oc, oc).sub(ball.mul(ball))).toVar();
    If(top.greaterThan(0).and(k.greaterThan(0)), () => {
      const from = max(max(b.negate().sub(sqrt(k)), m.negate().sub(sqrt(top))), 0).toVar();
      const to = min(min(b.negate().add(sqrt(k)), m.negate().add(sqrt(top))), land).toVar();
      const low = m.mul(m).sub(oo.sub((R + HEM_M - 6) ** 2)).toVar();
      If(low.greaterThan(0), () => {
        // Below the hems: up to where the ray comes out from under them; above: down to them.
        If(oo.lessThan((R + HEM_M - 6) ** 2), () => { from.assign(max(from, m.negate().add(sqrt(low)))); })
          .ElseIf(m.lessThan(0), () => { to.assign(min(to, m.negate().sub(sqrt(low)))); });
      });
      If(to.greaterThan(from), () => {
        const t = from.add(interleavedGradientNoise(screenCoordinate.xy).mul(2.5)).toVar();
        const see = uClear.xyz.sub(o).toVar(), seeL = max(dot(see, see), 1).toVar();
        Loop({ start: 0, end: uSteps, type: 'int', condition: '<' }, () => {
          const p = o.add(rd.mul(t)).toVar();
          const h = length(p).sub(R).toVar(), flat = p.div(h.div(R).add(1)).toVar();
          const x = dot(flat, uSide).toVar(), y = dot(flat, uWay).toVar();
          // Three curtains, each a line that meanders over the land, seen as the distance to it.
          const far = float(1e3).toVar();
          for (const c of CURTAINS) {
            const d = abs(y.sub(lineAt(x, c))).mul(0.8);
            If(d.lessThan(far), () => { far.assign(d); });
          }
          const step = clamp(far.mul(0.62), 1.5, 14).mul(t.div(500).add(1)).toVar();
          If(far.lessThan(8), () => {
            // Folds of light and dark along it, and fine rays standing in it.
            const fold = noise(vec3(x.div(70), y.div(190), uClock.mul(0.006))).mul(1.7).sub(0.35).clamp(0, 1);
            const ray = noise(vec3(x.div(17).add(uClock.mul(0.012)), y.div(60), 0.4)).mul(1.3);
            const hem = float(HEM_M).add(fold.mul(6)), up = h.sub(hem);
            const tall = ray.mul(17).add(7);
            const glow = smoothstep(-2.5, 2.5, up).mul(exp(max(up, 0).div(tall).negate())).mul(smoothstep(HIGH_M, HIGH_M - 22, h));
            const thin = exp(far.mul(far).div(-7)).add(exp(far.div(-3.2)).mul(0.13));
            const ends = smoothstep(uWhat.y.mul(1.05), uWhat.y.mul(0.55), abs(x)).mul(smoothstep(ball, ball.mul(0.7), length(p.sub(uAt))));
            const on = clamp(dot(p.sub(o), see).div(seeL), 0, 1.15);
            const off = length(p.sub(o).sub(see.mul(on)));
            const open = mix(float(1), smoothstep(uClear.w, uClear.w.mul(2.1), off), smoothstep(0, 8, uClear.w));
            // A pink hem, green, then violet as it thins out above.
            const c = mix(mix(vec3(0.5, 0.35, 0.42), vec3(0.09, 1, 0.42), smoothstep(-2, 3, up)), vec3(0.42, 0.16, 0.95), smoothstep(8, 38, up));
            out.addAssign(c.mul(glow.mul(thin).mul(fold).mul(ray.mul(0.8).add(0.2)).mul(ends).mul(open).mul(step)));
          });
          t.addAssign(step);
          If(t.greaterThan(to), () => { Break(); });
        });
        // (Bright enough for a night's exposure, and never dazzling.)
        out.assign(out.mul(0.055));
        out.assign(out.div(out.y.mul(1.1).add(1)).mul(uWhat.z));
      });
    });
  });
  return out;
}
