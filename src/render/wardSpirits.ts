/**
 * Spirit Ward's guardians, drawn as light: the tribe's spirit animal (wardShape.ts) rises out of the ring, breathes over
 * the people, bows its head to them and comes apart into threads; a small one stands before someone whom a spell would
 * have thrown. Each is drawn twice: first only how far off it is, then its light, so no part of it shows through
 * another. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { WARD_LOOK, lookColour } from './spellLooks';
import { PIVOTS } from './wardShape';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, cameraPosition, clamp, dot, float, floor, mix, mx_noise_float, mx_worley_noise_vec2, normalize, normalWorld, select, positionGeometry, positionLocal, positionWorld, sin, smoothstep, uniform, varying, vec3 } = tsl as any;

export interface GuardianPose { at: THREE.Vector3; facing: THREE.Vector3; size: number; rise: number; breath: number; bow: number; melt: number; glow: number; headOnly?: boolean }
interface One { bones: THREE.Bone[]; first: THREE.SkinnedMesh; mesh: THREE.SkinnedMesh; root: THREE.Object3D }
interface Slot { k: N; head: N; tint: N; mats: [THREE.Material, THREE.Material]; of: (One | null)[] }

const PARENT = [-1, 0, 1, 2, 0, 0];

export class Guardians {
  readonly group = new THREE.Group();
  /** While the game loads: all of them drawn, so the first cast has nothing left to make. */
  warm = false;
  private readonly slots: Slot[] = [];
  private readonly t: N = uniform(0);
  private readonly day: N = uniform(1);
  private readonly m = new THREE.Matrix4();

  constructor(shapes: (THREE.BufferGeometry | null)[], count: number) {
    this.group.name = 'ward-guardians';
    for (let i = 0; i < count; i++) {
      const k: N = uniform(new THREE.Vector4()), head: N = uniform(new THREE.Vector4()), tint: N = uniform(new THREE.Color());
      const s: Slot = { k, head, tint, mats: this.materials(k, head, tint), of: [null, null, null, null] };
      this.slots.push(s);
      shapes.forEach((g, tribe) => { if (g) s.of[tribe] = this.one(g, tribe, s.mats); });
    }
  }

  private one(g: THREE.BufferGeometry, tribe: number, mats: [THREE.Material, THREE.Material]): One {
    const P = [[0, 0, 0], ...PIVOTS[tribe]], bones = P.map(() => new THREE.Bone());
    bones.forEach((b, i) => { const p = P[i], q = PARENT[i] < 0 ? [0, 0, 0] : P[PARENT[i]]; b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (i) bones[PARENT[i]].add(b); });
    const root = new THREE.Object3D(), skeleton = (root.add(bones[0]), root.updateMatrixWorld(true), new THREE.Skeleton(bones));
    const [first, mesh] = mats.map((mat, i) => {
      const x = new THREE.SkinnedMesh(g, mat);
      x.bind(skeleton, new THREE.Matrix4());
      x.frustumCulled = false; x.renderOrder = 7 + i; x.name = `ward-guardian-${tribe}-${i}`;
      root.add(x);
      return x;
    });
    root.visible = false;
    root.matrixAutoUpdate = false;
    this.group.add(root);
    return { bones, first, mesh, root };
  }

  /** k: how far risen, how far it has come apart, its light, tribe. head: where its head is, how far round it still shows (0: all of it). */
  private materials(k: N, head: N, tint: N): [THREE.Material, THREE.Material] {
    const C: N = varying(attribute('color', 'vec3')), P: N = varying(positionGeometry), kind: N = floor(C.x.mul(4).add(0.5)), t = this.t, along: N = C.y, own: N = C.z;
    const is = (n: number): N => float(1).sub(abs(kind.sub(n)).clamp(0, 1)), skin: N = is(0), thread: N = is(1), eye: N = is(2), horn: N = is(3);
    // Coming apart: every thread of it (not its skin, which only fades) lifts off and drifts up and round, tips first.
    const A: N = attribute('color', 'vec3'), fibre: N = float(1).sub(abs(floor(A.x.mul(4).add(0.5)).sub(1)).clamp(0, 1)), loose: N = k.y.mul(k.y).mul(A.y.mul(0.8).add(0.25)).mul(fibre);
    const place = (): N => positionLocal.add(normalWorldOff(A, loose));
    function normalWorldOff(a: N, l: N): N {
      const q: N = positionGeometry, w: N = a.z.mul(6.28).add(q.y.mul(2)).add(t.mul(2.2));
      return vec3(sin(w), a.z.mul(0.8).add(0.3), sin(w.add(1.57))).mul(l).mul(1.3).add(vec3(sin(q.y.mul(5).add(t.mul(2.4)).add(a.z.mul(4))), 0, sin(q.y.mul(4).sub(t.mul(2)))).mul(a.y.mul(a.y).mul(fibre)).mul(0.035));
    }
    const pulseOf = (q: N): N => smoothstep(0.82, 1, sin(q.y.mul(7).sub(t.mul(4)))).mul(0.3); // (light running up its body)
    const flow: N = mx_noise_float(vec3(P.x.mul(3), P.y.mul(1.6).sub(t.mul(0.7)), P.z.mul(3))), grain: N = mx_noise_float(vec3(P.x.mul(58), P.y.mul(11).add(P.z.mul(13)), P.z.mul(47)));
    // (The serpent wears scales, each bright at its rim; the others short fur.)
    const snake: N = float(1).sub(abs(k.w.sub(2)).clamp(0, 1)), cells: N = mx_worley_noise_vec2(P.mul(vec3(26, 32, 26))), scale: N = smoothstep(0.03, 0.2, cells.y.sub(cells.x)).mul(float(1.1).sub(cells.x)), coat: N = mix(smoothstep(0.1, 0.6, grain).mul(0.3), scale.mul(0.3).add(pulseOf(P)), snake);
    // It is drawn upward out of the ring; its feet stay mist.
    const top: N = k.x.mul(2.75).sub(0.1), there: N = smoothstep(top, top.sub(0.4), P.y.add(flow.mul(0.25))).mul(smoothstep(0.12, 0.95, P.y.add(flow.mul(0.35))));
    const apart: N = smoothstep(k.y.mul(1.5).sub(0.35), k.y.mul(1.5), flow.mul(0.5).add(0.35).add(own.mul(0.35)).add(thread.mul(0.5))), far: N = tsl.length(P.sub(head.xyz)).add(flow.mul(0.12)).sub(thread.mul(along).mul(0.1)), shown: N = mix(there.mul(apart), apart.mul(smoothstep(head.w, head.w.sub(0.24), far)), head.w.greaterThan(0).select(float(1), float(0)));
    const v = (n: string): N => { const c = lookColour(WARD_LOOK[n]); return vec3(c.r, c.g, c.b); }, pale = v('paleColour'), deep = v('deepColour');
    const first = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    first.positionNode = place();
    first.maskNode = shown.greaterThan(0.3);
    first.name = 'ward-guardian-first';
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.positionNode = place();
    m.maskNode = shown.greaterThan(0.02);
    const look: N = normalize(cameraPosition.sub(positionWorld)), face: N = abs(dot(normalize(normalWorld), look)).clamp(0, 1), rim: N = face.oneMinus().pow(1.7);
    const pulse: N = smoothstep(0.75, 1, sin(along.mul(3).sub(t.mul(3.4)).add(own.mul(19))));
    // Its form, as if lit softly from above and beside the eye; its face marked dark.
    const upW: N = normalize(positionWorld), nW: N = normalize(normalWorld).mul(select(dot(normalWorld, look).lessThan(0), float(-1), float(1))), key: N = dot(nW, normalize(upW.mul(0.75).add(look.mul(0.5)).add(normalize(tsl.cross(upW, look)).mul(0.55)))).max(0), marked: N = skin.mul(along);
    const lit: N = skin.mul(rim.mul(0.62).add(coat).add(key.pow(1.7).mul(0.34)).add(0.03)).mul(marked.mul(0.93).oneMinus())
      .add(thread.mul(along.mul(0.8).add(0.12).mul(own.mul(0.75).add(0.45)).add(pulse.mul(0.5)).add(rim.mul(0.18)))).add(eye.mul(1.15)).add(horn.mul(rim.mul(0.8).add(0.42)));
    const edge: N = smoothstep(top.sub(0.35), top.sub(0.05), P.y.add(flow.mul(0.25))).mul(smoothstep(1, 0.7, k.x)).add(smoothstep(0.25, 0, apart.sub(0.05)).mul(smoothstep(0, 0.1, k.y)));
    // Cold spirit light, its tribe's colour running along the threads and in the eyes.
    const cool: N = mix(v('spiritColour'), tint, thread.mul(smoothstep(0.35, 0.95, along).mul(0.2).add(smoothstep(0.7, 1, own).mul(0.6)).add(pulse.mul(0.25))).add(horn.mul(0.45)).clamp(0, 1));
    const hue: N = mix(mix(deep, cool, smoothstep(0.06, 0.6, lit)), mix(pale, mix(v('eyeColour'), pale, face.pow(6).mul(0.5)), eye), smoothstep(0.75, 1.5, lit.add(eye)).mul(0.8).max(eye));
    m.colorNode = hue.mul(lit.mul(mix(float(0.7), float(0.78), this.day)).add(mix(float(0.1), float(0.2), this.day))).add(pale.mul(edge.mul(0.7))).mul(k.z.max(0));
    m.opacityNode = clamp(skin.mul(0.93).add(thread.mul(along.mul(-0.25).add(0.85))).add(eye).add(horn.mul(0.75)).add(edge.mul(0.5)), 0, 1).mul(shown).mul(k.z.clamp(0, 1));
    m.fog = true;
    m.name = 'ward-guardian';
    return [first, m];
  }

  begin(t: number, day: number): void {
    this.t.value = t % 3600; this.day.value = day;
    for (const s of this.slots) for (const o of s.of) if (o) o.root.visible = this.warm;
  }

  /** Stands one of them somewhere this frame. */
  put(slot: number, tribe: number, tint: THREE.Color, p: GuardianPose): void {
    const s = this.slots[slot], o = s?.of[tribe & 3];
    if (!o || p.glow <= 0.01) return;
    const up = p.at.clone().normalize(), z = p.facing.clone().addScaledVector(up, -p.facing.dot(up)).normalize(), x = new THREE.Vector3().crossVectors(up, z), b = o.bones, sw = Math.sin(this.t.value * 1.3) * 0.03;
    s.k.value.set(p.rise, p.melt, p.glow, tribe);
    s.tint.value.copy(tint);
    const q = PIVOTS[tribe & 3][1]; // (the head's middle is a little before where it turns)
    s.head.value.set(q[0], q[1] - (tribe === 0 ? 0.1 : -0.05), q[2] + (tribe === 0 ? 0.16 : 0.12), p.headOnly ? [0.47, 0.66, 0.6, 0.6][tribe & 3] : 0);
    const B = p.bow, br = p.breath * (tribe === 1 ? 0.35 : 0.8), wing = tribe === 3, snake = tribe === 2;
    // It draws itself up with its breath, then the neck goes down and the head follows it.
    b[1].rotation.set(-0.28 * br + B * (snake ? 0.6 : wing ? 0.3 : 0.24) + sw, 0, sw * 0.6);
    b[2].rotation.set(-0.2 * br + B * (snake ? 0.3 : 0.2), 0, -sw);
    b[3].rotation.x = 0.42 * br;
    if (wing) for (const [k, side] of [[4, 1], [5, -1]] as const) b[k].rotation.set(0.25 * B, -side * (1.25 * B - 0.2 * br), side * (0.3 * br - 0.35 * B - 0.45 * (1 - p.rise)));
    else if (snake) for (const [k, side] of [[4, 1], [5, -1]] as const) b[k].rotation.set(0, side * (0.35 - 0.5 * br), 0);
    else { b[4].rotation.x = -0.18 * B; b[5].rotation.x = 0.1 * B; }
    b[2].scale.setScalar(tribe === 1 ? 1.32 : snake ? 1.45 : 1);
    b[0].rotation.x = 0.13 * B - 0.06 * br;
    o.root.matrix.copy(this.m.makeBasis(x, up, z)).scale(new THREE.Vector3(p.size, p.size, p.size)).setPosition(p.at.clone().addScaledVector(up, -p.size * 0.5 * (1 - p.rise)));
    o.root.visible = true;
    o.root.updateMatrixWorld(true);
  }

  /** Where its head's middle is, from its feet: up and forward, in its own size. */
  static head(tribe: number): [number, number] { const q = PIVOTS[tribe & 3][1]; return [q[1], q[2] + 0.15]; }

  /** Where its threads come from, m from its feet: a point of its head and back (for wardWeave's threads). */
  static from(at: THREE.Vector3, facing: THREE.Vector3, size: number, out: THREE.Vector3): THREE.Vector3 {
    const up = at.clone().normalize(), side = new THREE.Vector3().crossVectors(up, facing);
    return out.copy(at).addScaledVector(up, size * (0.8 + Math.random() * 0.75)).addScaledVector(facing, size * (Math.random() * 1.1 - 0.3)).addScaledVector(side, size * (Math.random() - 0.5) * 0.7);
  }
}
