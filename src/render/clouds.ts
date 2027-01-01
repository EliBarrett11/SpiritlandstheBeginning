import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { ATMO } from './atmosphere';
import type { Atmosphere } from './atmosphereGpu';
import { fogU } from './fogTint';
import { auroraMarch } from './aurora';
import { ghostMarch } from './ghostFog';
import { galeSheets } from './leafGale';
import { curtainMarch } from './rainCurtain';
import { sandMarch } from './sandWall';
import { cloudCover, dryOver, flashInCloud, sootOver, STORM_MORE, uDry, uSoot } from './weather';
import type { FrontNow } from './weatherLook';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import * as shared from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { Break, Fn, If, Loop, atan, clamp, cross, dot, exp, float, getViewPosition, interleavedGradientNoise, length, log, max, min, mix, normalize, screenCoordinate, sin, smoothstep, sqrt, step, texture3D, uv, vec2, vec3, vec4 } = TSL as any;
const { uniform } = shared as any;

/** The cloud lies between these heights above the sea (m). */
const BASE_M = 40, TOP_M = 74;
/** How thick it is (per metre at its densest). */
const SIGMA = 0.16;

/**
 * Step 101: live values. `far`: how much of the cloud near the point looked at shows (1 from the planet view, 0 once
 * zoomed in: only its shadow and rain are left); cloud a long way off always shows, so a front can be seen coming.
 * `on` 0: nothing drawn (no fronts, or the Lowest preset).
 */
export const cloudU = {
  on: uniform(0),
  far: uniform(1),
  /** Steps along the view ray (fewer on Low). */
  steps: uniform(24, 'int'),
  /** Its billows drift with the wind (m, world). */
  drift: uniform(new THREE.Vector3()),
  /** Step 292: how much lower the clouds hang than usual (m): in a hailstorm the peaks stand out above them. */
  low: uniform(0),
};

/** A blizzard's cloud wheels: where it is (unit), the wind there, how much of one it is (0..1; the radius in m, y), and the clock (s). */
export const wheelU = { at: uniform(new THREE.Vector3(0, 1, 0)), way: uniform(new THREE.Vector3(1, 0, 0)), what: uniform(new THREE.Vector2(0, 75)), clock: uniform(0) };
/** Per frame: the blizzard nearest the camera, if there is one. */
export function setWheel(fronts: readonly FrontNow[], camera: THREE.Vector3, clock: number): void {
  let best: FrontNow | null = null, most = 0.01;
  const l = camera.length() || 1;
  for (const f of fronts) {
    const k = f.white * Math.min(1, Math.max(0, (f.dir[0] * camera.x + f.dir[1] * camera.y + f.dir[2] * camera.z) / l + 0.6));
    if (k > most) { most = k; best = f; }
  }
  wheelU.what.value.set(best?.white ?? 0, best?.radiusM ?? 75);
  wheelU.clock.value = clock;
  if (!best) return;
  wheelU.at.value.fromArray(best.dir);
  wheelU.way.value.fromArray(best.way);
}
/** How much of the cover is left at a direction in the wheel: arms that wind in to a clear eye, turning slowly. */
function wheel(up: N): N {
  const m = PLANET_RADIUS_M, x = dot(up, wheelU.way).mul(m), y = dot(up, cross(wheelU.at, wheelU.way)).mul(m);
  const r = length(vec2(x, y)), k = r.div(wheelU.what.y);
  const arms = sin(atan(y, x).mul(3).add(log(r.add(6)).mul(5.2)).add(wheelU.clock.mul(0.22))).mul(0.5).add(0.5);
  const gap = arms.oneMinus().pow(1.9).mul(smoothstep(0.1, 0.4, k)).mul(0.62);
  return mix(float(1), smoothstep(3, 10, r).mul(gap.oneMinus()), wheelU.what.x.mul(step(0, dot(up, wheelU.at))));
}

/** How much cloud shows from this camera height (m): whole from 280 m up, gone by 130 m. */
export function cloudFade(altitude: number): number {
  const t = Math.min(1, Math.max(0, (altitude - 130) / 150));
  return t * t * (3 - 2 * t);
}

/** Tiling billowy noise (rounded lumps in two sizes), built once: N^3 bytes. */
export function billows(n = 40): Uint8Array {
  const out = new Uint8Array(n * n * n);
  const layer = (cells: number, seed: number): Float32Array => {
    // One point in each cell; the value is how near the nearest one is.
    const pts = new Float32Array(cells ** 3 * 3);
    for (let k = 0; k < pts.length; k++) { const s = Math.sin(k * 12.9898 + seed) * 43758.5453; pts[k] = s - Math.floor(s); }
    const v = new Float32Array(n * n * n);
    for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
      const px = (x / n) * cells, py = (y / n) * cells, pz = (z / n) * cells;
      const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
      let best = 9;
      for (let c = cz - 1; c <= cz + 1; c++) for (let b = cy - 1; b <= cy + 1; b++) for (let a = cx - 1; a <= cx + 1; a++) {
        const q = (((c + cells) % cells) * cells * cells + ((b + cells) % cells) * cells + ((a + cells) % cells)) * 3;
        const dx = a + pts[q] - px, dy = b + pts[q + 1] - py, dz = c + pts[q + 2] - pz;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      v[o] = Math.max(0, 1 - Math.sqrt(best));
    }
    return v;
  };
  const a = layer(3, 1.3), b = layer(7, 5.1);
  for (let k = 0; k < out.length; k++) out[k] = Math.round(255 * Math.min(1, a[k] * 0.72 + b[k] * 0.4));
  return out;
}

/**
 * The fronts' clouds: a march through the shell of air they lie in, drawn small (the post chain scales it up) and
 * stopped at the picture's depth, so peaks stand through them. Returns light (rgb) and how much is hidden behind (a).
 */
export function cloudNode(depth: N, atmo: Atmosphere, heights: THREE.CubeTexture): N {
  const n = 40;
  const tex = new THREE.Data3DTexture(billows(n) as unknown as BufferSource as never, n, n, n);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  const noise = (q: N): N => texture3D(tex, q, 0).r;
  const Rb = float(PLANET_RADIUS_M + BASE_M).sub(cloudU.low), Rt = float(PLANET_RADIUS_M + TOP_M).sub(cloudU.low);

  /** Thickness (0..1) at a point whose cover is known; `fine`: with the small billows. */
  const thick = (p: N, cover: N, fine: boolean): N => {
    const h = length(p).sub(Rb).div(TOP_M - BASE_M);
    // Flat below, domed on top, lower towards the edge of the front.
    const shape = smoothstep(0, 0.12, h).mul(smoothstep(cover.mul(0.75).add(0.25), cover.mul(0.35), h));
    const q = p.sub(cloudU.drift);
    let d: N = noise(q.div(70)).mul(1.15).add(cover.mul(shape).mul(0.85)).sub(1.0);
    if (fine) d = d.sub(noise(q.div(31).add(0.37)).oneMinus().mul(0.24));
    return clamp(d.mul(3.2), 0, 1).mul(shape);
  };

  return Fn(() => {
    const out = vec4(0).toVar();
    If(cloudU.on.greaterThan(0.5), () => {
      const at = uv();
      const dz = depth.sample(at).r;
      const vp = getViewPosition(at, dz, fogU.projInv);
      const land = length(vp).add(smoothstep(0.99995, 1, dz).mul(1e5));
      const o = fogU.camWorld.mul(vec4(0, 0, 0, 1)).xyz.toVar();
      const rd = normalize(fogU.camWorld.mul(vec4(vp, 0)).xyz).toVar();
      const b = dot(o, rd), oo = dot(o, o);
      const top = b.mul(b).sub(oo.sub(Rt.mul(Rt))).toVar();
      If(top.greaterThan(0), () => {
        const st = sqrt(top), under = b.mul(b).sub(oo.sub(Rb.mul(Rb)));
        const sb = sqrt(max(under, 0));
        const inside = oo.lessThan(Rb.mul(Rb));
        const from = max(inside.select(b.negate().add(sb), b.negate().sub(st)), 0).toVar();
        // Looking down from above: only the near side of the shell (the land is below it).
        const down = under.greaterThan(0).and(inside.not()).and(b.lessThan(0));
        const to = min(down.select(b.negate().sub(sb), b.negate().add(st)), land).toVar();
        If(to.greaterThan(from), () => {
          const len = to.sub(from).div(float(cloudU.steps)).toVar();
          const t = from.add(len.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar();
          const left = float(1).toVar();
          const lit = vec3(0).toVar();
          Loop({ start: 0, end: cloudU.steps, type: 'int', condition: '<' }, () => {
            const p = o.add(rd.mul(t)).toVar();
            const up = normalize(p).toVar();
            const cover = cloudCover(up.mul(PLANET_RADIUS_M)).toVar();
            If(wheelU.what.x.greaterThan(0.01), () => { cover.mulAssign(wheel(up)); });
            If(cover.greaterThan(0.02), () => {
              const d = thick(p, cover, true).mul(max(cloudU.far, smoothstep(110, 210, t))).toVar();
              If(d.greaterThan(0.004), () => {
                const sun = atmo.uSunDir;
                // Light that reaches here through the cloud above it, and what the sky and the moon give.
                const shade = thick(p.add(sun.mul(4)), cover, true).mul(5).add(thick(p.add(sun.mul(12)), cover, false).mul(12)).mul(SIGMA);
                const direct = exp(shade.mul(-1.3)).mul(0.8).add(exp(shade.mul(-0.25)).mul(0.2));
                // The hollows between the billows are darker than their tops.
                const h = clamp(length(p).sub(Rb).div(TOP_M - BASE_M), 0, 1);
                const sunLit = atmo.transmittanceAt(p, sun).mul(ATMO.sunIntensity * 0.17).mul(direct).mul(h.mul(0.85).add(0.2));
                const moonLit = atmo.transmittanceAt(p, atmo.uMoonDir).mul(vec3(0.55, 0.7, 1)).mul(ATMO.sunIntensity * 0.05 * 0.3).mul(h.mul(0.6).add(0.4));
                const sky = atmo.skyIrradiance(p, up, sun).mul(0.13).mul(h.mul(0.65).add(0.35)).add(vec3(0.004, 0.006, 0.012));
                // Step 156: a thunderstorm's cloud is dark, and its lightning lights it from inside.
                const storm = smoothstep(1, 1 + STORM_MORE * 0.8, cover);
                const pass = exp(d.mul(len).mul(-SIGMA));
                const glow = sunLit.mul(storm.mul(-0.86).add(1)).add(moonLit).add(sky.mul(storm.mul(-0.72).add(1))).toVar();
                const flash = flashInCloud(p).mul(2.2).toVar();
                // Step 286: an ash storm's cloud is near black, embers glow in the hollows of its underside, and its flashes are patchy.
                If(uSoot.greaterThan(0.01), () => {
                  const soot = sootOver(up).toVar(), q = p.sub(cloudU.drift);
                  const ember = noise(q.div(61).add(0.2)).sub(0.5).max(0).mul(3.2).pow(2).mul(h.mul(-1.5).add(1).max(0).pow(2)).mul(soot);
                  glow.assign(glow.mul(mix(vec3(1), vec3(0.17, 0.12, 0.1), soot)).add(vec3(0.42, 0.042, 0.006).mul(ember)));
                  flash.mulAssign(mix(float(1), noise(q.div(26).add(0.6)).mul(2).pow(3), soot));
                });
                // Step 289: dry lightning's is dark and violet, and its flashes show its billows.
                If(uDry.greaterThan(0.01), () => {
                  const dry = dryOver(up).toVar();
                  glow.mulAssign(mix(vec3(1), vec3(0.52, 0.42, 0.68), dry));
                  flash.mulAssign(mix(float(1), noise(p.sub(cloudU.drift).div(24).add(0.6)).mul(1.75).pow(3), dry));
                });
                lit.addAssign(glow.add(flash).mul(left).mul(pass.oneMinus()));
                left.mulAssign(pass);
              });
            });
            If(left.lessThan(0.02), () => { Break(); });
            t.addAssign(len);
          });
          out.assign(vec4(lit, left.oneMinus()));
        });
      });
      // Step 281: the wall of sand, below the cloud: behind it for a camera above, before it for one below.
      const sand = sandMarch(o, rd, land, noise, heights, atmo).toVar();
      const over = (a: N, b2: N): N => a.add(b2.mul(a.a.oneMinus()));
      // Curtains of rain hang under the cloud too (never over sand).
      const rain = curtainMarch(o, rd, land, noise, atmo).toVar();
      out.assign(oo.greaterThan(Rb.mul(Rb)).select(over(out, rain), over(rain, out)));
      out.assign(oo.greaterThan(Rb.mul(Rb)).select(over(out, sand), over(sand, out)));
      // Step 290: ghost fog lies on the land, under everything else.
      const ghost = ghostMarch(o, rd, land, noise, heights, atmo).toVar();
      out.assign(oo.greaterThan(Rb.mul(Rb)).select(over(out, ghost), over(ghost, out)));
      // Step 291: rivers of leaves, over the trees and under the cloud.
      const leaves = galeSheets(o, rd, land, noise, atmo).toVar();
      out.assign(oo.greaterThan(Rb.mul(Rb)).select(over(out, leaves), over(leaves, out)));
      // Step 285: the northern lights only add light, and shine through what little cloud there is.
      out.assign(vec4(out.rgb.add(auroraMarch(o, rd, land, noise).mul(out.a.mul(-0.7).add(1))), out.a));
    });
    return out;
  })();
}
