/**
 * Step 220: the rainbow after a thunderstorm (step 156's was a flat arch that turned with the camera).
 *
 * It stands in one place, in the sunlit edge of the storm's rain, and keeps that place and direction until it fades;
 * the next one stands somewhere else. As a real one it leans back with the height of the sun, has red outside and violet
 * inside, a brighter sky within, a faint second bow with its colours the other way round, and is seen only with the sun
 * more or less behind you: from the far side there is nothing. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { seaTime } from './sea';
import { CUTOUT_LAYER } from './trees';
import { depthIn, type FrontNow } from './weatherLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { cameraPosition, cubeTexture, dot, exp, float, length, max, mix, normalize, positionGeometry, positionWorld, sin, smoothstep, uniform, vec3, vec4 } = TSL as any;

/** The bow's outer (red) edge from its middle (m), and how far that middle lies under the ground: less than half a circle shows. */
export const BOW_M = 38, SUNK_M = 10;
/** The parts, as shares of BOW_M: the bow, the dark gap, the second bow. (True to nature: 40.5-42.4 and 50.4-53.5 degrees.) */
const IN = 0.92, OUT = 1, IN2 = 1.2, OUT2 = 1.31;
/** How far out from the storm's middle it stands (share of the front's radius). */
const EDGE = 0.62;
/** It leans back as the sun climbs, up to this (radians). */
const LEAN = 0.5;
/** Seconds to come or go, and from one to the next. */
const FADE_S = 7, REST_S = 20;
/** It goes once the sun has moved this far round (cosine of the angle), or the player this far away (m). */
const TURNED = Math.cos(0.6), LEFT_M = 260;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** How good the sun is for a rainbow (0..1): up, but not high. `up`: sine of its height. */
export const bowSun = (up: number): number => clamp01((up - 0.06) / 0.12) * clamp01((0.92 - up) / 0.2);

/** How much of a rainbow this much storm allows at a place this deep in it: in its rain's edge, gone once the storm has left it behind. */
export const bowRain = (depth: number): number => clamp01((depth + 0.75) / 0.4) * clamp01((1.05 - depth) / 0.2);

/** Where a storm's rainbow stands (`at`, unit) and which way it faces (`face`, unit, towards the sun): on the side behind the storm that the sun shines on. */
export function bowPlace(f: FrontNow, sun: THREE.Vector3, at = new THREE.Vector3(), face = new THREE.Vector3()): { at: THREE.Vector3; face: THREE.Vector3 } {
  at.fromArray(f.dir);
  face.copy(sun).addScaledVector(at, -sun.dot(at)).normalize();
  const side = face.clone().addScaledVector(new THREE.Vector3().fromArray(f.way), -0.8);
  if (side.lengthSq() < 0.05) side.copy(face);
  at.addScaledVector(side.normalize(), Math.tan((f.radiusM * EDGE) / PLANET_RADIUS_M)).normalize();
  const up = Math.min(1, Math.max(0, sun.dot(at)));
  face.copy(sun).addScaledVector(at, -sun.dot(at)).normalize();
  const lean = Math.min(LEAN, Math.asin(up));
  face.multiplyScalar(Math.cos(lean)).addScaledVector(at, Math.sin(lean));
  return { at, face };
}

export interface BowHooks {
  /** The ground's height above the sea (m) at a unit direction. */
  ground(x: number, y: number, z: number): number;
  /** How much of a front's fall is rain at a unit direction (0..1). */
  rain(d: THREE.Vector3): number;
}

export class RainbowView {
  readonly mesh: THREE.Mesh;
  private readonly uOn = uniform(0);
  private readonly uFace = uniform(new THREE.Vector3(0, 0, 1));
  private readonly uSun = uniform(new THREE.Color(1, 1, 1));
  private readonly at = new THREE.Vector3(0, 1, 0);
  private readonly face = new THREE.Vector3();
  /** How far it has come (0..1), and the seconds until the next may. */
  private k = 0;
  private rest = 0;
  private atOnce = false;
  private stands = false;
  private rain = 1;
  private readonly tmp = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(private readonly h: BowHooks, heights: THREE.CubeTexture) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.name = 'rainbow';
    m.fog = false;
    // Light added to the picture, over a thin veil of mist (alpha: how much of what is behind it the mist takes away).
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
    const r: N = length(positionGeometry.xy).div(BOW_M);
    const bell = (x: N, c: number, w: number): N => exp(x.sub(c).div(w).pow(2).negate());
    /** The colours across a bow, 0 its violet edge .. 1 its red one: they run into each other, as the sun is a disc. */
    const colours = (x: N): N => vec3(
      bell(x, 0.78, 0.25).add(bell(x, 0.04, 0.16).mul(0.32)),
      bell(x, 0.53, 0.25).mul(0.86),
      bell(x, 0.24, 0.23).mul(0.92),
    ).add(bell(x, 0.5, 0.3).mul(0.14));
    const first = colours(r.sub(IN).div(OUT - IN));
    const second = colours(float(OUT2).sub(r).div(OUT2 - IN2)).mul(0.17);
    // The sky inside is brighter (light sent back at every smaller angle), and darkest between the two bows.
    const inside = smoothstep(IN + 0.03, IN - 0.03, r).mul(exp(r.sub(IN).mul(7)).min(1));
    const between = smoothstep(OUT - 0.01, OUT + 0.05, r).mul(smoothstep(IN2 + 0.05, IN2 - 0.03, r));
    // Showers: some of it is stronger than the rest, slowly changing as the rain drifts through.
    const p: N = positionWorld, t = seaTime.mul(0.12);
    const drift = sin(p.x.mul(0.075).add(sin(p.y.mul(0.06).add(t)).mul(1.6))).mul(sin(p.z.mul(0.07).sub(t).add(sin(p.x.mul(0.05)).mul(1.4))));
    const showers = drift.mul(0.22).add(0.78);
    // It melts into the mist over the ground, hills and water, and thins out as the camera comes near.
    const above = length(p).sub(PLANET_RADIUS_M).sub(max(cubeTexture(heights, normalize(p)).level(0).r, 0));
    const feet = smoothstep(0.5, 11, above);
    const eye = cameraPosition.sub(p), far = length(eye);
    // Only with the sun behind you.
    const seen = smoothstep(0.12, 0.55, dot(eye.div(far), this.uFace));
    const rim = smoothstep(0.55, 0.8, r).mul(smoothstep(1.38, 1.3, r));
    const all = this.uOn.mul(feet).mul(seen).mul(showers).mul(smoothstep(8, 95, far)).mul(rim);
    const light = first.add(second).mul(0.25).add(vec3(inside.mul(0.07)));
    m.colorNode = vec4(light.mul(this.uSun).mul(all), mix(float(0), float(1), first.y.mul(0.16).add(first.x.mul(0.08)).add(inside.mul(0.05)).add(between.mul(0.1))).mul(all));
    const low = Math.asin(SUNK_M / BOW_M) - 0.35;
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(BOW_M * 0.55, BOW_M * 1.38, 72, 1, low, Math.PI - 2 * low), m);
    this.mesh.name = 'rainbow';
    this.mesh.renderOrder = 7;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // (Not in the depth picture: haze, clouds and soft shading would take it for something solid.)
    this.mesh.layers.set(CUTOUT_LAYER);
  }

  /** Per frame: the storms, the spot looked at (unit), the camera and the sun (unit). */
  update(storms: readonly FrontNow[], focus: THREE.Vector3, camera: THREE.Vector3, sun: THREE.Vector3, dt: number): void {
    if (!this.stands) {
      this.rest -= dt;
      if (this.rest <= 0 && storms.length) this.stand(storms, focus, sun);
    }
    const want = this.stands ? this.wanted(storms, focus, sun) : 0;
    this.k = want > this.k ? Math.min(want, this.k + dt / FADE_S) : Math.max(want, this.k - dt / FADE_S);
    if (this.stands && this.k <= 0 && want <= 0) {
      this.stands = false;
      this.rest = REST_S;
    }
    // Not from the planet view.
    const high = 1 - clamp01((camera.length() - PLANET_RADIUS_M - 260) / 120);
    this.uOn.value = this.k * this.k * (3 - 2 * this.k) * high;
    this.mesh.visible = this.uOn.value > 0.005;
    // Low sun: golden and dimmer, as the light on the land is.
    const up = clamp01(sun.dot(this.at) / 0.45), light = 0.25 + 0.75 * up * up;
    this.uSun.value.setRGB(light, light * (0.8 + 0.2 * up), light * (0.6 + 0.4 * up));
  }

  private wanted(storms: readonly FrontNow[], focus: THREE.Vector3, sun: THREE.Vector3): number {
    const at = this.at.toArray();
    let rain = 0;
    for (const f of storms) rain = Math.max(rain, bowRain(depthIn(f, at)) * clamp01((f.storm - 0.35) / 0.4));
    const now = this.tmp.copy(sun).addScaledVector(this.at, -sun.dot(this.at)).normalize();
    const was = this.side.copy(this.face).addScaledVector(this.at, -this.face.dot(this.at)).normalize();
    if (now.dot(was) < TURNED || focus.dot(this.at) < Math.cos(LEFT_M / PLANET_RADIUS_M)) return 0;
    return rain * this.rain * bowSun(sun.dot(this.at));
  }

  /** Puts it up in the storm nearest the spot looked at, if sun and rain are right there. */
  private stand(storms: readonly FrontNow[], focus: THREE.Vector3, sun: THREE.Vector3): void {
    const look = focus.toArray();
    bowPlace(storms.reduce((a, b) => (depthIn(a, look) >= depthIn(b, look) ? a : b)), sun, this.at, this.face);
    this.rain = this.h.rain(this.at);
    if (this.wanted(storms, focus, sun) < 0.05) return;
    this.stands = true;
    if (this.atOnce) this.k = 1;
    this.atOnce = false;
    this.uFace.value.copy(this.face);
    const side = this.side.crossVectors(this.at, this.face).normalize(), up = this.up.crossVectors(this.face, side);
    const foot = PLANET_RADIUS_M + Math.max(0, this.h.ground(this.at.x, this.at.y, this.at.z)) - SUNK_M;
    this.mesh.matrix.makeBasis(side, up, this.face).setPosition(this.tmp.copy(this.at).multiplyScalar(foot));
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  /** Tools: the right one for now, at once. */
  now(): void {
    this.stands = false;
    this.rest = this.k = 0;
    this.atOnce = true;
  }

  /** How strong it is, where it stands and which way it faces (tools, tests). */
  get info(): { on: number; at: number[]; face: number[] } {
    return { on: this.uOn.value, at: this.at.toArray(), face: this.face.toArray() };
  }
}
