/**
 * Emberleaf's rare event, the leaf gale (step 291): a hard wind strips the autumn woods, and the air is full of red and
 * gold. Close by these are the leaves themselves (LeafView in airFx.ts); from further off, rivers of them wind over the
 * land, drawn here in the clouds' own small picture as three thin sheets in the air: no march, so it costs little.
 * Looks only: near the camera and round the line of sight the sheets are gone.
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
const { If, clamp, dot, float, floor, fract, length, max, mix, normalize, sin, smoothstep, sqrt, step, vec2, vec3, vec4 } = TSL as any;
const { uniform } = shared as any;

/** The sheets' heights above the sea (m): over the trees, under the clouds. */
export const SHEETS_M = [13, 18, 24] as const;
/** The rivers run this fast (m/s). */
const RUN_MS = 9;
const R = PLANET_RADIUS_M;
const uAt = uniform(new THREE.Vector3(0, R, 0)), uWay = uniform(new THREE.Vector3(1, 0, 0)), uSide = uniform(new THREE.Vector3(0, 0, 1));
/** x: how much of it there is (0..1), y: the front's radius (m), z: how far the wind has carried the leaves (m). */
const uWhat = uniform(new THREE.Vector3(0, 75, 0));
const uClear = uniform(new THREE.Vector4(0, R, 0, 0));
export const galeU = { what: uWhat };

/** Per frame. `clock`: the match's seconds; `focus`: the ground looked at (m, world). */
export function setLeafGale(fronts: readonly FrontNow[], clock: number, camera: THREE.Vector3, focus: THREE.Vector3, altitude: number, on: boolean): void {
  let f: FrontNow | null = null, most = 0.01;
  const l = camera.length() || 1;
  if (on) for (const g of fronts) {
    const k = g.gale * Math.min(1, Math.max(0, (g.dir[0] * camera.x + g.dir[1] * camera.y + g.dir[2] * camera.z) / l + 0.6));
    if (k > most) { most = k; f = g; }
  }
  if (!f) { uWhat.value.x = 0; return; }
  uWhat.value.set(f.gale, f.radiusM, clock * RUN_MS);
  uAt.value.set(f.dir[0], f.dir[1], f.dir[2]).multiplyScalar(R);
  uWay.value.set(f.way[0], f.way[1], f.way[2]);
  uSide.value.crossVectors(uWay.value, uAt.value).divideScalar(R);
  uClear.value.set(focus.x, focus.y, focus.z, clearWidth(altitude));
}

/** The rivers of leaves along a view ray: their light (already times how much they hide) and how much they hide (a). */
export function galeSheets(o: N, rd: N, land: N, noise: (q: N) => N, atmo: Atmosphere): N {
  const out = vec4(0).toVar();
  const kinds = terrainKinds();
  if (!kinds?.hasEmber) return out;
  If(uWhat.x.greaterThan(0.01), () => {
    const b = dot(o, rd), oo = dot(o, o), sun = atmo.uSunDir;
    const see = uClear.xyz.sub(o).toVar(), seeL = max(dot(see, see), 1).toVar();
    // (Highest first: it lies over the others.)
    [...SHEETS_M].reverse().forEach((high, n) => {
      const s = b.mul(b).sub(oo.sub((R + high) ** 2)).toVar();
      // From above only the near side counts, from below the far one.
      const t = oo.greaterThan((R + high) ** 2).select(b.negate().sub(sqrt(max(s, 0))), b.negate().add(sqrt(max(s, 0)))).toVar();
      If(s.greaterThan(0).and(t.greaterThan(30)).and(t.lessThan(land)), () => {
        const p = o.add(rd.mul(t)).toVar(), up = normalize(p).toVar(), flat = up.mul(R);
        const x = dot(flat, uWay).toVar(), y = dot(flat, uSide).toVar(), r = length(flat.sub(uAt));
        const edge = smoothstep(uWhat.y.mul(1.02), uWhat.y.mul(0.66), r).mul(smoothstep(0.08, 0.5, kinds.sample(up).ember)).toVar();
        If(edge.greaterThan(0.01), () => {
          const run = x.sub(uWhat.z.mul(1 + n * 0.16)).toVar();
          // The rivers wind about, part and meet again. Each is a crowd of separate leaves, never a smear: that would look like fire.
          const bend = y.add(sin(run.mul(0.052).add(n * 2.1)).mul(8)).add(sin(run.mul(0.027).add(n * 4.4).add(y.mul(0.03))).mul(17)).toVar();
          const river = smoothstep(0.46, 0.62, noise(vec3(run.div(420), bend.div(36), 0.21 + n * 0.31))).mul(noise(vec3(run.div(31), bend.div(15), 0.4 + n * 0.27)).mul(1.5).add(0.35)).add(0.02).min(1).toVar();
          /** Leaves `cell` metres apart: x how much of one is here, y its own number (0..1). */
          const leaves = (cell: number): N => {
            const q = vec2(run, bend).div(cell).add(n * 7.7), id = floor(q).toVar();
            const h = fract(sin(vec3(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)), dot(id, vec2(419.2, 371.9))).mul(0.731)).mul(43758.5453)).toVar();
            const d = fract(q).sub(h.xy.mul(0.44).add(0.28)).mul(vec2(1, h.z.mul(0.9).add(1)));
            return vec2(smoothstep(0.34, 0.2, length(d)).mul(step(h.z, river.mul(0.95))), fract(h.x.mul(7).add(h.y.mul(3))));
          };
          const near = leaves(1.05).toVar(), far = leaves(2.2).toVar(), away = smoothstep(115, 190, t).toVar();
          const a = mix(near.x, far.x, away).mul(edge).mul(uWhat.x).toVar();
          const on = clamp(dot(p.sub(o), see).div(seeL), 0, 1.15), off = length(p.sub(o).sub(see.mul(on)));
          a.mulAssign(mix(float(1), smoothstep(uClear.w, uClear.w.mul(2.1), off), smoothstep(0, 8, uClear.w))).mulAssign(smoothstep(55, 120, t)).mulAssign(0.92);
          const own = mix(near.y, far.y, away).toVar();
          const colour = mix(mix(vec3(0.3, 0.022, 0.012), vec3(0.46, 0.1, 0.016), smoothstep(0.25, 0.5, own)), vec3(0.62, 0.32, 0.045), smoothstep(0.66, 0.9, own));
          const light = atmo.transmittanceAt(p, sun).mul(ATMO.sunIntensity * 0.17).mul(smoothstep(-0.05, 0.3, dot(up, sun))).add(atmo.skyIrradiance(p, up, sun).mul(0.2)).add(vec3(0.02, 0.024, 0.034));
          out.assign(vec4(out.rgb.add(colour.mul(light).mul(a).mul(out.a.oneMinus())), out.a.add(a.mul(out.a.oneMinus()))));
        });
      });
    });
  });
  return out;
}
