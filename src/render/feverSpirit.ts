/**
 * The plague spirit (Wasting Fever), drawn as smoke: the sculpted head of feverFace.ts read by a short march through the
 * block of air it hangs in, bent and torn by slow billows, lit from above so that its eyes and cheeks lie in shadow, and
 * trailing away into tatters below. It gathers out of her dust, opens its mouth, breathes out and blows apart. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { billows } from './clouds';
import { FACE, faceBlock } from './feverFace';
import { FEVER_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Break, Fn, If, Loop, abs, cameraPosition, dot, exp, float, interleavedGradientNoise, length, max, min, mix, normalize, positionWorld, screenCoordinate, smoothstep, texture3D, uniform, vec2, vec3, vec4 } = tsl as any;

/** The block it hangs in (in its own size; the head is about 1.3 of it tall): half its width and depth, its foot and top. */
const BOX = { x: 1.05, z: 1.05, y0: -2.3, y1: 0.95 }, STEPS = 72;

export interface SpiritPose {
  /** Where the middle of its head is, the way it looks and its size (m). */
  at: THREE.Vector3; facing: THREE.Vector3; tilt: number; size: number;
  form: number; jaw: number; apart: number;
  /** How much of it there is; the way the air drags it (its own frame, m/s-ish); how light it is there. */
  there: number; drag: THREE.Vector3; light: number;
}
interface One { mesh: THREE.Mesh; u: Record<string, N> }

export class FeverSpirits {
  readonly group = new THREE.Group();
  private readonly ones: One[] = [];
  private readonly t: N = uniform(0);

  constructor(count: number) {
    this.group.name = 'fever-spirits';
    const { nx, ny, nz } = FACE, raw = faceBlock(), half = new Uint16Array(raw.length);
    for (let i = 0; i < raw.length; i++) half[i] = THREE.DataUtils.toHalfFloat(raw[i]);
    const face = new THREE.Data3DTexture(half as unknown as BufferSource as never, nx, ny, nz);
    face.format = THREE.RGFormat; face.type = THREE.HalfFloatType;
    face.minFilter = face.magFilter = THREE.LinearFilter;
    face.unpackAlignment = 1; face.needsUpdate = true;
    const n = 32, air = new THREE.Data3DTexture(billows(n) as unknown as BufferSource as never, n, n, n);
    air.format = THREE.RedFormat; air.type = THREE.UnsignedByteType;
    air.wrapS = air.wrapT = air.wrapR = THREE.RepeatWrapping;
    air.minFilter = air.magFilter = THREE.LinearFilter;
    air.unpackAlignment = 1; air.needsUpdate = true;
    for (let i = 0; i < count; i++) this.ones.push(this.one(face, air));
  }

  private one(face: THREE.Data3DTexture, air: THREE.Data3DTexture): One {
    const u: Record<string, N> = { at: uniform(new THREE.Vector3()), x: uniform(new THREE.Vector3(1, 0, 0)), y: uniform(new THREE.Vector3(0, 1, 0)), z: uniform(new THREE.Vector3(0, 0, 1)), k: uniform(new THREE.Vector4()), drag: uniform(new THREE.Vector4()), light: uniform(1), size: uniform(1) };
    const g = new THREE.BoxGeometry(BOX.x * 2, BOX.y1 - BOX.y0, BOX.z * 2).translate(0, (BOX.y1 + BOX.y0) / 2, 0);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const c = (k: string): N => { const v = lookColour(FEVER_LOOK[k]); return vec3(v.r, v.g, v.b); }, t = this.t;
    // k: how far gathered, mouth open, blown apart, how much there is.
    const lo: N = vec3(-FACE.x, FACE.y0, -FACE.z), span: N = vec3(FACE.x * 2, FACE.y1 - FACE.y0, FACE.z * 2);
    const head = (p: N): N => { const s: N = texture3D(face, p.sub(lo).div(span), 0).rg; return mix(s.x, s.y, u.k.y); };
    const noise = (p: N): N => texture3D(air, p, 0).r;
    const made: N = Fn(() => {
      const own = (v: N): N => vec3(dot(v, u.x), dot(v, u.y), dot(v, u.z));
      const ro: N = own(cameraPosition.sub(u.at)).div(u.size).toVar(), rd: N = own(normalize(positionWorld.sub(cameraPosition))).toVar();
      const inv: N = vec3(1).div(rd.add(vec3(1e-5))), a: N = vec3(-BOX.x, BOX.y0, -BOX.z).sub(ro).mul(inv).toVar(), b: N = vec3(BOX.x, BOX.y1, BOX.z).sub(ro).mul(inv).toVar();
      const near: N = min(a, b), away: N = max(a, b), t0: N = max(max(near.x, near.y), max(near.z, 0)).toVar(), t1: N = min(away.x, min(away.y, away.z)).toVar();
      const step: N = max(t1.sub(t0), 0).div(STEPS).toVar(), at: N = t0.add(step.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar();
      const sum: N = vec3(0).toVar(), left: N = float(1).toVar(), loose: N = u.k.x.oneMinus().mul(0.75).add(u.k.z).toVar();
      // The light on its form: from above, and a little from the eye's side.
      const L: N = normalize(vec3(-0.46, 0.6, 0.66)).toVar();
      Loop(STEPS, () => {
        const p: N = ro.add(rd.mul(at)).toVar();
        const low: N = smoothstep(0.1, -1.3, p.y).toVar();
        // The air drags it back and pulls it apart, the more so lower down.
        const flow: N = p.sub(u.drag.xyz.mul(t.mul(0.35))), n1: N = noise(flow.mul(0.42).add(vec3(0.1, t.mul(-0.05), 0.3))).sub(0.42).toVar(), n2: N = noise(flow.mul(1.15).add(vec3(0.6, t.mul(-0.11), 0.2))).sub(0.42).toVar();
        const amp: N = low.mul(0.32).add(0.035).add(loose.mul(0.62)).toVar();
        const q: N = p.add(vec3(n1, n2, n1.negate()).mul(amp)).add(u.drag.xyz.mul(low.mul(low).add(loose.mul(0.35)))).toVar();
        const d: N = head(q).toVar();
        // The head: all but solid, its skin a hand's breadth of smoke; below, the shroud thins into tatters.
        const inBlock: N = smoothstep(FACE.y0 + 0.04, FACE.y0 + 0.42, q.y).mul(smoothstep(FACE.x, FACE.x - 0.05, abs(q.x))).mul(smoothstep(FACE.z, FACE.z - 0.05, abs(q.z)));
        const r: N = length(vec2(q.x, q.z)).toVar(), n3: N = noise(vec3(q.x.mul(1.9), q.y.mul(0.75).add(t.mul(0.16)), q.z.mul(1.9)).add(n1.mul(0.3))).sub(0.4).toVar();
        // (The shroud is worn through and streams; the face in it is whole.)
        const cloth: N = smoothstep(0.34, 0.5, r).max(smoothstep(0.46, 0.68, p.y)).max(low).toVar();
        const skin: N = smoothstep(0.035, -0.02, d.add(n2.mul(loose.mul(0.35).add(0.012))).add(n3.max(-0.1).mul(cloth.mul(0.3).add(0.03)))).mul(inBlock).mul(cloth.mul(-0.35).add(1)).toVar();
        const strand: N = smoothstep(0.02, 0.3, n2.mul(0.9).add(n1.mul(0.7)).add(0.06));
        const tatter: N = smoothstep(0.75, 0.3, r.add(smoothstep(-0.6, -2.2, p.y).mul(0.32))).mul(smoothstep(-0.25, -0.8, p.y)).mul(smoothstep(BOX.y0 + 0.05, -1.1, p.y)).mul(strand);
        const mist: N = smoothstep(0.17, 0.0, d).mul(0.05).mul(inBlock);
        const D: N = skin.mul(float(30).sub(loose.mul(22)).sub(cloth.mul(12))).add(tatter.mul(4.5)).add(mist.mul(9)).mul(u.k.w).mul(smoothstep(0.0, 0.35, u.k.x)).mul(smoothstep(1, 0.55, u.k.z.add(n1.mul(0.5)))).toVar();
        If(D.greaterThan(0.02), () => {
          const slope: N = head(q.add(L.mul(0.055))).sub(d).div(0.055).clamp(-1, 1), open: N = head(q.add(vec3(0, 0.11, 0.15))).div(0.17).clamp(0, 1);
          const form: N = slope.mul(0.5).add(0.5).pow(1.6).mul(open.mul(0.8).add(0.2)), wash: N = n1.mul(0.9).add(0.5).clamp(0, 1);
          const lit: N = mix(wash.mul(0.4).add(p.y.mul(0.08)), form.mul(n3.mul(0.7).add(1.12)), skin.max(0.15)).mul(cloth.mul(-0.55).add(1)).clamp(0, 1).toVar();
          const col: N = mix(mix(c('spiritShade'), c('spiritColour'), smoothstep(0.08, 0.6, lit)), c('spiritPale'), smoothstep(0.45, 0.95, lit)).mul(mix(vec3(0.05, 0.075, 0.1), vec3(0.72, 0.72, 0.7), u.light)).toVar();
          const keep: N = exp(D.mul(step).negate()).toVar();
          sum.addAssign(col.mul(left).mul(keep.oneMinus()));
          left.mulAssign(keep);
        });
        // Two embers far back in the sockets, and a dull glow down its throat as it breathes.
        const e: N = length(vec3(abs(q.x).sub(0.128), q.y.sub(0.022), q.z.sub(0.215))), ember: N = smoothstep(0.075, 0.0, e).pow(2.5).mul(lookNum(FEVER_LOOK, 'ember')).mul(smoothstep(0.55, 0.95, u.k.x)).mul(u.k.z.oneMinus());
        const deep: N = smoothstep(0.13, 0.0, length(vec3(q.x, q.y.add(0.42).mul(0.6), q.z.sub(0.12)))).mul(u.k.y).mul(lookNum(FEVER_LOOK, 'throat'));
        sum.addAssign(c('emberColour').mul(ember.add(deep)).mul(left).mul(step.mul(30)).mul(u.k.w).mul(u.light.oneMinus().mul(0.6).add(0.55)));
        If(left.lessThan(0.02), () => { Break(); });
        at.addAssign(step);
      });
      return vec4(sum, left.oneMinus());
    })();
    m.colorNode = made.rgb;
    m.opacityNode = made.a;
    m.fog = false;
    m.name = 'fever-spirit';
    const mesh = new THREE.Mesh(g, m);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 13;
    mesh.name = 'fever-spirit';
    this.group.add(mesh);
    return { mesh, u };
  }

  begin(t: number, warm: boolean): void {
    this.t.value = t % 3600;
    for (const o of this.ones) o.mesh.visible = warm;
  }

  put(slot: number, p: SpiritPose): void {
    const o = this.ones[slot];
    if (!o || p.there <= 0.01) return;
    const up = p.at.clone().normalize(), z = p.facing.clone().addScaledVector(up, -p.facing.dot(up)).normalize(), x = new THREE.Vector3().crossVectors(up, z);
    const y = up.clone().applyAxisAngle(x, p.tilt);
    z.applyAxisAngle(x, p.tilt);
    o.u.at.value.copy(p.at); o.u.x.value.copy(x); o.u.y.value.copy(y); o.u.z.value.copy(z);
    o.u.k.value.set(p.form, p.jaw, p.apart, p.there);
    o.u.drag.value.set(p.drag.dot(x), p.drag.dot(y), p.drag.dot(z), 0);
    o.u.light.value = p.light; o.u.size.value = p.size;
    o.mesh.matrix.makeBasis(x, y, z).scale(new THREE.Vector3(p.size, p.size, p.size)).setPosition(p.at);
    o.mesh.matrixWorldNeedsUpdate = true;
    o.mesh.visible = true;
  }
}
