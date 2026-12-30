/**
 * Ember Rain's sky: a lid of smoke that hangs over the place like the underside of a great hearth. One body of smoke,
 * marched through; in its lower side lie coals, cracks of heat between black, that breathe; at the end it burns through
 * from the middle and glowing rags of it are left. Whoever looks down through it at the place sees it thin. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { billows } from './clouds';
import { emberColour } from './emberGround';
import { gradeSun, mistTint } from './mistLight';
import { EMBER_LOOK, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Break, Fn, If, Loop, abs, cameraPosition, cos, dot, exp, float, int, interleavedGradientNoise, length, max, min, mix, normalize, positionWorld, screenCoordinate, sin, smoothstep, texture3D, uniform, vec3, vec4 } = tsl as any;
export const LIDS = 2;
/** The box it is in (half sizes, m) and how wide the lid is. */
const BOX = [17, 5, 17] as const, WIDE = 14.5;

export interface LidNow { at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; high: number; r: number; cover: number; hole: number; heat: number; light: number; seed: number }

export class EmberLid {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; u: Record<string, N> }[] = [];
  constructor() {
    const n = 40, tex = new THREE.Data3DTexture(billows(n) as never, n, n, n);
    tex.format = THREE.RedFormat; tex.type = THREE.UnsignedByteType;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1; tex.needsUpdate = true;
    for (let i = 0; i < LIDS; i++) {
      const u: Record<string, N> = { mid: uniform(new THREE.Vector3()), up: uniform(new THREE.Vector3()), side: uniform(new THREE.Vector3()), deep: uniform(new THREE.Vector3()), k: uniform(new THREE.Vector4()), h: uniform(new THREE.Vector4()), t: uniform(0) };
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide }), made: N = this.march(u, tex);
      m.colorNode = made.rgb; m.opacityNode = made.a; m.fog = false; m.name = 'ember-lid';
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(BOX[0] * 2, BOX[1] * 2, BOX[2] * 2), m);
      mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 10; mesh.name = 'ember-lid';
      this.group.add(mesh);
      this.all.push({ mesh, u });
    }
    this.group.name = 'ember-lids';
  }

  /** u.k: cover, hole, heat, light of day; u.h: its height over the ground, the place's radius, its own number. */
  private march(u: Record<string, N>, tex: THREE.Data3DTexture): N {
    const noise = (x: N): N => texture3D(tex, x, 0).r;
    return Fn(() => {
      const ray: N = normalize(positionWorld.sub(cameraPosition)).toVar(), w = (v: N): N => vec3(dot(v, u.side), dot(v, u.up), dot(v, u.deep));
      const o: N = w(cameraPosition.sub(u.mid)).toVar(), r: N = w(ray).toVar(), inv: N = vec3(1).div(r.add(vec3(1e-5))).toVar();
      const t0: N = o.negate().sub(vec3(...BOX)).mul(inv), t1: N = o.negate().add(vec3(...BOX)).mul(inv), lo: N = min(t0, t1), hi: N = max(t0, t1);
      const near: N = max(max(lo.x, lo.y), max(lo.z, 0)).toVar(), far: N = min(hi.x, min(hi.y, hi.z)).toVar();
      const at: N = near.add(interleavedGradientNoise(screenCoordinate.xy).mul(0.34)).toVar(), light: N = vec3(0).toVar(), left: N = float(1).toVar();
      const sun: N = normalize(w(gradeSun)).toVar(), tint: N = mistTint(u.k.w).toVar();
      // (Looking down through it at the place itself: it must not hide what happens there.)
      const hit: N = o.add(r.mul(o.y.add(u.h.x).div(r.y.negate().max(0.02)))), see: N = smoothstep(u.h.y.mul(1.5), u.h.y.mul(0.95), length(hit.xz)).mul(smoothstep(0.02, 0.12, r.y.negate())).toVar();
      // How far outside the smoke a place is (m, below 0 inside).
      const outside = (p: N, fine: N, big: N): N => {
        const f: N = length(p.xz).div(u.k.x.mul(WIDE).add(0.1)), thick: N = f.mul(f).oneMinus().max(0).sqrt().mul(1.9).add(0.1);
        const e: N = max(abs(p.y.sub(f.mul(f).mul(-1.1))).sub(thick), f.sub(1).mul(5));
        return e.add(float(0.55).sub(big).mul(3.6)).add(fine.sub(0.45).mul(1.5)).add(u.k.x.oneMinus().mul(3));
      };
      Loop({ start: int(0), end: int(72), type: 'int', condition: '<' }, () => {
        If(at.greaterThan(far).or(left.lessThan(0.03)), () => { Break(); });
        const p: N = o.add(r.mul(at)).toVar(), a: N = u.t.mul(0.05).add(length(p.xz).mul(-0.03)), cs: N = cos(a), sn: N = sin(a);
        const s: N = vec3(p.x.mul(cs).add(p.z.mul(sn)), p.y, p.z.mul(cs).sub(p.x.mul(sn))).toVar();
        const big: N = noise(s.div(vec3(12, 9, 12)).add(u.h.z)).toVar(), fine: N = noise(s.div(4.1).add(vec3(u.t.mul(0.02), u.t.mul(-0.07), u.h.z))).toVar(), d: N = outside(p, fine, big).toVar();
        // Burnt through: first in its middle and where it is thin.
        const gone: N = u.k.y.mul(1.9).sub(length(p.xz).div(WIDE).mul(0.75)).sub(big.mul(0.9).add(fine.mul(0.25)).sub(0.2)).toVar();
        d.addAssign(smoothstep(-0.08, 0.12, gone).mul(6));
        If(d.lessThan(0.3), () => {
          const step: N = float(0.34), dense: N = smoothstep(0.3, -1.3, d).mul(0.95).mul(smoothstep(1, 6, at)).toVar();
          const lit: N = smoothstep(-1.2, 1.3, outside(p.add(sun.mul(1.3)), fine, big)).mul(0.9).add(0.1);
          const col: N = mix(vec3(0.004, 0.0035, 0.0035), vec3(0.036, 0.031, 0.028), lit).mul(tint).toVar();
          // The coals: black pieces with heat between them, only in its lower side; bellows blow over them.
          const low: N = smoothstep(1.2, -1.2, p.y.add(big.sub(0.5).mul(1.6))).mul(0.75).add(0.25).toVar(); // (some of it shows through its back)
          const v1: N = noise(vec3(s.xz.div(8.5), s.y.div(6).add(u.h.z).add(u.t.mul(0.012)))), v2: N = noise(vec3(s.zx.div(4.2), s.y.div(3.5).add(u.h.z).add(0.4)));
          const crack: N = smoothstep(0.062, 0.0, min(abs(v1.sub(0.47)), abs(v2.sub(0.46)).mul(1.25))).toVar();
          const blow: N = noise(vec3(s.xz.div(15), u.t.mul(0.09))).mul(1.5).add(0.25), edge: N = smoothstep(-0.16, 0, gone).mul(u.k.y.greaterThan(0.01).select(1, 0));
          const hot: N = crack.mul(0.95).add(0.05).mul(low).mul(blow).mul(u.k.z).add(edge.mul(0.42)).toVar();
          col.addAssign(emberColour(hot).mul(hot).mul(lookNum(EMBER_LOOK, 'lidGlow')).mul(u.k.w.mul(-0.35).add(1)));
          const pass: N = exp(dense.mul(step).mul(-4.5)).toVar();
          light.addAssign(col.mul(left.mul(pass.oneMinus())));
          left.mulAssign(pass);
          at.addAssign(step);
        }).Else(() => { at.addAssign(d.mul(0.5).clamp(0.22, 2.5)); });
      });
      const a: N = left.oneMinus().toVar();
      return vec4(light.div(max(a, 0.001)), smoothstep(0.02, 0.96, a).mul(see.mul(-lookNum(EMBER_LOOK, 'seeThrough')).add(1)));
    })();
  }

  begin(t: number, warm: boolean): void { for (const s of this.all) { s.mesh.visible = warm; s.u.t.value = t; } }
  put(i: number, s: LidNow): void {
    const S = this.all[i];
    if (!S || s.cover <= 0.01 || s.hole >= 0.995) return;
    const { mesh, u } = S, deep = new THREE.Vector3().crossVectors(s.e1, s.up);
    u.mid.value.copy(s.at).addScaledVector(s.up, s.high);
    mesh.position.copy(u.mid.value);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(s.e1, s.up, deep));
    u.up.value.copy(s.up); u.side.value.copy(s.e1); u.deep.value.copy(deep);
    u.k.value.set(s.cover, s.hole, s.heat, s.light);
    u.h.value.set(s.high, s.r, s.seed, 0);
    mesh.visible = true;
  }
}
