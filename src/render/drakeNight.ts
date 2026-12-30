/**
 * The Night Drake's way in and out of the world (step 252): a torn patch of night that stands in the air. It opens like
 * cloth that is clawed apart: four burning cuts, then the sky between them rips, its threads snap and its edges curl out.
 * Behind it lie banks of cloud at several depths, lit by the furnace that comes, and stars. Two ember eyes open in it,
 * the dark bulges like skin as the drake leans on it, and its body is drawn only as far as it has come through
 * (`plane`, read by the hide in drakeFx.ts). Then the tear draws shut and the stars go out. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { DRAKE_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, attribute, cameraPosition, dot, exp, float, floor, fract, length, max, min, mix, mx_noise_float, normalize, positionLocal, positionWorld, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(DRAKE_LOOK[k]); return vec3(c.r, c.g, c.b); };
/** The claws' cuts: how far to the side, half as long, when each begins (of all). */
const CLAWS = [[-0.31, 0.5, 0], [-0.1, 0.7, 0.2], [0.11, 0.78, 0.42], [0.32, 0.54, 0.68]] as const;
const X = new THREE.Vector3(), Y = new THREE.Vector3(), M = new THREE.Matrix4();

/** A tear standing at `at`, facing `n` (unit). */
export class DrakeNight {
  readonly mesh: THREE.Mesh;
  readonly at = new THREE.Vector3();
  readonly n = new THREE.Vector3(0, 0, 1);
  /** How far the cuts are drawn, how far it is torn open, how much of it is left, the furnace's light behind it (0..1). */
  private readonly uShow: N = uniform(new THREE.Vector4());
  private readonly uEye: N = uniform(new THREE.Vector3(0, 0, 10));
  private readonly uEyes: N = uniform(new THREE.Vector4());
  private readonly uPush: N = uniform(new THREE.Vector4());
  private readonly uT: N = uniform(0);
  private readonly uDay: N = uniform(1);
  /** The furnace's light in it now, for the lights (drakeFx.ts). */
  blaze = 0;
  key = 0; age = 0; shut = 0; size = 1; seed = 0; seen = 0;

  constructor() {
    const g = new THREE.PlaneGeometry(2, 2, 88, 88), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const p: N = varying(attribute('position', 'vec3').xy), P: N = attribute('position', 'vec3').xy;
    const t: N = this.uT, cuts: N = this.uShow.x, on: N = this.uShow.y, fade: N = this.uShow.z, blaze: N = this.uShow.w;
    // How far a place is outside the wound (< 0: in it): four cuts, each drawn from its top down, that then tear into one.
    const field = (q: N, fine: boolean): N => {
      const n1: N = mx_noise_float(vec3(q.mul(2.7), t.mul(0.16))).toVar(), way: N = q.y.mul(0.24).add(q.y.mul(q.y).mul(0.16)).add(fine ? n1.mul(0.035) : float(0)).toVar();
      let d: N = float(9);
      for (const [x, len, from] of CLAWS) {
        const reach: N = cuts.sub(from).div(0.3).clamp(0, 1).toVar(), head: N = reach.mul(-2 * len).add(len), cut: N = smoothstep(head.sub(0.01), head.add(0.14), q.y);
        const w: N = q.y.div(len).pow2().oneMinus().max(0).pow(1.3).mul(reach.mul(0.026).add(0.008)).mul(cut);
        d = min(d, abs(q.x.sub(x).sub(way)).sub(w).add(cut.oneMinus().mul(0.5)).add(abs(q.y).sub(len).max(0)).add(step(reach, 0.001).mul(9)));
      }
      const wide: N = mix(float(0.004), float(0.55), on), high: N = mix(float(0.5), float(0.7), on), hole: N = length(vec2(q.x.sub(way.mul(on.mul(-0.6).add(1))), q.y).div(vec2(wide, high))).sub(1).mul(wide).add(step(on, 0.001).mul(9));
      const k = on.mul(0.1).add(0.001), h: N = d.sub(hole).div(k).mul(0.5).add(0.5).clamp(0, 1);
      let o: N = mix(d, hole, h).sub(k.mul(h).mul(h.oneMinus()));
      // Torn, not cut: long tatters, and threads at their ends.
      if (fine) o = o.add(n1.mul(0.1).add(abs(mx_noise_float(vec3(q.mul(vec2(7.5, 4.5)), t.mul(0.22).add(5)))).mul(0.13)).add(abs(mx_noise_float(vec3(q.mul(vec2(23, 11)), t.mul(0.3).add(11)))).mul(0.045)).sub(0.045).mul(on));
      else o = o.add(n1.mul(0.1).mul(on));
      return o;
    };
    // The skin of the dark pressed outward where it leans on it; the loose edges curl out into the air and flutter.
    const lean = (q: N): N => exp(dot(q.sub(this.uPush.xy), q.sub(this.uPush.xy)).mul(-9)).mul(this.uPush.z);
    const curl: N = Fn(() => { const d: N = field(P, false).toVar(); return smoothstep(0.17, 0.03, d).mul(smoothstep(-0.05, 0.03, d)).mul(mx_noise_float(vec3(P.mul(4), t.mul(1.1))).mul(1.1).add(1.1)).mul(on); })();
    m.positionNode = positionLocal.add(vec3(0, 0, 1).mul(lean(P).add(curl)));
    const all: N = Fn(() => {
      const r: N = length(p).toVar(), d: N = field(p, true).toVar(), ember: N = c3('emberColour'), cold: N = c3('lightColour'), dark: N = c3('darkColour');
      const n2: N = mx_noise_float(vec3(p.mul(5.2), t.mul(0.3))).toVar(), n3: N = mx_noise_float(vec3(p.mul(vec2(34, 15)), 4)).toVar();
      const inside: N = smoothstep(0.004, -0.004, d).toVar();
      // ---- the deep: banks of dark cloud at three depths (they shift against each other as one moves), stars far behind
      const eye: N = this.uEye, ray: N = p.sub(eye.xy).div(max(abs(eye.z), 3)).toVar(), way: N = normalize(positionWorld.sub(cameraPosition)).toVar();
      const star = (scale: number, bright: number): N => {
        const q: N = way.mul(scale), id: N = floor(q), h: N = fract(sin(dot(id, vec3(127.1, 311.7, 74.7))).mul(43758.5)).toVar(), h2: N = fract(h.mul(91.7)).toVar(), h3: N = fract(h.mul(53.3));
        const s: N = length(fract(q).sub(vec3(h, h2, h3).mul(0.6).add(0.2)));
        return smoothstep(h2.mul(h2).mul(0.12).add(0.07), 0.0, s).pow(2).mul(h3.greaterThan(0.45).select(1, 0)).mul(sin(t.mul(h.mul(5).add(2)).add(h2.mul(40))).mul(0.3).add(0.7)).mul(h2.mul(0.7).add(0.3)).mul(bright);
      };
      const seen: N = dark.mul(0.5).toVar(), through: N = float(1).toVar(), dim: N = this.uDay.mul(0.65).add(0.35);
      [[4, 1.7, 0.02], [11, 1.4, -0.1], [24, 1.1, -0.2]].forEach(([deep, scale, thin], i) => {
        const q: N = p.add(ray.mul(deep)).toVar(), w: N = mx_noise_float(vec3(q.mul(scale).add(vec2(i * 7.3, t.mul(0.07 + 0.03 * i))), t.mul(0.09).add(i * 13 + 2))).toVar();
        const c: N = w.add(mx_noise_float(vec3(q.mul(scale * 2.7).add(w.mul(0.9)), t.mul(0.16).add(i * 5))).mul(0.5)).add(mx_noise_float(vec3(q.mul(scale * 6.5).add(w), t.mul(0.24).add(i))).mul(0.3)).add(mx_noise_float(vec3(q.mul(scale * 15).add(w.mul(2)), t.mul(0.3).add(i))).mul(0.16)).toVar();
        const body: N = smoothstep(thin - 0.2, thin + 0.75, c).toVar(), rim: N = body.mul(body.oneMinus()).mul(4);
        // The furnace behind them lights their edges; a little of the cold light falls on them from above.
        const by: N = exp(length(q.sub(this.uPush.xy)).mul(-5.2)).mul(blaze);
        const col: N = dark.mul(0.35).add(c3('nightBlue').mul(rim.mul(0.24).add(0.05)).mul(q.y.mul(0.35).add(0.6).max(0.15))).add(c3('nightViolet').mul(rim).mul(0.05 * i)).mul(dim).add(mix(c3('fireDeep').mul(1.4), c3('fireColour'), by).mul(by).mul(rim.pow(2).mul(1.5).add(0.05)));
        seen.addAssign(col.mul(body).mul(through));
        through.mulAssign(body.mul(-0.92).add(1));
      });
      seen.addAssign(vec3(0.75, 0.86, 1).mul(star(46, 1.5).add(star(83, 0.9))).mul(lookNum(DRAKE_LOOK, 'stars')).mul(through));
      const heart: N = exp(length(p.add(ray.mul(9)).sub(this.uPush.xy)).mul(-6)).mul(blaze).toVar();
      seen.addAssign(mix(c3('emberColour').mul(0.7), c3('fireCore'), heart.mul(heart)).mul(heart).mul(through.mul(0.9).add(0.08)));
      // Something vast stands before the glow, till only the eyes are left.
      const shape: N = smoothstep(0.42, 0.16, length(p.sub(this.uPush.xy).mul(vec2(0.8, 1.2))).add(n2.mul(0.07))).mul(this.uEyes.x);
      seen.mulAssign(shape.mul(-0.9).add(1));
      // The eyes: narrow, slanted, a hot slit in each.
      const e: N = p.sub(this.uPush.xy).toVar(), ex: N = abs(e.x).sub(0.06).toVar(), lid: N = e.y.sub(ex.mul(0.42)).toVar();
      const lidOpen: N = this.uEyes.y.mul(0.013).add(0.0005), orb: N = smoothstep(1, 0.55, length(vec2(ex.div(0.036), lid.div(lidOpen)))).mul(smoothstep(0, 0.1, this.uEyes.y));
      const slit: N = smoothstep(0.007, 0.002, abs(ex)).mul(orb), halo: N = exp(length(vec2(ex, lid.mul(1.6))).mul(-19)).mul(this.uEyes.y);
      seen.addAssign(ember.mul(orb.mul(1.5).add(halo.mul(0.16))).mul(slit.mul(-0.75).add(1)).mul(this.uEyes.z));
      // Where it is pressed outward the skin catches a cold edge.
      const press: N = lean(p).div(max(abs(this.uPush.z), 0.02)), swell: N = smoothstep(0.1, 0.5, press).mul(smoothstep(0.98, 0.55, press)).mul(smoothstep(0, 1.2, this.uPush.z));
      seen.addAssign(cold.mul(swell).mul(n2.mul(0.5).add(0.5)).mul(0.01));
      // ---- threads of the sky still hold across the wound, and snap one after another
      const line: N = p.y.add(n2.mul(0.03)).add(p.x.mul(0.35)).mul(30), row: N = floor(line), rh: N = fract(sin(row.mul(78.23)).mul(43758.5)).toVar(), rw: N = fract(rh.mul(37.7));
      const thread: N = smoothstep(0.2, 0.06, abs(fract(line).sub(0.5)).add(n3.mul(0.06)).sub(smoothstep(0.1, 0, d.negate()).mul(0.22))).mul(rh.greaterThan(0.45).select(1, 0)).mul(smoothstep(rw.mul(0.5).add(0.5), rw.mul(0.5).add(0.36), on)).mul(smoothstep(0.02, 0.2, on)).mul(inside).toVar();
      // ---- the loose edges: the back of the sky, rolled outward in folds
      const f: N = mx_noise_float(vec3(p.mul(3.3), 8)).mul(0.06).add(0.085).add(n3.mul(0.022)).add(n2.mul(0.03)).max(0.01).mul(on).toVar(), u: N = d.div(f.max(0.001)).toVar(), flap: N = smoothstep(1.03, 0.94, u).mul(inside.oneMinus()).mul(step(0.03, on)).toVar();
      const roll: N = sin(u.clamp(0, 1).mul(3.14)), fold: N = mx_noise_float(vec3(p.mul(13), t.mul(0.5))).mul(0.5).add(0.5);
      const cloth: N = mix(dark, c3('nightBlue').mul(0.2), roll.mul(fold)).add(cold.mul(smoothstep(0.55, 0.72, u).mul(smoothstep(0.92, 0.75, u)).mul(fold).mul(0.05))).mul(dim).add(ember.mul(smoothstep(0.35, 0, u)).mul(blaze).mul(fold).mul(0.16)).toVar();
      // ---- the cuts burn as they are made, and cool
      const young: N = cuts.mul(on.oneMinus().pow(1.5)).mul(smoothstep(0.02, 0.2, cuts)).mul(this.uEyes.w), hot: N = exp(abs(d).mul(-150)).mul(young).mul(1.5).add(exp(d.max(0).mul(-26)).mul(young).mul(0.07)).add(exp(abs(d).mul(-170)).mul(on).mul(smoothstep(0.0, 0.5, mx_noise_float(vec3(p.mul(6.5), t.mul(0.5).add(30))))).mul(blaze.mul(0.26).add(0.03))).mul(n2.mul(0.5).add(0.85));
      // ---- outside: black smoke seeps out and sinks
      const s1: N = mx_noise_float(vec3(p.mul(2.1).add(vec2(0, t.mul(0.3))), t.mul(0.17).add(3))), s2: N = mx_noise_float(vec3(p.mul(5.5).add(vec2(s1, t.mul(0.55))), t.mul(0.3)));
      const smoke: N = smoothstep(0.4, 0.0, d.add(p.y.mul(0.1))).mul(smoothstep(-0.25, 0.7, s1.add(s2.mul(0.55)).add(smoothstep(0.25, 0, d).mul(0.45)))).mul(on).mul(0.8).toVar();
      const edge: N = smoothstep(1, 0.8, r);
      const cover: N = max(max(inside, flap).mul(smoothstep(1, 0.96, max(abs(p.x), abs(p.y)))), smoke.mul(edge)).toVar();
      const col: N = mix(dark.mul(0.5), cloth, flap).toVar();
      col.assign(mix(col, mix(seen, dark.mul(0.6).add(cold.mul(0.012)), thread), inside));
      const burn: N = mix(ember.mul(0.75), c3('fireCore'), exp(abs(d).mul(-420)).mul(young));
      return vec4(col.mul(cover).add(mix(burn, cold, on.mul(blaze.oneMinus().max(0)).mul(0.8)).mul(hot).mul(edge).mul(lookNum(DRAKE_LOOK, 'lip'))), cover).mul(fade);
    })();
    m.colorNode = all.xyz;
    m.opacityNode = all.w;
    m.fog = false;
    m.name = 'night-drake-tear';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = m.name;
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  start(key: number, at: THREE.Vector3, n: THREE.Vector3, size: number): void {
    this.key = key; this.age = 0; this.shut = 0; this.size = size; this.seed = Math.random() * 60;
    this.at.copy(at); this.n.copy(n).normalize();
    const up = Y.copy(at).normalize(), x = X.copy(up).cross(this.n).normalize(), y = this.n.clone().cross(x);
    this.mesh.quaternion.setFromRotationMatrix(M.makeBasis(x, y, this.n));
    this.mesh.position.copy(at);
    this.mesh.visible = true;
  }
  /** Where a place (world) lies on the tear, in its own units; z: metres before it. */
  on(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.mesh.scale.set(this.size, this.size, 1);
    this.mesh.updateMatrixWorld(true);
    return this.mesh.worldToLocal(out.copy(p));
  }
  /** cuts, open 0..1; left 1..0 as it heals; blaze: the fire behind it; dark 0..1 (what stands there), eyes 0..1 open; the
   *  bulge (m) at (px, py); from where it is seen. */
  put(cuts: number, open: number, left: number, blaze: number, dark: number, eyes: number, push: number, px: number, py: number, day: number, from: THREE.Vector3): void {
    this.uShow.value.set(cuts, open, left, blaze);
    this.blaze = blaze;
    this.on(from, this.uEye.value);
    this.uEyes.value.set(dark, eyes, lookNum(DRAKE_LOOK, 'eyeGlow') * 1.6, this.shut > 0 ? 0.07 : 1);
    this.uPush.value.set(px, py, push, 0);
    this.uT.value = this.age + this.seed;
    this.uDay.value = day;
    this.mesh.scale.set(this.size, this.size, 1);
  }
  /** The plane the body is cut at: what lies on the side of `way` (1: it comes out, -1: it goes in) is drawn. */
  plane(way: 1 | -1, out: THREE.Vector4): THREE.Vector4 {
    return out.set(this.n.x * way, this.n.y * way, this.n.z * way, this.n.dot(this.at) * way);
  }
}
