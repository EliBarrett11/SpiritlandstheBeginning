/**
 * Stonecrown's rare event, the hailstorm (step 292): white stones drive down, bounce on the rock and lie there, while
 * the cloud sinks so low (cloudU.low) that the peaks stand out above it. This is the hail near the camera: the graphics
 * card moves every stone, each falling, bouncing twice and starting again somewhere else. Looks only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { AirBox, airMaterial, cards } from './airFx';
import { seaTime } from './sea';
import { R } from './terrainMath';
import { fallAt } from './weather';
import { shareAt } from './weatherKinds';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, attribute, cameraPosition, cos, cross, cubeTexture, float, floor, fract, length, max, mix, normalize, positionGeometry, sin, smoothstep, step, uniform, varying, vec2, vec4 } = TSL as any;

export const STONES = 5200;
/** They fall from this high (m) in this long (s); then two bounces, this long and this high. */
export const FALL = { high: 25, s: 1.15, one: 0.62, two: 0.34, oneM: 0.95, twoM: 0.28 } as const;
/** One stone's whole round (s), its lying still and melting away included. */
export const ROUND_S = FALL.s + FALL.one + FALL.two + 0.7;

/** How high above the ground a stone is `t` seconds into its round (the shader's own sums, for the tests). */
export function stoneHigh(t: number): number {
  if (t < FALL.s) return FALL.high * (1 - t / FALL.s);
  const a = (t - FALL.s) / FALL.one, b = (t - FALL.s - FALL.one) / FALL.two;
  return a < 1 ? 4 * FALL.oneM * a * (1 - a) : b < 1 ? 4 * FALL.twoM * b * (1 - b) : 0;
}

export class HailView {
  readonly mesh: THREE.Mesh;
  amount = 1;
  private readonly box = new AirBox();
  private readonly uWind = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uLight = uniform(new THREE.Color(1, 1, 1));
  private readonly uAlpha = uniform(0);

  constructor(private readonly ground: (x: number, y: number, z: number) => number, heights: THREE.CubeTexture) {
    const g = cards(STONES), m = airMaterial('hail');
    const s: N = attribute('seed', 'vec4');
    const turn = seaTime.div(ROUND_S).add(s.z.mul(31)), round = floor(turn), t = fract(turn).mul(ROUND_S);
    // (A new place for every fall.)
    const at = fract(s.xy.add(fract(sin(round.mul(vec2(12.9898, 78.233)).add(s.w.mul(91))).mul(43758.5453))));
    const { e, foot } = this.box.spot(at);
    const up = normalize(foot), h = max(cubeTexture(heights, up).level(0).r, 0);
    const w = normalize(this.uWind.sub(up.mul(up.dot(this.uWind)))), side = cross(up, w);
    const a = t.sub(FALL.s).div(FALL.one).clamp(0, 1), b = t.sub(FALL.s + FALL.one).div(FALL.two).clamp(0, 1), down = t.div(FALL.s).clamp(0, 1);
    const falling = step(t, FALL.s);
    const high = down.oneMinus().mul(FALL.high).add(a.mul(a.oneMinus()).mul(4 * FALL.oneM).mul(s.w.mul(0.9).add(0.45))).add(b.mul(b.oneMinus()).mul(4 * FALL.twoM));
    // It comes in on the wind and hops away to some side, mostly downwind.
    const away = s.w.mul(40).add(s.x.mul(17)), hop = a.mul(0.75).add(b.mul(0.25));
    const p0 = up.mul(h.add(R).add(high).add(0.05)).sub(w.mul(down.oneMinus().mul(7.5)))
      .add(w.mul(cos(away).mul(0.6).add(0.35)).add(side.mul(sin(away).mul(0.6))).mul(hop));
    const dist = length(p0.sub(cameraPosition));
    const view = normalize(cameraPosition.sub(p0));
    const fly = normalize(up.mul(-FALL.high).add(w.mul(7.5)));
    const size = max(s.w.mul(s.w).mul(0.075).add(0.05), dist.mul(0.0013));
    // A round stone; while it falls, with a faint short trail behind it.
    const along = normalize(mix(cross(view, side), fly, falling)), across = normalize(cross(along, view));
    const long = mix(size, size.mul(3).add(0.2), falling);
    m.positionNode = p0.add(across.mul(positionGeometry.x.mul(size))).add(along.mul(positionGeometry.y.sub(0.5).mul(long)));
    const edge = smoothstep(0.5, 0.4, max(abs(e.x), abs(e.y)));
    const melt = smoothstep(ROUND_S, ROUND_S - 0.45, t);
    const k = varying(fallAt(p0).mul(shareAt(up, h).stone).mul(edge).mul(melt).mul(smoothstep(1.5, 4, dist)).mul(mix(float(1), float(0.85), falling)).mul(this.uAlpha));
    const c: N = varying(vec2(positionGeometry.x, positionGeometry.y.sub(0.5)).mul(2));
    // (Measured in stones: the stone is at the front end of its card, the trail thins out behind it.)
    const ratio = varying(long.div(size)), back = ratio.sub(1).sub(c.y.mul(ratio));
    const r = length(vec2(c.x, back));
    const trail = smoothstep(1, 0.2, abs(c.x)).mul(smoothstep(0, 0.6, back)).mul(smoothstep(ratio.mul(2).sub(1), 0, back)).mul(0.2);
    // (Lit from above: a stone, not a dot.)
    m.colorNode = vec4(this.uLight.mul(c.y.mul(0.14).add(0.9)), max(smoothstep(1, 0.72, r), trail).mul(k));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = m.name;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** `hail`: how much of a hailstorm is over the place looked at (0..1). */
  update(focus: THREE.Vector3, altitude: number, hail: number, wind: THREE.Vector3, light: number): void {
    const near = 1 - Math.min(1, Math.max(0, (altitude - 80) / 50));
    this.mesh.visible = hail > 0.02 && near > 0 && this.amount > 0;
    if (!this.mesh.visible) return this.box.stop();
    this.uWind.value.copy(wind);
    this.box.move(focus, this.ground(focus.x, focus.y, focus.z), Math.min(110, Math.max(26, altitude * 1.6)), 1);
    this.uAlpha.value = near * Math.min(1, hail * 1.3);
    this.uLight.value.setRGB(0.07 + 0.93 * light, 0.085 + 0.95 * light, 0.12 + 1.0 * light);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(STONES * this.amount);
  }
}
