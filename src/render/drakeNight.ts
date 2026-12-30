/**
 * The Night Drake's way in and out of the world (step 252): a torn patch of night that stands in the air. It opens like
 * cloth that is clawed apart; behind it lie stars, far off (they shift as through a window). Two ember eyes open in it,
 * the dark bulges like skin as the drake leans on it, and its body is drawn only as far as it has come through
 * (`plane`, read by the hide in drakeFx.ts). Then the tear draws shut and the stars go out. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { DRAKE_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Fn, abs, atan, attribute, cameraPosition, dot, exp, float, floor, fract, length, max, mix, mx_noise_float, normalize, positionLocal, positionWorld, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } = tsl as any;
const c3 = (k: string): N => { const c = lookColour(DRAKE_LOOK[k]); return vec3(c.r, c.g, c.b); };
const X = new THREE.Vector3(), Y = new THREE.Vector3(), M = new THREE.Matrix4();

/** A tear standing at `at`, facing `n` (unit). */
export class DrakeNight {
  readonly mesh: THREE.Mesh;
  readonly at = new THREE.Vector3();
  readonly n = new THREE.Vector3(0, 0, 1);
  /** open 0..1; eyes 0..1; the bulge (m) and where on the tear it is (-1..1); light of day. */
  private readonly uOpen: N = uniform(0);
  private readonly uEyes: N = uniform(new THREE.Vector4());
  private readonly uPush: N = uniform(new THREE.Vector4());
  private readonly uT: N = uniform(0);
  private readonly uDay: N = uniform(1);
  key = 0; age = 0; shut = 0; size = 1; seed = 0; seen = 0;

  constructor() {
    const g = new THREE.PlaneGeometry(2, 2, 56, 56), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const p: N = varying(attribute('position', 'vec3').xy), P: N = attribute('position', 'vec3').xy;
    // The skin of the dark pressed outward where it leans on it.
    const lean = (q: N): N => exp(dot(q.sub(this.uPush.xy), q.sub(this.uPush.xy)).mul(-9)).mul(this.uPush.z);
    m.positionNode = positionLocal.add(vec3(0, 0, 1).mul(lean(P)));
    const all: N = Fn(() => {
      const t: N = this.uT, on: N = this.uOpen, a: N = atan(p.y, p.x), r: N = length(p).toVar();
      // Clawed apart: first a tall slit, then wide, with torn points all round.
      const wide: N = mix(float(0.05), float(0.62), smoothstep(0.12, 1, on)), high: N = mix(float(0.1), float(0.72), smoothstep(0, 0.55, on));
      const rag: N = mx_noise_float(vec3(a.cos().mul(2.4), a.sin().mul(2.4), t.mul(0.35))).mul(0.2).add(abs(mx_noise_float(vec3(a.cos().mul(7), a.sin().mul(7), t.mul(0.5).add(9)))).mul(0.26)).add(mx_noise_float(vec3(p.mul(9), t.mul(0.6))).mul(0.07)).toVar();
      const d: N = length(p.div(vec2(wide, high))).add(rag.mul(1.25)).toVar();
      const inside: N = smoothstep(1.02, 0.96, d).mul(smoothstep(0, 0.04, on)).toVar();
      // The deep: far off, so it hangs on the way one looks, not on the tear.
      const way: N = normalize(positionWorld.sub(cameraPosition)).toVar();
      const star = (scale: number, bright: number): N => {
        const q: N = way.mul(scale), id: N = floor(q), h: N = fract(sin(dot(id, vec3(127.1, 311.7, 74.7))).mul(43758.5)).toVar(), h2: N = fract(h.mul(91.7)).toVar(), h3: N = fract(h.mul(53.3));
        const s: N = length(fract(q).sub(vec3(h, h2, h3).mul(0.6).add(0.2)));
        return smoothstep(h2.mul(h2).mul(0.12).add(0.07), 0.0, s).pow(2).mul(h3.greaterThan(0.45).select(1, 0)).mul(sin(t.mul(h.mul(5).add(2)).add(h2.mul(40))).mul(0.3).add(0.7)).mul(h2.mul(0.7).add(0.3)).mul(bright);
      };
      const mist1: N = mx_noise_float(way.mul(5).add(vec3(0, t.mul(0.03), 3))).toVar(), mist2: N = mx_noise_float(way.mul(14).add(mist1)).toVar();
      const band: N = smoothstep(-0.1, 0.75, mist1.add(mist2.mul(0.45)));
      const deep: N = c3('darkColour').mul(0.6).add(c3('nightBlue').mul(band.mul(0.5))).add(c3('nightViolet').mul(smoothstep(0.1, 0.8, mist2.add(mist1.mul(0.4))).mul(0.28))).toVar();
      deep.mulAssign(this.uDay.mul(0.7).add(0.3));
      const stars: N = star(46, 1.5).add(star(83, 0.9)).mul(band.mul(0.8).add(0.35));
      // Something vast moves behind them: they go out where it stands, till only the eyes are left.
      const shape: N = smoothstep(0.62, 0.2, length(p.sub(this.uPush.xy).mul(vec2(0.9, 1.25))).add(mist2.mul(0.1))).mul(this.uEyes.x);
      const seen: N = deep.add(vec3(0.75, 0.86, 1).mul(stars).mul(lookNum(DRAKE_LOOK, 'stars'))).mul(shape.mul(-0.94).add(1)).toVar();
      // The eyes: narrow, slanted, a hot slit in each.
      const e: N = p.sub(this.uPush.xy).toVar(), ex: N = abs(e.x).sub(0.075).toVar(), lid: N = e.y.sub(ex.mul(0.42)).toVar();
      const lidOpen: N = this.uEyes.y.mul(0.022).add(0.0005), eye: N = smoothstep(1, 0.55, length(vec2(ex.div(0.05), lid.div(lidOpen)))).mul(smoothstep(0, 0.1, this.uEyes.y));
      const slit: N = smoothstep(0.007, 0.002, abs(ex)).mul(eye), halo: N = exp(length(vec2(ex, lid.mul(1.6))).mul(-19)).mul(this.uEyes.y);
      seen.addAssign(c3('emberColour').mul(eye.mul(2.6).add(halo.mul(0.55))).mul(slit.mul(-0.75).add(1)).mul(this.uEyes.z));
      // Light runs along the torn lip; where it is pressed outward the skin catches a cold edge.
      const lip: N = smoothstep(0.22, 0.0, abs(d.sub(1.0))).toVar(), thread: N = smoothstep(0.03, 0.0, abs(d.sub(0.985))).mul(smoothstep(-0.05, 0.45, mx_noise_float(vec3(a.cos().mul(4), a.sin().mul(4), t.mul(0.8).add(20)))));
      const press: N = lean(p), swell: N = smoothstep(0.1, 0.5, press.div(max(this.uPush.z, 0.02))).mul(smoothstep(0.98, 0.55, press.div(max(this.uPush.z, 0.02)))).mul(smoothstep(0, 1.2, this.uPush.z));
      const cold: N = c3('lightColour');
      seen.addAssign(cold.mul(swell).mul(mist2.mul(0.5).add(0.5)).mul(0.13));
      // Outside it: the dark bleeds into the air in rags drawn round and in.
      const turn: N = a.add(t.mul(0.55)).sub(r.mul(2.6)), wisp: N = mx_noise_float(vec3(turn.cos().mul(3), turn.sin().mul(3), r.mul(3).add(t.mul(0.9)))).mul(0.6).add(mx_noise_float(vec3(turn.cos().mul(8), turn.sin().mul(8), r.mul(6).add(t.mul(1.4)))).mul(0.4)).toVar();
      const rags: N = smoothstep(2.0, 1.0, d).mul(smoothstep(-0.25, 0.55, wisp.add(smoothstep(1.7, 1, d).mul(0.5)))).mul(smoothstep(1, 0.72, r)).mul(smoothstep(0, 0.12, on)).mul(0.88).toVar();
      const cover: N = max(inside, rags), glow: N = cold.mul(thread.mul(0.28).add(lip.mul(0.07))).mul(wisp.mul(0.7).add(0.75).max(0.1)).mul(smoothstep(0, 0.1, on)).mul(smoothstep(1, 0.8, r));
      const col: N = mix(c3('darkColour').mul(0.5), seen, inside);
      return vec4(col.mul(cover).add(glow.mul(lookNum(DRAKE_LOOK, 'lip')).mul(this.uDay.mul(0.72).add(0.28))), cover);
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
  /** open 0..1, dark 0..1 (what stands behind), eyes 0..1 open; the bulge (m) at (px, py). */
  put(open: number, dark: number, eyes: number, push: number, px: number, py: number, day: number): void {
    this.uOpen.value = open;
    this.uEyes.value.set(dark, eyes, lookNum(DRAKE_LOOK, 'eyeGlow') * 1.6, 0);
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
