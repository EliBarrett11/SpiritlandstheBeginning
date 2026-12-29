/**
 * Sky Spear's storm: one body of cloud, marched through: a thunderhead turning over the spot, and the giant arm that
 * reaches out of it with the spear. The arm is a shape (upper arm and forearm worked out, the hand from a small box of
 * distances with two poses, a fist and an open hand) whose skin is cloud: eaten away at its edges, lightning running in
 * its veins. Lit by the sun or moon, by flashes inside it and by the spear. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { billows } from './clouds';
import { gradeSun, mistTint } from './mistLight';
import { DRAWN } from './spearRun';
import { SPEAR_LOOK, lookColour, lookNum } from './spellLooks';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { Break, Fn, If, Loop, abs, cameraPosition, clamp, cos, cross, dot, exp, float, int, interleavedGradientNoise, length, max, min, mix, normalize, positionWorld, screenCoordinate, sin, smoothstep, texture3D, uniform, vec3, vec4 } = tsl as any;

type V3 = readonly [number, number, number];
/** The hand's box: half its side (m) and points along it. */
const HALF = 2.7, SIDE = 40;
/** How much larger than those distances the hand is. */
const BIG = 1.42;
export const STORMS = 2;

/** The hand: the shaft runs through it along x, its wrist lies at -y, the back of it at -z. Distances (m): a fist, and open. */
export function handBox(): Float32Array {
  const fing = [-0.72, -0.24, 0.24, 0.7], len = [0.92, 1.04, 1, 0.8];
  type Bone = readonly [V3, V3, number, number];
  const palm: Bone[] = [...fing.map((x, i): Bone => [[x * 0.55, -1.75, -0.3], [x, 0.3, -0.45 + 0.05 * Math.abs(i - 1.5)], 0.42, 0.32]), [[-0.35, -1.1, -0.1], [0.35, -1, -0.1], 0.5, 0.5]];
  const fist: Bone[] = [...palm], open: Bone[] = [...palm];
  fing.forEach((x, i) => {
    const k = len[i], a: V3 = [x, 0.3, -0.45], b: V3 = [x, 0.62 * k, 0.3], c: V3 = [x, 0.02, 0.72 * k], d: V3 = [x * 0.96, -0.42, 0.42];
    fist.push([a, b, 0.31, 0.29], [b, c, 0.29, 0.26], [c, d, 0.26, 0.22]);
    const p: V3 = [x * 1.25, 0.3 + 0.75 * k, -0.2], q: V3 = [x * 1.5, 0.3 + 1.3 * k, 0.1], r: V3 = [x * 1.62, 0.3 + 1.72 * k, 0.42];
    open.push([a, p, 0.31, 0.27], [p, q, 0.27, 0.23], [q, r, 0.23, 0.16]);
  });
  fist.push([[-0.55, -1.3, 0.05], [-0.72, -0.75, 0.6], 0.42, 0.33], [[-0.72, -0.75, 0.6], [0.1, -0.55, 0.92], 0.32, 0.25]);
  open.push([[-0.55, -1.3, 0.05], [-1.2, -0.7, 0.45], 0.42, 0.31], [[-1.2, -0.7, 0.45], [-1.65, 0.1, 0.65], 0.3, 0.2]);
  const cone = ([a, b, ra, rb]: Bone, x: number, y: number, z: number): number => {
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
    return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - ra - (rb - ra) * h;
  };
  const joined = (bones: Bone[], x: number, y: number, z: number): number => { let d = 9; for (const b of bones) { const e = cone(b, x, y, z), h = Math.max(0.16 - Math.abs(d - e), 0) / 0.16; d = Math.min(d, e) - h * h * 0.04; } return d; };
  const out = new Float32Array(SIDE ** 3 * 2);
  for (let k = 0, o = 0; k < SIDE; k++) for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++, o += 2) {
    const x = ((i + 0.5) / SIDE * 2 - 1) * HALF, y = ((j + 0.5) / SIDE * 2 - 1) * HALF, z = ((k + 0.5) / SIDE * 2 - 1) * HALF;
    out[o] = joined(fist, x, y, z); out[o + 1] = joined(open, x, y, z);
  }
  return out;
}

/** What a storm is like this frame. Places in the storm's own sizes: x along the picture, y above the spot, z toward the back. */
export interface StormNow {
  /** The spot struck, on the ground, its up, and the way across the picture. */
  at: THREE.Vector3; up: THREE.Vector3; side: THREE.Vector3;
  cloud: number; thick: number; arm: number; open: number;
  shoulder: readonly [number, number]; elbow: readonly [number, number]; hand: readonly [number, number]; aim: readonly [number, number];
  turn: number; seed: number; light: number;
  /** Two flashes inside the cloud (w: how bright), and how bright the spear in the hand is. */
  flash: readonly [THREE.Vector4, THREE.Vector4]; spear: number;
}

/** The cloud's middle over the spot and beside it (m), its half sizes, the box it is all in (half sizes, middle height). */
export const CLOUD = { high: 20.2, off: -3.5, wide: 10.5, tall: 3.7 } as const;
const BOX = [15, 10.5, 13.5] as const, BOX_HIGH = 15.5;

export class SpearStorm {
  readonly group = new THREE.Group();
  private readonly all: { mesh: THREE.Mesh; u: Record<string, N> }[] = [];

  constructor() {
    const n = 40, noise = this.box(billows(n) as unknown as Uint8Array, n, THREE.RedFormat, THREE.UnsignedByteType, true);
    const hand = this.box(Uint16Array.from(handBox(), (x) => THREE.DataUtils.toHalfFloat(x)), SIDE, THREE.RGFormat, THREE.HalfFloatType, false);
    for (let i = 0; i < STORMS; i++) {
      const u: Record<string, N> = {};
      for (const k of ['mid', 'up', 'side', 'deep', 'shoulder', 'elbow', 'hand', 'hx', 'hy', 'hz']) u[k] = uniform(new THREE.Vector3());
      for (const k of ['f0', 'f1', 'k']) u[k] = uniform(new THREE.Vector4());
      for (const k of ['turn', 'seed', 'light', 'spear', 't']) u[k] = uniform(0);
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide });
      const made: N = this.march(u, noise, hand);
      m.colorNode = made.rgb;
      m.opacityNode = made.a;
      m.fog = false;
      m.name = 'spear-storm';
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(BOX[0] * 2, BOX[1] * 2, BOX[2] * 2), m);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 10;
      mesh.name = 'spear-storm';
      this.group.add(mesh);
      this.all.push({ mesh, u });
    }
    this.group.name = 'spear-storms';
  }

  private box(data: ArrayBufferView, n: number, format: THREE.PixelFormat, type: THREE.TextureDataType, wrap: boolean): THREE.Data3DTexture {
    const t = new THREE.Data3DTexture(data as never, n, n, n);
    t.format = format; t.type = type;
    t.wrapS = t.wrapT = t.wrapR = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }

  private march(u: Record<string, N>, noiseTex: THREE.Data3DTexture, handTex: THREE.Data3DTexture): N {
    const c = (k: string): N => { const v = lookColour(SPEAR_LOOK[k]); return vec3(v.r, v.g, v.b); };
    const noise = (x: N): N => texture3D(noiseTex, x, 0).r;
    const cone = (p: N, a: N, b: N, ra: number, rb: number): N => { const ab: N = b.sub(a), h: N = dot(p.sub(a), ab).div(max(dot(ab, ab), 0.01)).clamp(0, 1); return length(p.sub(a).sub(ab.mul(h))).sub(mix(float(ra), float(rb), h)); };
    const join = (a: N, b: N, k: number): N => { const h: N = max(float(k).sub(abs(a.sub(b))), 0).div(k); return min(a, b).sub(h.mul(h).mul(k * 0.25)); };
    // The arm, bare: shoulder, a heavy upper arm, the forearm's muscle, the wrist, the hand.
    const arm = (p: N): N => {
      const wrist: N = u.hand.sub(u.hy.mul(1.7 * BIG)).sub(u.hz.mul(0.25 * BIG)), fore: N = wrist.sub(u.elbow);
      const q: N = p.sub(u.hand), l: N = vec3(dot(q, u.hx), dot(q, u.hy), dot(q, u.hz)).div(BIG), out: N = length(max(abs(l).sub(HALF - 0.12), 0));
      const s: N = texture3D(handTex, l.div(HALF * 2).add(0.5).clamp(0.02, 0.98), 0).rg, hand: N = mix(s.x, s.y, u.k.w).add(out).mul(BIG);
      let d: N = cone(p, u.shoulder, u.elbow, 2.3, 1.35);
      d = join(d, cone(p, mix(u.shoulder, u.elbow, 0.35).add(u.hy.mul(0.35)), mix(u.shoulder, u.elbow, 0.7).add(u.hy.mul(0.3)), 1.6, 1.3), 0.9);
      d = join(d, cone(p, u.elbow, wrist, 1.35, 0.9), 0.55);
      d = join(d, cone(p, u.elbow.add(fore.mul(0.14)).sub(u.hz.mul(0.2)), u.elbow.add(fore.mul(0.5)), 1.55, 1.0), 0.6);
      return join(d, hand, 0.5);
    };
    return Fn(() => {
      const ray: N = normalize(positionWorld.sub(cameraPosition)).toVar();
      const w = (v: N): N => vec3(dot(v, u.side), dot(v, u.up), dot(v, u.deep));
      const o: N = w(cameraPosition.sub(u.mid)).div(DRAWN).toVar(), r: N = w(ray).toVar(), inv: N = vec3(1).div(r.add(vec3(1e-5))).toVar();
      const t0: N = o.negate().sub(vec3(...BOX)).mul(inv), t1: N = o.negate().add(vec3(...BOX)).mul(inv), lo: N = min(t0, t1), hi: N = max(t0, t1);
      const near: N = max(max(lo.x, lo.y), max(lo.z, 0)).toVar(), far: N = min(hi.x, min(hi.y, hi.z)).toVar();
      const at: N = near.add(interleavedGradientNoise(screenCoordinate.xy).mul(0.55)).toVar(), light: N = vec3(0).toVar(), left: N = float(1).toVar();
      const high = CLOUD.high - BOX_HIGH, sun: N = normalize(w(gradeSun)).toVar(), tint: N = mistTint(u.light).toVar();
      // How far outside the storm a place is (m, below 0 inside), and whether that is the arm. `big`: slow billows there.
      const outside = (p: N, fine: N): N => {
        const q: N = p.sub(vec3(CLOUD.off + 3, high, 0)).toVar(), far2: N = length(q.xz), a: N = u.turn.mul(float(1.5).sub(far2.div(CLOUD.wide)).max(0.2)), cs: N = cos(a), sn: N = sin(a);
        const s: N = vec3(q.x.mul(cs).add(q.z.mul(sn)), q.y, q.z.mul(cs).sub(q.x.mul(sn))).toVar(), big: N = noise(s.div(13).add(u.seed)).toVar();
        const wide: N = u.k.x.mul(CLOUD.wide).add(0.1), tall: N = u.k.x.mul(CLOUD.tall).add(0.1);
        // Broad and towering above, with a hollow in its middle below, where the arm comes from.
        const e: N = length(vec3(q.x.div(wide), q.y.sub(far2.div(wide).oneMinus().max(0).mul(0.9)).div(mix(tall, tall.mul(0.62), smoothstep(0.5, -0.5, q.y))), q.z.div(wide.mul(0.86)))).sub(1).mul(tall);
        const cloud: N = e.add(float(0.6).sub(big).mul(4.6)).add(fine.sub(0.45).mul(1.5)).add(u.k.y.oneMinus().mul(4.2));
        const raw: N = arm(p), limb: N = raw.add(fine.sub(0.42).mul(1.7)).add(noise(p.div(1.9)).sub(0.4).mul(0.5)).add(u.k.z.oneMinus().mul(2.6));
        return vec3(cloud, limb, raw);
      };
      Loop({ start: int(0), end: int(54), type: 'int', condition: '<' }, () => {
        If(at.greaterThan(far).or(left.lessThan(0.03)), () => { Break(); });
        const p: N = o.add(r.mul(at)).toVar(), fine: N = noise(p.div(4.3).add(vec3(u.t.mul(0.05), u.t.mul(0.09), u.seed))).toVar(), d: N = outside(p, fine).toVar(), nearest: N = min(d.x, d.y).toVar();
        If(nearest.lessThan(0.25), () => {
          const limb: N = smoothstep(0.5, -0.4, d.y).toVar(), step: N = mix(float(0.62), float(0.34), limb).toVar();
          const dense: N = max(smoothstep(0.25, -1.8, d.x).mul(0.75), smoothstep(0.12, -0.35, d.y).mul(3.2)).toVar();
          // The light that reaches here: how deep it lies on the sun's side, and from the ground's side a little.
          const over: N = outside(p.add(sun.mul(1.15)), fine).toVar(), lit: N = smoothstep(-1.1, 1.1, min(over.x, over.y)).mul(0.85).add(0.1).toVar();
          const under: N = smoothstep(-1, 1.2, outside(p.sub(vec3(0, 0.8, 0)), fine).y);
          const g = (f: N, k: number): N => { const q: N = p.sub(f.xyz); return f.w.div(dot(q, q).mul(k).add(1)); };
          const inside: N = g(u.f0, 0.16).add(g(u.f1, 0.16));
          // Veins of lightning just under the arm's skin: where two slow patterns cross their middles, running to the hand.
          const v1: N = noise(p.div(5.2).add(vec3(u.t.mul(0.35), 0, 0))), v2: N = noise(p.div(2.9).add(vec3(0.37, u.t.mul(-0.5), 0.11)));
          // (Only here and there, as if it ran from the shoulder down in beats.)
          const beat: N = smoothstep(0.35, 0.95, sin(p.y.mul(0.8).add(u.t.mul(13)).add(v2.mul(5))).mul(0.5).add(0.5));
          const vein: N = smoothstep(0.022, 0, abs(v1.sub(0.43))).mul(smoothstep(0.2, -0.25, d.y)).mul(beat);
          const col: N = mix(c('stormDark'), c('stormLight'), lit).add(c('stormLight').mul(under.mul(limb).mul(0.12))).mul(tint).toVar();
          col.addAssign(mix(c('flashDeep'), c('glowColour'), smoothstep(0.1, 1.2, inside)).mul(inside.mul(inside).min(2.5)).mul(lookNum(SPEAR_LOOK, 'stormFlash')));
          col.addAssign(c('glowColour').mul(vein).mul(u.k.z).mul(u.light.mul(0.75).add(0.25)).mul(lookNum(SPEAR_LOOK, 'armVeins')));
          // The spear lights the hand that holds it and the arm behind.
          const q: N = p.sub(u.hand), to: N = length(cross(q, u.hx)), by: N = u.spear.div(to.mul(to).mul(0.8).add(0.35)).mul(smoothstep(5.5, 3, abs(dot(q, u.hx))));
          col.addAssign(mix(c('flashDeep'), c('coreColour'), smoothstep(0.2, 1.8, by)).mul(by.mul(by)).mul(lookNum(SPEAR_LOOK, 'handLight')));
          const gone: N = exp(dense.mul(step).mul(-1.15).mul(u.k.y.mul(0.8).add(0.2)));
          light.addAssign(col.mul(left.mul(gone.oneMinus())));
          left.mulAssign(gone);
          at.addAssign(step);
        }).Else(() => { at.addAssign(clamp(nearest.mul(0.62), 0.3, 3)); });
      });
      const a: N = left.oneMinus().toVar();
      return vec4(light.div(max(a, 0.001)), smoothstep(0.02, 0.98, a));
    })();
  }

  begin(t: number): void {
    for (const s of this.all) { s.mesh.visible = false; s.u.t.value = t; }
  }

  put(i: number, s: StormNow): void {
    const S = this.all[i];
    if (!S || s.thick <= 0.01) return;
    const { mesh, u } = S, deep = new THREE.Vector3().crossVectors(s.side, s.up);
    u.mid.value.copy(s.at).addScaledVector(s.up, BOX_HIGH * DRAWN).addScaledVector(s.side, -3 * DRAWN);
    mesh.position.copy(u.mid.value);
    mesh.scale.setScalar(DRAWN);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(s.side, s.up, deep));
    u.up.value.copy(s.up); u.side.value.copy(s.side); u.deep.value.copy(deep);
    const own = (v: THREE.Vector3, [x, y]: readonly [number, number]): void => { v.set(x + 3, y - BOX_HIGH, 0); };
    own(u.shoulder.value, s.shoulder); own(u.elbow.value, s.elbow); own(u.hand.value, s.hand);
    // The hand holds the shaft across it: x along the spear, y on from the forearm.
    u.hx.value.set(s.aim[0], s.aim[1], 0).normalize();
    const y = u.hy.value.copy(u.hand.value).sub(u.elbow.value);
    y.addScaledVector(u.hx.value, -y.dot(u.hx.value)).normalize();
    u.hz.value.crossVectors(u.hx.value, y);
    // (The flashes come in as places in the world.)
    [u.f0, u.f1].forEach((f, k) => { const q = new THREE.Vector3(s.flash[k].x, s.flash[k].y, s.flash[k].z).sub(u.mid.value).divideScalar(DRAWN); f.value.set(q.dot(s.side), q.dot(s.up), q.dot(deep), s.flash[k].w); });
    u.k.value.set(s.cloud, s.thick, s.arm, s.open);
    u.turn.value = s.turn; u.seed.value = s.seed; u.light.value = s.light; u.spear.value = s.spear;
    mesh.visible = true;
  }
}
