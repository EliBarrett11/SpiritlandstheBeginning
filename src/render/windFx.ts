/**
 * Whirlwind's look (step 29, the coordinator's design with Elliott's changes). The forming: dust and leaves swirl in a
 * widening circle on the ground while a grey cloud churns overhead; a dark funnel twists down from it and touches the
 * ground with a burst of dust. The storm: a tall tornado, about 4 m wide at the base and flaring toward the sky,
 * leaning and snaking as it wanders; its funnel is layered (a dense dusty core, faster lighter outer bands, a thin
 * haze) and debris spins round it (dirt, grass, sticks, thatch); a wide ring of flying dust marks where it pulls from.
 * It shrinks and pales as it weakens. The end: the funnel thins, lifts off the ground and fades into the cloud;
 * debris rains down and the dust settles.
 *
 * The funnel is three open cones (code-made, TSL streak noise, scrolled round and up); the rest is FireFx particles.
 * Every number and colour is in WIND_LOOK (src/render/spellLooks.ts). Graphics only. No sound yet.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { WIND_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireFx } from './fire';

const { float, vec3, uv, smoothstep, positionLocal, sin, mx_fractal_noise_float, uniform, time } = tsl as any;

/** A tornado the rules have going (id; where it stands on the ground; heading (tangent); strength 0..1; seconds since
 *  it was cast; seconds it has left; seconds of forming). */
export interface WindNow { id: number; at: THREE.Vector3; dir: THREE.Vector3; s: number; t: number; left: number; form: number }

interface Layer { mesh: THREE.Mesh; u: Uni }
interface Uni { amp: { value: number }; spin: { value: number }; rise: { value: number }; leanX: { value: number }; leanZ: { value: number }; wob: { value: number }; bottom: { value: number }; col: { value: THREE.Color }; seed: { value: number } }
interface Twister { g: THREE.Group; layers: Layer[]; used: boolean; at: THREE.Vector3; lean: THREE.Vector3; seen: number; ended: boolean; endT: number; lastAt: THREE.Vector3; lastUp: THREE.Vector3; lastS: number }

const POOL = 3;
const SEG = 40, RINGS = 28;

/** An open cone of height 1, radius 1 at the top, the flare shape given in the vertex shader. */
function coneGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, SEG, RINGS, true);
  g.translate(0, 0.5, 0);
  return g;
}

function layerMaterial(kind: 'core' | 'band' | 'haze'): { m: THREE.MeshBasicNodeMaterial; u: Uni } {
  const amp = uniform(1), spin = uniform(0), rise = uniform(0), leanX = uniform(0), leanZ = uniform(0), wob = uniform(0), bottom = uniform(0);
  const col = uniform(new THREE.Color(0.5, 0.45, 0.4)), seed = uniform(Math.random() * 10);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const h = positionLocal.y; // 0..1 up the funnel (scaled by the mesh)
  // Shape: narrow at the ground, flaring toward the sky; the outer bands wider, the haze widest.
  const base = kind === 'core' ? 0.8 : kind === 'band' ? 1.05 : 1.4;
  const flare = kind === 'core' ? 2.6 : kind === 'band' ? 3.4 : 4.2;
  const r = float(base).add(h.pow(1.7).mul(flare));
  // Lean with its travel and a slow snaking wobble, stronger up high (the foot drags behind the top).
  const bend = h.pow(1.4);
  const snake = sin(h.mul(5.0).add(wob)).mul(0.25).mul(h);
  const p = vec3(positionLocal.x.mul(r).add(leanX.mul(bend)).add(snake), h, positionLocal.z.mul(r).add(leanZ.mul(bend)).add(sin(h.mul(4.0).add(wob.mul(1.3))).mul(0.2).mul(h)));
  m.positionNode = p;
  // Streaks: noise stretched round the funnel, scrolled round (spin) and up (rise); faster outside.
  const U = uv().x, V = uv().y;
  const twist = kind === 'core' ? 1.5 : kind === 'band' ? 2.4 : 1.0;
  const q = vec3(U.mul(kind === 'haze' ? 4 : 9).add(spin).add(V.mul(twist)), V.mul(kind === 'haze' ? 3 : 7).sub(rise), seed);
  const n = mx_fractal_noise_float(q, 3, 2.0, 0.5).mul(0.5).add(0.5);
  const streak = smoothstep(kind === 'core' ? 0.15 : 0.35, kind === 'core' ? 0.6 : 0.8, n).mul(0.6).add(kind === 'core' ? 0.4 : kind === 'band' ? 0.15 : 0.1);
  // Fade at the ground (where it lifts off as it ends: bottom) and into the cloud at the top.
  const foot = smoothstep(bottom, bottom.add(0.06), V);
  const top = float(1).sub(smoothstep(0.82, 1.0, V));
  const dens = kind === 'core' ? 0.9 : kind === 'band' ? 0.55 : 0.22;
  m.opacityNode = streak.mul(foot).mul(top).mul(dens).mul(amp);
  // Darker low (dirt), lighter up high; the streaks' edges a touch lighter.
  m.colorNode = col.mul(float(0.75).add(V.mul(0.45)).add(n.mul(0.15)));
  m.name = 'wind-' + kind;
  void time;
  return { m, u: { amp, spin, rise, leanX, leanZ, wob, bottom, col, seed } as unknown as Uni };
}

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

export class WindFx {
  readonly group = new THREE.Group();
  private readonly pool: Twister[] = [];
  private readonly byId = new Map<number, Twister>();
  private readonly geo = coneGeometry();
  private readonly t1 = new THREE.Vector3();
  private readonly t2 = new THREE.Vector3();

  constructor(
    private readonly fire: FireFx,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'whirlwinds';
    for (let i = 0; i < POOL; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const layers: Layer[] = [];
      for (const kind of ['haze', 'band', 'core'] as const) {
        const { m, u } = layerMaterial(kind);
        const mesh = new THREE.Mesh(this.geo, m);
        mesh.frustumCulled = false;
        mesh.renderOrder = kind === 'core' ? 3 : kind === 'band' ? 2 : 1;
        g.add(mesh);
        layers.push({ mesh, u });
      }
      this.group.add(g);
      this.pool.push({ g, layers, used: false, at: new THREE.Vector3(), lean: new THREE.Vector3(), seen: 0, ended: false, endT: 0, lastAt: new THREE.Vector3(), lastUp: new THREE.Vector3(), lastS: 0 });
    }
  }

  /** dt: effect time (slowed with the workshop's Slow); winds: the rules' tornadoes now. */
  update(dt: number, winds: WindNow[]): void {
    const L = WIND_LOOK;
    const dust = lookColour(L.dustColour), dark = lookColour(L.darkColour), cloud = lookColour(L.cloudColour), debris = lookColour(L.debrisColour), straw = lookColour(L.strawColour);
    const now = new Set<number>();
    for (const w of winds) {
      now.add(w.id);
      let tw = this.byId.get(w.id);
      if (!tw) {
        tw = this.pool.find((p) => !p.used);
        if (!tw) continue;
        tw.used = true;
        tw.ended = false;
        tw.at.copy(w.at);
        tw.lean.set(0, 0, 0);
        this.byId.set(w.id, tw);
      }
      tw.seen = 0;
      tw.lastAt.copy(w.at);
      tw.lastUp.copy(w.at).normalize();
      tw.lastS = w.s;
      // Smoothed position (the rules step 3 m a second in 10 ticks).
      tw.at.lerp(w.at, Math.min(1, dt * 8));
      this.drawTwister(tw, w, dt, dust, dark, cloud, debris, straw, 0);
    }
    // Gone from the rules: it lifts off and fades into its cloud; debris rains down.
    for (const [id, tw] of this.byId) {
      if (now.has(id)) continue;
      if (!tw.ended) {
        tw.ended = true;
        tw.endT = 0;
        const up = tw.lastUp;
        for (let k = 0; k < 30; k++) {
          const p = tw.at.clone().addScaledVector(up, 3 + Math.random() * 9).add(new THREE.Vector3(rnd(4), rnd(4), rnd(4)));
          this.fire.cloud(p, up.clone().multiplyScalar(-4 - Math.random() * 3).add(new THREE.Vector3(rnd(1), rnd(1), rnd(1))), 0.12, 0, 1.6, debris, debris, -1.5, 0.2);
        }
      }
      tw.endT += dt;
      const end = lookNum(L, 'endTime');
      if (tw.endT >= end) {
        tw.used = false;
        tw.g.visible = false;
        this.byId.delete(id);
        continue;
      }
      this.drawTwister(tw, { id, at: tw.lastAt, dir: new THREE.Vector3(), s: tw.lastS, t: 99, left: 0, form: 0 }, dt, dust, dark, cloud, debris, straw, tw.endT / end);
    }
  }

  private drawTwister(tw: Twister, w: WindNow, dt: number, dust: THREE.Color, dark: THREE.Color, cloud: THREE.Color, debris: THREE.Color, straw: THREE.Color, ending: number): void {
    const L = WIND_LOOK;
    const up = tw.at.clone().normalize();
    // Its foot on the drawn ground.
    const gh = this.ground(up.x, up.y, up.z);
    const foot = up.clone().multiplyScalar(R + Math.max(0, gh));
    const t1 = this.t1.set(0, 1, 0).cross(up);
    if (t1.lengthSq() < 0.1) t1.set(1, 0, 0).cross(up);
    t1.normalize();
    const t2 = this.t2.crossVectors(up, t1).normalize();
    // Forming: the ground swirl (0..0.5 of form), the funnel comes down (0.3..1), the touchdown burst at 1.
    const fk = w.form > 0 ? Math.min(1, w.t / w.form) : 1;
    const down = THREE.MathUtils.smoothstep(fk, 0.3, 1.0);
    const size = 0.5 + 0.5 * w.s; // shrinks to about half as it weakens (the rules' reach)
    const H = lookNum(L, 'height') * (0.7 + 0.3 * w.s);
    const baseR = lookNum(L, 'baseRadius') * size;
    const amp = (0.55 + 0.45 * w.s) * (1 - THREE.MathUtils.smoothstep(ending, 0.3, 1.0));
    // Lean: the top leads its travel a little and lags as it turns.
    const lead = w.dir.lengthSq() > 0 ? w.dir.clone().normalize() : new THREE.Vector3();
    tw.lean.lerp(lead.multiplyScalar(lookNum(L, 'lean')), Math.min(1, dt * 1.5));
    tw.g.visible = true;
    tw.g.position.copy(foot);
    tw.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(t1, up, t2.clone().negate()));
    const lx = tw.lean.dot(t1), lz = tw.lean.dot(t2.clone().negate());
    const spinRate = lookNum(L, 'spin');
    for (let i = 0; i < tw.layers.length; i++) {
      const { mesh, u } = tw.layers[i];
      const kind = i; // 0 haze, 1 band, 2 core
      mesh.scale.set(baseR, H, baseR);
      u.amp.value = amp * down;
      u.spin.value += dt * spinRate * (kind === 2 ? 0.8 : kind === 1 ? 1.4 : 0.5) * (0.6 + 0.4 * w.s);
      u.rise.value += dt * lookNum(L, 'rise') * (kind === 1 ? 1.3 : 1);
      u.leanX.value = lx / baseR;
      u.leanZ.value = lz / baseR;
      u.wob.value += dt * 1.3;
      // The foot: lifted while it comes down (from the cloud) and as it ends (back up into it).
      u.bottom.value = Math.max(1 - down, THREE.MathUtils.smoothstep(ending, 0.0, 0.8)) * 0.95;
      u.col.value.copy(kind === 2 ? dark : dust).multiplyScalar(kind === 0 ? 1.15 : 1);
    }
    const top = foot.clone().addScaledVector(up, H);
    // The cloud overhead, churning (forms first, stays a moment after).
    const cn = Math.ceil(dt * lookNum(L, 'cloudRate') * (ending ? 1 - ending : 1));
    for (let k = 0; k < cn; k++) {
      const a = Math.random() * Math.PI * 2, rr = baseR * (2 + Math.random() * 4);
      const p = top.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).addScaledVector(up, rnd(1.2));
      const tan = t1.clone().multiplyScalar(-Math.sin(a)).addScaledVector(t2, Math.cos(a));
      this.fire.cloud(p, tan.multiplyScalar(rr * 0.35).addScaledVector(up, 0.2), 3 + Math.random() * 2.5, 0.6, 2.2, cloud, cloud.clone().multiplyScalar(0.8), 0, 0.5);
    }
    if (ending) return;
    // Ground swirl while it forms; the ring of flying dust while it runs.
    const ringR = baseR * (fk < 1 ? 0.6 + 2.6 * fk : 3.2);
    const dn = Math.ceil(dt * lookNum(L, 'dustRate') * (fk < 1 ? 0.5 + fk : 0.6 + 0.4 * w.s));
    for (let k = 0; k < dn; k++) {
      const a = Math.random() * Math.PI * 2, rr = ringR * (0.5 + Math.random() * 0.7);
      const p = foot.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).addScaledVector(up, 0.2 + Math.random() * 0.6);
      const tan = t1.clone().multiplyScalar(-Math.sin(a)).addScaledVector(t2, Math.cos(a));
      const inward = t1.clone().multiplyScalar(-Math.cos(a)).addScaledVector(t2, -Math.sin(a));
      this.fire.cloud(p, tan.multiplyScalar(6 + Math.random() * 4).addScaledVector(inward, 1.5).addScaledVector(up, 0.8 + Math.random() * 1.5), 0.6 + Math.random() * 0.8, 1.2, 1.1, dust, dust.clone().multiplyScalar(0.85), 0.3, 1.4);
    }
    // The touchdown burst.
    if (fk >= 1 && w.t - w.form < dt * 1.5) {
      for (let k = 0; k < 40; k++) {
        const a = Math.random() * Math.PI * 2;
        const out = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
        this.fire.cloud(foot.clone().addScaledVector(up, 0.3), out.multiplyScalar(6 + Math.random() * 6).addScaledVector(up, 1 + Math.random() * 2), 1 + Math.random(), 1.5, 1.6, dust, dust, 0.2, 1.5);
      }
    }
    if (fk < 1) return;
    // Debris spun round it and flung off: dirt, grass, sticks, thatch (small dark and straw bits), at all heights.
    const bn = Math.ceil(dt * lookNum(L, 'debrisRate') * (0.4 + 0.6 * w.s));
    for (let k = 0; k < bn; k++) {
      const h = Math.random() * H * 0.7;
      const rr = baseR * (0.8 + Math.pow(h / H, 1.7) * 4) * (1 + Math.random() * 0.3);
      const a = Math.random() * Math.PI * 2;
      const p = foot.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).addScaledVector(up, h);
      const tan = t1.clone().multiplyScalar(-Math.sin(a)).addScaledVector(t2, Math.cos(a));
      const c = Math.random() < 0.3 ? straw : debris;
      this.fire.cloud(p, tan.multiplyScalar(8 + Math.random() * 7).addScaledVector(up, 2 + Math.random() * 3), 0.07 + Math.random() * 0.1, 0, 0.8 + Math.random() * 0.6, c, c, -0.6, 0.6);
    }
  }

  /** For tools: tornadoes drawn. */
  get counts(): { twisters: number } {
    return { twisters: this.byId.size };
  }
}
