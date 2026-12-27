import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import {
  ATMO, SKY_N, T_H, T_W, buildSkyLightTable, buildTransmittanceTable,
} from './atmosphere';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { uOvercast } from './weather';
import * as shared from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose; the graph is checked when built. */
type N = any;
const {
  Fn, If, Loop, asin, atan, clamp, cos, log, dot, exp, float, floor, fract, getViewPosition, length, max, min, mix, normalize,
  output, positionWorld, pow, screenUV, select, sin, smoothstep, sqrt, texture, vec2, vec3, vec4,
} = TSL as any;
const { uniform } = shared as any;

/** Step 19: smooth 3D value noise, 0..1 (eight hashed corners, smoothstep blend), for the star band and the moon. */
function noise3(p: N): N {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  const hash = (o: readonly [number, number, number]): N => fract(sin(dot(i.add(vec3(...o)), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
  const x00 = mix(hash([0, 0, 0]), hash([1, 0, 0]), u.x);
  const x10 = mix(hash([0, 1, 0]), hash([1, 1, 0]), u.x);
  const x01 = mix(hash([0, 0, 1]), hash([1, 0, 1]), u.x);
  const x11 = mix(hash([0, 1, 1]), hash([1, 1, 1]), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

/**
 * Step 8: ground mist at dusk and night: an exponential layer over the lowest land and the sea (so it lies in
 * hollows, over the water and below the cliffs), integrated along each view ray; moonlit, and warm near the
 * campfire with the shadowed light (mistU.fire: position, strength). mistU.amount: 0 by day .. 1 at night.
 */
export const mistU = {
  amount: uniform(0),
  fire: uniform(new THREE.Vector4(0, 0, 0, 0)),
  moon: uniform(new THREE.Vector3(0.012, 0.016, 0.026)),
};
/** Mist: height (m above the sea) where it is thickest, the height over which it thins out e-fold, density per m. */
const MIST_FLOOR = 1.0;
const MIST_H = 4.5;
const MIST_K = 0.028;

/** Aerial-perspective (haze) table: 32 depth slices of a 160 x 90 screen grid, laid out 8 x 4 in one texture. */
const AP_W = 160;
const AP_H = 90;
const AP_COLS = 8;
const AP_ROWS = 4;
const AP_SLICES = AP_COLS * AP_ROWS;
/** The sky table is drawn at this fraction of the screen size. */
const SKY_SCALE = 0.25;
const SKY_STEPS = 20;
const AP_STEPS = 10;
/**
 * Warmer low sun (step 4): below about 12 degrees the air on the sun's path is denser in its colour-making
 * (blue and green) part, so sunlight and the sky near the sun turn orange without getting darker, and the grey
 * haze thins so the colours stay saturated. Zero at midday.
 */
const DUSK_WARM = 1.5;
const DUSK_MIE = 0.45;
/** Reflection sky table (longitude x latitude) and its march steps. */
const ENV_W = 128;
const ENV_H = 64;
const ENV_STEPS = 12;

function halfTexture(data: Float32Array, w: number, h: number): THREE.DataTexture {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const t = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Ray from ro along unit rd to a sphere of radius rad at the origin: far (exit) and near (entry) distances. */
const sphereFar = (ro: N, rd: N, rad: number | N): N => {
  const b = dot(ro, rd);
  const c = dot(ro, ro).sub(float(rad).mul(rad));
  const disc = b.mul(b).sub(c);
  return select(disc.lessThan(0), float(-1), b.negate().add(sqrt(max(disc, 0))));
};
const sphereNear = (ro: N, rd: N, rad: number | N): N => {
  const b = dot(ro, rd);
  const c = dot(ro, ro).sub(float(rad).mul(rad));
  const disc = b.mul(b).sub(c);
  return select(disc.lessThan(0), float(-1), b.negate().sub(sqrt(max(disc, 0))));
};

/**
 * The atmosphere on the GPU: lookup tables, the sky, the haze applied to everything drawn, and the sun's
 * colour where it lands. One model (atmosphere.ts) drives all of them.
 *
 *  - Transmittance table (256 x 64, built once on the CPU): how much sunlight gets through the air from any
 *    height in any direction (0 behind the planet).
 *  - Sky light table (64 x 3, built once on the CPU): ambient light from the sky for any sun height.
 *  - Sky table (quarter screen, redrawn when the camera or sun moves): single-scattered sky colour per view
 *    direction, 20 steps per texel. The sun disc, moon and stars are added per pixel.
 *  - Haze table (160 x 90 x 32 depth slices, redrawn with the sky): light scattered in and transmittance from
 *    the camera to each slice. Every lit material looks it up by screen position and distance.
 */
export class Atmosphere {
  readonly transmittance: THREE.DataTexture;
  readonly skyLight: THREE.DataTexture;
  readonly uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  readonly uMoonDir = uniform(new THREE.Vector3(0, -1, 0));
  /** Moon brightness relative to the sun (a full moon is about 1/400000 of the sun; this is "readable" night). */
  readonly uMoonScale = uniform(0.03);
  readonly uCamPos = uniform(new THREE.Vector3());
  readonly uCamWorld = uniform(new THREE.Matrix4());
  readonly uInvProj = uniform(new THREE.Matrix4());
  /** Farthest haze slice, metres. */
  readonly uApFar = uniform(1000);
  /** Star field rotation (the planet's turning). */
  readonly uStarRot = uniform(new THREE.Matrix3());
  readonly uTime = uniform(0);
  /** 0 with the sun above ~12 degrees at the camera, 1 at sunset and below. */
  readonly uLowSun = uniform(0);
  private readonly sizeTmp = new THREE.Vector2();
  readonly skyTarget: THREE.RenderTarget;
  readonly apTarget: THREE.RenderTarget;
  /** All-around sky from the camera (world longitude x latitude), for reflections in the sea. */
  readonly envTarget: THREE.RenderTarget;
  private readonly envQuad: THREE.QuadMesh;
  private readonly skyQuad: THREE.QuadMesh;
  private readonly apQuad: THREE.QuadMesh;
  private readonly last = new Float32Array(16 + 6 + 3);
  private dirty = true;
  /** Background (sky) node for scene.backgroundNode, and the haze node for scene.fogNode. */
  readonly backgroundNode: N;
  readonly fogNode: N;
  /** CPU copies, for the sun colour at the camera and the tests. */
  readonly transmittanceTable: Float32Array;

  constructor() {
    this.transmittanceTable = buildTransmittanceTable();
    this.transmittance = halfTexture(this.transmittanceTable, T_W, T_H);
    // Sky light table: rows A, B, C (see buildSkyLightTable), columns = sun height.
    const raw = buildSkyLightTable(this.transmittanceTable);
    const sky = new Float32Array(SKY_N * 3 * 4);
    for (let row = 0; row < SKY_N; row++) {
      for (let k = 0; k < 3; k++) {
        for (let c = 0; c < 4; c++) sky[(k * SKY_N + row) * 4 + c] = raw[row * 12 + k * 4 + c];
      }
    }
    this.skyLight = halfTexture(sky, SKY_N, 3);

    const opts = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
    this.skyTarget = new THREE.RenderTarget(16, 16, opts);
    this.apTarget = new THREE.RenderTarget(AP_W * AP_COLS, AP_H * AP_ROWS, opts);
    this.envTarget = new THREE.RenderTarget(ENV_W, ENV_H, opts);
    for (const t of [this.skyTarget.texture, this.apTarget.texture, this.envTarget.texture]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    this.envTarget.texture.wrapS = THREE.RepeatWrapping;
    const envMat = new THREE.NodeMaterial();
    envMat.name = 'sky reflection table';
    envMat.fragmentNode = this.envTableNode();
    this.envQuad = new THREE.QuadMesh(envMat);

    const skyMat = new THREE.NodeMaterial();
    skyMat.name = 'sky table';
    skyMat.fragmentNode = this.skyTableNode();
    this.skyQuad = new THREE.QuadMesh(skyMat);
    const apMat = new THREE.NodeMaterial();
    apMat.name = 'haze table';
    apMat.fragmentNode = this.hazeTableNode();
    this.apQuad = new THREE.QuadMesh(apMat);

    this.backgroundNode = this.skyNode();
    this.fogNode = this.hazeNode();
  }

  /** Sunlight (RGB, 0-1) that gets through the air from world position p towards unit direction d. */
  transmittanceAt(p: N, d: N): N {
    const r = length(p);
    const mu = dot(p, d).div(r);
    const v = sqrt(clamp(r.sub(ATMO.bottom).div(ATMO.top - ATMO.bottom), 0, 1));
    const uv = vec2(mu.mul(0.5).add(0.5), v);
    // Clamp into texel centres so the table's edges are not blended with the wrap.
    const c = clamp(uv, vec2(0.5 / T_W, 0.5 / T_H), vec2(1 - 0.5 / T_W, 1 - 0.5 / T_H));
    const tr = max(texture(this.transmittance, c).rgb, vec3(1e-6));
    // Low sun: extra optical depth in proportion to each channel's excess over red (the chromatic part only).
    const tau = log(tr).negate();
    const extra = max(tau.sub(tau.x), vec3(0)).mul(this.uLowSun.mul(DUSK_WARM));
    return tr.mul(exp(extra.negate()));
  }

  /**
   * Sky light (irradiance) on a surface at world position p with unit normal n, from a light along unit
   * direction s: A + B (n . up) + C (n . sunFlat) from the sky light table.
   */
  skyIrradiance(p: N, n: N, s: N): N {
    const up = normalize(p);
    const mus = dot(up, s);
    const u = clamp(mus.mul(0.5).add(0.5), 0, 1).mul((SKY_N - 1) / SKY_N).add(0.5 / SKY_N);
    const A = texture(this.skyLight, vec2(u, 1 / 6)).rgb;
    const B = texture(this.skyLight, vec2(u, 0.5)).rgb;
    const C = texture(this.skyLight, vec2(u, 5 / 6)).rgb;
    const flat = s.sub(up.mul(mus));
    const fl = length(flat);
    const sunFlat = select(fl.greaterThan(1e-4), flat.div(max(fl, 1e-4)), vec3(0));
    return max(A.add(B.mul(dot(n, up))).add(C.mul(dot(n, sunFlat))), vec3(0));
  }

  /** World direction of the view ray through screen position uv (0-1) of the game camera. */
  private viewDir(uv: N): N {
    const vp = getViewPosition(uv, float(0.5), this.uInvProj);
    return normalize(this.uCamWorld.mul(vec4(vp, 0)).xyz);
  }

  /**
   * In-scattered light and transmittance along a ray from the camera (unit rd) for `len` metres, from both the
   * sun and the moon. Starts where the ray enters the air if the camera is outside it. `scale` multiplies the
   * air's density (the haze is lighter than the physical air, ATMO.aerialScale).
   */
  private march(rd: N, len: N, steps: number, scale: number): { inscatter: N; trans: N } {
    const ro = this.uCamPos;
    const tTop = sphereFar(ro, rd, ATMO.top);
    const tEnter = max(sphereNear(ro, rd, ATMO.top), 0);
    const t0 = select(length(ro).greaterThan(ATMO.top), tEnter, float(0));
    const t1 = min(len, max(tTop, 0));
    const dt = max(t1.sub(t0), 0).div(steps).toVar();
    const s = this.uSunDir;
    const m = this.uMoonDir;
    const cs = dot(rd, s);
    const cm = dot(rd, m);
    const ray = vec3(...ATMO.rayleigh).mul(scale);
    const oz = vec3(...ATMO.ozone).mul(scale);
    const mie = float(ATMO.mie * scale).mul(float(1).sub(this.uLowSun.mul(DUSK_MIE)));
    const prS = float(3 / (16 * Math.PI)).mul(cs.mul(cs).add(1));
    const prM = float(3 / (16 * Math.PI)).mul(cm.mul(cm).add(1));
    const g = ATMO.mieG;
    const cornette = (c: N): N =>
      float((3 / (8 * Math.PI)) * (1 - g * g)).mul(c.mul(c).add(1)).div(float(2 + g * g).mul(pow(float(1 + g * g).sub(c.mul(2 * g)), 1.5)));
    const pmS = cornette(cs);
    const pmM = cornette(cm);
    const sum = vec3(0).toVar();
    const tau = vec3(0).toVar();
    Loop(steps, ({ i }: { i: N }) => {
      const t = t0.add(float(i).add(0.5).mul(dt));
      const p = ro.add(rd.mul(t));
      const h = max(length(p).sub(ATMO.bottom), 0);
      const dr = exp(h.div(-ATMO.rayleighH));
      const dm = exp(h.div(-ATMO.mieH));
      const ext = ray.add(oz).mul(dr).add(mie.mul(ATMO.mieExt).mul(dm));
      const tMid = exp(tau.add(ext.mul(dt.mul(0.5))).negate());
      const sunT = this.transmittanceAt(p, s);
      const moonT = this.transmittanceAt(p, m);
      const scS = ray.mul(dr).mul(prS).add(mie.mul(dm).mul(pmS));
      const scM = ray.mul(dr).mul(prM).add(mie.mul(dm).mul(pmM));
      sum.addAssign(tMid.mul(sunT.mul(scS).add(moonT.mul(scM).mul(this.uMoonScale).mul(vec3(0.75, 0.85, 1.1)))).mul(dt));
      tau.addAssign(ext.mul(dt));
    });
    return { inscatter: sum.mul(ATMO.sunIntensity * ATMO.multiScatter), trans: exp(tau.negate()) };
  }

  private skyTableNode(): N {
    return Fn(() => {
      const rd = this.viewDir(screenUV);
      const ro = this.uCamPos;
      // Stop at the ground sphere (the terrain covers it, but the sea-level horizon must not glow from below).
      const tg = sphereNear(ro, rd, ATMO.bottom);
      const len = select(tg.greaterThan(0), tg, float(1e6));
      const { inscatter } = this.march(rd, len, SKY_STEPS, 1);
      return vec4(inscatter, 1);
    })();
  }

  private envTableNode(): N {
    return Fn(() => {
      const lon = screenUV.x.mul(2 * Math.PI).sub(Math.PI);
      const lat = screenUV.y.sub(0.5).mul(Math.PI);
      const rd = vec3(cos(lat).mul(cos(lon)), sin(lat), cos(lat).mul(sin(lon)));
      const ro = this.uCamPos;
      const tg = sphereNear(ro, rd, ATMO.bottom);
      const len = select(tg.greaterThan(0), tg, float(1e6));
      const { inscatter } = this.march(rd, len, ENV_STEPS, 1);
      return vec4(inscatter, 1);
    })();
  }

  /**
   * Sky radiance seen along world direction d from near the camera (for reflections). Directions that would
   * hit the ground read the sky just above the local horizon instead (the reflected ray leaves the sea).
   */
  skyEnv(d: N, up: N): N {
    const du = dot(d, up);
    const dd = normalize(d.add(up.mul(max(float(0.02).sub(du), 0))));
    const u = atan(dd.z, dd.x).div(2 * Math.PI).add(0.5);
    const v = asin(clamp(dd.y, -1, 1)).div(Math.PI).add(0.5);
    return texture(this.envTarget.texture, vec2(u, v)).rgb;
  }

  /** Slice k (0..31) of the haze table ends at this distance (quadratic: fine slices near the camera). */
  private sliceDist(k: N): N {
    return this.uApFar.mul(pow(k.add(1).div(AP_SLICES), 2));
  }

  private hazeTableNode(): N {
    return Fn(() => {
      const cell = screenUV.mul(vec2(AP_COLS, AP_ROWS));
      const tile = floor(cell);
      const local = fract(cell);
      const slice = tile.x.add(tile.y.mul(AP_COLS));
      const rd = this.viewDir(local);
      const { inscatter, trans } = this.march(rd, this.sliceDist(slice), AP_STEPS, ATMO.aerialScale);
      return vec4(inscatter, dot(trans, vec3(1 / 3)));
    })();
  }

  /** The sky behind everything: the sky table, plus the sun disc, the moon and the stars. */
  private skyNode(): N {
    return Fn(() => {
      const rd = this.viewDir(screenUV);
      const sky = texture(this.skyTarget.texture, screenUV).rgb.toVar();
      const ro = this.uCamPos;
      // Step 100: under a weather front the sky is a flat grey, and the sun, moon and stars are hidden behind it.
      const grey = dot(sky, vec3(0.2126, 0.7152, 0.0722)).mul(vec3(0.62, 0.68, 0.76));
      sky.assign(mix(sky, grey, uOvercast.mul(0.85)));
      const open = float(1).sub(uOvercast).pow(2);
      const view = this.transmittanceAt(ro, rd).mul(open);
      const hitsPlanet = sphereNear(ro, rd, ATMO.bottom).greaterThan(0);
      // Sun disc: a soft limb, bright enough to bloom, coloured by the air in front of it.
      const cs = dot(rd, this.uSunDir);
      const disc = smoothstep(Math.cos(ATMO.sunRadius * 1.15), Math.cos(ATMO.sunRadius * 0.85), cs);
      const limb = float(0.55).add(float(0.45).mul(smoothstep(Math.cos(ATMO.sunRadius), 1, cs).pow(0.4)));
      sky.addAssign(view.mul(disc.mul(limb).mul(60)));
      // Step 19: a soft corona round the sun (it reads from space, where no air scatters its light).
      const corona = smoothstep(Math.cos(ATMO.sunRadius * 7), Math.cos(ATMO.sunRadius * 1.1), cs).pow(3);
      sky.addAssign(view.mul(corona.mul(vec3(1.0, 0.86, 0.62)).mul(1.6)));
      // Moon: a pale disc lit on the sun's side, with darker seas on its face (step 19: a little larger).
      const cm = dot(rd, this.uMoonDir);
      const moonR = 0.019;
      const moonDisc = smoothstep(Math.cos(moonR * 1.08), Math.cos(moonR * 0.92), cm);
      const moonLit = dot(normalize(rd.sub(this.uMoonDir.mul(cm))), this.uSunDir).mul(0.5).add(0.62).clamp(0.12, 1);
      // (Only on the moon's pixels: the seas' noise is worked out there alone.)
      If(moonDisc.greaterThan(0), () => {
        const face = rd.sub(this.uMoonDir).mul(1 / moonR);
        const seas = smoothstep(0.42, 0.62, noise3(face.mul(1.7).add(vec3(3.1, 7.7, 1.3)))).mul(0.3)
          .add(noise3(face.mul(5.3)).mul(0.12));
        sky.addAssign(view.mul(moonDisc.mul(moonLit).mul(float(1).sub(seas)).mul(vec3(0.75, 0.8, 0.9)).mul(1.4)));
      });
      // Stars, fixed to the turning sky, hidden by daylight, by the air near the horizon and by the planet.
      // Step 19: three layers: bright stars with a small glow, a dense field of faint ones (thicker along the band),
      // and the band itself: a faint river of light with darker dust lanes and a few coloured clouds.
      // Stars show in a dark sky, and through a moonlit one once the sun is well down where the camera is. (The star
      // work below runs only on pixels where they can show: not on the planet, not in a bright sky.)
      const skyLum = dot(sky, vec3(0.2126, 0.7152, 0.0722));
      const starVis = max(smoothstep(0.16, 0.01, skyLum), smoothstep(-0.02, -0.2, dot(normalize(ro), this.uSunDir)).mul(0.8)).mul(select(hitsPlanet, float(0), float(1))).mul(open);
      If(starVis.greaterThan(0.001), () => {
        const sd = this.uStarRot.mul(rd);
        const twinkle = (h: N, h2: N): N => sin(this.uTime.mul(h2.mul(3).add(1.5)).add(h.mul(40))).mul(0.15).add(0.9);
        const tint = (h2: N): N => mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.68), h2);
        // Where the band is (a great circle of the star sphere), 0..1.
        const bandN = vec3(0.32, 0.81, -0.49);
        const bd = dot(sd, bandN);
        const band = exp(bd.mul(bd).mul(-1 / (0.17 * 0.17)));
        const cloud = noise3(sd.mul(5)).mul(0.6).add(noise3(sd.mul(13)).mul(0.4));
        const dust = smoothstep(0.52, 0.75, noise3(sd.mul(15).add(vec3(5.2, 1.7, 9.4))).mul(0.65).add(noise3(sd.mul(34)).mul(0.35))).mul(exp(bd.mul(bd).mul(-1 / (0.05 * 0.05))));
        // Bright stars.
        const g1 = sd.mul(150);
        const i1 = floor(g1);
        const h1 = fract(sin(dot(i1, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
        const k1 = fract(sin(dot(i1, vec3(39.346, 11.135, 83.155))).mul(24634.6345));
        const r1 = length(fract(g1).sub(0.5));
        const spot1 = smoothstep(0.2, 0.0, r1).add(smoothstep(0.5, 0.0, r1).pow(3).mul(0.25));
        const star1 = smoothstep(0.991, 1.0, h1).mul(spot1).mul(twinkle(h1, k1)).mul(pow(k1, 3).mul(7).add(0.9));
        // Faint stars, more of them along the band.
        const g2 = sd.mul(470);
        const i2 = floor(g2);
        const h3 = fract(sin(dot(i2, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
        const k3 = fract(sin(dot(i2, vec3(39.346, 11.135, 83.155))).mul(24634.6345));
        const spot2 = smoothstep(0.3, 0.0, length(fract(g2).sub(0.5)));
        const star2 = smoothstep(float(0.975).sub(band.mul(cloud).mul(0.05)), 1.0, h3).mul(spot2).mul(k3.mul(1.1).add(0.2));
        // The band's glow: cool white, warm at its heart, a little rose and teal in its clouds.
        const glowCol = mix(mix(vec3(0.55, 0.62, 0.9), vec3(0.95, 0.82, 0.66), cloud.mul(band)), vec3(0.8, 0.5, 0.62), smoothstep(0.62, 0.8, cloud).mul(0.5));
        const glow = glowCol.mul(band.mul(cloud.mul(0.85).add(0.15)).mul(float(1).sub(dust.mul(0.6))).mul(0.06));
        const starsAll = tint(k1).mul(star1).add(tint(k3).mul(star2)).add(glow);
        sky.addAssign(starsAll.mul(view).mul(starVis));
      });
      return vec4(sky, 1);
    })();
  }

  /** Haze for every lit material (scene.fogNode): colour x transmittance + light scattered in, from the haze table. */
  private hazeNode(): N {
    return Fn(() => {
      const dist = length(positionWorld.sub(this.uCamPos));
      // Inverse of sliceDist: continuous slice coordinate; below the first slice, fade in from the camera.
      const sf = sqrt(dist.div(this.uApFar)).mul(AP_SLICES).sub(1);
      const s0 = clamp(floor(sf), 0, AP_SLICES - 1);
      const s1 = min(s0.add(1), AP_SLICES - 1);
      const k = clamp(sf.sub(s0), 0, 1);
      const local = clamp(screenUV, vec2(0.5 / AP_W, 0.5 / AP_H), vec2(1 - 0.5 / AP_W, 1 - 0.5 / AP_H));
      const at = (s: N): N => {
        const tx = s.mod(AP_COLS);
        const ty = floor(s.div(AP_COLS));
        return texture(this.apTarget.texture, vec2(tx, ty).add(local).div(vec2(AP_COLS, AP_ROWS)));
      };
      const a = mix(at(s0), at(s1), k).toVar();
      // In front of the first slice: scale towards nothing at the camera.
      const near = clamp(sf.add(1), 0, 1);
      const inscatter = a.rgb.mul(near);
      const trans = mix(float(1), a.a, near);
      const hazed = output.rgb.mul(trans).add(inscatter);
      // Step 8: ground mist, analytic along the ray (density exp(-(h - floor) / H), h linear along the ray).
      const R0 = PLANET_RADIUS_M;
      const hc = length(this.uCamPos).sub(R0 + MIST_FLOOR).max(0);
      const hp = length(positionWorld).sub(R0 + MIST_FLOOR).max(0);
      const rc = exp(hc.negate().div(MIST_H)), rp = exp(hp.negate().div(MIST_H));
      const dh = hp.sub(hc);
      const avg = select(dh.abs().greaterThan(0.05), rc.sub(rp).mul(MIST_H).div(dh), rp);
      const depth = avg.mul(dist).mul(MIST_K).mul(mistU.amount);
      const mist = float(1).sub(exp(depth.negate())).min(0.85);
      // Warm where the campfire lights it (falls off over ~16 m), moonlit elsewhere.
      const fd = length(positionWorld.sub(mistU.fire.xyz));
      const warm = vec3(0.32, 0.12, 0.035).mul(mistU.fire.w).mul(smoothstep(16, 1, fd).pow(2));
      const mistCol = mistU.moon.add(warm);
      return vec4(mix(hazed, mistCol, mist), output.a);
    })();
  }

  /** Call each frame before rendering: copies the camera and redraws the tables if anything moved. */
  update(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3, moonDir: THREE.Vector3, timeS: number): void {
    this.uCamPos.value.copy(camera.position);
    this.uCamWorld.value.copy(camera.matrixWorld);
    this.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.uSunDir.value.copy(sunDir);
    this.uMoonDir.value.copy(moonDir);
    this.uApFar.value = camera.far;
    this.uTime.value = timeS;
    const camUp = camera.position.length();
    const sinEl = camUp > 0 ? camera.position.dot(sunDir) / camUp : 1;
    const k = Math.min(1, Math.max(0, (sinEl - 0.02) / (0.21 - 0.02)));
    this.uLowSun.value = 1 - k * k * (3 - 2 * k);

    // Redraw the tables only when the camera or the sun/moon changed.
    const l = this.last;
    let changed = this.dirty;
    const e = camera.matrixWorld.elements;
    for (let i = 0; i < 16; i++) if (l[i] !== e[i]) { l[i] = e[i]; changed = true; }
    const vals = [this.uLowSun.value, sunDir.x, sunDir.y, sunDir.z, moonDir.x, moonDir.y, moonDir.z, camera.far, camera.projectionMatrix.elements[0]];
    // Step 19: the sun and moon creep across the sky all day; the tables follow them in small steps (about a quarter
    // of a degree, a few redraws a second) instead of every frame. The disc, moon and stars are drawn per pixel and
    // stay smooth. Anything else that changed redraws at once.
    let bodies = false;
    for (let i = 0; i < vals.length; i++) {
      if (l[16 + i] === vals[i]) continue;
      if (i <= 6 && Math.abs(l[16 + i] - vals[i]) < 0.004) continue;
      if (i <= 6) bodies = true;
      else { l[16 + i] = vals[i]; changed = true; }
    }
    if (bodies || changed) for (let i = 0; i <= 6; i++) l[16 + i] = vals[i];
    changed ||= bodies;
    const size = renderer.getDrawingBufferSize(this.sizeTmp);
    const w = Math.max(16, Math.round(size.x * SKY_SCALE));
    const h = Math.max(16, Math.round(size.y * SKY_SCALE));
    if (this.skyTarget.width !== w || this.skyTarget.height !== h) {
      this.skyTarget.setSize(w, h);
      changed = true;
    }
    this.dirty = false;
    if (!changed) return;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.skyTarget);
    this.skyQuad.render(renderer);
    renderer.setRenderTarget(this.apTarget);
    this.apQuad.render(renderer);
    renderer.setRenderTarget(this.envTarget);
    this.envQuad.render(renderer);
    renderer.setRenderTarget(prev);
  }
}

