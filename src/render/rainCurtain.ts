/**
 * Curtains of rain: the grey sheets that hang under the cloud of a rare front (Greenwild's monsoon), seen from afar and
 * from high up. Close by, the drops (rainFx.ts) are what you see. Marched inside the clouds' small picture (clouds.ts), as
 * the wall of sand is. The land looked at stays clear (sandWall.ts clearWidth). Looks only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { ATMO } from './atmosphere';
import type { Atmosphere } from './atmosphereGpu';
import * as shared from './sharedUniforms';
import { clearWidth } from './sandWall';
import type { FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { Break, If, Loop, abs, clamp, dot, exp, float, interleavedGradientNoise, length, max, min, mix, normalize, screenCoordinate, smoothstep, sqrt, vec2, vec3, vec4 } = TSL as any;
const { uniform } = shared as any;

/** They hang from the cloud's underside (m above the sea). */
export const CURTAIN_M = 46;
/** The most of the picture behind that they may hide. */
const MOST = 0.68;
/** Step 293: a sea squall's stand darker and closer (0..1: how much of one it is). */
const uDark = uniform(0);
const R = PLANET_RADIUS_M;
const uAt = uniform(new THREE.Vector3(0, R, 0));
const uWay = uniform(new THREE.Vector3(1, 0, 0));
const uSide = uniform(new THREE.Vector3(0, 0, 1));
/** x: how much of it there is (0..1), y: the front's radius (m). */
const uWhat = uniform(new THREE.Vector2(0, 75));
const uClear = uniform(new THREE.Vector4(0, R, 0, 0));
const uSteps = uniform(26, 'int');
const uClock = uniform(0);
export const curtainU = { what: uWhat, dark: uDark };

/** Per frame. `focus`: the ground looked at (m, world); `clock`: the match's seconds; `steps`: 0 leaves them out. */
export function setCurtain(fronts: readonly FrontNow[], clock: number, camera: THREE.Vector3, focus: THREE.Vector3, altitude: number, steps: number): void {
  let f: FrontNow | null = null, most = 0.01;
  const l = camera.length() || 1;
  if (steps) for (const g of fronts) {
    const k = Math.max(g.pour, g.squall) * Math.min(1, Math.max(0, (g.dir[0] * camera.x + g.dir[1] * camera.y + g.dir[2] * camera.z) / l + 0.6));
    if (k > most) { most = k; f = g; }
  }
  if (!f) { uWhat.value.x = 0; return; }
  uWhat.value.set(Math.max(f.pour, f.squall), f.radiusM);
  uDark.value = f.squall > f.pour ? f.squall : 0;
  uAt.value.set(f.dir[0], f.dir[1], f.dir[2]).multiplyScalar(R);
  uWay.value.set(f.way[0], f.way[1], f.way[2]);
  uSide.value.crossVectors(uWay.value, uAt.value).divideScalar(R);
  uClear.value.set(focus.x, focus.y, focus.z, clearWidth(altitude));
  uSteps.value = steps;
  uClock.value = clock;
}

/** The rain along a view ray: its light (already times how much it hides) and how much it hides (a). See sandMarch. */
export function curtainMarch(o: N, rd: N, land: N, noise: (q: N) => N, atmo: Atmosphere): N {
  const out = vec4(0).toVar();
  If(uWhat.x.greaterThan(0.01), () => {
    const ball = uWhat.y.mul(1.1), oc = o.sub(uAt), b = dot(oc, rd);
    const k = b.mul(b).sub(dot(oc, oc).sub(ball.mul(ball))).toVar();
    const m = dot(o, rd), top = m.mul(m).sub(dot(o, o).sub((R + CURTAIN_M) ** 2)).toVar();
    If(k.greaterThan(0).and(top.greaterThan(0)), () => {
      const from = max(max(b.negate().sub(sqrt(k)), m.negate().sub(sqrt(top))), 12).toVar();
      const to = min(min(b.negate().add(sqrt(k)), m.negate().add(sqrt(top))), land).toVar();
      If(to.greaterThan(from), () => {
        const len = to.sub(from).div(float(uSteps)).toVar();
        const t = from.add(len.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar();
        const see = uClear.xyz.sub(o).toVar(), seeL = max(dot(see, see), 1).toVar();
        // (A squall's stand behind the water looked at, never between it and the eye: from its edge they were a flat wash.)
        const near = mix(vec2(25, 95), vec2(0.95, 1.7).mul(min(sqrt(seeL), 90)), uDark).toVar();
        const thick = float(0).toVar();
        Loop({ start: 0, end: uSteps, type: 'int', condition: '<' }, () => {
          const p = o.add(rd.mul(t)).toVar();
          const h = length(p).sub(R).toVar(), flat = p.div(h.div(R).add(1)).toVar();
          const x = dot(flat, uWay).toVar(), y = dot(flat, uSide).toVar();
          const inside = smoothstep(uWhat.y.mul(0.98), uWhat.y.mul(0.74), length(vec2(x, y)));
          If(inside.greaterThan(0.01), () => {
            // Broad sheets that sweep along with the wind and slant.
            const lean = x.sub(h.mul(0.35));
            const sheet = noise(vec3(lean.div(46).sub(uClock.mul(0.05)), y.div(120), 0.3)).sub(0.38).mul(3).clamp(0, 1);
            const on = clamp(dot(p.sub(o), see).div(seeL), 0, 1.15);
            const off = length(p.sub(o).sub(see.mul(on)));
            const open = mix(float(1), smoothstep(uClear.w, uClear.w.mul(2.1), off), smoothstep(0, 8, uClear.w));
            thick.addAssign(inside.mul(sheet.mul(1.5).add(0.12)).mul(open).mul(smoothstep(near.x, near.y, t)).mul(len));
          });
          t.addAssign(len);
          If(t.greaterThan(to), () => { Break(); });
        });
        const mid = o.add(rd.mul(from.add(to).mul(0.5))).toVar();
        // (Fine streaks falling, one look a ray: by the way the ray points round the front's own upright, so they stand straight. Read on a circle through the noise: there is no seam where the angle starts again.)
        const up0 = uAt.div(R), ring = normalize(vec2(dot(rd, uWay), dot(rd, uSide)).add(1e-5)).toVar(), hm = length(mid).sub(R).toVar();
        const round = ring.mul(clamp(length(uAt.sub(o)), 40, 400)).add(vec2(ring.y.negate(), ring.x).mul(hm.mul(uDark).mul(0.45))).toVar();
        const streak = (w: N, tall: N, pace: number): N => noise(vec3(round.x.div(w), hm.div(tall).add(uClock.mul(pace)), round.y.div(w)));
        // (A squall's run together into one dark wall, torn here and there.)
        const lines = streak(17, 260, 0.35).mul(1.1).add(streak(47, 330, 0.22).mul(0.8)).sub(0.25).add(abs(dot(rd, up0)).pow(4).mul(0.5)).clamp(0.12, 1);
        const fine = mix(lines, lines.mul(0.42).add(streak(140, 400, 0.1).mul(0.95)).add(0.12).clamp(0.2, 1), uDark);
        const a = exp(thick.mul(uDark.mul(-0.09).sub(0.075))).oneMinus().mul(uDark.mul(0.24).add(MOST)).mul(uWhat.x).mul(fine).toVar();
        const sun = atmo.uSunDir;
        const light = atmo.skyIrradiance(mid, normalize(mid), sun).mul(0.115).add(atmo.transmittanceAt(mid, sun).mul(ATMO.sunIntensity * 0.012)).add(vec3(0.006, 0.009, 0.014));
        out.assign(vec4(light.mul(mix(vec3(0.86, 0.97, 1), vec3(0.5, 0.62, 0.7), uDark)).mul(a), a));
      });
    });
  });
  return out;
}
