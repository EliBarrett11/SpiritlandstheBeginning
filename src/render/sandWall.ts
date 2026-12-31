/**
 * Step 281 (weather step 5): Sunscar's rare event, the wall of sand: a tall brown front that stands across the leading
 * edge of a weather front and rolls over the dunes with it, with thinner dust behind.
 *
 * It is a march through a real volume, worked out from where the front is, and drawn inside the clouds' own small
 * picture (clouds.ts), so it costs nothing while there is none and is prepared with them behind the loading screen.
 * Looks only. The land looked at stays clear (uClear), and people it covers get their outlines, as under a cloud.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { ATMO } from './atmosphere';
import type { Atmosphere } from './atmosphereGpu';
import * as shared from './sharedUniforms';
import { seaTime } from './sea';
import { terrainKinds } from './terrainKinds';
import type { FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { Break, If, Loop, abs, clamp, cubeTexture, dot, exp, float, interleavedGradientNoise, length, max, min, mix, normalize, screenCoordinate, smoothstep, sqrt, vec3, vec4 } = TSL as any;
const { uniform } = shared as any;

/** How tall it stands above the ground (m): above a Whirlwind (26), below the clouds (40). */
export const WALL_M = 32;
/** How thick the sand is (per metre at its densest), and the most of the picture behind that it may hide. */
const SIGMA = 0.15, MOST = 0.94;
const R = PLANET_RADIUS_M;

const uAt = uniform(new THREE.Vector3(0, R, 0));
const uWay = uniform(new THREE.Vector3(1, 0, 0));
const uSide = uniform(new THREE.Vector3(0, 0, 1));
/** x: how much of it there is (0..1), y: the front's radius (m). */
const uWhat = uniform(new THREE.Vector2(0, 75));
/** Where the camera looks (m, world); w: how wide round the line of sight it stays clear (m; 0: nowhere, seen from high up). */
const uClear = uniform(new THREE.Vector4(0, R, 0, 0));
/** The most steps along a view ray (fewer on Low). */
const uSteps = uniform(40, 'int');
export const sandU = { what: uWhat, at: uAt, way: uWay, side: uSide, clear: uClear, steps: uSteps };

/** How wide the view is kept clear from this camera height (m): a fight always shows; from the planet view all of it does. */
export function clearWidth(altitude: number): number {
  const t = Math.min(1, Math.max(0, (altitude - 130) / 130));
  return (11 + altitude * 0.21) * (1 - t * t * (3 - 2 * t));
}

/** The wall to draw of the fronts now: the biggest one on the camera's side of the planet (null: none). */
export function wallOf(fronts: readonly FrontNow[], camera: { x: number; y: number; z: number }): FrontNow | null {
  let best: FrontNow | null = null, most = 0.02;
  const l = Math.hypot(camera.x, camera.y, camera.z) || 1;
  for (const f of fronts) {
    const near = (f.dir[0] * camera.x + f.dir[1] * camera.y + f.dir[2] * camera.z) / l;
    const k = f.rare * f.sand * Math.min(1, Math.max(0, near + 0.6));
    if (k > most) { most = k; best = f; }
  }
  return best;
}

/** Per frame. `focus`: the ground looked at (m, world); `steps`: 0 leaves it out. */
export function setSandWall(fronts: readonly FrontNow[], camera: THREE.Vector3, focus: THREE.Vector3, altitude: number, steps: number): void {
  const f = steps ? wallOf(fronts, camera) : null;
  if (!f) { uWhat.value.x = 0; return; }
  uWhat.value.set(f.rare, f.radiusM);
  uAt.value.set(f.dir[0], f.dir[1], f.dir[2]).multiplyScalar(R);
  uWay.value.set(f.way[0], f.way[1], f.way[2]);
  uSide.value.crossVectors(uWay.value, uAt.value).divideScalar(R);
  uClear.value.set(focus.x, focus.y, focus.z, clearWidth(altitude));
  uSteps.value = steps;
}

/**
 * The sand along a view ray: its light (already times how much it hides) and how much it hides (a).
 * `noise`: the clouds' tiling billows (0..1); `land`: how far the ray goes before it meets something solid (m).
 */
export function sandMarch(o: N, rd: N, land: N, noise: (q: N) => N, heights: THREE.CubeTexture, atmo: Atmosphere): N {
  const out = vec4(0).toVar();
  const kinds = terrainKinds();
  if (!kinds?.hasDesert) return out;
  If(uWhat.x.greaterThan(0.01), () => {
    // Only where the ray passes through the ball round the front.
    const ball = uWhat.y.mul(1.12);
    const oc = o.sub(uAt), b = dot(oc, rd);
    const k = b.mul(b).sub(dot(oc, oc).sub(ball.mul(ball))).toVar();
    If(k.greaterThan(0), () => {
      const from = max(b.negate().sub(sqrt(k)), 0).toVar();
      const to = min(b.negate().add(sqrt(k)), land).toVar();
      // And below its top.
      const Rt = R + WALL_M * 1.3 + 8, m = dot(o, rd);
      const t2 = m.mul(m).sub(dot(o, o).sub(Rt * Rt)).toVar();
      If(t2.greaterThan(0), () => {
        from.assign(max(from, m.negate().sub(sqrt(t2))));
        to.assign(min(to, m.negate().add(sqrt(t2))));
        If(to.greaterThan(from), () => {
          const sun = atmo.uSunDir;
          const tall = uWhat.x.mul(0.6).add(0.4).mul(WALL_M).toVar();
          /** The sand's thickness (0..1) at a point whose ground lies `g` m up; `fine`: with the small billows. */
          const thick = (p: N, g: N, fine: boolean): N => {
            const x = dot(p, uWay), y = dot(p, uSide), h = length(p).sub(R).sub(g);
            const r = uWhat.y;
            // In the wall's own metres, so its billows travel with it; they climb its face and tumble forward.
            const q = vec3(x.sub(seaTime.mul(0.5)), y, h.sub(seaTime.mul(1.7)));
            const big = noise(q.div(vec3(74, 74, 60)).add(0.13));
            // A bow across the front's leading edge; `s`: metres behind its face, which bulges at half height.
            const lead = r.mul(0.86).sub(y.mul(y).div(r.mul(1.55)));
            const up = clamp(h.div(tall), 0, 1.5);
            const s = lead.sub(x).add(big.sub(0.45).mul(19)).add(up.mul(up.oneMinus()).mul(16)).sub(up.mul(up).mul(6));
            const ends = smoothstep(r.mul(1.04), r.mul(0.78), abs(y));
            const high = tall.mul(big.mul(0.75).add(0.6)).mul(ends.mul(0.8).add(0.2)).mul(mix(float(1), float(0.22), smoothstep(10, 48, s)));
            const face = smoothstep(0, 5, s).mul(smoothstep(high, high.mul(0.62), h));
            const behind = mix(float(1), float(0.16), smoothstep(14, 50, s)).mul(smoothstep(r.mul(1.75), r.mul(1.1), s));
            const d = face.mul(1.35).toVar();
            // (The small billows only where there is sand.)
            if (fine) If(face.greaterThan(0.02), () => { d.subAssign(noise(q.div(25).add(0.41)).oneMinus().mul(0.62).add(noise(q.div(11).add(0.7)).oneMinus().mul(0.2))); });
            else d.subAssign(0.4);
            return clamp(d.mul(2.4), 0, 1).mul(behind).mul(ends);
          };
          const ground = (up: N): N => clamp(cubeTexture(heights, up).level(0).r, 0, 16);
          const mid = o.add(rd.mul(from.add(to).mul(0.5))).toVar(), upMid = normalize(mid);
          // (The sun and the sky change little across it: looked up once a ray.)
          const sunC = atmo.transmittanceAt(mid, sun).mul(ATMO.sunIntensity * 0.17).toVar();
          const moonC = atmo.transmittanceAt(mid, atmo.uMoonDir).mul(vec3(0.55, 0.7, 1)).mul(ATMO.sunIntensity * 0.05 * 0.3).toVar();
          const skyC = atmo.skyIrradiance(mid, upMid, sun).mul(0.2).add(vec3(0.006, 0.007, 0.01)).toVar();
          const towards = dot(rd, sun).mul(0.5).add(0.5).pow(6).mul(0.7).add(1).toVar();
          // Long steps through clear air, short ones in the sand (from where it is first met: one long step is taken back).
          const long = to.sub(from).div(float(uSteps)).mul(1.8).clamp(2.5, 11).toVar(), len = long.toVar(), met = float(0).toVar();
          const speck = interleavedGradientNoise(screenCoordinate.xy).toVar();
          const t = from.add(long.mul(speck)).toVar();
          const left = float(1).toVar(), lit = vec3(0).toVar();
          // The line of sight to the ground looked at.
          const see = uClear.xyz.sub(o).toVar(), seeL = max(dot(see, see), 1).toVar();
          Loop({ start: 0, end: uSteps, type: 'int', condition: '<' }, () => {
            const p = o.add(rd.mul(t)).toVar(), up = normalize(p).toVar();
            const g = ground(up).toVar();
            len.assign(long);
            If(length(p).sub(R).sub(g).lessThan(tall.mul(1.35)), () => {
              const d = thick(p, g, true).toVar();
              If(d.greaterThan(0.004).and(met.lessThan(0.5)), () => {
                met.assign(1);
                t.subAssign(long.mul(0.8));
                len.assign(speck.mul(1.1).add(0.1));
              }).ElseIf(d.greaterThan(0.004), () => {
                len.assign(mix(float(4), float(1.25), d).mul(t.div(260).add(1)));
                // It runs out where the desert ends.
                d.mulAssign(smoothstep(0.12, 0.6, kinds.sample(up).desert));
                const on = clamp(dot(p.sub(o), see).div(seeL), 0, 1.15);
                const off = length(p.sub(o).sub(see.mul(on)));
                d.mulAssign(mix(float(1), smoothstep(uClear.w, uClear.w.mul(2.1), off).mul(0.9).add(0.1), smoothstep(0, 8, uClear.w)));
                const h = clamp(length(p).sub(R).sub(g).div(tall), 0, 1);
                const shade = thick(p.add(sun.mul(4)), g, true).mul(5).add(thick(p.add(sun.mul(13)), g, false).mul(13)).mul(SIGMA);
                const direct = exp(shade.mul(-1.1)).mul(0.78).add(exp(shade.mul(-0.22)).mul(0.22));
                // Pale and warm where the sun is on it, deep red-brown in its folds and at its foot.
                const colour = mix(vec3(0.25, 0.088, 0.04), vec3(0.65, 0.3, 0.13), h.mul(0.6).add(0.4).mul(direct).add(0.1).clamp(0, 1));
                // (In its own shade the folds still show: less sky reaches in under each billow.)
                const open = exp(thick(p.add(up.mul(3.5)), g, true).mul(-1.5)).mul(0.95).add(0.3);
                const light = sunC.mul(direct).mul(towards).add(skyC.mul(open).mul(h.mul(0.6).add(0.4))).add(moonC.mul(h.mul(0.5).add(0.5)));
                const pass = exp(d.mul(len).mul(-SIGMA));
                lit.addAssign(colour.mul(light).mul(left).mul(pass.oneMinus()));
                left.mulAssign(pass);
              });
            });
            t.addAssign(len);
            If(left.lessThan(0.03).or(t.greaterThan(to)), () => { Break(); });
          });
          out.assign(vec4(lit, left.oneMinus()).mul(MOST));
        });
      });
    });
  });
  return out;
}
