/**
 * Stinging Swarm's look (step 61, to Elliott's rules). She whirls the staff overhead and a knot of insects gathers
 * round the bead; she thrusts it and a dark, writhing ribbon of insects streams on a low arc to the target, where it
 * bursts into a restless swarm of over a thousand insects, wheeling and darting round heads and shoulders, swelling
 * and shrinking, a faint murk in it; it flies about after crowds of her enemies as the rules move it. Each person it
 * panics runs off with a little knot of insects round the head.
 *
 * Every insect is moved on the GPU (one instanced quad each; the CPU only lists clouds, knots and ribbons), drawn as a
 * dark speck with a flicker of wing, never smaller than about a pixel and a half so the cloud reads from far off.
 * Every number and colour is in SWARM_LOOK (src/render/spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { SWARM_LOOK, lookColour, lookNum } from './spellLooks';
import { seaTime } from './sea';
import { R } from './terrainMath';
import type { FireFx } from './fire';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { abs, attribute, cameraPosition, clamp, cos, cross, float, fract, length, max, mix, normalize, pow, sin, smoothstep, sqrt, step, uniform, varying, vec3 } = tsl as any;

const uT = seaTime;
const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
const uCamUp = uniform(new THREE.Vector3(0, 1, 0));

const CLOUD_CAP = 8;
const KNOT_CAP = 160;
const STREAM_CAP = 8;

/** A cloud the rules have: id, centre (world, on the ground), radius (m), seconds since it landed, seconds left. */
export interface SwarmCloud { id: number; at: THREE.Vector3; r: number; t: number; left: number }
/** A knot of insects round a point (world): a stung head, or her bead as she whirls; strength 0..1. */
export interface SwarmKnot { at: THREE.Vector3; k: number }
/** A ribbon under way: key (one per cast), her bead at the thrust (null until then), the target, flight 0..1. */
export interface SwarmStream { key: number; from: THREE.Vector3 | null; to: THREE.Vector3; k: number }

/** n quads in one geometry: corner (x, y) and the quad's index (z). */
function quads(n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const corner = new Float32Array(n * 4 * 3);
  const idx: number[] = [];
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let q = 0; q < n; q++) {
    for (let k = 0; k < 4; k++) corner.set([c[k][0], c[k][1], q], (q * 4 + k) * 3);
    idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(corner, 3));
  g.setIndex(idx);
  return g;
}

interface Layer {
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  a: THREE.InstancedBufferAttribute;
  b: THREE.InstancedBufferAttribute;
  cap: number;
}

const smooth = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

export class SwarmFx {
  readonly group = new THREE.Group();
  /** For the tools: what was drawn last frame. */
  counts = { clouds: 0, knots: 0, streams: 0, bugs: 0 };
  private readonly cloudL: Layer;
  private readonly knotL: Layer;
  private readonly streamL: Layer;
  private readonly drawn = new Map<number, { p: THREE.Vector3; hazeT: number; seen: number }>();
  private readonly streams = new Map<number, { from: THREE.Vector3; seed: number; seen: number }>();
  private frame = 0;

  constructor(
    private readonly fire: FireFx,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'stinging-swarm';
    this.cloudL = this.make('cloud', lookNum(SWARM_LOOK, 'cloudBugs'), CLOUD_CAP);
    this.knotL = this.make('knot', lookNum(SWARM_LOOK, 'knotBugs'), KNOT_CAP);
    this.streamL = this.make('stream', lookNum(SWARM_LOOK, 'streamBugs'), STREAM_CAP);
  }

  /**
   * cloud/knot: a = centre (world) + radius (m), b = height (m), strength 0..1, seed, -.
   * stream: a = from (world) + flight 0..1, b = to (world) + seed.
   */
  private make(kind: 'cloud' | 'knot' | 'stream', per: number, cap: number): Layer {
    const L = SWARM_LOOK;
    const geom = quads(per);
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    geom.setAttribute('sA', a);
    geom.setAttribute('sB', b);
    geom.instanceCount = 0;
    const A = attribute('sA', 'vec4'), B = attribute('sB', 'vec4');
    const corner = attribute('position', 'vec3');
    const q = corner.z;
    const seed: N = kind === 'stream' ? B.w : B.z;
    const hq = (k: number): N => fract(sin(q.mul(12.9898 + k).add(seed.mul(78.233 + k)).add(k * 3.17)).mul(43758.5453));
    const dart = lookNum(L, 'dart');
    // Each insect's own quick zigzag (three axes, three beats).
    const zig = (s: number): N => vec3(
      sin(uT.mul(hq(11).mul(9).add(5)).add(hq(12).mul(6.28))),
      sin(uT.mul(hq(13).mul(8).add(6)).add(hq(14).mul(6.28))),
      sin(uT.mul(hq(15).mul(7).add(4)).add(hq(16).mul(6.28))),
    ).mul(s);
    let p: N;
    let alive: N;
    if (kind === 'stream') {
      const from: N = A.xyz, to: N = B.xyz;
      const up: N = normalize(to);
      const span: N = to.sub(from);
      const side: N = normalize(cross(span, up).add(vec3(1e-4, 0, 0)));
      const lift: N = normalize(cross(side, span));
      // The front leads; the rest pour out of the bead after it.
      const u = clamp(A.w.mul(1.45).sub(hq(1).mul(0.45)), 0, 1);
      alive = step(0.0001, u);
      const arc = sin(u.mul(Math.PI)).mul(lookNum(L, 'streamArc'));
      const width = u.mul(lookNum(L, 'streamWidth')).add(0.06);
      const writhe = sin(u.mul(9).sub(uT.mul(7))).mul(sin(u.mul(Math.PI))).mul(lookNum(L, 'writhe'));
      const ang = hq(2).mul(6.28).add(uT.mul(hq(3).mul(6).add(4)));
      p = mix(from, to, u).add(up.mul(arc)).add(side.mul(writhe.add(cos(ang).mul(width).mul(sqrt(hq(4))))))
        .add(lift.mul(sin(ang).mul(width).mul(0.6).mul(sqrt(hq(4))))).add(zig(0.05));
    } else {
      const c: N = A.xyz, r: N = A.w, h: N = B.x, k: N = B.y;
      const up: N = normalize(c);
      const e1: N = normalize(cross(up, vec3(0, 1, 0)).add(vec3(1e-4, 0, 0)));
      const e2: N = cross(up, e1);
      // Denser toward the middle; the whole cloud breathes.
      const breathe = float(1).add(sin(uT.mul(0.9).add(seed.mul(17)).add(hq(2).mul(1.2))).mul(lookNum(L, 'breathe')));
      const rr = r.mul(pow(hq(1), 0.65)).mul(breathe);
      const dir = mix(float(-1), float(1), step(0.35, hq(5)));
      const ang = hq(3).mul(6.28).add(uT.mul(dir).mul(hq(4).mul(lookNum(L, 'swirl')).add(0.3)).div(max(rr.mul(0.35), 0.45)));
      const hh = kind === 'knot' ? hq(8).sub(0.5).mul(r).mul(1.2) : h.mul(float(0.08).add(hq(8).mul(hq(8)).mul(0.92)));
      const bob = sin(uT.mul(hq(9).mul(3).add(2)).add(hq(10).mul(6.28))).mul(kind === 'knot' ? 0.08 : 0.3);
      p = c.add(e1.mul(cos(ang).mul(rr))).add(e2.mul(sin(ang).mul(rr))).add(up.mul(hh.add(bob))).add(zig(kind === 'knot' ? 0.08 : dart));
      // As it fades, insects drop out one by one (not all at once).
      alive = step(hq(6), k);
    }
    const dist = length(p.sub(cameraPosition));
    const size = max(float(lookNum(L, 'bugSize')), dist.mul(lookNum(L, 'pixelSize'))).mul(alive);
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.positionNode = p.add(uCamRight.mul(corner.x.mul(size))).add(uCamUp.mul(corner.y.mul(size)));
    const vC = varying(corner.xy), vG = varying(hq(7));
    const dot = smoothstep(1, 0.35, length(vC));
    // Wings flicker: now and then an insect catches the light.
    const glint = step(0.82, fract(uT.mul(vG.mul(9).add(17)).add(vG.mul(7)))).mul(abs(vC.x).mul(0.6).add(0.4));
    const bug = lookColour(L.bugColour), wing = lookColour(L.glintColour);
    mat.colorNode = mix(vec3(bug.r, bug.g, bug.b), vec3(wing.r, wing.g, wing.b), glint);
    mat.opacityNode = dot.mul(0.92);
    mat.transparent = true;
    mat.depthWrite = false;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.name = `swarm-${kind}`;
    mesh.visible = false;
    this.group.add(mesh);
    return { mesh, geom, a, b, cap };
  }

  private onGround(p: THREE.Vector3, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  private flush(l: Layer, n: number): void {
    l.geom.instanceCount = n;
    l.mesh.visible = n > 0;
    for (const at of [l.a, l.b]) {
      at.clearUpdateRanges();
      at.addUpdateRange(0, Math.max(4, n * 4));
      at.needsUpdate = true;
    }
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, clouds: SwarmCloud[], knots: SwarmKnot[], streams: SwarmStream[]): void {
    this.frame++;
    const L = SWARM_LOOK;
    const m = camera.matrixWorld.elements;
    uCamRight.value.set(m[0], m[1], m[2]).normalize();
    uCamUp.value.set(m[4], m[5], m[6]).normalize();
    const cam = camera.position;
    const h0 = lookColour(L.hazeColour), h1 = lookColour(L.hazeColour1);
    // ---- clouds: follow the rules' cloud smoothly; burst open from the ribbon's landing; thin away at the end
    let nc = 0;
    const CA = this.cloudL.a.array as Float32Array, CB = this.cloudL.b.array as Float32Array;
    for (const c of clouds) {
      let D = this.drawn.get(c.id);
      const g = this.onGround(c.at, 0, new THREE.Vector3());
      if (!D) {
        D = { p: g.clone(), hazeT: 0, seen: this.frame };
        this.drawn.set(c.id, D);
      }
      D.seen = this.frame;
      D.p.lerp(g, 1 - Math.exp(-dt * lookNum(L, 'follow')));
      this.onGround(D.p, 0, D.p);
      if (nc >= CLOUD_CAP || cam.distanceTo(D.p) > 300) continue;
      const open = smooth(0, lookNum(L, 'burst'), c.t);
      const k = Math.min(smooth(0, 0.25, c.t), smooth(0, 1.6, c.left));
      CA.set([D.p.x, D.p.y, D.p.z, c.r * (0.2 + 0.8 * open)], nc * 4);
      CB.set([lookNum(L, 'height') * (0.5 + 0.5 * open), k, (c.id * 0.6180339) % 1, 0], nc * 4);
      nc++;
      // A faint murk low in it (near only).
      if (cam.distanceTo(D.p) < 140) {
        D.hazeT += dt * lookNum(L, 'haze') * k;
        while (D.hazeT > 1) {
          D.hazeT -= 1;
          const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * c.r * 0.8 * open;
          const up = D.p.clone().normalize();
          const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
          const at = D.p.clone().addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr).addScaledVector(up, 0.4 + Math.random() * 1.4);
          this.fire.cloud(at, new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4), 0.9 + Math.random() * 0.8, 0.4, 1.6 + Math.random(), h0, h1, 0.02, 0.6);
        }
      }
    }
    for (const [id, D] of this.drawn) if (D.seen !== this.frame) this.drawn.delete(id);
    this.flush(this.cloudL, nc);
    // ---- knots: round her bead as she whirls, round each stung head
    let nk = 0;
    const KA = this.knotL.a.array as Float32Array, KB = this.knotL.b.array as Float32Array;
    const kr = lookNum(L, 'knotRadius');
    for (const k of knots) {
      if (nk >= KNOT_CAP) break;
      if (cam.distanceTo(k.at) > 160) continue;
      KA.set([k.at.x, k.at.y, k.at.z, kr], nk * 4);
      KB.set([0, k.k, (nk * 0.37 + 0.11) % 1, 0], nk * 4);
      nk++;
    }
    this.flush(this.knotL, nk);
    // ---- ribbons: from the bead at the thrust to the target
    let ns = 0;
    const SA = this.streamL.a.array as Float32Array, SB = this.streamL.b.array as Float32Array;
    for (const s of streams) {
      let S = this.streams.get(s.key);
      if (!S) {
        if (!s.from) continue;
        S = { from: s.from.clone(), seed: Math.random(), seen: this.frame };
        this.streams.set(s.key, S);
      }
      S.seen = this.frame;
      if (ns >= STREAM_CAP) continue;
      const to = this.onGround(s.to, 1.0, new THREE.Vector3());
      if (cam.distanceTo(to) > 300 && cam.distanceTo(S.from) > 300) continue;
      SA.set([S.from.x, S.from.y, S.from.z, s.k], ns * 4);
      SB.set([to.x, to.y, to.z, S.seed], ns * 4);
      ns++;
    }
    for (const [key, S] of this.streams) if (S.seen !== this.frame) this.streams.delete(key);
    this.flush(this.streamL, ns);
    this.counts = { clouds: nc, knots: nk, streams: ns, bugs: nc * lookNum(L, 'cloudBugs') + nk * lookNum(L, 'knotBugs') + ns * lookNum(L, 'streamBugs') };
  }
}
