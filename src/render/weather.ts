import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { WEATHER } from '../sim/weather';
import { CLOUD_RIM, DRY_M, MELT_M, RAIN_CORE, RAIN_DEPTH, SNOW_LEAD_M, WALL_DEPTH, type FrontNow } from './weatherLook';
import * as shared from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, clamp, dot, float, floor, fract, length, max, mix, normalize, positionWorld, sin, smoothstep, sqrt, step, vec2, vec3 } = TSL as any;
const { uniform } = shared as any;

/**
 * Step 100 (weather step 1): what a front does to the light and the wind, for every shader.
 *
 * Each front is worked out from a few plain uniforms, not a texture: the lights of every material read it, and the
 * people's skin already uses all 16 textures a shader may have. (Plain uniforms rather than a uniform array, which
 * would take one of the few buffers a shader may bind.)
 *
 * Per front: xyz and w such that dot(up, xyz) + w is 1 at its centre and 0 at its rim (weatherLook.ts depthIn), and
 * its strength.
 */
const fronts = Array.from({ length: WEATHER.most }, () => ({
  disc: uniform(new THREE.Vector4(0, 0, 0, -10)),
  /** Step 101: x strength, y gaps in the cloud, z the cloud's thickness (step 109: thin over desert), w what it leaves on the land (1; fades at its end). */
  what: uniform(new THREE.Vector4()),
  /** The way it travels and the direction across it (times the planet's radius: metres); w: its rain's radius, 1 if it rains. */
  way: uniform(new THREE.Vector4()),
  side: uniform(new THREE.Vector4()),
}));
/** Step 101: the grey sky a puddle mirrors under a front (radiance). */
export const uGreySky = uniform(new THREE.Color(0.4, 0.43, 0.47));
/**
 * Step 109: what the terrain looked at makes of a front: x rain, y snow (the shares its things get wet or white: things
 * that cannot read the terrain map themselves), z how much harder than usual its fronts blow.
 */
export const uHere = uniform(new THREE.Vector3(1, 0, 1));
/** Step 109: 1 while the match has weather: the terrains' moods between fronts (drifting snow, waves in the grass). */
export const uMood = uniform(0);
/** Step 110: the colour of what settles on things where the camera looks: snow, or the Ashlands' ash. */
export const uDust = uniform(new THREE.Color(0.72, 0.74, 0.77));
/** Step 110: shadows of the fast, high cloud over Stonecrown between fronts (0..1). */
export const uHighCloud = uniform(0);
/**
 * Step 156: lightning's light: xyz where in the sky it flashes (unit direction), w how bright it is now (0 most of the
 * time). It lights the land under it (lighting.ts) and the cloud from inside (clouds.ts).
 */
export const uFlash = uniform(new THREE.Vector4(0, 1, 0, 0));
/** The flash's colour: a cold white, red inside an ash storm, violet in dry lightning. */
export const FLASH = [0.78, 0.88, 1.2] as const, RED_FLASH = [0.62, 0.05, 0.018] as const, DRY_FLASH = [0.95, 0.72, 1.25] as const;
export const uFlashTint = uniform(new THREE.Color(...FLASH));
/** The flash's light on the ground at a world position: whole within 25 m, gone by 130 m. */
export const flashLight = (p: N): N => uFlashTint.mul(uFlash.w.mul(smoothstep(Math.cos(130 / PLANET_RADIUS_M), Math.cos(25 / PLANET_RADIUS_M), dot(normalize(p), uFlash.xyz))));
/** The same inside the cloud at a world position. */
export function flashInCloud(p: N): N {
  const d = length(p.sub(uFlash.xyz.mul(PLANET_RADIUS_M + 52))).div(13).toVar();
  // (In an ash storm it stays round the stroke: the rest of the cloud is black.)
  return uFlashTint.mul(uFlash.w.div(d.mul(d).mul(d.mul(d).mul(uSoot.max(uDry)).mul(0.8).add(1)).add(1)));
}
/** Step 156: a thunderstorm's cloud counts for this much more than a whole one: darker below, and how clouds.ts knows it. */
export const STORM_MORE = 0.08;

/** Step 281: the orange light under a wall of sand: xyz and w as a front's disc (1 at its centre, 0 at its rim); and how much. */
const uWallDisc = uniform(new THREE.Vector4(0, 0, 0, -10));
const uWall = uniform(0);
const wallHere = (): N => smoothstep(WALL_DEPTH[0], WALL_DEPTH[1], dot(normalize(positionWorld), uWallDisc.xyz).add(uWallDisc.w)).mul(uWall);
const WALL_SUN = [1.0, 0.56, 0.24] as const, WALL_SKY = [1.02, 0.66, 0.36] as const;
/** The wall whose light it is (null: none), and how much of its orange there is (0..1). */
export function setWallLight(f: FrontNow | null, much: number): void {
  uWall.value = f ? much : 0;
  if (!f) return;
  const c = Math.cos(f.radiusM / PLANET_RADIUS_M), i = 1 / (1 - c);
  uWallDisc.value.set(f.dir[0] * i, f.dir[1] * i, f.dir[2] * i, -c * i);
}
/** The ash storm (or the dry lightning) nearest the camera: its disc (as uWallDisc) and how much of one it is (0..1); its light is dim and rusty (or dim and violet: step 289). */
const uSootDisc = uniform(new THREE.Vector4(0, 0, 0, -10));
export const uSoot = uniform(0);
const underDisc = (up: N): N => smoothstep(-0.35, 0.05, dot(up, uSootDisc.xyz).add(uSootDisc.w));
export const sootOver = (up: N): N => underDisc(up).mul(uSoot);
/** Dry lightning alone (its cloud is dark violet, by night too), and its share over a direction. */
export const uDry = uniform(0);
export const dryOver = (up: N): N => underDisc(up).mul(uDry);
export const uGloom = uniform(0);
const SOOT_SUN = [0.9, 0.5, 0.32] as const, SOOT_SKY = [1.0, 0.66, 0.5] as const, DRY_SUN = [0.4, 0.36, 0.48] as const, DRY_SKY = [0.4, 0.38, 0.5] as const;
const uGloomSun = uniform(new THREE.Vector3(...SOOT_SUN)), uGloomSky = uniform(new THREE.Vector3(...SOOT_SKY));
/** (`light`, 0 by night .. 1 by day: under dry lightning the night is no darker than under any cloud.) */
export function setSoot(fronts: readonly FrontNow[], camera: THREE.Vector3, light = 1): void {
  let best: FrontNow | null = null, most = 0.01;
  const l = camera.length() || 1;
  for (const f of fronts) {
    const k = Math.max(f.soot, f.dry) * Math.min(1, Math.max(0, (f.dir[0] * camera.x + f.dir[1] * camera.y + f.dir[2] * camera.z) / l + 0.6));
    if (k > most) { most = k; best = f; }
  }
  const dry = !!best && best.dry > best.soot;
  uSoot.value = best && !dry ? best.soot : 0;
  uDry.value = best && dry ? best.dry : 0;
  uGloom.value = best ? (dry ? best.dry * light : best.soot) : 0;
  uGloomSun.value.set(...(dry ? DRY_SUN : SOOT_SUN));
  uGloomSky.value.set(...(dry ? DRY_SKY : SOOT_SKY));
  if (!best) return;
  const c = Math.cos(best.radiusM / PLANET_RADIUS_M), i = 1 / (1 - c);
  uSootDisc.value.set(best.dir[0] * i, best.dir[1] * i, best.dir[2] * i, -c * i);
}
/** Step 281: the colour of the grey sky over a camera below the cloud: brown inside a wall of sand. */
export const uGreyTint = uniform(new THREE.Vector3(0.62, 0.68, 0.76));
export const GREY_TINT = [0.62, 0.68, 0.76] as const, WALL_TINT = [1.0, 0.6, 0.3] as const, SOOT_TINT = [0.44, 0.2, 0.12] as const, WHITE_TINT = [0.86, 0.93, 1.02] as const, DRY_TINT = [0.21, 0.2, 0.32] as const;

/** The wind (unit). */
export const uWindDir = uniform(new THREE.Vector3(1, 0, 0));
/** How far the ragged cloud edges have drifted (m, world). */
const uDrift = uniform(new THREE.Vector3());
/** Cloud over the camera while it is below the cloud (0..1): greys the sky and hides the sun, moon and stars. */
export const uOvercast = uniform(0);

/** Broken cloud: -1..1, features of roughly 10 to 40 m. */
function ragged(p: N): N {
  const q = p.sub(uDrift);
  const a = sin(q.x.mul(0.11).add(sin(q.y.mul(0.07)).mul(1.7))).mul(sin(q.z.mul(0.12).add(sin(q.x.mul(0.05)).mul(2.1)))).add(sin(q.y.mul(0.1).add(q.z.mul(0.04))).mul(0.5));
  const b = sin(q.x.mul(0.31).add(q.y.mul(0.23))).mul(sin(q.z.mul(0.29).sub(q.y.mul(0.19)).add(1.3)));
  return a.mul(0.55).add(b.mul(0.2));
}

/** Cloud cover (0..1) over a world position. */
export function cloudCover(p: N, rag: N = ragged(p)): N {
  const up = normalize(p);
  const edge = rag.mul(0.28);
  // Step 101: showers: holes in the cloud where the sun breaks through.
  const hole = smoothstep(0.12, 0.42, rag);
  let c: N = float(0);
  for (const f of fronts) c = max(c, smoothstep(CLOUD_RIM[0], CLOUD_RIM[1], dot(up, f.disc.xyz).add(f.disc.w).add(edge)).mul(f.what.z).mul(float(1).sub(hole.mul(f.what.y))));
  return c;
}

/** The cover over the point being lit (one shared node, so a material works it out once for all its lights). */
const ragHere: N = ragged(positionWorld);
const coverHere: N = cloudCover(positionWorld, ragHere);
const gloomHere: N = underDisc(normalize(positionWorld)).mul(uGloom);
/** (The high cloud's shadows are the same broken pattern, so they cost next to nothing.) */
const highHere: N = smoothstep(0.02, 0.4, ragHere).mul(uHighCloud).mul(0.45);

/** Sunlight left under full cloud (dim and cool), moonlight, and the light of the sky itself. */
const SUN_LEFT = [0.16, 0.19, 0.24] as const;
const MOON_LEFT = 0.6;
const SKY_LEFT = [0.6, 0.65, 0.74] as const;

/** What the cloud leaves of the sunlight, the moonlight and the skylight at the point being lit (factors). */
export const sunShade = (): N => mix(vec3(1), vec3(...SUN_LEFT), coverHere).mul(float(1).sub(highHere)).mul(mix(vec3(1), vec3(...WALL_SUN), wallHere())).mul(mix(vec3(1), uGloomSun, gloomHere));
export const moonShade = (): N => mix(vec3(1), vec3(MOON_LEFT), coverHere);
export const skyShade = (): N => mix(vec3(1), vec3(...SKY_LEFT), coverHere).mul(mix(vec3(1), vec3(...WALL_SKY), wallHere())).mul(mix(vec3(1), uGloomSky, gloomHere));

/** Step 156: under cloud there is more of the night's soft light, making up for the moon it hides: a storm by night stays readable. */
export const nightUnderCloud = (): N => coverHere.mul(0.9).add(1);

/** How much harder the wind blows at a world position (1 = as on a clear day): it rises ahead of the cloud. */
export function windBoost(p: N): N {
  const up = normalize(p);
  let w: N = float(0);
  for (const f of fronts) w = max(w, smoothstep(-0.7, 0.4, dot(up, f.disc.xyz).add(f.disc.w)).mul(f.what.x));
  return w.mul(uHere.z.mul(1.4)).add(1);
}

/** Step 101: how much falls (rain, snow or blowing sand, by the terrain: weatherKinds.ts) at a world position, 0..1. */
export function fallAt(p: N): N {
  const up = normalize(p);
  let r: N = float(0);
  for (const f of fronts) r = max(r, smoothstep(RAIN_DEPTH[0], RAIN_DEPTH[1], dot(up, f.disc.xyz).add(f.disc.w)).mul(smoothstep(0.3, 0.7, f.what.x)));
  return r;
}

/** Step 293: how much higher the sea runs in a squall (0..1, for the front nearest the camera). */
export const uSquall = uniform(0);
/** Step 101: rough water under a front, 0..1 (rain or not); more than 1 in a squall. */
export function roughSea(p: N): N {
  const up = normalize(p);
  let r: N = float(0);
  for (const f of fronts) r = max(r, smoothstep(-0.15, 0.6, dot(up, f.disc.xyz).add(f.disc.w)).mul(f.what.x));
  return r.mul(uSquall.mul(0.7).add(1));
}

/**
 * Step 101: how wet rain would have left things at a world position (weatherLook.ts wetAt), 0..1 (x), and step 109: how
 * much snow would lie there (snowAt; y): it takes longer to settle, and to melt.
 */
export function trail(p: N): N {
  const up = normalize(p);
  let w: N = vec2(0);
  for (const f of fronts) {
    // (x: metres over the ground, near enough: weatherLook.ts arc.)
    const r = f.way.w, x0 = dot(up, f.way.xyz), y = dot(up, f.side.xyz), q = x0.mul(x0).div(PLANET_RADIUS_M ** 2);
    const x = x0.mul(q.mul(q.mul(0.075).add(1 / 6)).add(1));
    const half = sqrt(max(r.mul(r).sub(y.mul(y)), 0));
    const come = smoothstep(half.sub(12), half, x).oneMinus();
    const settle = smoothstep(half.sub(SNOW_LEAD_M), half, x).oneMinus();
    const dry = clamp(x.add(half).add(vec2(DRY_M, MELT_M)).div(vec2(DRY_M, MELT_M)), 0, 1);
    const across = smoothstep(r.mul(0.85), r.add(0.01), abs(y)).oneMinus();
    // (disc: the near side of the planet only.)
    w = max(w, vec2(come, settle).mul(dry).mul(across).mul(f.what.w).mul(step(0, dot(up, f.disc.xyz))));
  }
  return w;
}
const leftHere: N = trail(positionWorld);
const wetHere: N = leftHere.x.mul(uHere.x);
/** Step 109: a dusting of snow (step 110: or ash) on what faces up (`facing`: how much, 0..1). */
export const dusted = (c: N, facing: N): N => mix(c, uDust, leftHere.y.mul(uHere.y).mul(smoothstep(0.55, 0.9, facing)).mul(0.62));
export const DUST = [0.72, 0.74, 0.77] as const;
export const ASH_DUST = [0.165, 0.155, 0.143] as const;
/** Wet things: darker and shinier (`k`: how much of it this material takes). */
export const wetColour = (c: N, k = 0.3): N => c.mul(float(1).sub(wetHere.mul(k)));
export const wetRough = (r: N, to = 0.38): N => mix(r, float(to), wetHere.mul(0.75));

/**
 * Step 101: rain rings on water or wet ground: the slope (world vector) they give the surface. One drop at a time in
 * each cell of a lattice, its ring growing and fading; `time` in seconds.
 */
export function rainRings(p: N, time: N): N {
  const ring = (size: number, shift: number): N => {
    const q = p.div(size).add(shift);
    const cell = floor(q);
    const h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
    const t = time.mul(1.3).add(h.mul(17));
    const age = fract(t);
    // A new place for every drop.
    const g = fract(sin(dot(cell, vec3(39.346, 11.135, 83.155)).add(floor(t).mul(7.13))).mul(vec3(24634.6, 15731.7, 7892.2)));
    const d = fract(q).sub(g.mul(0.4).add(0.3));
    const r = length(d);
    const front = r.sub(age.mul(0.3));
    const wave = sin(front.mul(42)).mul(smoothstep(0.075, 0.0, abs(front))).mul(age.oneMinus());
    return d.div(max(r, 1e-3)).mul(wave);
  };
  return ring(0.55, 0).add(ring(0.8, 3.7));
}

/** Step 109: smooth noise, 0..1. */
export function softNoise(p: N): N {
  const i = floor(p).toVar(), f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const h = (x: number, y: number, z: number): N => fract(sin(dot(i.add(vec3(x, y, z)), vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
  const z0 = mix(mix(h(0, 0, 0), h(1, 0, 0), u.x), mix(h(0, 1, 0), h(1, 1, 0), u.x), u.y);
  const z1 = mix(mix(h(0, 0, 1), h(1, 0, 1), u.x), mix(h(0, 1, 1), h(1, 1, 1), u.x), u.y);
  return mix(z0, z1, u.z);
}

/** Step 109: thin snakes of sand or snow running over the ground with the wind, 0..1 (`speed` m/s, `time` s). */
export function streams(p: N, time: N, speed: number): N {
  const up = normalize(p);
  const w = normalize(uWindDir.sub(up.mul(dot(up, uWindDir))));
  const long = dot(p, w).sub(time.mul(speed)), rest = p.sub(w.mul(dot(p, w)));
  // (Noise pulled out along the wind; it bends a little as it goes.)
  const bend = sin(long.mul(0.21)).mul(0.5);
  const a = softNoise(rest.mul(1.3).add(w.mul(long.mul(0.05))).add(bend));
  const b = softNoise(rest.mul(0.17).add(w.mul(long.mul(0.045))).add(7.3));
  return smoothstep(0.42, 0.85, a).mul(smoothstep(0.35, 0.65, b));
}

/** Step 109: slow waves through Goldgrass's tall grass, 0..1 (0 in a trough). */
export function grassWave(p: N, time: N): N {
  const x = dot(p, uWindDir);
  const wob = sin(p.y.mul(0.06).add(p.z.mul(0.045))).mul(1.6).add(sin(p.x.mul(0.05).sub(p.y.mul(0.03))).mul(1.2));
  const s = sin(x.mul(0.2).add(wob).sub(time.mul(0.95))).mul(0.5).add(0.5);
  return s.mul(s).mul(uMood);
}

/** Per frame: the fronts now, the wind (unit), and how far (m) the cloud's edges and gaps drift with it. */
export function setFronts(now: readonly FrontNow[], wind: THREE.Vector3, driftM: number): void {
  for (let k = 0; k < fronts.length; k++) {
    const f = now[k], u = fronts[k];
    if (!f || (f.strength <= 0 && f.wet <= 0)) {
      u.disc.value.set(0, 0, 0, -10);
      u.what.value.set(0, 0, 0, 0);
      u.way.value.set(0, 0, 0, 0);
      u.side.value.set(0, 0, 0, 0);
      continue;
    }
    const c = Math.cos(f.radiusM / PLANET_RADIUS_M), i = 1 / (1 - c);
    u.disc.value.set(f.dir[0] * i, f.dir[1] * i, f.dir[2] * i, -c * i);
    u.what.value.set(f.strength, f.gaps, f.strength * f.cloud * (1 + STORM_MORE * Math.max(f.storm, f.soot, 0.62 * f.pour, 0.85 * f.dry, 0.45 * f.squall)), f.wet);
    const R = PLANET_RADIUS_M, [a, b] = [f.way, f.dir];
    u.way.value.set(a[0] * R, a[1] * R, a[2] * R, f.radiusM * RAIN_CORE);
    u.side.value.set((a[1] * b[2] - a[2] * b[1]) * R, (a[2] * b[0] - a[0] * b[2]) * R, (a[0] * b[1] - a[1] * b[0]) * R, 0);
  }
  uWindDir.value.copy(wind);
  uDrift.value.addScaledVector(wind, driftM);
}
