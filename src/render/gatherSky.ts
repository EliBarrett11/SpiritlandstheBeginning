/**
 * Last Gathering in the sky: a great wheel of cloud that turns round an open eye, lit from inside, and the light that
 * falls out of it. The wheel is one body of smoke, marched through; its billows are drawn out into arms by the turning.
 * Whoever looks down through it sees the fight, not the cloud. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { billows } from './clouds';
import { mistTint } from './mistLight';
import { GATHER_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Break, Fn, If, Loop, abs, attribute, cameraPosition, cos, dot, exp, float, int, interleavedGradientNoise, length, log, max, min, mix, mx_noise_float, normalize, normalWorld, positionWorld, screenCoordinate, sin, smoothstep, texture3D, uniform, uv, varying, vec2, vec3, vec4 } = tsl as any;
void attribute; void varying; void vec2;
export const EYES = 2;
/** Half sizes of the box it is in (m). */
const BOX = [34, 8, 34] as const;
const c3 = (k: string): N => { const c = lookColour(GATHER_LOOK[k]); return vec3(c.r, c.g, c.b); };

/** Its middle; how wide the wheel and its eye are (m); how whole (0..1); its light; how red; the light of day; a flash. */
export interface EyeNow { at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; wide: number; hole: number; whole: number; light: number; red: number; day: number; seed: number; /** how much of it shows from above (0..1) */ top: number; flash: THREE.Vector4 }

export class GatherSky {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; u: Record<string, N> }[] = [];
  private readonly beams: { mesh: THREE.Mesh; k: N }[] = [];
  private readonly t: N = uniform(0);
  private warm = false;
  constructor() {
    const n = 40, tex = new THREE.Data3DTexture(billows(n) as never, n, n, n);
    tex.format = THREE.RedFormat; tex.type = THREE.UnsignedByteType;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1; tex.needsUpdate = true;
    for (let i = 0; i < EYES; i++) {
      const v4 = (): N => uniform(new THREE.Vector4()), v3 = (): N => uniform(new THREE.Vector3());
      const u: Record<string, N> = { mid: v3(), up: v3(), side: v3(), deep: v3(), k: v4(), h: v4(), flash: v4() };
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide }), made: N = this.march(u, tex);
      m.colorNode = made.rgb; m.opacityNode = made.a; m.fog = false; m.name = 'gather-eye';
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(BOX[0] * 2, BOX[1] * 2, BOX[2] * 2), m);
      mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 10; mesh.name = 'gather-eye';
      this.all.push({ mesh, u });
      // The light that falls out of it: a soft shaft with slow streaks in it.
      const k: N = uniform(new THREE.Vector4()), b = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      const face: N = abs(dot(normalize(normalWorld), normalize(positionWorld.sub(cameraPosition)))).max(0.001), a: N = uv().x.mul(6.2831853), y: N = uv().y;
      const ray: N = mx_noise_float(vec3(cos(a).mul(2.6), sin(a).mul(2.6), this.t.mul(0.35))).mul(0.6).add(0.55).max(0).add(mx_noise_float(vec3(cos(a).mul(9), sin(a).mul(9), y.mul(0.7).add(this.t.mul(0.8)))).mul(0.35)).max(0);
      const lit: N = face.pow(2.4).mul(ray).mul(smoothstep(0, 0.1, y).mul(0.45).add(0.55)).mul(smoothstep(1, 0.8, y)).mul(k.x);
      // (By day it is gold right through.)
      b.colorNode = mix(mix(c3('lightColour'), c3('wearColour'), k.y), c3('coreColour').mul(1.2), face.pow(5).mul(k.z.mul(0.6).add(0.25)).add(k.w.mul(0.6)).mul(k.y.mul(0.8).oneMinus()).min(1)).mul(lit).mul(lookNum(GATHER_LOOK, 'beam'));
      // (It covers what is behind it a little: light only laid over a blue sky turns pink.)
      b.opacityNode = lit.mul(lookNum(GATHER_LOOK, 'beam')).mul(k.w.mul(1.35)).clamp(0, 0.78);
      b.fog = false; b.name = 'gather-beam';
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1.15, 1, 56, 1, true).translate(0, 0.5, 0), b);
      shaft.frustumCulled = false; shaft.visible = false; shaft.renderOrder = 9; shaft.name = 'gather-beam';
      this.beams.push({ mesh: shaft, k });
      this.group.add(mesh, shaft);
    }
    this.group.name = 'gather-sky';
  }

  /** u.k: wide, hole, whole, light; u.h: red, light of day, its own number, how far one looks down on it; u.flash as in its own frame. */
  private march(u: Record<string, N>, tex: THREE.Data3DTexture): N {
    const noise = (x: N): N => texture3D(tex, x, 0).r;
    return Fn(() => {
      const ray: N = normalize(positionWorld.sub(cameraPosition)).toVar(), w = (v: N): N => vec3(dot(v, u.side), dot(v, u.up), dot(v, u.deep));
      const o: N = w(cameraPosition.sub(u.mid)).toVar(), r: N = w(ray).toVar(), inv: N = vec3(1).div(r.add(vec3(1e-5))).toVar();
      const t0: N = o.negate().sub(vec3(...BOX)).mul(inv), t1: N = o.negate().add(vec3(...BOX)).mul(inv), lo: N = min(t0, t1), hi: N = max(t0, t1);
      const near: N = max(max(lo.x, lo.y), max(lo.z, 0)).toVar(), far: N = min(hi.x, min(hi.y, hi.z)).toVar();
      const at: N = near.add(interleavedGradientNoise(screenCoordinate.xy).mul(0.7)).toVar(), light: N = vec3(0).toVar(), left: N = float(1).toVar();
      const tint: N = mistTint(u.h.y).toVar(), glow: N = mix(c3('lightColour'), c3('wearColour'), u.h.x).toVar(), hot: N = mix(c3('coreColour'), c3('wearColour'), u.h.x.mul(0.6)).toVar();
      Loop({ start: int(0), end: int(64), type: 'int', condition: '<' }, () => {
        If(at.greaterThan(far).or(left.lessThan(0.03)), () => { Break(); });
        const p: N = o.add(r.mul(at)).toVar(), f: N = length(p.xz).toVar(), q: N = f.div(u.k.x.max(0.1)).toVar();
        // A lens with a hole; round the hole it is drawn up into the sky like the throat of a storm.
        const lift: N = exp(f.sub(u.k.y).max(0).div(-4.5)).mul(4.2), thick: N = q.mul(q).oneMinus().max(0).sqrt().mul(2.7).add(0.05);
        const bare: N = max(max(abs(p.y.sub(lift).add(1.2)).sub(thick), u.k.y.sub(f)), q.sub(1).mul(7)).toVar();
        If(bare.greaterThan(4.2), () => { at.addAssign(bare.sub(3.2).clamp(0.7, 6)); }).Else(() => {
          // Turning faster near the eye, its billows are drawn out into arms.
          const a: N = log(f.add(3)).mul(3.1).add(this.t.mul(0.2)), cs: N = cos(a), sn: N = sin(a);
          const c: N = vec3(p.x.mul(cs).add(p.z.mul(sn)), p.y, p.z.mul(cs).sub(p.x.mul(sn))).add(vec3(u.h.z.mul(29), this.t.mul(0.12), u.h.z.mul(13))).toVar();
          const big: N = noise(c.div(vec3(15, 13, 15))).toVar(), fine: N = noise(c.div(vec3(5.4, 5, 5.4)).add(vec3(0, this.t.mul(0.05), 0))).toVar();
          const d: N = bare.add(float(0.56).sub(big).mul(8.5)).add(fine.sub(0.45).mul(-2.3)).add(u.k.z.oneMinus().mul(9)).toVar();
          If(d.lessThan(0.3), () => {
            const step: N = float(0.66), dense: N = smoothstep(0.3, -1.7, d).mul(smoothstep(2, 14, at)).mul(u.h.w).toVar();
            const fold: N = smoothstep(0.64, 0.3, fine).toVar(), under: N = smoothstep(1.6, -2.4, p.y.sub(lift)).toVar();
            // The eye's own light: fierce at its rim, caught in the folds, and a red breath along the underside.
            const rim: N = exp(f.sub(u.k.y).max(0).div(-4.2)).mul(u.k.w).toVar();
            const col: N = mix(vec3(0.007, 0.0055, 0.006), vec3(0.075, 0.062, 0.056), under.oneMinus().mul(0.75).add(0.1)).mul(fine.mul(0.9).add(0.45)).mul(tint).toVar();
            col.addAssign(hot.mul(rim.mul(rim)).mul(fold.mul(1.1).add(0.35)).mul(1.5));
            col.addAssign(glow.mul(rim.mul(fold.mul(0.9).add(0.2)).add(exp(f.div(-13)).mul(u.k.w).mul(under).mul(fold.mul(0.8).add(0.1)).mul(0.55))).mul(1.4));
            const z: N = p.sub(u.flash.xyz);
            col.addAssign(vec3(1, 0.6, 0.3).mul(u.flash.w).mul(exp(dot(z, z).div(-50))).mul(fine.mul(0.9).add(0.25)));
            const pass: N = exp(dense.mul(step).mul(-1.9)).toVar();
            light.addAssign(col.mul(left.mul(pass.oneMinus())));
            left.mulAssign(pass);
            at.addAssign(step);
          }).Else(() => { at.addAssign(d.mul(0.5).clamp(0.45, 3)); });
        });
      });
      const a: N = left.oneMinus().toVar();
      return vec4(light.div(max(a, 0.001)), smoothstep(0.02, 0.97, a));
    })();
  }

  prepare(on: boolean): void { this.warm = on; for (const s of [...this.all, ...this.beams]) s.mesh.visible = on; }
  begin(t: number): void { this.t.value = t % 2000; for (const s of [...this.all, ...this.beams]) s.mesh.visible = this.warm; }

  put(i: number, s: EyeNow, eye: THREE.Vector3): void {
    if (s.whole <= 0.02 || s.wide < 1) return;
    if (s.top < 0.01 && eye.clone().sub(s.at).dot(s.up) > 0) return;
    const { mesh, u } = this.all[i], deep = new THREE.Vector3().crossVectors(s.e1, s.up);
    u.mid.value.copy(s.at);
    mesh.position.copy(s.at);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(s.e1, s.up, deep));
    u.up.value.copy(s.up); u.side.value.copy(s.e1); u.deep.value.copy(deep);
    // (From above it shows only as it comes and goes: it never hides the fight.)
    const over = eye.clone().sub(s.at).dot(s.up);
    u.k.value.set(s.wide, s.hole, s.whole, s.light);
    u.h.value.set(s.red, s.day, s.seed, 1 - (1 - s.top) * Math.min(1, Math.max(0, (over + 7) / 7)));
    u.flash.value.copy(s.flash);
    mesh.visible = true;
  }

  /** A shaft of light on a spot, h m high and r m wide. `core`: how white its middle is. */
  shaft(i: number, at: THREE.Vector3, up: THREE.Vector3, r: number, h: number, k: number, red: number, core: number, day: number): void {
    if (k <= 0.01) return;
    const { mesh, k: u } = this.beams[i];
    mesh.position.copy(at);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    mesh.scale.set(r, h, r);
    u.value.set(k, red, core, 0.25 + 0.95 * day);
    mesh.visible = true;
  }
}
