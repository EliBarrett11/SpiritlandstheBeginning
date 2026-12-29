/**
 * Whirlwind's storm: a body of turning dust, marched through. A cloud hangs over it; a finger of it reaches down and the
 * dust climbs up to meet it. Now and then the dust draws together into a dancer (windRun.ts: pose): the storm's foot is
 * her skirt, her arms sweep, her hair streams, and she wears a carved mask (windMask.ts). Lit by the sun or the moon;
 * what stands in it or before it hides it (pictureDepth.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { billows } from './clouds';
import { fogU } from './fogTint';
import { gradeSun, mistTint } from './mistLight';
import { pictureDepth } from './pictureDepth';
import { WIND_LOOK, lookColour, lookNum } from './spellLooks';
import { MASK, maskBlock } from './windMask';
import { CLOUD_Y, TALL, WAIST, type Dancer, type Land } from './windRun';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Break, Fn, If, Loop, abs, atan, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, exp, float, getViewPosition, int, interleavedGradientNoise, length, max, min, mix, normalize, positionWorld, pow, property, screenCoordinate, screenUV, sin, smoothstep, texture3D, uniform, uniformArray, vec2, vec3, vec4 } = tsl as any;

export const STORMS = 3;
/** The box it is all in: half its width, its foot and its top (storm metres). */
const HALF = 11.5, LOW = -1.5, TOP = 30.5;
const STEPS = 64;
/** The mask: how large (storm metres for one of its own), how far before the middle of her head. */
const MASK_BIG = 1.55, MASK_OUT = 0.8;

export interface StormNow {
  /** Its foot on the ground, and its own axes (up is y). */
  foot: THREE.Vector3; x: THREE.Vector3; up: THREE.Vector3; z: THREE.Vector3;
  size: number;
  /** How far its top leads (its own x, z, m), its slow snaking (a turn), how far it has turned (whole turns) and climbed. */
  lean: readonly [number, number]; snake: number; turn: number; climb: number;
  tip: number; rise: number; cloud: number; dancer: number; gone: number;
  light: number; land: Land; high: Land; pose: Dancer; seed: number;
  /** A flicker inside it: where (its own metres), how bright. */
  flash: readonly [number, number, number, number];
}

/** Half its width at height y (windRun.ts: radiusAt), for shaders. */
export const radiusNode = (y: N, k: N): N => {
  const h: N = max(y, 0), storm: N = exp(h.div(-1.5)).mul(1.9).add(1.25).add(pow(h.div(TALL).add(1e-4), 1.8).mul(5));
  const skirt: N = pow(h.div(WAIST).oneMinus().max(1e-4), 1.2).mul(4.5).add(pow(h.sub(13).div(TALL - 13).max(1e-4), 1.25).mul(6.2)).add(0.8);
  return mix(storm, skirt, k);
};
/** The middle of it at height y (x, z): lean.xy: how far the top leads; lean.z: the snaking. */
export const middleNode = (y: N, lean: N): N => {
  const h: N = max(y, 0), b: N = h.div(8).min(1).mul(0.62);
  return lean.xy.mul(pow(h.div(TALL).add(1e-4), 1.4)).add(vec2(sin(h.mul(0.23).add(lean.z)), sin(h.mul(0.19).add(lean.z.mul(1.3)).add(2))).mul(b));
};

const JOINTS = 12;

export class WindStorm {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; u: Record<string, N>; joints: THREE.Vector4[] }[] = [];

  constructor() {
    const n = 40, air = new THREE.Data3DTexture(billows(n) as unknown as BufferSource as never, n, n, n);
    air.format = THREE.RedFormat; air.type = THREE.UnsignedByteType;
    air.wrapS = air.wrapT = air.wrapR = THREE.RepeatWrapping;
    const raw = maskBlock(), half = Uint16Array.from(raw, (x) => THREE.DataUtils.toHalfFloat(x)), face = new THREE.Data3DTexture(half as unknown as BufferSource as never, MASK.nx, MASK.ny, MASK.nz);
    face.format = THREE.RedFormat; face.type = THREE.HalfFloatType;
    for (const t of [air, face]) { t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; }
    for (let i = 0; i < STORMS; i++) {
      const u: Record<string, N> = {}, joints = Array.from({ length: JOINTS }, () => new THREE.Vector4());
      for (const k of ['foot', 'x', 'up', 'z', 'look', 'crown', 'lowDust', 'lowDeep', 'highDust', 'highDeep']) u[k] = uniform(new THREE.Vector3());
      for (const k of ['lean', 'form', 'k', 'flash']) u[k] = uniform(new THREE.Vector4());
      for (const k of ['size', 'turn', 'climb', 'light', 'seed']) u[k] = uniform(1);
      u.j = uniformArray(joints, 'vec4');
      const g = new THREE.BoxGeometry(HALF * 2, TOP - LOW, HALF * 2).translate(0, (TOP + LOW) / 2, 0);
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      const made: N = this.march(u, air, face);
      m.colorNode = made.light.rgb;
      m.opacityNode = made.light.a;
      m.depthNode = made.depth;
      m.fog = false;
      m.name = 'wind-storm';
      const mesh = new THREE.Mesh(g, m);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 11;
      mesh.name = 'wind-storm';
      this.group.add(mesh);
      this.all.push({ mesh, u, joints });
    }
    this.group.name = 'wind-storms';
  }

  private march(u: Record<string, N>, air: THREE.Data3DTexture, face: THREE.Data3DTexture): { light: N; depth: N } {
    const c = (k: string): N => { const v = lookColour(WIND_LOOK[k]); return vec3(v.r, v.g, v.b); }, num = (k: string): number => lookNum(WIND_LOOK, k);
    const noise = (p: N): N => texture3D(air, p, 0).r;
    const J = (i: number): N => u.j.element(i).xyz;
    // form: the finger's tip, how high the dust has come, how much cloud, how much of her there is. k: come apart (x), thickness (y).
    const cone = (p: N, a: N, b: N, ra: number, rb: number): N => { const ab: N = b.sub(a), h: N = dot(p.sub(a), ab).div(max(dot(ab, ab), 0.01)).clamp(0, 1); return length(p.sub(a).sub(ab.mul(h))).sub(mix(float(ra), float(rb), h)); };
    const join = (a: N, b: N, k: number): N => { const h: N = max(float(k).sub(abs(a.sub(b))), 0).div(k); return min(a, b).sub(h.mul(h).mul(k * 0.25)); };
    // Joints: 0 waist, 1 chest, 2 head, 3-4 shoulders, 5-6 elbows, 7-8 hands, 9-11 hair.
    const body = (p: N): N => {
      let d: N = cone(p, J(0), J(1), 0.82, 1.28);
      d = join(d, cone(p, J(3), J(4), 0.72, 0.72), 0.8);
      d = join(d, cone(p, J(1), J(2), 0.75, 0.42), 0.6);
      d = join(d, length(p.sub(J(2))).sub(1.02), 0.35);
      for (const k of [0, 1]) { d = join(d, cone(p, J(3 + k), J(5 + k), 0.62, 0.42), 0.4); d = join(d, cone(p, J(5 + k), J(7 + k), 0.42, 0.2), 0.3); }
      return d;
    };
    const hair = (p: N): N => join(join(cone(p, J(2), J(9), 1.0, 0.95), cone(p, J(9), J(10), 0.95, 0.75), 0.5), cone(p, J(10), J(11), 0.75, 0.15), 0.5);
    const inMask = (p: N): N => p.sub(vec3(-MASK.x, MASK.y0, MASK.z0)).div(vec3(MASK.x * 2, MASK.y1 - MASK.y0, MASK.z1 - MASK.z0));
    const depth: N = property('float', 'windDepth');
    const light: N = Fn(() => {
      const ray: N = normalize(positionWorld.sub(cameraPosition)).toVar(), own = (v: N): N => vec3(dot(v, u.x), dot(v, u.up), dot(v, u.z));
      const o: N = own(cameraPosition.sub(u.foot)).div(u.size).toVar(), r: N = own(ray).toVar(), inv: N = vec3(1).div(r.add(vec3(1e-5))).toVar();
      const a0: N = vec3(-HALF, LOW, -HALF).sub(o).mul(inv), a1: N = vec3(HALF, TOP, HALF).sub(o).mul(inv), lo: N = min(a0, a1), hi: N = max(a0, a1);
      const near: N = max(max(lo.x, lo.y), max(lo.z, 0)).toVar(), far: N = min(hi.x, min(hi.y, hi.z)).toVar();
      if (pictureDepth.node) far.assign(min(far, length(getViewPosition(screenUV, pictureDepth.node.sample(screenUV).r, fogU.projInv)).div(u.size)));
      const grain: N = interleavedGradientNoise(screenCoordinate.xy).toVar(), at: N = near.add(grain.mul(0.5)).toVar();
      const sum: N = vec3(0).toVar(), left: N = float(1).toVar(), first: N = float(-1).toVar();
      const sun: N = own(gradeSun).toVar(), flat: N = sun.xz.div(length(sun.xz).max(0.05)).toVar(), night: N = smoothstep(0.1, 0.5, u.light).oneMinus().toVar(), tint: N = mistTint(u.light).toVar(), her: N = u.form.w, above: N = smoothstep(11, 24, o.y).toVar();

      // ---- the mask first: its surface where the line of sight meets it
      const hit: N = float(1e6).toVar(), clay: N = vec3(0).toVar(), solid: N = smoothstep(0.55, 0.95, her).mul(smoothstep(0.55, 0.2, u.k.x)).toVar();
      If(solid.greaterThan(0.01), () => {
        const mid: N = J(2).add(u.look.mul(MASK_OUT)), y: N = u.crown, x: N = y.cross(u.look).toVar(), into = (v: N): N => vec3(dot(v, x), dot(v, y), dot(v, u.look));
        const q0: N = into(o.sub(mid)).div(MASK_BIG).toVar(), qd: N = into(r).toVar(), b: N = dot(q0, qd).negate().toVar(), miss: N = length(q0.add(qd.mul(b)).sub(vec3(0, 0.12, 0)));
        If(miss.lessThan(1.45), () => {
          const s: N = b.sub(1.5).max(0).toVar(), dist = (q: N): N => { const e: N = inMask(q), out: N = length(max(abs(e.sub(0.5)).sub(0.49), 0).mul(vec3(MASK.x * 2, MASK.y1 - MASK.y0, MASK.z1 - MASK.z0))); return texture3D(face, e.clamp(0.01, 0.99), 0).r.add(out); };
          const d: N = float(1).toVar();
          Loop({ start: int(0), end: int(26), type: 'int', condition: '<', name: 'mk' }, () => {
            d.assign(dist(q0.add(qd.mul(s))));
            If(d.lessThan(0.006).or(s.greaterThan(b.add(1.6))), () => { Break(); });
            s.addAssign(d.mul(0.9).max(0.004));
          });
          If(d.lessThan(0.02).and(s.lessThan(b.add(1.6))), () => {
            const q: N = q0.add(qd.mul(s)).toVar(), e = 0.022, dd: N = dist(q);
            const nn: N = normalize(vec3(dist(q.add(vec3(e, 0, 0))).sub(dd), dist(q.add(vec3(0, e, 0))).sub(dd), dist(q.add(vec3(0, 0, e))).sub(dd))).toVar();
            hit.assign(s.mul(MASK_BIG));
            // White clay over dark wood, worn at its edges; ochre bands under the eyes and down the brow, the crest and rim ochre.
            const ax: N = abs(q.x), wood: N = noise(vec3(q.x.mul(1.4), q.y.mul(0.35), q.z.mul(1.4))).sub(0.45), fine: N = noise(q.mul(1.9)).sub(0.45);
            const band = (v: N, m: number, w: number): N => smoothstep(w, w * 0.6, abs(v.sub(m)));
            const rimR: N = length(vec2(q.x.div(0.6), q.y.add(0.05).div(0.96)));
            const paint: N = max(max(band(q.y.add(ax.mul(0.35)), -0.13, 0.026), band(q.y.add(ax.mul(0.35)), -0.21, 0.018)).mul(smoothstep(0.13, 0.17, ax)), max(band(q.x, 0, 0.03).mul(smoothstep(0.26, 0.32, q.y)), smoothstep(0.93, 0.97, rimR))).max(smoothstep(0.74, 0.8, q.y)).toVar();
            const dark: N = max(smoothstep(0.1, 0.03, length(vec2(q.y.sub(0.045), ax.sub(0.255).mul(0.2)))).mul(0.75), smoothstep(0.05, 0.02, length(vec2(q.y.add(0.505), q.x.mul(0.22))))).toVar();
            const base: N = mix(mix(c('claySkin'), c('woodColour'), max(smoothstep(0.025, 0.008, abs(wood.add(fine.mul(0.25)).add(0.02))).mul(0.6), smoothstep(0.42, 0.5, wood.add(fine.mul(0.5))))), c('ochreColour'), paint.mul(0.9)).mul(dark.mul(0.75).oneMinus()).mul(fine.mul(0.5).add(1));
            const ls: N = into(sun), open: N = dist(q.add(nn.mul(0.12))).div(0.12).clamp(0.25, 1);
            const lit: N = dot(nn, ls).max(0).mul(0.62).add(nn.y.mul(0.12).add(0.24).mul(open)).add(night.mul(nn.z.max(0)).mul(open).mul(0.75)).toVar();
            clay.assign(base.mul(lit).mul(tint).mul(1.25).add(base.mul(c('rimColour')).mul(night).mul(lit).mul(0.42)).add(c('glowColour').mul(night).mul(nn.z.oneMinus().max(0).mul(0.16))));
          });
        });
      });

      // ---- the storm
      // How far outside it a place is (m; below 0 inside): the funnel (x), her body (y), the cloud (z).
      const parts = (p0: N, rough: N): N => {
        const p: N = p0.sub(vec3(0)).toVar(), m: N = middleNode(p.y, u.lean), q: N = p.xz.sub(m).toVar(), d: N = length(q).toVar();
        const wide: N = radiusNode(p.y, her).toVar();
        // Her skirt hangs in pleats that wind round her.
        const a: N = atan(q.y, q.x), pleat: N = sin(a.mul(9).add(p.y.mul(0.55)).add(u.turn.mul(6.2832 * 2))).mul(smoothstep(WAIST, 1, p.y)).mul(her).mul(0.3);
        const tube: N = d.sub(wide.add(pleat)).add(rough);
        // Nothing yet between the cloud's finger and the climbing dust; and at the end it falls away from below her waist up.
        const gap: N = min(u.form.x.sub(p.y), p.y.sub(u.form.y)).max(-1);
        const funnel: N = max(tube, gap.mul(0.8)).add(u.k.x.mul(5)).add(smoothstep(12.5, 11, p.y).mul(smoothstep(9.6, 11, p.y)).mul(her).mul(0.4));
        // (The cloud: arms that wind in to the middle, over which it is open.)
        const arm: N = sin(a.mul(2).add(d.mul(0.75)).add(u.turn.mul(6.2832))).mul(0.5).add(0.5), ring: N = d.sub(5.2).div(3.6);
        const cl: N = length(vec2(ring, p.y.sub(CLOUD_Y).sub(d.mul(-0.12)).div(1.7))).sub(1).mul(2.2).add(rough.mul(1.6)).add(arm.oneMinus().mul(1.5)).add(u.form.z.oneMinus().mul(3));
        return vec3(funnel, float(9), cl);
      };
      const figure = (p: N, fine: N): N => {
        const q: N = p.sub(vec3(middleNode(p.y, u.lean), 0).xzy).toVar();
        return min(body(q).add(fine.mul(0.5)), hair(q).add(fine.mul(1.5)).add(0.1)).add(her.oneMinus().mul(3)).add(u.k.x.mul(3.5));
      };
      Loop({ start: int(0), end: int(STEPS), type: 'int', condition: '<' }, () => {
        If(at.greaterThan(far).or(left.lessThan(0.025)), () => { Break(); });
        const p: N = o.add(r.mul(at)).toVar(), m: N = middleNode(p.y, u.lean).toVar(), q: N = p.xz.sub(m).toVar(), round: N = length(q).toVar();
        // A first look, without the billows: far outside, a long step.
        const plain: N = parts(p, float(0)).toVar(), nearHer: N = float(9).toVar();
        If(her.greaterThan(0.02).and(p.y.greaterThan(WAIST - 2)).and(p.y.lessThan(24)), () => { nearHer.assign(figure(p, float(0))); });
        const bare: N = min(min(plain.x, plain.z), nearHer).toVar(), low: N = max(p.y.sub(1.4), round.sub(7.5)).toVar();
        If(min(bare, low).greaterThan(1.7), () => { at.addAssign(min(bare, low).sub(1.2).mul(0.8).clamp(0.4, 4)); }).Else(() => {
          // Billows drawn out round it: streaks that wind up it as it turns.
          const a: N = atan(q.y, q.x).div(6.28318).toVar(), v: N = p.y.mul(0.16).sub(u.climb).toVar();
          const n1: N = noise(vec3(a.mul(2).add(u.turn), v.add(a), round.mul(0.09).add(u.seed))).toVar();
          const n2: N = noise(vec3(a.mul(5).add(u.turn.mul(2)), v.mul(3).add(a.mul(2)), round.mul(0.22).add(u.seed))).toVar();
          const rough: N = float(0.5).sub(n1).mul(2.4).add(float(0.42).sub(n2).mul(1.7)).mul(round.mul(0.16).add(0.55)).toVar();
          const f: N = parts(p, rough).toVar(), b: N = float(9).toVar();
          If(nearHer.lessThan(2.2), () => { b.assign(figure(p, float(0.45).sub(noise(vec3(p.x.mul(0.23), p.y.mul(0.1).sub(u.climb.mul(1.5)), p.z.mul(0.23))).mul(0.8).add(n1.mul(0.2))))); });
          // The dust flying low over the ground toward it.
          const mist: N = smoothstep(1.5, 0.1, p.y.add(rough.mul(0.5))).mul(smoothstep(7.4, 3.5, round)).mul(smoothstep(0.42, 0.62, n1.mul(0.7).add(n2.mul(0.4)))).mul(smoothstep(1, 6, u.form.y)).mul(u.k.x.oneMinus()).mul(0.5);
          const air0: N = smoothstep(0.3, -1.5, f.x).mul(1.1).toVar(), of: N = smoothstep(0.12, -0.3, b).mul(2.6).toVar(), cl: N = smoothstep(0.5, -1.4, f.z).mul(0.7).toVar();
          // (Round her body the storm is thinner, so that she stands clear in it.)
          const clear: N = her.mul(smoothstep(WAIST - 0.5, WAIST + 1.5, p.y)).mul(smoothstep(21, 17, p.y)).mul(0.93);
          // Seen from above, what hangs over her is thin.
          const over0: N = above.mul(smoothstep(15, 20, p.y)).mul(her.mul(0.3).add(0.62)).oneMinus();
          const dense: N = max(max(air0.mul(clear.oneMinus()).mul(over0), of), max(cl.mul(over0.mul(over0)).mul(smoothstep(1.5, 11, at)), mist)).mul(u.k.y).toVar();
          If(dense.greaterThan(0.015), () => {
            const stepLen: N = mix(float(0.52), float(0.3), smoothstep(0.2, 1.5, of)).toVar();
            // Light: which side of the column it is on, how deep in it lies, and the billows' own shade.
            const sideLit: N = dot(q.div(round.add(0.3)), flat).mul(0.5).add(0.5).toVar();
            const deepIn: N = min(f.x, min(b, f.z)).negate().toVar();
            const over: N = her.greaterThan(0.05).select(smoothstep(-0.9, 0.9, figure(p.add(sun.mul(1.1)), float(0.35).sub(n2.mul(0.8)))), float(1));
            const isHer: N = of.div(of.add(air0.mul(clear.oneMinus())).add(cl).add(mist).add(0.01)).toVar();
            const lit: N = mix(sideLit.mul(sideLit), over.mul(0.9).add(sideLit.mul(0.1)), isHer).mul(smoothstep(2.2, -0.2, deepIn).mul(0.55).add(0.45)).mul(smoothstep(0.22, 0.72, n2.mul(0.75).add(n1.mul(0.35))).mul(1.15).add(0.18)).clamp(0, 1.3).toVar();
            const h: N = smoothstep(3, 21, p.y), dust: N = mix(u.lowDust, u.highDust, h), deep: N = mix(u.lowDeep, u.highDeep, h);
            const cloudy: N = smoothstep(17, 25, p.y).mul(0.85).max(cl.div(cl.add(air0).add(0.05)).mul(smoothstep(20, 24, p.y))).toVar();
            const shade: N = mix(deep, c('cloudDeep'), cloudy), pale: N = mix(dust, c('cloudColour'), cloudy);
            const col: N = mix(shade.mul(num('shaded') * 2), pale.mul(num('sunlit')), smoothstep(0.02, 0.85, lit)).mul(mix(float(1), float(1.12), isHer)).mul(tint).toVar();
            // By night: the moon along its edge, a cold glow deep inside, the flicker of dry sparks.
            const edge: N = smoothstep(0.55, 0.05, deepIn).mul(sideLit.mul(sideLit)), q3: N = p.sub(u.flash.xyz), fl: N = u.flash.w.div(dot(q3, q3).mul(0.35).add(1));
            col.addAssign(c('rimColour').mul(edge.mul(night).mul(num('nightRim') * 0.12)));
            col.addAssign(c('glowColour').mul(night.mul(smoothstep(0.2, 1.9, deepIn)).mul(lit.mul(lit).mul(1.5).add(0.12)).mul(num('nightGlow') * 0.6).mul(smoothstep(24, 8, p.y)).add(isHer.mul(night).mul(0.05))));
            col.addAssign(c('rimColour').mul(night.mul(cloudy).mul(lit.mul(0.09).add(0.014))));
            col.addAssign(c('sparkColour').mul(fl).mul(num('sparks')));
            const gone: N = exp(dense.mul(stepLen).mul(-num('thick') * 1.5)).toVar();
            // The mask stands at its own depth in the dust.
            If(hit.lessThan(at.add(stepLen)).and(solid.greaterThan(0.01)), () => { sum.addAssign(clay.mul(left).mul(solid)); left.mulAssign(solid.oneMinus()); solid.assign(0); });
            sum.addAssign(col.mul(left.mul(gone.oneMinus())));
            left.mulAssign(gone);
            If(first.lessThan(0).and(left.lessThan(0.75)), () => { first.assign(at); });
            at.addAssign(stepLen);
          }).Else(() => { at.addAssign(clamp(min(min(f.x, f.z), b).mul(0.6), 0.3, 1.5)); });
        });
      });
      If(solid.greaterThan(0.01).and(hit.lessThan(far)), () => { sum.addAssign(clay.mul(left).mul(solid)); left.mulAssign(solid.oneMinus()); });
      // Where it begins to hide things: the depth it is tested at, against leaves (which the picture's depth does not have).
      const front: N = cameraPosition.add(ray.mul(max(first.lessThan(0).select(near.max(at.min(far).sub(1)), first), 0.2).mul(u.size))), clip: N = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(front, 1)));
      depth.assign(clip.z.div(clip.w).clamp(0, 1));
      return vec4(sum, left.oneMinus());
    })();
    return { light, depth: Fn(() => { light.toVar(); return depth; })() };
  }

  begin(warm: boolean): void { for (const s of this.all) s.mesh.visible = warm; }

  put(i: number, s: StormNow): void {
    const S = this.all[i];
    if (!S) return;
    const { mesh, u, joints } = S, P = s.pose;
    u.foot.value.copy(s.foot); u.x.value.copy(s.x); u.up.value.copy(s.up); u.z.value.copy(s.z);
    u.size.value = s.size; u.turn.value = s.turn % 1; u.climb.value = s.climb % 1; u.light.value = s.light; u.seed.value = s.seed;
    u.lean.value.set(s.lean[0], s.lean[1], s.snake, 0);
    u.form.value.set(s.tip, s.rise, s.cloud, s.dancer);
    u.k.value.set(s.gone, 1, 0, 0);
    u.flash.value.set(...s.flash);
    u.look.value.set(...P.look); u.crown.value.set(...P.crown);
    u.lowDust.value.set(...s.land.dust); u.lowDeep.value.set(...s.land.deep); u.highDust.value.set(...s.high.dust); u.highDeep.value.set(...s.high.deep);
    [[0, WAIST - 0.6, 0], P.chest, P.head, ...P.shoulders, ...P.elbows, ...P.hands, ...P.hair].forEach((q, k) => joints[k].set(q[0], q[1], q[2], 0));
    mesh.matrix.makeBasis(s.x, s.up, s.z).scale(new THREE.Vector3(s.size, s.size, s.size)).setPosition(s.foot);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.visible = true;
  }
}
