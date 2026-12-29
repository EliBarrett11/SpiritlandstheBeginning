import * as THREE from 'three/webgpu';
import {
  abs, attribute, dot, float, int, mix, normalize, normalView, normalWorldGeometry, positionWorld, pow, sin, smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { BOULDER_LAYER } from './groundRules';
import { R, valueNoise } from './terrainMath';
import type { HoverTarget } from './hoverShape';
import type { TerrainTextures } from './terrainTextures';
import { TRIBE_COLOURS } from './standins';
import { HEAD_RULES, prayerNeed, type Heads, type WatcherHead } from '../sim/heads';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Step 62: the Watcher Heads drawn. Render only: reads world.units.heads, writes nothing to the rules.
 *
 *  - The stone: one code-built head (a deformed sphere, about 5 m tall above the ground, sunk to the neck): a heavy
 *    brow band with notches, deep eye sockets, a broad nose, a thin closed mouth, long ears, carved chevrons on the
 *    brow and three lines down each cheek, worn and chipped all over. Triplanar boulder stone (t3_boulder) with moss on
 *    the up-facing parts and lichen spots; carved lines darker. One geometry for all heads; each its own small material
 *    for its eye glow.
 *  - Its eyes glow spirit blue while awake, brighter as a prayer fills; dark while it sleeps.
 *  - Over it floats the spell it offers (step 217: the glyph in a notched ring, three diamonds: spells left before it
 *    sleeps). Hidden while it sleeps, and while the words over it (marks.ts) are up.
 *  - Round its foot, a ring of the praying tribe's colour fills with the prayer; grey while two tribes pray at once.
 *  - A spell given: a column of light and the eyes flare for 2 s.
 */

export type GlyphOf = (spell: number) => { d: string; name: string } | null;

const SCALE = 1.25;
/** Step 217: a click counts anywhere from its ring of light up to the spell over it, and within this many px of it from far off. */
const PICK_R = 3.5, PICK_PX = 24;
/** Radii (m) of the head before scale, and how far its middle stands above the ground (m, before scale). */
const RX = 1.45, RY = 2.5, RZ = 1.7, LIFT = 1.55;
const RING_R = 3.35;
const SPIRIT = new THREE.Color(0.35, 0.9, 1.0);
export { ringGeometry };

const g1 = (x: number, s: number): number => Math.exp(-(x / s) * (x / s));
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The head's shape: displacement (m, before scale) out along the surface at unit-sphere point (x, y, z) (+z is the face), how carved and how much eye glow. */
function feature(x: number, y: number, z: number): { d: number; carve: number; glow: number } {
  const ax = Math.abs(x);
  const front = smooth(0.05, 0.55, z);
  let d = 0, carve = 0, glow = 0;
  // Brow band, all round the head, with notches cut every so often.
  const band = g1(y - 0.52, 0.06);
  const notch = Math.pow(Math.max(0, Math.cos(Math.atan2(x, z) * 9)), 18);
  d += band * 0.14 * (1 - notch * 0.9);
  carve += band * notch * 0.8;
  // Heavy brow ridge over the eyes.
  d += front * g1(y - 0.3, 0.08) * (1 - smooth(0.55, 0.8, ax)) * 0.34;
  // Eye sockets (the glow deep in them).
  const eye = g1(ax - 0.36, 0.16) * g1(y - 0.15, 0.09);
  d -= front * eye * 0.42;
  glow = front * g1(ax - 0.36, 0.08) * g1(y - 0.15, 0.045);
  carve += front * eye * 0.5;
  // Cheekbones.
  d += front * g1(ax - 0.5, 0.13) * g1(y - 0.02, 0.11) * 0.16;
  // Nose: a broad ridge, wider and fuller at its foot.
  const nEnv = smooth(0.26, 0.12, y) * smooth(-0.3, -0.17, y);
  const nW = 0.07 + (0.24 - y) * 0.2;
  d += front * nEnv * g1(x, nW) * (0.34 + (0.22 - y) * 0.6);
  // Nostrils.
  d -= front * g1(ax - 0.11, 0.04) * g1(y + 0.22, 0.035) * 0.12;
  // A thin closed mouth between full lips; a heavy chin.
  const mouthW = 1 - smooth(0.24, 0.36, ax);
  d -= front * g1(y + 0.38, 0.025) * mouthW * 0.16;
  carve += front * g1(y + 0.38, 0.03) * mouthW * 0.6;
  d += front * (g1(y + 0.33, 0.04) + g1(y + 0.44, 0.045)) * mouthW * 0.09;
  d += front * g1(y + 0.6, 0.13) * g1(x, 0.34) * 0.26;
  // Long ears.
  d += smooth(0.8, 0.95, ax) * smooth(-0.05, 0.05, z + 0.2) * g1(y - 0.1, 0.22) * 0.26;
  // Carvings: two chevrons on the brow; three lines down each cheek.
  for (const c of [0.66, 0.76]) {
    const line = g1(y - (c + 0.0 - ax * 0.3), 0.012) * (1 - smooth(0.4, 0.55, ax));
    d -= front * line * 0.05;
    carve += front * line;
  }
  for (const lx of [0.27, 0.35, 0.43]) {
    const line = g1(ax - lx - (0.02 - y) * 0.05, 0.012) * smooth(0.04, -0.02, y) * smooth(-0.32, -0.22, y);
    d -= front * line * 0.05;
    carve += front * line;
  }
  // A broad, flat face: the front pulled back where no feature stands out.
  d -= front * 0.18 * smooth(0.6, 0.95, z);
  // A flattened crown.
  if (y > 0.8) d -= (y - 0.8) * 0.5;
  // Wear: broad lumps, fine grain, and chips knocked out.
  const px = x * 1.7, py = y * 1.7, pz = z * 1.7;
  d += (valueNoise(px + 3.1, py, pz) - 0.5) * 0.1 + (valueNoise(px * 4.2, py * 4.2 + 2, pz * 4.2) - 0.5) * 0.035;
  const chip = valueNoise(px * 2.6 + 9, py * 2.6, pz * 2.6 + 4);
  d -= Math.max(0, chip - 0.68) * 0.5;
  carve += Math.max(0, chip - 0.72) * 1.5;
  return { d, carve: Math.min(1, carve), glow: Math.min(1, glow * 1.6) };
}

/** The head's geometry (metres, its foot at y = 0 being the ground, the face looking along +z). */
function headGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 144, 112);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const n = pos.count;
  const carve = new Float32Array(n), glow = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
    const f = feature(x, y, z);
    // Out along the ellipsoid's normal.
    let nx = x / RX, ny = y / RY, nz = z / RZ;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    pos.setXYZ(k, (x * RX + nx * f.d) * SCALE, (y * RY + ny * f.d + LIFT) * SCALE, (z * RZ + nz * f.d) * SCALE);
    carve[k] = f.carve;
    glow[k] = f.glow;
  }
  geo.setAttribute('carve', new THREE.BufferAttribute(carve, 1));
  geo.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  return geo;
}

/** Stone (triplanar t3_boulder, as the boulders), moss, lichen, darker carvings; eyes glowing with uGlow. */
export function stoneMaterial(tex: TerrainTextures, uGlow: N): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const tile = (tex.manifest.materials[BOULDER_LAYER]?.tileM ?? 2.5) * 1.3;
  const p: N = positionWorld.div(tile);
  const n: N = normalize(normalWorldGeometry);
  const bw0: N = pow(abs(n), vec3(4));
  const bw: N = bw0.div(bw0.x.add(bw0.y).add(bw0.z));
  const uvX = vec2(p.z, p.y), uvY = vec2(p.x, p.z), uvZ = vec2(p.x, p.y);
  const sampleC = (u: N): N => texture(tex.colour, u).depth(int(BOULDER_LAYER)).rgb;
  const sampleS = (u: N): N => texture(tex.surface, u).depth(int(BOULDER_LAYER));
  let colour: N = sampleC(uvX).mul(bw.x).add(sampleC(uvY).mul(bw.y)).add(sampleC(uvZ).mul(bw.z));
  const surf: N = sampleS(uvX).mul(bw.x).add(sampleS(uvY).mul(bw.y)).add(sampleS(uvZ).mul(bw.z));
  // A little warmer and paler than the boulders: old, sun-bleached stone.
  colour = colour.mul(vec3(0.92, 0.86, 0.78));
  const up: N = normalize(positionWorld);
  const facing = dot(n, up);
  const mn = noise3(positionWorld.mul(1.1));
  const moss = smoothstep(0.35, 0.8, facing.add(mn.sub(0.5).mul(0.7)));
  colour = mix(colour, mix(vec3(0.09, 0.11, 0.04), vec3(0.2, 0.21, 0.08), mn), moss.mul(0.7));
  const lichen = smoothstep(0.74, 0.82, noise3(positionWorld.mul(2.7).add(vec3(5.2, 1.1, 7.7)))).mul(float(1).sub(moss));
  colour = mix(colour, vec3(0.45, 0.44, 0.35), lichen.mul(0.5));
  const carve = attribute('carve', 'float');
  colour = colour.mul(float(1).sub(carve.mul(0.7)));
  mat.colorNode = colour;
  mat.roughnessNode = mix(surf.x, float(0.97), moss);
  mat.emissiveNode = vec3(SPIRIT.r, SPIRIT.g, SPIRIT.b).mul(attribute('glow', 'float')).mul(uGlow);
  mat.name = 'watcher-head';
  return mat;
}

/** Cheap 3D value noise in TSL (0..1). */
export function noise3(p: N): N {
  const i = p.floor();
  const f = p.fract();
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const h = (o: N): N => sin(dot(i.add(o), vec3(127.1, 311.7, 74.7))).mul(43758.5453).fract();
  const x00 = mix(h(vec3(0, 0, 0)), h(vec3(1, 0, 0)), u.x);
  const x10 = mix(h(vec3(0, 1, 0)), h(vec3(1, 1, 0)), u.x);
  const x01 = mix(h(vec3(0, 0, 1)), h(vec3(1, 0, 1)), u.x);
  const x11 = mix(h(vec3(0, 1, 1)), h(vec3(1, 1, 1)), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

interface HeadLook { awake: boolean; spell: number; done: number; tribes: number; owner: number; frac: number }

interface HeadView {
  last?: HeadLook;
  readonly h: WatcherHead;
  readonly group: THREE.Group;
  readonly uGlow: N;
  readonly sign: THREE.Sprite;
  readonly signCanvas: HTMLCanvasElement;
  readonly signTex: THREE.CanvasTexture;
  readonly uSign: N;
  readonly ring: THREE.Mesh;
  readonly ringBack: THREE.Mesh;
  readonly beam: THREE.Mesh;
  readonly uBeam: N;
  readonly pick: THREE.Mesh;
  signKey: string;
  ringKey: string;
  shown: number;
  flare: number;
  glow: number;
}

export class WatcherHeadView {
  readonly group = new THREE.Group();
  private readonly views: HeadView[] = [];
  private readonly ringMat: THREE.MeshBasicNodeMaterial;
  private lastGifts = 0;
  private regroundAt = 0;
  private readonly ray = new THREE.Raycaster();

  constructor(
    private readonly heads: Heads,
    tex: TerrainTextures,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly glyph: GlyphOf,
  ) {
    this.group.name = 'watcher-heads';
    const geo = headGeometry();
    this.ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // Each head's ring has its own colour: vertex colours (the ring is rebuilt when it changes).
    this.ringMat.colorNode = attribute('color', 'vec3').mul(smoothstep(0, 0.5, uv().y).mul(smoothstep(1, 0.5, uv().y)).mul(1.6));
    const backMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    backMat.colorNode = vec3(0.12, 0.14, 0.15).mul(smoothstep(0, 0.5, uv().y).mul(smoothstep(1, 0.5, uv().y)));
    const ringBackGeo = ringGeometry(1, new THREE.Color(1, 1, 1));
    const beamGeo = new THREE.CylinderGeometry(0.9, 1.8, 40, 32, 1, true);
    beamGeo.translate(0, 20, 0);
    const top = (RY + LIFT) * SCALE + 3.4;
    const pickGeo = new THREE.CylinderGeometry(1.9, PICK_R, top, 16);
    pickGeo.translate(0, top / 2 + 0.3, 0);
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const h of heads.list) {
      const g = new THREE.Group();
      g.name = `watcher-head-${h.id}`;
      const uGlow = uniform(0);
      const stone = new THREE.Mesh(geo, stoneMaterial(tex, uGlow));
      stone.castShadow = true;
      stone.receiveShadow = true;
      // A slight lean, its own for each head.
      stone.rotation.set(((h.turn % 7) - 3) * 0.012, 0, (((h.turn >> 3) % 7) - 3) * 0.012);
      g.add(stone);
      const signCanvas = document.createElement('canvas');
      signCanvas.width = signCanvas.height = 192;
      const signTex = new THREE.CanvasTexture(signCanvas);
      signTex.colorSpace = THREE.SRGBColorSpace;
      const uSign = uniform(1);
      const signMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
      signMat.colorNode = texture(signTex, uv());
      signMat.opacityNode = texture(signTex, uv()).a.mul(uSign);
      const sign = new THREE.Sprite(signMat);
      sign.scale.setScalar(2.6);
      sign.position.y = (RY + LIFT) * SCALE + 2.2;
      g.add(sign);
      const ring = new THREE.Mesh(new THREE.BufferGeometry(), this.ringMat);
      ring.position.y = 0.55;
      ring.renderOrder = 2;
      g.add(ring);
      const ringBack = new THREE.Mesh(ringBackGeo, backMat);
      ringBack.position.y = 0.54;
      g.add(ringBack);
      const uBeam = uniform(0);
      const beamMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      // Soft: brightest down its middle (facing the camera), fading to nothing at its sides and towards the top.
      const core = pow(abs(normalView.z), float(3));
      beamMat.colorNode = vec3(SPIRIT.r, SPIRIT.g, SPIRIT.b).mul(smoothstep(1, 0, uv().y).pow(2)).mul(smoothstep(0, 0.06, uv().y)).mul(core).mul(uBeam).mul(0.55);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.visible = false;
      g.add(beam);
      const pick = new THREE.Mesh(pickGeo, pickMat);
      pick.userData.head = h.id;
      g.add(pick);
      this.group.add(g);
      this.views.push({ h, group: g, uGlow, sign, signCanvas, signTex, uSign, ring, ringBack, beam, uBeam, pick, signKey: '', ringKey: '', shown: 0, flare: 0, glow: 0.4 });
    }
    this.reground();
    this.lastGifts = heads.gifts.length;
  }

  /** Places every head on the ground (again: spells move the land). */
  private reground(): void {
    const up = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), spin = new THREE.Quaternion();
    for (const v of this.views) {
      up.set(v.h.p[0], v.h.p[1], v.h.p[2]).normalize();
      // Sunk 40 cm, so its neck goes into the ground on a gentle slope too.
      v.group.position.copy(up).multiplyScalar(R + this.ground(up.x, up.y, up.z) - 0.4);
      q.setFromUnitVectors(yAxis, up);
      spin.setFromAxisAngle(yAxis, (v.h.turn * Math.PI) / 180);
      v.group.quaternion.copy(q).multiply(spin);
    }
  }

  /** Step 217: whether the words over a head are up (its floating spell gives way to them). */
  told: (id: number) => boolean = () => false;
  private readonly at = new THREE.Vector3();

  /** Step 217: a head's own shape, for the line round it. */
  target(id: number): HoverTarget | null {
    const stone = this.views[id]?.group.children[0] as THREE.Mesh | undefined;
    return stone ? { key: `w${id}`, m: stone.matrixWorld, balls: () => [], trunk: () => stone.geometry.clone() } : null;
  }

  /** How far off the stone itself is under a screen point, or null: whoever kneels behind it is not what was clicked. */
  stoneAt(x: number, y: number, camera: THREE.Camera): number | null {
    const hit = this.headAt(x, y, camera), stone = hit && (this.views[hit.id].group.children[0] as THREE.Mesh);
    return stone ? (this.ray.intersectObject(stone, false)[0]?.distance ?? null) : null;
  }

  /** The head under a screen point (its id, and how far off it is), or null. */
  headAt(x: number, y: number, camera: THREE.Camera): { id: number; t: number } | null {
    this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
    const hit = this.ray.intersectObjects(this.views.map((v) => v.pick), false)[0];
    if (hit) return { id: hit.object.userData.head as number, t: hit.distance };
    let best: { id: number; t: number } | null = null, bd = PICK_PX * PICK_PX;
    for (const v of this.views) {
      const p = this.at.set(0, 3, 0).applyMatrix4(v.group.matrixWorld), t = p.distanceTo(camera.position);
      p.project(camera);
      const d = (((p.x + 1) / 2) * innerWidth - x) ** 2 + (((1 - p.y) / 2) * innerHeight - y) ** 2;
      if (p.z < 1 && d < bd) { bd = d; best = { id: v.h.id, t }; }
    }
    return best;
  }

  /** Sphere position of a head (for the minimap and camera). */
  headPos(id: number): readonly number[] | null {
    return this.heads.list[id]?.p ?? null;
  }

  /** Step 219: whether the player sees a point now. */
  sees: (point: number) => boolean = () => true;

  /** What shows of a head now: awake, its spell, spells given since it woke, and the prayer. */
  private stateOf(h: WatcherHead): HeadLook {
    const H = this.heads;
    const awake = H.awake(h);
    const spell = H.showing(h);
    // Prayer: the praying tribe's share of what this spell needs.
    let who = -1, tribes = 0;
    for (let t = 0; t < h.praying.length; t++) if (h.praying[t] > 0) { who = t; tribes++; }
    let lead = -1, best = 0;
    for (let t = 0; t < h.progress.length; t++) if (h.progress[t] > best) { best = h.progress[t]; lead = t; }
    const owner = who >= 0 ? who : lead;
    const frac = awake && spell >= 0 && owner >= 0 ? Math.min(1, h.progress[owner] / prayerNeed(spell)) : 0;
    return { awake, spell, done: h.done, tribes, owner, frac };
  }

  update(now: number, dt: number): void {
    if (now - this.regroundAt > 1) {
      this.regroundAt = now;
      this.reground();
    }
    // New gifts: the column of light.
    const G = this.heads.gifts;
    if (G.length !== this.lastGifts) {
      for (let k = Math.max(0, G.length - (G.length - this.lastGifts)); k < G.length; k++) {
        const v = this.views[G[k].head];
        if (v && this.sees(v.h.point)) v.flare = 2.2;
      }
      this.lastGifts = G.length;
    }
    for (const v of this.views) {
      const h = v.h;
      // Step 219: out of sight it stays as the player last saw it.
      if (!v.last || this.sees(h.point)) v.last = this.stateOf(h);
      const { awake, spell, done, tribes, owner, frac } = v.last;
      // Eyes: dark asleep, a faint glow awake, brighter as the prayer fills, a flare on a gift.
      const want = (awake ? 0.5 + frac * 2.5 + (tribes ? 0.4 + 0.25 * Math.sin(now * 3.1 + h.id) : 0) : 0.02) + v.flare * 4;
      v.glow += (want - v.glow) * Math.min(1, dt * 3);
      v.uGlow.value = v.glow;
      // The sign: the spell's glyph and the pips left.
      v.shown += ((awake && !this.told(h.id) ? 1 : 0) - v.shown) * Math.min(1, dt * 6);
      v.uSign.value = v.shown;
      v.sign.visible = v.shown > 0.02;
      if (awake) {
        const key = `${spell}:${done}`;
        if (key !== v.signKey) {
          v.signKey = key;
          this.drawSign(v, spell, HEAD_RULES.perWake - done);
        }
        v.sign.position.y = (RY + LIFT) * SCALE + 2.2 + Math.sin(now * 1.3 + h.id) * 0.15;
      }
      // The ring.
      const shown = Math.round(frac * 120) / 120;
      const col = tribes > 1 ? 0x8a8a8a : owner >= 0 ? TRIBE_COLOURS[owner & 3] : 0;
      const rkey = `${shown}:${col}`;
      if (rkey !== v.ringKey) {
        v.ringKey = rkey;
        v.ring.geometry.dispose();
        v.ring.geometry = shown > 0 ? ringGeometry(shown, brighten(col)) : new THREE.BufferGeometry();
      }
      v.ring.visible = shown > 0;
      v.ringBack.visible = awake;
      // The column of light.
      if (v.flare > 0) {
        v.flare = Math.max(0, v.flare - dt);
        v.beam.visible = true;
        const t = v.flare / 2.2;
        v.uBeam.value = Math.min(1, (1 - t) * 6) * t;
        v.beam.scale.set(1 + (1 - t) * 0.6, 1, 1 + (1 - t) * 0.6);
      } else v.beam.visible = false;
    }
  }

  private drawSign(v: HeadView, spell: number, left: number): void {
    const c = v.signCanvas, x = c.getContext('2d')!;
    const S = c.width;
    x.clearRect(0, 0, S, S);
    const cx = S / 2, cy = S / 2 - 12, r = 66;
    // Step 217: as the words that float over buildings (marks.ts): no disc behind it, a soft dark breath so it reads on
    // sand and snow, a notched ring, and diamonds for the spells left before it sleeps.
    const veil = x.createRadialGradient(cx, cy, 8, cx, cy, r * 1.3);
    veil.addColorStop(0, 'rgba(18,9,4,0.6)');
    veil.addColorStop(0.6, 'rgba(18,9,4,0.34)');
    veil.addColorStop(1, 'rgba(18,9,4,0)');
    x.fillStyle = veil;
    x.fillRect(0, 0, S, S);
    x.shadowColor = 'rgba(16,8,3,0.95)';
    x.shadowBlur = 5;
    x.strokeStyle = 'rgba(248,235,205,0.9)';
    x.lineWidth = 4;
    x.setLineDash([(2 * Math.PI * r) / 40 * 0.64, (2 * Math.PI * r) / 40 * 0.36]);
    x.beginPath();
    x.arc(cx, cy, r, 0, Math.PI * 2);
    x.stroke();
    x.setLineDash([]);
    const g = this.glyph(spell);
    if (g) {
      x.save();
      x.translate(cx - 44, cy - 44);
      x.scale(2.2, 2.2);
      x.lineCap = x.lineJoin = 'round';
      const path = new Path2D(g.d);
      x.lineWidth = 5;
      x.strokeStyle = 'rgba(16,8,3,0.7)';
      x.stroke(path);
      x.lineWidth = 2.7;
      x.strokeStyle = '#8ff4dc';
      x.shadowColor = 'rgba(110,240,215,0.9)';
      x.stroke(path);
      x.restore();
    }
    for (let k = 0; k < HEAD_RULES.perWake; k++) {
      x.save();
      x.translate(cx + (k - 1) * 25, S - 15);
      x.rotate(Math.PI / 4);
      x.fillStyle = k < left ? '#ffd27a' : 'rgba(16,8,3,0.6)';
      x.fillRect(-6.5, -6.5, 13, 13);
      x.lineWidth = 1.5;
      x.strokeStyle = k < left ? '#fff0c8' : 'rgba(248,235,205,0.65)';
      x.strokeRect(-6.5, -6.5, 13, 13);
      x.restore();
    }
    v.signTex.needsUpdate = true;
  }

  dispose(): void {
    for (const v of this.views) {
      v.ring.geometry.dispose();
      v.signTex.dispose();
    }
  }
}

function brighten(hex: number): THREE.Color {
  const c = new THREE.Color(hex);
  return c.lerp(new THREE.Color(1, 1, 1), 0.25).multiplyScalar(1.4);
}

/** A flat ring round a head's foot (frac of the way round, from the face side), lying in the local x-z plane. */
function ringGeometry(frac: number, col: THREE.Color, ringR = RING_R): THREE.BufferGeometry {
  const seg = Math.max(3, Math.ceil(96 * frac));
  const geo = new THREE.RingGeometry(ringR - 0.18, ringR + 0.18, seg, 1, Math.PI / 2, Math.PI * 2 * frac);
  geo.rotateX(-Math.PI / 2);
  // uv.y across the band (0 inside, 1 outside) for the soft edges.
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uvA = geo.getAttribute('uv') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const r = Math.hypot(pos.getX(k), pos.getZ(k));
    uvA.setXY(k, 0, (r - (ringR - 0.18)) / 0.36);
    cols[k * 3] = col.r; cols[k * 3 + 1] = col.g; cols[k * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}
