/**
 * The ancestors (Call of Kin): the shamans who came before her, in the same robes and headdress as hers but tall and made
 * of light, in a ring round those who are called. They rise out of the ground's light, sway, bow and fade.
 *
 * Her own figure (people.ts: skin, hair and her tribe's garments) is stood once in a pose of her clips and kept as one
 * still shape for each tribe. It is drawn twice: first only how far off it is, then its light, so no layer of cloth
 * shows through another. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PeopleAssets } from './people';
import { sharedCorners } from './sharedCorners';
import { fixedArray as fixedList } from './sharedUniforms';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const fixedArray = fixedList as any;
const { Fn, abs, attribute, cameraPosition, clamp, cos, dot, float, floor, fract, int, mix, mx_noise_float, normalize, normalWorld, positionGeometry, positionLocal, positionWorld, sin, smoothstep, step, texture, uniform, uv, varying, vec2, vec3 } = tsl as any;

/** The pose: arms spread wide (her Whirlwind cast), and how tall they stand beside a person. */
const POSE = { clip: 'spirit-wind', at: 0.55 }, SCALE = 1.85;

/** The woman's shape `g` (person space, at rest) stood in a frame of a clip. */
export function standIn(a: PeopleAssets, g: THREE.BufferGeometry, clip: string, at: number): { position: Float32Array; normal: Float32Array } {
  const S = a.sexes.woman, C = S.file.clips[clip], D = a.boneTex.image.data as Float32Array, stride = a.cols * 8;
  const rest = a.restRow.woman * stride, row = (a.rowBase.woman + S.start[clip] + Math.round((C.frames - 1) * at)) * stride;
  const P = g.attributes.position, M = g.attributes.normal, I = g.attributes.pI, W = g.attributes.pW, n = P.count;
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), q = new THREE.Quaternion(), v = new THREE.Vector3(), p = new THREE.Vector3(), m = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.set(0, 0, 0);
    m.set(0, 0, 0);
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const w = W.getComponent(i, k), c = Math.round(I.getComponent(i, k)) * 8;
      // (A few corners of the feathers hang partly on a joint the game does not have: the others carry them.)
      if (w <= 0 || !Number.isFinite(c)) continue;
      sum += w;
      q.set(D[row + c], D[row + c + 1], D[row + c + 2], D[row + c + 3]);
      p.addScaledVector(v.set(P.getX(i) - D[rest + c + 4], P.getY(i) - D[rest + c + 5], P.getZ(i) - D[rest + c + 6]).applyQuaternion(q).add(new THREE.Vector3(D[row + c + 4], D[row + c + 5], D[row + c + 6])), w);
      m.addScaledVector(v.set(M.getX(i), M.getY(i), M.getZ(i)).applyQuaternion(q), w);
    }
    p.multiplyScalar(SCALE / (sum || 1)).toArray(position, i * 3);
    m.normalize().toArray(normal, i * 3);
  }
  return { position, normal };
}

/** kind: 0 garments (their atlas), 1 skin, 2 hair (its cards). */
function shape(a: PeopleAssets, tribe: number): THREE.BufferGeometry {
  const W = a.sexes.woman, kin = W.near.kin!, of = (m: string): THREE.BufferGeometry[] => kin.filter((x) => x.mat === m).map((x) => x.geo);
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, kind: number): void => {
    const s = g.index ? g.toNonIndexed() : g, { position, normal } = standIn(a, s, POSE.clip, POSE.at), out = new THREE.BufferGeometry(), n = s.attributes.position.count, part = s.attributes.part;
    out.setAttribute('position', new THREE.BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    const u = new Float32Array(n * 2), k = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { u[i * 2] = s.attributes.uv.getX(i); u[i * 2 + 1] = s.attributes.uv.getY(i); k[i * 2] = kind; k[i * 2 + 1] = part ? part.getX(i) : 0; }
    out.setAttribute('uv', new THREE.BufferAttribute(u, 2));
    out.setAttribute('aK', new THREE.BufferAttribute(k, 2));
    parts.push(out);
  };
  add(W.near.spirit![tribe].geo, 0);
  for (const g of [...of('head'), ...of('body')]) add(g, 1);
  for (const g of of('hair')) add(g, 2);
  return sharedCorners(mergeGeometries(parts)!);
}

interface Row { mesh: THREE.InstancedMesh; first: THREE.InstancedMesh; n: number; all: THREE.InstancedInterleavedBuffer }

export class Ancestors {
  readonly group = new THREE.Group();
  private readonly rows: (Row | null)[] = [];
  private readonly uT: N = uniform(0);
  private readonly M = new THREE.Matrix4();

  constructor(gold: THREE.Color, warm: THREE.Color, private readonly cap: number, people: PeopleAssets | null, tribes: readonly number[]) {
    this.group.name = 'ancestors';
    if (!people) return;
    const mats = this.materials(gold, warm, people);
    for (const t of new Set(tribes)) this.rows[t] = this.row(shape(people, t), mats, t);
  }

  private row(g: THREE.BufferGeometry, mats: [THREE.Material, THREE.Material], tribe: number): Row {
    // (One buffer for all their numbers: a mesh may read 8 at most.)
    const all = new THREE.InstancedInterleavedBuffer(new Float32Array(this.cap * 10), 10, 1);
    all.setUsage(THREE.DynamicDrawUsage);
    for (const [k, n, at] of [['aG', 4, 0], ['aU', 3, 4], ['aF', 3, 7]] as const) g.setAttribute(k, new THREE.InterleavedBufferAttribute(all, n, at));
    const [first, mesh] = mats.map((m, i) => {
      const x = new THREE.InstancedMesh(g, m, this.cap);
      x.frustumCulled = false;
      // (After the feathers: the first pass hides what is drawn later behind them.)
      x.renderOrder = 8 + i;
      x.visible = false;
      x.name = `ancestors-${tribe}-${i}`;
      this.group.add(x);
      return x;
    });
    first.instanceMatrix = mesh.instanceMatrix;
    return { mesh, first, n: 0, all };
  }

  private materials(gold: THREE.Color, warm: THREE.Color, a: PeopleAssets): [THREE.Material, THREE.Material] {
    const A: N = attribute('aG', 'vec4'), I: N = varying(A), P: N = varying(positionGeometry), K: N = varying(attribute('aK', 'vec2')), t = this.uT;
    const place = Fn(() => {
      // (positionLocal is already placed by the instance; what moves is worked out in its own frame and carried by its axes.)
      const q: N = positionGeometry, y: N = q.y, out: N = smoothstep(0.35, 1.4, abs(q.x));
      const sway: N = sin(t.mul(1.45).add(A.w.mul(0.25))).mul(0.018).mul(y.mul(y));
      const bow: N = A.z.mul(smoothstep(1.55, 2.4, y)), ang: N = bow.mul(0.75), h: N = y.sub(1.6).max(0);
      const hem: N = sin(q.x.mul(5).add(q.z.mul(4)).add(t.mul(1.7)).add(A.w)).mul(0.05).mul(smoothstep(1.6, 0, y));
      // Their arms lift and sink like slow wings, and come down as they bow.
      const arms: N = out.mul(sin(t.mul(1.45).add(A.w.mul(0.25)).sub(out.mul(0.9))).mul(0.12).sub(A.z.mul(0.75)));
      const dy: N = cos(ang).sub(1).mul(h).add(arms), dz: N = sin(ang).mul(h).add(hem).add(A.z.mul(out).mul(0.4));
      const up: N = attribute('aU', 'vec3'), inw: N = attribute('aF', 'vec3'), side: N = up.cross(inw);
      return positionLocal.add(side.mul(sway)).add(up.mul(dy)).add(inw.mul(dz));
    });
    // Her garments' own cells (people.ts nearMaterial): their weave and cut-out feathers.
    const S = a.atlas.spirit, u: N = uv(), cell: N = floor(K.y.sub(4).max(0).add(0.5)), g = S.grid, wrap: N = fixedArray(S.wrap.map((x) => x), 'float').element(int(cell));
    const wu: N = step(0.5, wrap.mod(2)), wv: N = step(1.5, wrap);
    const fu: N = vec2(mix(clamp(u.x, 0.002, 0.998), fract(u.x), wu), mix(clamp(u.y, 0.002, 0.998), fract(u.y), wv));
    const c: N = texture(S.crowd, vec2(cell.mod(g), floor(cell.div(g))).add(fu).div(g)).level(0), hair: N = texture(a.sexes.woman.tex.hairAtlas, u).level(0);
    const isG: N = step(K.x, 0.5), isH: N = step(1.5, K.x), solid: N = step(2.5, K.y);
    const cut: N = mix(mix(float(1), hair.a.max(solid), isH), c.a, isG);
    const flow: N = mx_noise_float(vec3(P.x.mul(2), P.y.mul(1.2).sub(t.mul(0.6)), P.z.mul(2).add(I.w)));
    // Drawn out of the light from the feet up; the hem never quite reaches the ground.
    const there: N = smoothstep(I.y.mul(5.2), I.y.mul(5.2).sub(0.8), P.y.add(flow.mul(0.35)));
    const shown: N = cut.greaterThan(0.4).and(there.greaterThan(0.02));
    const v = (k: THREE.Color): N => vec3(k.r, k.g, k.b);
    const first = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    first.positionNode = place();
    first.maskNode = shown;
    first.name = 'ancestors-first';
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.positionNode = place();
    m.maskNode = shown;
    const look: N = normalize(cameraPosition.sub(positionWorld)), rim: N = abs(dot(normalize(normalWorld), look)).clamp(0, 1).oneMinus();
    const weave: N = mix(float(0.35), dot(c.rgb, vec3(0.3, 0.59, 0.11)).sqrt(), isG);
    const edge: N = rim.pow(1.8), line: N = smoothstep(0.75, 0.05, there).mul(step(0.02, there));
    const lit: N = edge.mul(0.85).add(weave.mul(0.62)).add(flow.mul(0.12)).add(0.06).clamp(0, 1);
    m.colorNode = mix(v(gold), v(warm), edge.mul(0.7).add(smoothstep(0.3, 0.8, weave).mul(0.45)).clamp(0, 1)).mul(lit.mul(0.8).add(0.35).add(line.mul(1.2))).mul(I.x);
    m.opacityNode = lit.mul(0.9).mul(there).mul(smoothstep(0.02, 1.3, P.y.add(flow.mul(0.45)))).mul(I.x.min(1));
    m.fog = true;
    m.name = 'ancestors';
    return [first, m];
  }

  begin(t: number): void {
    this.uT.value = t;
    for (const r of this.rows) if (r) r.n = 0;
  }

  /** One at `feet`, facing `inward`: how bright, how far it has risen and how deep it bows (0..1). flip: her mirror image. */
  put(tribe: number, feet: THREE.Vector3, inward: THREE.Vector3, size: number, flip: boolean, bright: number, risen: number, bow: number, phase: number): void {
    const r = this.rows[tribe] ?? this.rows.find((x) => x);
    if (!r || r.n >= this.cap || bright <= 0.005 || risen <= 0) return;
    const up = feet.clone().normalize(), f = inward.clone().addScaledVector(up, -inward.dot(up)).normalize(), side = new THREE.Vector3().crossVectors(up, f);
    (r.all.array as Float32Array).set([bright, risen, bow, phase, up.x, up.y, up.z, f.x, f.y, f.z], r.n * 10);
    this.M.makeBasis(side, up, f).scale(new THREE.Vector3(flip ? -size : size, size, size)).setPosition(feet);
    this.M.toArray(r.mesh.instanceMatrix.array as Float32Array, r.n++ * 16);
  }

  end(): void {
    for (const r of this.rows) {
      if (!r) continue;
      r.mesh.count = r.first.count = r.n;
      r.mesh.visible = r.first.visible = r.n > 0;
      if (r.n) r.mesh.instanceMatrix.needsUpdate = r.all.needsUpdate = true;
    }
  }
}
