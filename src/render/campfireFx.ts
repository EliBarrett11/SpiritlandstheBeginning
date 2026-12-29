/**
 * Step 8: the campfires' and the Spirit Circle's effects, all animated on the GPU (the CPU only lists fires):
 *  - flame tongues: layered, each a noise-shaded teardrop (white-yellow core, orange edges, red tips), each fire and
 *    tongue its own; taller when logs are added, low and red as the fire burns down to embers;
 *  - sparks and embers rising in gusts with the shared wind, cooling from yellow to red;
 *  - a smoke column leaning with the wind, lit warm from below by the fire and cool by the moon above, fading out
 *    near the camera (never over the lens at the closest zoom);
 *  - spirit motes: a few faint turquoise specks drifting round the totem (dusk and night).
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { seaTime } from './sea';
import { CUTOUT_LAYER, gustAt, uWind } from './trees';
import { FAR_FX } from './farFx';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  abs, attribute, cameraPosition, cross, dot, float, floor, fract, length, max, mix, normalize, sin, smoothstep, uniform, varying,
  vec3,
} = tsl as any;

const uT = seaTime;
const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
/** 0 by day .. 1 at night (the smoke's moonlit top, the motes). */
const uNight = uniform(0);

/** Per fire: tongues, sparks, smoke puffs. */
const TONGUES = 9;
const SPARKS = 48;
const PUFFS = 16;
const MOTES = 18;
const FIRE_CAP = 48;
const CIRCLE_CAP = 16;
const GLOW_CAP = 256;
const FLIES = 12;
const FLY_CAP = 24;

function valueNoise3(p: N): N {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const h = (o: N): N => fract(sin(dot(i.add(o), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
  const x00 = mix(h(vec3(0, 0, 0)), h(vec3(1, 0, 0)), u.x);
  const x10 = mix(h(vec3(0, 1, 0)), h(vec3(1, 1, 0)), u.x);
  const x01 = mix(h(vec3(0, 0, 1)), h(vec3(1, 0, 1)), u.x);
  const x11 = mix(h(vec3(0, 1, 1)), h(vec3(1, 1, 1)), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

/** n quads in one geometry: corner (x, y) and the quad's index (z). */
function quads(n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const corner = new Float32Array(n * 4 * 3);
  const idx: number[] = [];
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let q = 0; q < n; q++) {
    for (let k = 0; k < 4; k++) corner.set([c[k][0], c[k][1], q], (q * 4 + k) * 3);
    idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(corner, 3));
  g.setIndex(idx);
  return g;
}

interface Layer {
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  a: THREE.InstancedBufferAttribute;
}

export interface CampfireSpot {
  /** World position of the fire's base (m) and its strength (fuel: ~0.3 embers .. 1 good .. 1.8 just fed). */
  x: number;
  y: number;
  z: number;
  fuel: number;
  seed: number;
  /** It has a smoke of its own (the Wanderers' camps, nomads.ts). */
  ownSmoke?: boolean;
}

export class CampfireFx {
  readonly group = new THREE.Group();
  private readonly flames: Layer;
  private readonly sparks: Layer;
  private readonly smoke: Layer;
  private readonly motes: Layer;
  private readonly glow: Layer;
  private readonly flies: Layer;
  counts = { fires: 0, circles: 0, glows: 0, fireflies: 0 };

  constructor() {
    this.group.name = 'campfire-fx';
    this.smoke = this.make('smoke', PUFFS, FIRE_CAP);
    this.flames = this.make('flames', TONGUES, FIRE_CAP);
    this.sparks = this.make('sparks', SPARKS, FIRE_CAP);
    this.motes = this.make('motes', MOTES, CIRCLE_CAP);
    this.glow = this.make('glow', 1, GLOW_CAP);
    this.flies = this.make('flies', FLIES, FLY_CAP);
  }

  private make(kind: 'flames' | 'sparks' | 'smoke' | 'motes' | 'glow' | 'flies', per: number, cap: number): Layer {
    const geom = quads(per);
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    geom.setAttribute('cA', a);
    geom.instanceCount = 0;
    const mat = new THREE.MeshBasicNodeMaterial();
    const cA = attribute('cA', 'vec4');
    const corner = attribute('position', 'vec3');
    const base: N = cA.xyz;
    const up: N = normalize(base);
    const fuelOrSeed = cA.w;
    // Packed: w = fuel (0..2) + seed (0..1) * 0.001 is too fine; instead the integer part is fuel*100, the fraction seed.
    const fuel = floor(fuelOrSeed).div(100);
    const seed = fract(fuelOrSeed);
    const q = corner.z;
    const wdir: N = normalize(uWind.sub(up.mul(dot(up, uWind))));
    const side: N = normalize(cross(uWind, up).add(vec3(1e-4, 0, 0)));
    const gust = gustAt(base);
    const hq = (k: number): N => fract(sin(q.mul(12.9898 + k).add(seed.mul(78.233 + k))).mul(43758.5453));
    mat.transparent = true;
    mat.depthWrite = false;
    mat.fog = kind !== 'smoke';
    if (kind === 'flames') {
      // Tongues round the log tips, the middle ones tallest; each licks up and dies away on its own beat.
      const ang = q.mul(2.39996).add(seed.mul(6.28));
      const rad = hq(1).mul(0.32).mul(fuel.min(1.2)).add(0.02);
      const off = wdir.mul(sin(ang).mul(rad)).add(side.mul(sin(ang.add(1.57)).mul(rad)));
      const beat = fract(uT.mul(hq(2).mul(0.9).add(1.1)).add(hq(3)));
      const h0 = float(1).sub(rad.mul(1.6)).mul(hq(4).mul(0.5).add(0.65)).mul(fuel.mul(0.85).add(0.15).min(1.7));
      const h = h0.mul(float(0.75).add(sin(beat.mul(3.14159)).mul(0.35)));
      const w = h.mul(0.32).add(0.08);
      const foot: N = base.add(up.mul(0.08)).add(off);
      // Leaning with the wind (more at the top, more in gusts).
      const bend = corner.y.add(1).mul(0.5);
      const lean = wdir.mul(bend.mul(bend).mul(h).mul(gust.mul(0.35).add(0.05)));
      mat.positionNode = foot.add(uCamRight.mul(corner.x.mul(w))).add(up.mul(corner.y.add(1).mul(0.5).mul(h))).add(lean);
      const vC = varying(corner.xy), vS = varying(seed.add(q.mul(0.173))), vF = varying(fuel), vB = varying(beat);
      const yy = vC.y.mul(0.5).add(0.5);
      const n = valueNoise3(vec3(vC.x.mul(2.6), yy.mul(3.2).sub(uT.mul(3.1)), vS.mul(17)));
      const n2 = valueNoise3(vec3(vC.x.mul(6.5), yy.mul(7).sub(uT.mul(5.7)), vS.mul(5)));
      // Teardrop: wide low, narrowing to a ragged tip; the noise eats the edges and splits the tip.
      const width = smoothstep(0, 0.22, yy).mul(0.55).add(0.45).mul(float(1).sub(yy.mul(0.85)));
      const edge = abs(vC.x).add(n.sub(0.5).mul(0.55)).add(n2.sub(0.5).mul(0.25));
      const body = smoothstep(width, width.mul(0.35), edge).mul(smoothstep(1.0, 0.55, yy.add(n.mul(0.3)).add(vB.mul(0.15))));
      const core = smoothstep(width.mul(0.55), 0.0, edge).mul(smoothstep(0.55, 0.05, yy));
      const embers = smoothstep(0.6, 0.25, vF); // burnt down: deep red, low
      const col = mix(mix(vec3(3.2, 1.25, 0.28), vec3(1.6, 0.32, 0.05), smoothstep(0.35, 0.95, yy)), vec3(1.2, 0.22, 0.04), embers);
      const hot = mix(vec3(5.5, 4.2, 2.4), vec3(2.6, 0.9, 0.2), embers);
      mat.colorNode = mix(col, hot, core).mul(body);
      mat.opacityNode = body;
      mat.blending = THREE.AdditiveBlending;
    } else if (kind === 'sparks') {
      // Each spark: born in the coals at its own time, rises fast then slows, swept downwind in gusts, wanders.
      const life = hq(1).mul(1.6).add(1.2);
      const age = fract(uT.div(life).add(hq(2)));
      const t = age.mul(life);
      // Gusts: more sparks fly in bursts (the fire breathes).
      const burst = smoothstep(0.35, 0.8, sin(uT.mul(0.9).add(seed.mul(9)).add(hq(3).mul(1.2))).mul(0.5).add(0.5));
      const alive = step01(hq(4), burst.mul(0.7).add(0.3).mul(fuel.min(1.4)));
      const rise = t.mul(2.6).sub(t.mul(t).mul(0.45)).max(0).mul(fuel.mul(0.5).add(0.5));
      const drift = wdir.mul(t.mul(t).mul(gust.mul(0.9).add(0.15)));
      const wander = side.mul(sin(t.mul(3.1).add(hq(5).mul(6))).mul(0.25).mul(t)).add(wdir.mul(sin(t.mul(2.3).add(hq(6).mul(6))).mul(0.15)));
      const start = wdir.mul(hq(7).sub(0.5).mul(0.6)).add(side.mul(hq(8).sub(0.5).mul(0.6)));
      const p: N = base.add(up.mul(rise.add(0.3))).add(drift).add(wander).add(start);
      const size = float(0.022).mul(float(1).sub(age.mul(0.6))).mul(alive);
      mat.positionNode = p.add(uCamRight.mul(corner.x.mul(size))).add(uCamUp.mul(corner.y.mul(size)));
      const vA = varying(age), vC = varying(corner.xy);
      const r = length(vC);
      const glow = smoothstep(1, 0, r);
      const col = mix(vec3(6.0, 3.6, 1.0), vec3(2.2, 0.25, 0.03), smoothstep(0.1, 0.8, vA)).mul(smoothstep(1, 0.6, vA));
      mat.colorNode = col.mul(glow);
      mat.opacityNode = glow;
      mat.blending = THREE.AdditiveBlending;
    } else if (kind === 'smoke') {
      // Puffs rise in a column leaning downwind, grow and thin out; lit warm from below, cool (moonlit) above.
      const age = fract(uT.mul(0.075).add(q.div(PUFFS)).add(seed));
      const rise = age.mul(9.5).mul(fuel.mul(0.35).add(0.65));
      const drift = age.mul(age).mul(6.5).mul(gust.add(0.25));
      const wob = side.mul(sin(age.mul(8).add(seed.mul(30))).mul(0.3)).add(wdir.mul(sin(age.mul(6).add(seed.mul(13))).mul(0.2)));
      const centre: N = base.add(up.mul(rise.add(1.2))).add(wdir.mul(drift)).add(wob);
      // Step 17e: the column grows with the distance (farFx.ts), so a village's smoke shows from the planet view.
      const far = length(base.sub(cameraPosition)).div(FAR_FX.near).clamp(1, 4);
      const size = mix(float(0.35), float(2.6), age).mul(fuel.mul(0.3).add(0.7)).mul(far);
      mat.positionNode = centre.add(uCamRight.mul(corner.x.mul(size))).add(uCamUp.mul(corner.y.mul(size)));
      // No smoke over the lens: puffs fade out within a few metres of the camera.
      const camD = length(centre.sub(cameraPosition));
      const vAge = varying(age), vC = varying(corner.xy), vSeed = varying(seed.add(q.mul(0.37))), vNear = varying(smoothstep(2.5, 7, camD));
      const r = length(vC);
      const n = valueNoise3(vec3(vC.mul(2.2), vSeed.mul(10).add(vAge.mul(2))));
      const a = smoothstep(1, 0.2, r.add(n.mul(0.4))).mul(smoothstep(0, 0.1, vAge)).mul(smoothstep(1, 0.5, vAge)).mul(0.42).mul(vNear);
      // Warm firelight on the underside low down; the moon's cool light on the top higher up.
      const warm = smoothstep(0.35, 0.0, vAge).mul(smoothstep(0.3, -0.8, vC.y.add(n.mul(0.4).sub(0.2))));
      const moon = smoothstep(0.1, 0.9, vC.y.add(n.mul(0.3))).mul(uNight);
      // Night smoke is as dark as the moonlit ground round it (about 1/40 of day), lit only where the fire reaches.
      const baseCol = mix(vec3(0.33, 0.32, 0.31), vec3(0.006, 0.0068, 0.0085), uNight);
      mat.colorNode = baseCol.add(vec3(0.42, 0.16, 0.045).mul(warm).mul(uNight.mul(0.9).add(0.1))).add(vec3(0.006, 0.008, 0.013).mul(moon));
      mat.opacityNode = a;
      mat.blending = THREE.NormalBlending;
    } else if (kind === 'glow') {
      // From afar (planet zoom, space): each fire and lit door is a soft warm point, a few pixels wide whatever the
      // distance, so the villages read as clusters of light on the night side. Gone up close (the real fire is there).
      const camD = length(base.sub(cameraPosition));
      const size = camD.mul(0.007).max(0.5).mul(fuel.max(0.15).sqrt());
      mat.positionNode = base.add(up.mul(1.2)).add(uCamRight.mul(corner.x.mul(size))).add(uCamUp.mul(corner.y.mul(size)));
      const vC = varying(corner.xy), vFar = varying(smoothstep(60, 220, camD));
      const r = length(vC);
      const glow = smoothstep(1, 0, r).pow(2.2);
      // Step 17e: by day too, fainter (a fire still shows from the planet view).
      mat.colorNode = vec3(2.6, 1.0, 0.28).mul(glow).mul(vFar).mul(uNight.mul(0.7).add(0.3));
      mat.opacityNode = glow;
      mat.blending = THREE.AdditiveBlending;
    } else if (kind === 'flies') {
      // Fireflies: a few faint yellow-green specks drifting slowly near trees by the water, blinking on and off.
      const ang = hq(1).mul(6.28).add(uT.mul(hq(2).mul(0.2).add(0.05)));
      const rad = hq(3).mul(5).add(0.5);
      const bob = sin(uT.mul(hq(4).mul(0.8).add(0.4)).add(hq(5).mul(6))).mul(0.4);
      const p: N = base.add(wdir.mul(sin(ang).mul(rad))).add(side.mul(sin(ang.add(1.57)).mul(rad))).add(up.mul(hq(6).mul(2.2).add(0.4).add(bob)));
      const blink = smoothstep(0.55, 0.85, sin(uT.mul(hq(7).mul(1.6).add(0.7)).add(hq(8).mul(30))).mul(0.5).add(0.5));
      const size = float(0.035).mul(blink);
      mat.positionNode = p.add(uCamRight.mul(corner.x.mul(size))).add(uCamUp.mul(corner.y.mul(size)));
      const vC = varying(corner.xy);
      const glow = smoothstep(1, 0, length(vC));
      mat.colorNode = vec3(1.6, 2.4, 0.5).mul(glow).mul(uNight);
      mat.opacityNode = glow;
      mat.blending = THREE.AdditiveBlending;
    } else {
      // Spirit motes: faint turquoise specks drifting slowly up round the totem, gone by day.
      const life = hq(1).mul(4).add(4);
      const age = fract(uT.div(life).add(hq(2)));
      const ang = hq(3).mul(6.28).add(age.mul(1.3));
      const rad = hq(4).mul(0.9).add(0.25);
      const p: N = base.add(wdir.mul(sin(ang).mul(rad))).add(side.mul(sin(ang.add(1.57)).mul(rad))).add(up.mul(age.mul(2.2).add(hq(5).mul(1.6))));
      const size = float(0.03).mul(sin(age.mul(3.14159)));
      mat.positionNode = p.add(uCamRight.mul(corner.x.mul(size))).add(uCamUp.mul(corner.y.mul(size)));
      const vC = varying(corner.xy);
      const glow = smoothstep(1, 0, length(vC));
      mat.colorNode = vec3(0.25, 2.2, 1.8).mul(glow).mul(uNight.mul(0.85).add(0.15));
      mat.opacityNode = glow;
      mat.blending = THREE.AdditiveBlending;
    }
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.layers.set(CUTOUT_LAYER);
    mesh.renderOrder = kind === 'smoke' ? 4 : 6;
    mesh.name = `campfire-${kind}`;
    this.group.add(mesh);
    return { mesh, geom, a };
  }

  /** Step 8: where fireflies live (near trees by the water; world positions), set once. */
  setFireflySpots(spots: readonly { x: number; y: number; z: number }[]): void {
    const A = this.flies.a.array as Float32Array;
    const n = Math.min(FLY_CAP, spots.length);
    spots.slice(0, n).forEach((s, k) => A.set([s.x, s.y, s.z, 100 + ((k * 0.6180339) % 1) * 0.999], k * 4));
    this.flies.geom.instanceCount = n;
    this.flies.a.needsUpdate = true;
    this.counts.fireflies = n * FLIES;
  }

  /**
   * This frame's fires and Spirit Circle totems (world), the far glows (fire light sources: campfires and lit
   * doors), the camera, and how dark it is (0 day .. 1 night).
   */
  update(camera: THREE.Camera, fires: readonly CampfireSpot[], totems: readonly { x: number; y: number; z: number; seed: number }[], night: number, glows: readonly { x: number; y: number; z: number; r: number; g: number; range: number }[] = []): void {
    const G = this.glow.a.array as Float32Array;
    let ng = 0;
    for (const s of glows) {
      if (ng >= GLOW_CAP) break;
      if (s.range < 5.5 || s.g > s.r) continue;
      G.set([s.x, s.y, s.z, Math.round(Math.min(2.5, s.r / 18) * 100) + 0.5], ng * 4);
      ng++;
    }
    this.glow.geom.instanceCount = ng;
    this.glow.mesh.visible = ng > 0 && night > 0.05;
    this.glow.a.clearUpdateRanges();
    this.glow.a.addUpdateRange(0, Math.max(4, ng * 4));
    this.glow.a.needsUpdate = true;
    this.flies.mesh.visible = night > 0.3 && this.flies.geom.instanceCount > 0;
    const m = camera.matrixWorld.elements;
    uCamRight.value.set(m[0], m[1], m[2]).normalize();
    uCamUp.value.set(m[4], m[5], m[6]).normalize();
    uNight.value = night;
    const cam = camera.position;
    let n = 0, puffs = 0;
    const F = this.flames.a.array as Float32Array, P = this.smoke.a.array as Float32Array;
    const near = fires
      .map((f) => ({ f, d: Math.hypot(f.x - cam.x, f.y - cam.y, f.z - cam.z) }))
      .filter((e) => e.d < 700)
      .sort((a, b) => a.d - b.d);
    for (const { f } of near) {
      if (n >= FIRE_CAP) break;
      F.set([f.x, f.y, f.z, Math.round(Math.min(2.5, f.fuel) * 100) + (f.seed % 1) * 0.999], n * 4);
      if (!f.ownSmoke) P.set(F.subarray(n * 4, n * 4 + 4), puffs++ * 4);
      n++;
    }
    for (const l of [this.flames, this.sparks, this.smoke]) {
      if (l === this.sparks) (l.a.array as Float32Array).set(F.subarray(0, n * 4));
      const k = l === this.smoke ? puffs : n;
      l.geom.instanceCount = k;
      l.mesh.visible = k > 0;
      l.a.clearUpdateRanges();
      l.a.addUpdateRange(0, Math.max(4, n * 4));
      l.a.needsUpdate = true;
    }
    let c = 0;
    const T = this.motes.a.array as Float32Array;
    for (const t of totems) {
      if (c >= CIRCLE_CAP) break;
      if (Math.hypot(t.x - cam.x, t.y - cam.y, t.z - cam.z) > 250) continue;
      T.set([t.x, t.y, t.z, 100 + (t.seed % 1) * 0.999], c * 4);
      c++;
    }
    this.motes.geom.instanceCount = c;
    this.motes.mesh.visible = c > 0 && night > 0.05;
    this.motes.a.clearUpdateRanges();
    this.motes.a.addUpdateRange(0, Math.max(4, c * 4));
    this.motes.a.needsUpdate = true;
    this.counts = { fires: n, circles: c, glows: ng, fireflies: this.counts.fireflies };
  }
}

/** 1 when a < b (a step for "this spark is in this gust"). */
function step01(a: N, b: N): N {
  return smoothstep(a.sub(0.02), a.add(0.02), b);
}
void max;
