/**
 * Mirefen's rare event, ghost fog (step 290): a deep fog lies down on the swamp, the trees stand out of it, and pale
 * lights drift about inside. A march through a real low volume, drawn in the clouds' own small picture (clouds.ts),
 * so it costs nothing while there is none and is prepared behind the loading screen. Looks only: round the line of
 * sight it thins to a knee-high mist, so that a fight always shows, and no light comes near the place looked at.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { ATMO } from './atmosphere';
import type { Atmosphere } from './atmosphereGpu';
import { clearWidth } from './sandWall';
import * as shared from './sharedUniforms';
import { terrainKinds } from './terrainKinds';
import type { FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { Break, If, Loop, clamp, cubeTexture, dot, exp, float, interleavedGradientNoise, length, max, min, mix, normalize, screenCoordinate, smoothstep, sqrt, vec3, vec4 } = TSL as any;
const { uniform, uniformArray } = shared as any;

/** How deep it lies over the ground (m), and above which height of the land (m above the sea) it thins out. */
export const FOG_M = 8, LOW_M = [7, 15] as const;
const SIGMA = 0.3, MOST = 0.95;
const R = PLANET_RADIUS_M;
/** The pale lights: how many, and how near the place looked at they may come (m). */
export const LIGHTS = 14, KEEP_M = 13;

const uAt = uniform(new THREE.Vector3(0, R, 0));
/** x: how much of it there is (0..1), y: the front's radius (m). */
const uWhat = uniform(new THREE.Vector2(0, 75));
const uClear = uniform(new THREE.Vector4(0, R, 0, 0));
const uDrift = uniform(new THREE.Vector3());
const uSteps = uniform(24, 'int');
/** The lights: where (m, world) and how bright. */
const spots = Array.from({ length: LIGHTS }, () => new THREE.Vector4());
const uLights = uniformArray(spots, 'vec4');
export const ghostU = { what: uWhat, lights: spots };

const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), dir = new THREE.Vector3(), at = new THREE.Vector3();
const ease = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Per frame. `clock`: the match's seconds; `light`: 0 by night .. 1 by day; `steps`: 0 leaves it out; `ground`: metres above the sea; `mire`: how much swamp at a direction. */
export function setGhostFog(fronts: readonly FrontNow[], clock: number, camera: THREE.Vector3, focus: THREE.Vector3, altitude: number, light: number, steps: number,
  ground: (x: number, y: number, z: number) => number, mire: (d: THREE.Vector3) => number): void {
  let f: FrontNow | null = null, most = 0.01;
  const l = camera.length() || 1;
  if (steps) for (const g of fronts) {
    const k = g.ghost * Math.min(1, Math.max(0, (g.dir[0] * camera.x + g.dir[1] * camera.y + g.dir[2] * camera.z) / l + 0.6));
    if (k > most) { most = k; f = g; }
  }
  if (!f) { uWhat.value.x = 0; return; }
  uWhat.value.set(f.ghost, f.radiusM);
  dir.fromArray(f.dir);
  e1.fromArray(f.way);
  e2.crossVectors(e1, dir);
  uAt.value.copy(dir).multiplyScalar(R);
  uClear.value.set(focus.x, focus.y, focus.z, clearWidth(altitude) * 0.75);
  uDrift.value.copy(e1).multiplyScalar(clock * 0.45);
  uSteps.value = steps;
  for (let k = 0; k < LIGHTS; k++) {
    // Each wanders a slow loop of its own, comes up out of the dark and goes out again.
    const a = k * 2.4 + 0.5 * Math.sin(clock * 0.031 + k * 1.7), r = f.radiusM * Math.sqrt((k + 0.6) / LIGHTS) * 0.85 + 6 * Math.sin(clock * 0.05 + k * 4.1);
    at.copy(dir).multiplyScalar(R).addScaledVector(e1, Math.cos(a) * r + 2 * Math.sin(clock * 0.21 + k)).addScaledVector(e2, Math.sin(a) * r + 2 * Math.cos(clock * 0.17 + k * 2)).normalize();
    const high = Math.max(0, ground(at.x, at.y, at.z)), swamp = mire(at);
    at.multiplyScalar(R + high + 2.6 + 0.8 * Math.sin(clock * 0.37 + k * 2.9));
    const life = ease(-0.55, 0.1, Math.sin(clock * 0.11 + k * 2.2)), flicker = 0.85 + 0.15 * Math.sin(clock * 2.3 + k * 5);
    spots[k].set(at.x, at.y, at.z, f.ghost * life * flicker * ease(0.2, 0.6, swamp) * ease(KEEP_M, KEEP_M + 9, at.distanceTo(focus)) * (1 - ease(LOW_M[0], LOW_M[1], high)) * (1 - 0.55 * light));
  }
}

/** The fog along a view ray: its light (already times how much it hides) and how much it hides (a). See sandMarch. */
export function ghostMarch(o: N, rd: N, land: N, noise: (q: N) => N, heights: THREE.CubeTexture, atmo: Atmosphere): N {
  const out = vec4(0).toVar();
  const kinds = terrainKinds();
  if (!kinds?.hasMire) return out;
  If(uWhat.x.greaterThan(0.01), () => {
    const ball = uWhat.y.mul(1.12), oc = o.sub(uAt), b = dot(oc, rd);
    const k = b.mul(b).sub(dot(oc, oc).sub(ball.mul(ball))).toVar();
    const Rt = R + LOW_M[1] + FOG_M, m = dot(o, rd), top = m.mul(m).sub(dot(o, o).sub(Rt * Rt)).toVar();
    If(k.greaterThan(0).and(top.greaterThan(0)), () => {
      const from = max(max(b.negate().sub(sqrt(k)), m.negate().sub(sqrt(top))), 0).toVar();
      const to = min(min(b.negate().add(sqrt(k)), m.negate().add(sqrt(top))), land).toVar();
      const warm = vec3(0).toVar(), lit = vec3(0).toVar(), left = float(1).toVar();
      If(to.greaterThan(from), () => {
        const len = to.sub(from).div(float(uSteps)).toVar();
        const t = from.add(len.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar();
        const see = uClear.xyz.sub(o).toVar(), seeL = max(dot(see, see), 1).toVar();
        const mid = o.add(rd.mul(from.add(to).mul(0.5))).toVar(), sun = atmo.uSunDir;
        const sunC = atmo.transmittanceAt(mid, sun).mul(ATMO.sunIntensity * 0.13).mul(smoothstep(-0.05, 0.35, dot(normalize(mid), sun))).toVar();
        const skyC = atmo.skyIrradiance(mid, normalize(mid), sun).mul(0.2).add(atmo.transmittanceAt(mid, atmo.uMoonDir).mul(vec3(0.55, 0.72, 0.95)).mul(ATMO.sunIntensity * 0.006)).add(vec3(0.01, 0.015, 0.018)).toVar();
        Loop({ start: 0, end: uSteps, type: 'int', condition: '<' }, () => {
          const p = o.add(rd.mul(t)).toVar(), up = normalize(p).toVar();
          const g = clamp(cubeTexture(heights, up).level(0).r, 0, 30).toVar(), h = length(p).sub(R).sub(g).toVar();
          If(h.lessThan(FOG_M * 1.3), () => {
            const edge = smoothstep(uWhat.y.mul(1.05), uWhat.y.mul(0.62), length(up.mul(R).sub(uAt))).mul(smoothstep(0.1, 0.55, kinds.sample(up).mire)).mul(smoothstep(LOW_M[1], LOW_M[0], g)).toVar();
            If(edge.greaterThan(0.01), () => {
              const q = p.sub(uDrift), big = noise(q.div(58).add(0.2)).toVar();
              const fine = noise(q.div(23).add(0.55).add(big.mul(0.25)));
              // Deep and level with a billowing top; it opens into lanes here and there.
              const high = big.sub(0.28).mul(2.1).add(fine.mul(0.34)).add(0.06).clamp(0.08, 1.35).mul(FOG_M * 0.85);
              const d = smoothstep(high, high.mul(0.35), h).mul(fine.mul(0.8).add(0.35)).mul(edge).toVar();
              const on = clamp(dot(p.sub(o), see).div(seeL), 0, 1.15), off = length(p.sub(o).sub(see.mul(on)));
              // (Near the line of sight only a thin mist is left, low on the ground.)
              const open = smoothstep(uClear.w, uClear.w.mul(2.3), off).mul(0.9).add(smoothstep(2.4, 0.2, h).mul(0.1));
              d.mulAssign(mix(float(1), open, smoothstep(0, 8, uClear.w)));
              const pass = exp(d.mul(len).mul(-SIGMA).mul(uWhat.x));
              const shade = clamp(h.div(max(high, 1)), 0, 1);
              const light = sunC.mul(shade.mul(0.85).add(0.15)).add(skyC.mul(shade.mul(0.55).add(0.45)));
              lit.addAssign(light.mul(left).mul(pass.oneMinus()));
              left.mulAssign(pass);
            });
          });
          t.addAssign(len);
          If(left.lessThan(0.03).or(t.greaterThan(to)), () => { Break(); });
        });
      });
      // The pale lights, by how near the ray passes them before it meets the land: a small heart, a halo, and the fog aglow round it.
      Loop({ start: 0, end: LIGHTS, type: 'int', condition: '<' }, ({ i }: N) => {
        const L = uLights.element(i);
        If(L.w.greaterThan(0.01), () => {
          const v = L.xyz.sub(o), along = clamp(dot(v, rd), 0, land), d2 = dot(v.sub(rd.mul(along)), v.sub(rd.mul(along)));
          const heart = exp(d2.mul(-9)).mul(1.6), halo = float(0.5).div(d2.mul(1.6).add(1).pow(2)), glow = float(0.075).div(d2.div(16).add(1).pow(2));
          warm.addAssign(vec3(0.5, 1, 0.82).mul(halo.add(glow)).add(vec3(0.85, 1, 0.95).mul(heart)).mul(L.w));
        });
      });
      out.assign(vec4(lit.mul(MOST).add(warm), left.oneMinus().mul(MOST)));
    });
  });
  return out;
}
