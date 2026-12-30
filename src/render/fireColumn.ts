/**
 * Fire Mountain's column: a rolling pillar of ash that climbs out of the crater, lit red from below, and spreads into a
 * dark roof. One body of smoke, marched through; its billows climb with it, fire shows in the folds near the crater and
 * lightning lights it from inside. Seen from above, the roof is thin, so it never hides who runs below. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { billows } from './clouds';
import { emberColour } from './emberGround';
import { TOP } from './fireRun';
import { gradeSun, mistTint } from './mistLight';
import { MOUNTAIN_LOOK, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Break, Fn, If, Loop, abs, cameraPosition, cos, dot, exp, float, int, interleavedGradientNoise, length, max, min, mix, normalize, positionWorld, screenCoordinate, sin, smoothstep, texture3D, uniform, vec2, vec3, vec4 } = tsl as any;
export const COLUMNS = 2;
/** The box it is in (half sizes, m) and how high its middle is over the crater; how wide the roof gets. */
const BOX = [27, 23, 27] as const, MID = 17, WIDE = 22;

/** Its crater's lip; how high the head is, how far the roof has spread, where its foot is (m), how thin it is. */
export interface ColumnNow { at: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; t: number; head: number; roof: number; foot: number; thin: number; heat: number; light: number; seed: number; flash: THREE.Vector4 }

export class FireColumn {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; u: Record<string, N> }[] = [];
  constructor() {
    const n = 40, tex = new THREE.Data3DTexture(billows(n) as never, n, n, n);
    tex.format = THREE.RedFormat; tex.type = THREE.UnsignedByteType;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1; tex.needsUpdate = true;
    for (let i = 0; i < COLUMNS; i++) {
      const v4 = (): N => uniform(new THREE.Vector4()), v3 = (): N => uniform(new THREE.Vector3());
      const u: Record<string, N> = { mid: v3(), up: v3(), side: v3(), deep: v3(), k: v4(), h: v4(), flash: v4(), t: uniform(0) };
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide }), made: N = this.march(u, tex);
      m.colorNode = made.rgb; m.opacityNode = made.a; m.fog = false; m.name = 'fire-column';
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(BOX[0] * 2, BOX[1] * 2, BOX[2] * 2), m);
      mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 10; mesh.name = 'fire-column';
      this.group.add(mesh);
      this.all.push({ mesh, u });
    }
    this.group.name = 'fire-columns';
  }

  /** u.k: head, roof, foot, thin; u.h: heat, light of day, its own number; u.flash: where (its own frame) and how bright. */
  private march(u: Record<string, N>, tex: THREE.Data3DTexture): N {
    const noise = (x: N): N => texture3D(tex, x, 0).r;
    return Fn(() => {
      const ray: N = normalize(positionWorld.sub(cameraPosition)).toVar(), w = (v: N): N => vec3(dot(v, u.side), dot(v, u.up), dot(v, u.deep));
      // (y counts from the crater's lip.)
      const o: N = w(cameraPosition.sub(u.mid)).toVar(), r: N = w(ray).toVar(), inv: N = vec3(1).div(r.add(vec3(1e-5))).toVar();
      const t0: N = o.negate().sub(vec3(...BOX)).mul(inv), t1: N = o.negate().add(vec3(...BOX)).mul(inv), lo: N = min(t0, t1), hi: N = max(t0, t1);
      const near: N = max(max(lo.x, lo.y), max(lo.z, 0)).toVar(), far: N = min(hi.x, min(hi.y, hi.z)).toVar();
      const at: N = near.add(interleavedGradientNoise(screenCoordinate.xy).mul(0.6)).toVar(), light: N = vec3(0).toVar(), left: N = float(1).toVar();
      const sun: N = normalize(w(gradeSun)).toVar(), tint: N = mistTint(u.h.y).toVar(), above: N = smoothstep(0.05, 0.45, r.y.negate()).toVar();
      const wide: N = u.k.y.mul(WIDE).add(3.5).toVar();
      /** How far outside the smoke (m, below 0 inside): x the pillar, y the roof. */
      const shape = (p: N): N => {
        const f: N = length(p.xz.sub(vec2(p.y.mul(p.y).mul(0.0035), 0))), y: N = p.y;
        const rad: N = y.max(0).mul(0.19).add(3).add(smoothstep(TOP - 11, TOP, y).mul(3.2));
        const pillar: N = max(max(f.sub(rad), y.sub(u.k.x)), u.k.z.sub(y));
        const q: N = f.div(wide), thick: N = q.mul(q).oneMinus().max(0).sqrt().mul(4.3).mul(smoothstep(0, 0.25, u.k.y)).add(0.05);
        const lid: N = max(abs(y.sub(TOP).add(q.mul(q).mul(2.5))).sub(thick), q.sub(1).mul(6)).add(smoothstep(0.12, 0, u.k.y).mul(9));
        return vec2(pillar, lid);
      };
      const join = (s: N): N => { const h: N = s.x.sub(s.y).mul(0.125).add(0.5).clamp(0, 1); return mix(s.x, s.y, h).sub(h.mul(h.oneMinus()).mul(4)); };
      Loop({ start: int(0), end: int(80), type: 'int', condition: '<' }, () => {
        If(at.greaterThan(far).or(left.lessThan(0.03)), () => { Break(); });
        const p: N = o.add(r.mul(at)).add(vec3(0, MID, 0)).toVar(), s: N = shape(p).toVar(), bare: N = join(s).toVar();
        If(bare.greaterThan(4.6), () => { at.addAssign(bare.sub(3.6).clamp(0.8, 7)); }).Else(() => {
          // Its billows climb in the pillar and roll outward slowly in the roof.
          const lid: N = smoothstep(TOP - 9, TOP - 1, p.y).toVar(), a: N = u.t.mul(0.035).add(length(p.xz).mul(-0.02)), cs: N = cos(a), sn: N = sin(a);
          const c: N = vec3(p.x.mul(cs).add(p.z.mul(sn)), p.y, p.z.mul(cs).sub(p.x.mul(sn))).add(vec3(u.h.z.mul(31), 0, u.h.z.mul(17))).toVar();
          const c1: N = c.sub(vec3(0, u.t.mul(7.5), 0)), c2: N = c.sub(vec3(0, u.t.mul(1.1), 0));
          const big: N = mix(noise(c1.div(vec3(11, 13, 11))), noise(c2.div(vec3(15, 12, 15))), lid).toVar(), fine: N = mix(noise(c1.div(4.6)), noise(c2.div(5.6)), lid).toVar();
          const lump: N = float(0.58).sub(big).mul(mix(float(6), float(7.5), lid)).toVar();
          const d: N = bare.add(lump).add(fine.sub(0.45).mul(-2.1)).add(u.k.w.mul(6)).toVar();
          If(d.lessThan(0.3), () => {
            const step: N = float(0.62), dense: N = smoothstep(0.3, -1.6, d).mul(smoothstep(2, 11, at)).mul(mix(float(1), float(0.3), above.mul(lid))).toVar();
            const ps: N = p.add(sun.mul(2.4)).toVar(), ss: N = shape(ps).toVar(), lit: N = smoothstep(-2.2, 2.4, join(ss).add(lump)).mul(0.88).add(0.12), fold: N = smoothstep(0.62, 0.3, fine).toVar();
            const col: N = mix(vec3(0.004, 0.0035, 0.0034), vec3(0.06, 0.052, 0.047), lit).mul(fine.mul(0.9).add(0.45)).mul(tint).toVar();
            // Fire in its folds near the crater, and the crater's light on its flanks and under the roof.
            const low: N = exp(p.y.max(0).div(-5)).mul(u.h.x).toVar(), hot: N = smoothstep(0.45, 1, fold).mul(low).mul(1.1).add(smoothstep(0.75, 1.3, low).mul(0.3)).toVar();
            col.addAssign(emberColour(hot).mul(hot).mul(lookNum(MOUNTAIN_LOOK, 'columnFire')));
            const below: N = smoothstep(1.5, -5, p.y.sub(TOP)).mul(lid).mul(exp(length(p.xz).div(-9))).mul(1.5).add(exp(p.y.max(0).div(-9)).mul(0.55)).mul(u.h.x);
            col.addAssign(vec3(0.3, 0.052, 0.011).mul(below).mul(smoothstep(0.3, 0.72, fine).mul(1.15).add(0.06)).mul(u.h.y.mul(-0.1).add(0.38)));
            // Lightning inside it.
            const z: N = p.sub(u.flash.xyz);
            col.addAssign(vec3(0.62, 0.55, 1).mul(u.flash.w).mul(exp(dot(z, z).div(-46))).mul(fine.mul(0.9).add(0.3)));
            const pass: N = exp(dense.mul(step).mul(-2.6)).toVar();
            light.addAssign(col.mul(left.mul(pass.oneMinus())));
            left.mulAssign(pass);
            at.addAssign(step);
          }).Else(() => { at.addAssign(d.mul(0.55).clamp(0.4, 3)); });
        });
      });
      const a: N = left.oneMinus().toVar();
      return vec4(light.div(max(a, 0.001)), smoothstep(0.02, 0.97, a));
    })();
  }

  begin(t: number, warm: boolean): void { for (const s of this.all) { s.mesh.visible = warm; s.u.t.value = t % 2000; } }
  put(i: number, s: ColumnNow): void {
    const S = this.all[i];
    if (!S || s.head <= 0.2 || s.thin >= 0.99) return;
    const { mesh, u } = S, deep = new THREE.Vector3().crossVectors(s.e1, s.up);
    u.mid.value.copy(s.at).addScaledVector(s.up, MID);
    mesh.position.copy(u.mid.value);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(s.e1, s.up, deep));
    u.up.value.copy(s.up); u.side.value.copy(s.e1); u.deep.value.copy(deep);
    u.k.value.set(s.head, s.roof, s.foot, s.thin);
    u.h.value.set(s.heat, s.light, s.seed, 0);
    u.flash.value.copy(s.flash);
    mesh.visible = true;
  }
}
