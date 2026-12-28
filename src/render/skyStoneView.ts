/**
 * Step 65: the Sky Stone and its Starwyrm, drawn (rules in src/sim/skystone.ts and units.ts).
 *
 *  - In its crater (the terrain draws the bowl): a fallen star, a dark glassy egg-shaped stone half sunk in the floor,
 *    ringed by scorched rocks thrown out when it fell. A faint cold light breathes inside it.
 *  - As Kin hammer it, glowing veins spread over it from the top down (how far it has cracked); every few blows
 *    throw sparks. When it breaks: a white flash and a burst of shards, the shell lies open in two halves, and the
 *    Starwyrm rises from it.
 *  - The Starwyrm: a long serpent body of dark scales with star-fire veins, a horned head and two great wings, its body
 *    trailing behind its head along the path it flew. It cruises high and dives on its prey; star motes stream off it.
 */
import * as THREE from 'three/webgpu';
import { abs, float, mix, positionLocal, sin, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import { noise3, stoneMaterial } from './watcherHeads';
import { SKY_RULES, skyCracked, type SkyStone, type Wyrm } from '../sim/skystone';
import { ALIVE, type Unit } from '../sim/units';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const STAR0 = new THREE.Color(0.55, 0.85, 1.6);
const STAR1 = new THREE.Color(0.08, 0.12, 0.35);
const WHITE = new THREE.Color(2.4, 2.4, 2.6);
const SEGMENTS = 18;
const SEG_GAP = 0.85;

/** The egg (metres; its middle at the origin, long axis up). */
function eggGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 48, 32);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    let x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    // Egg: narrower at the top; a little lumpy, like something that fell burning.
    const w = 1 - 0.18 * y;
    const n = 0.05 * (valueNoise(x * 2.3 + 3, y * 2.3, z * 2.3) - 0.5);
    x *= 1.05 * w * (1 + n);
    z *= 1.05 * w * (1 + n);
    y = y * 1.55 * (1 + n);
    p.setXYZ(k, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Half of the broken shell (open side up), from the lower half of the egg, its rim jagged. */
function shellGeometry(side: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 32, 16, side > 0 ? 0 : Math.PI, Math.PI, Math.PI * 0.35, Math.PI * 0.65);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const j = y > -0.5 ? (valueNoise(x * 5 + side, y * 5, z * 5) - 0.5) * 0.35 : 0;
    p.setXYZ(k, x * 1.05, (y + j) * 1.3, z * 1.05);
  }
  g.computeVertexNormals();
  return g;
}

/** Scorched rocks thrown out round the crater (each its own small geometry, metres; placed on the ground later). */
function ejecta(seed: number): { geo: THREE.BufferGeometry; x: number; z: number }[] {
  const out: { geo: THREE.BufferGeometry; x: number; z: number }[] = [];
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2 + valueNoise(k * 1.7, seed, 0.3) * 0.8;
    const r = 4.5 + valueNoise(k * 2.3, seed, 1.1) * 12;
    const s = 0.45 + valueNoise(k * 3.1, seed, 2.7) ** 2 * 1.5;
    const g = new THREE.DodecahedronGeometry(s, 0);
    g.scale(1, 0.6 + valueNoise(k, seed, 4) * 0.5, 1 + valueNoise(k, 4, seed) * 0.4);
    g.rotateY(a * 3.1);
    const n = g.toNonIndexed();
    n.deleteAttribute('uv');
    const c = n.attributes.position.count;
    n.setAttribute('carve', new THREE.BufferAttribute(new Float32Array(c).fill(0.8), 1));
    n.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(c), 1));
    n.computeVertexNormals();
    out.push({ geo: n, x: Math.cos(a) * r, z: Math.sin(a) * r });
  }
  return out;
}

/** The scorch round the crater: a disc of rings x spokes vertices (heights set to the ground later). */
const SCORCH_R = 17;
function scorchGeometry(): THREE.BufferGeometry {
  const rings = 14, spokes = 56;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  pos.push(0, 0, 0);
  uvs.push(0, 0);
  for (let r = 1; r <= rings; r++)
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2, d = (r / rings) * SCORCH_R;
      pos.push(Math.cos(a) * d, 0, Math.sin(a) * d);
      uvs.push(r / rings, k / spokes);
    }
  for (let k = 0; k < spokes; k++) idx.push(0, 1 + ((k + 1) % spokes), 1 + k);
  for (let r = 1; r < rings; r++)
    for (let k = 0; k < spokes; k++) {
      const a = 1 + (r - 1) * spokes + k, b = 1 + (r - 1) * spokes + ((k + 1) % spokes);
      const c = a + spokes, d = b + spokes;
      idx.push(a, b, d, a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/** A soft round glow texture (alpha falloff). */
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.4)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** The Starwyrm's parts (metres; it faces +z). */
function wyrmParts(): { head: THREE.BufferGeometry; seg: THREE.BufferGeometry; wing: THREE.BufferGeometry } {
  // Head: a long wedge skull with two swept horns and a jaw.
  const skull = new THREE.ConeGeometry(0.45, 1.6, 8);
  skull.rotateX(Math.PI / 2);
  skull.scale(1, 0.7, 1);
  skull.translate(0, 0.05, 0.6);
  const jaw = new THREE.ConeGeometry(0.3, 1.2, 6);
  jaw.rotateX(Math.PI / 2 + 0.25);
  jaw.translate(0, -0.22, 0.5);
  const horns = [-1, 1].map((s) => {
    const h = new THREE.ConeGeometry(0.09, 1.1, 5);
    h.rotateX(-Math.PI / 2 - 0.5);
    h.rotateZ(s * 0.35);
    h.translate(s * 0.22, 0.38, -0.35);
    return h;
  });
  const head = mergeGeometries([skull, jaw, ...horns].map((g) => g.toNonIndexed()))!;
  head.computeVertexNormals();
  // A body segment: a squashed ball with a dorsal spine.
  const ball = new THREE.SphereGeometry(0.5, 12, 8);
  ball.scale(1, 0.85, 1.6);
  const spine = new THREE.ConeGeometry(0.12, 0.55, 4);
  spine.translate(0, 0.55, -0.1);
  const seg = mergeGeometries([ball.toNonIndexed(), spine.toNonIndexed()])!;
  seg.computeVertexNormals();
  // A wing: a bat-like membrane on long fingers (its root at the origin, spreading along +x).
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.6);
  sh.lineTo(2.2, 1.4);
  sh.lineTo(4.6, 1.1);
  sh.lineTo(6.2, 0.2);
  sh.quadraticCurveTo(5.0, -0.3, 4.6, -1.0);
  sh.quadraticCurveTo(3.6, -0.7, 3.0, -1.6);
  sh.quadraticCurveTo(2.0, -1.0, 1.4, -1.9);
  sh.quadraticCurveTo(0.8, -1.0, 0, -0.8);
  sh.lineTo(0, 0.6);
  const wing = new THREE.ShapeGeometry(sh, 6);
  wing.rotateX(Math.PI / 2);
  return { head, seg, wing };
}

interface WyrmView {
  readonly g: THREE.Group;
  readonly head: THREE.Mesh;
  readonly segs: THREE.Mesh[];
  readonly wl: THREE.Object3D;
  readonly wr: THREE.Object3D;
  pos: THREE.Vector3;
  fwd: THREE.Vector3;
  /** Points along the path its head flew (newest first), spaced SEG_GAP apart. */
  readonly trail: THREE.Vector3[];
  ph: number;
}

export class SkyStoneView {
  private readonly group = new THREE.Group();
  private readonly egg: THREE.Mesh;
  private readonly shells: THREE.Mesh[] = [];
  private readonly glow: THREE.Sprite;
  private readonly uCrack = uniform(0);
  private readonly uPulse = uniform(0.5);
  private readonly uFlash = uniform(0);
  /** 1 while the star is whole, 0 once it has hatched (its inner light goes out). */
  private readonly uWhole = uniform(1);
  private readonly pick: THREE.Mesh;
  private readonly ray = new THREE.Raycaster();
  private regroundAt = -10;
  private hatchSeen = false;
  private flash = 0;
  private sparkT = 0;
  private readonly wyrms = new Map<number, WyrmView>();
  private readonly wyrmGeo = wyrmParts();
  private readonly scaleMat: THREE.MeshStandardNodeMaterial;
  private readonly wingMat: THREE.MeshStandardNodeMaterial;
  private readonly world = new THREE.Group();
  /** The rocks as one mesh (each was a draw in every pass: 78 a frame for their shadows alone): where each stands, and its corners. */
  private readonly rocks: { x: number; y: number; z: number; from: number; to: number }[] = [];
  private readonly rockMesh: THREE.Mesh;
  private readonly scorch: THREE.Mesh;

  constructor(
    private readonly sky: SkyStone | null,
    tex: TerrainTextures,
    private readonly fire: FireFx,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly units: () => readonly Unit[],
  ) {
    this.group.name = 'sky-stone';
    this.world.name = 'starwyrms';
    // The star: dark, glassy, flecked; veins of star-fire spread over it from the top as it cracks.
    const em = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.25 });
    const p: N = positionLocal;
    const fleck: N = smoothstep(0.82, 0.9, noise3(p.mul(9)));
    em.colorNode = mix(vec3(0.015, 0.017, 0.025), vec3(0.1, 0.11, 0.15), noise3(p.mul(2.2)).mul(0.6).add(fleck));
    const vein: N = float(1).sub(smoothstep(0.0, 0.07, abs(sin(p.x.mul(5.1).add(sin(p.y.mul(3.3)).mul(1.9)).add(p.z.mul(2.2))).mul(sin(p.z.mul(4.7).add(sin(p.x.mul(2.7)).mul(1.6)).sub(p.y.mul(1.4)))))));
    // Cracks reach down from the top (y 1.55) to the bottom (y -1.55) as uCrack goes 0..1, ragged at their front.
    const reach: N = float(1.6).sub(this.uCrack.mul(3.3));
    const front: N = smoothstep(reach.sub(0.05), reach.add(0.25), p.y.add(noise3(p.mul(3)).sub(0.5).mul(0.6)));
    const inner: N = this.uPulse.mul(0.08);
    em.emissiveNode = vec3(STAR0.r, STAR0.g, STAR0.b).mul(vein.mul(front).mul(this.uCrack.mul(0.7).add(0.5)).add(inner).add(this.uFlash.mul(3)));
    this.egg = new THREE.Mesh(eggGeometry(), em);
    this.egg.position.y = 0.9;
    this.egg.scale.setScalar(1.4);
    this.egg.castShadow = true;
    // The open shell, once hatched: dark outside, bright inside.
    const sm = new THREE.MeshStandardNodeMaterial({ roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide });
    sm.colorNode = vec3(0.05, 0.055, 0.07);
    sm.userData.ownSkyReflection = true;
    sm.emissiveNode = vec3(STAR0.r, STAR0.g, STAR0.b).mul(0.06).mul(this.uPulse.mul(0.5).add(0.5));
    for (const s of [1, -1]) {
      const m = new THREE.Mesh(shellGeometry(s), sm);
      m.position.set(s * 0.7, 0.3, 0);
      m.scale.setScalar(1.4);
      m.rotation.z = s * 0.55;
      m.visible = false;
      this.shells.push(m);
    }
    const gm = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    gm.colorNode = texture(glowTexture(), uv()).a.mul(vec3(STAR0.r, STAR0.g, STAR0.b)).mul(this.uCrack.mul(0.35).add(0.08).mul(this.uWhole).add(this.uFlash.mul(1.2)));
    this.glow = new THREE.Sprite(gm);
    this.glow.scale.set(6, 6, 1);
    this.glow.position.y = 1.6;
    const rockMat = stoneMaterial(tex, uniform(0));
    const rocks = ejecta(sky ? sky.point % 97 : 0);
    for (const e of rocks) {
      e.geo.translate(e.x, 0, e.z);
      const from = this.rocks.at(-1)?.to ?? 0;
      this.rocks.push({ x: e.x, y: 0, z: e.z, from, to: from + e.geo.attributes.position.count });
    }
    this.rockMesh = new THREE.Mesh(mergeGeometries(rocks.map((e) => e.geo))!, rockMat);
    this.rockMesh.castShadow = this.rockMesh.receiveShadow = true;
    // Scorched, ashy ground in and round the crater, rays of it thrown outward, fading ragged into the grass.
    const scm = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    scm.polygonOffset = true;
    scm.polygonOffsetFactor = -2;
    scm.polygonOffsetUnits = -2;
    const sr: N = uv().x, sa: N = uv().y;
    const rays: N = smoothstep(0.55, 0.9, noise3(vec3(sa.mul(23), 0.5, 1.5)));
    const edge: N = sr.add(noise3(vec3(sa.mul(9), sr.mul(3), 4)).sub(0.5).mul(0.35));
    const ash: N = float(1).sub(smoothstep(0.55, 0.85, edge.sub(rays.mul(0.35))));
    scm.colorNode = mix(vec3(0.018, 0.016, 0.014), vec3(0.11, 0.095, 0.08), noise3(positionLocal.mul(0.9)).mul(0.7).add(smoothstep(0.3, 0.8, sr).mul(0.4)));
    scm.opacityNode = ash.mul(0.95);
    this.scorch = new THREE.Mesh(scorchGeometry(), scm);
    this.scorch.receiveShadow = true;
    const pg = new THREE.CylinderGeometry(2.4, 2.4, 5, 12);
    pg.translate(0, 1.6, 0);
    this.pick = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ visible: false }));
    this.group.add(this.scorch, this.egg, ...this.shells, this.glow, this.rockMesh, this.pick);
    // The Starwyrm: dark scales, veins of star-fire, a faint glow from within.
    this.scaleMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
    const sp: N = positionLocal;
    this.scaleMat.colorNode = mix(vec3(0.015, 0.016, 0.03), vec3(0.06, 0.05, 0.1), noise3(sp.mul(16)));
    this.scaleMat.emissiveNode = vec3(STAR0.r, STAR0.g, STAR0.b).mul(smoothstep(0.8, 0.9, noise3(sp.mul(13))).mul(0.6).add(0.015));
    this.wingMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
    // Dark scales and membranes: no stand-in sky reflection (at grazing angles it washed them pale blue).
    this.scaleMat.userData.ownSkyReflection = true;
    this.wingMat.userData.ownSkyReflection = true;
    this.wingMat.colorNode = mix(vec3(0.012, 0.012, 0.025), vec3(0.04, 0.03, 0.07), noise3(sp.mul(2.5)));
    this.wingMat.emissiveNode = vec3(STAR0.r, STAR0.g, STAR0.b).mul(smoothstep(0.86, 0.95, noise3(sp.mul(1.6))).mul(0.5).add(0.03));
  }

  addTo(scene: THREE.Object3D): void {
    scene.add(this.group, this.world);
  }

  private reground(): void {
    const S = this.sky!;
    const up = new THREE.Vector3(S.p[0], S.p[1], S.p[2]).normalize();
    this.group.position.copy(up).multiplyScalar(R + this.ground(up.x, up.y, up.z));
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    this.group.rotateY((S.turn * Math.PI) / 180);
    this.group.updateMatrixWorld(true);
    // The scorch and the rocks lie on the ground (the bowl and its lip, and whatever spells did to them since).
    const w = new THREE.Vector3();
    const toGround = (x: number, z: number, lift: number): number => {
      this.group.localToWorld(w.set(x, 0, z));
      w.normalize();
      w.multiplyScalar(R + this.ground(w.x, w.y, w.z) + lift);
      return this.group.worldToLocal(w).y;
    };
    const sp = this.scorch.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < sp.count; k++) sp.setY(k, toGround(sp.getX(k), sp.getZ(k), 0.05));
    sp.needsUpdate = true;
    this.scorch.geometry.computeVertexNormals();
    this.scorch.geometry.computeBoundingSphere();
    const rp = this.rockMesh.geometry.attributes.position as THREE.BufferAttribute;
    let moved = false;
    for (const r of this.rocks) {
      const y = toGround(r.x, r.z, 0.05);
      if (y === r.y) continue;
      for (let k = r.from; k < r.to; k++) rp.setY(k, rp.getY(k) + y - r.y);
      r.y = y;
      moved = true;
    }
    if (moved) {
      rp.needsUpdate = true;
      this.rockMesh.geometry.computeBoundingSphere();
    }
  }

  /** Whether a screen point is on the Sky Stone (while it can still be cracked). */
  stoneAt(x: number, y: number, camera: THREE.Camera): boolean {
    return !!this.sky && this.sky.hatchedAt < 0 && this.over(x, y, camera);
  }

  /** Step 133: whether a screen point is on the Sky Stone or its broken shell (not through the planet from the far side). */
  over(x: number, y: number, camera: THREE.Camera): boolean {
    if (!this.sky || this.group.position.dot(camera.position) < R * R) return false;
    this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
    return this.ray.intersectObject(this.pick, false).length > 0;
  }

  private onGround(s: readonly number[], lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.set(s[0], s[1], s[2]).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  update(now: number, dt: number, wyrms: readonly Wyrm[], tick: number, fireSrc: FireSource[]): void {
    const S = this.sky;
    if (S) {
      if (now - this.regroundAt > 2) {
        this.regroundAt = now;
        this.reground();
      }
      const hatched = S.hatchedAt >= 0;
      const crack = hatched ? 1 : skyCracked(S) / 1000;
      this.uCrack.value += (crack - this.uCrack.value) * Math.min(1, dt * 2);
      this.uPulse.value = 0.5 + 0.5 * Math.sin(now * (1.3 + crack * 3));
      const n = S.hammering.reduce((a, b) => a + b, 0);
      const top = this.group.localToWorld(new THREE.Vector3(0, 2.2, 0));
      if (!hatched && n > 0) {
        // Blows land: sparks and chips of star-glass, more with more Kin.
        this.sparkT += dt * Math.min(n, SKY_RULES.capKin) * 0.9;
        while (this.sparkT > 1) {
          this.sparkT -= 1;
          const a = Math.random() * Math.PI * 2;
          const at = this.group.localToWorld(new THREE.Vector3(Math.cos(a) * 1.45, 0.5 + Math.random() * 1.8, Math.sin(a) * 1.45));
          this.fire.sparks(at, 5, 4, 0.7);
          this.fire.glow(at, new THREE.Vector3(), 0.18, 0.35, STAR0, STAR1, 0, 0);
        }
      }
      if (hatched && !this.hatchSeen) {
        this.hatchSeen = true;
        if (tick - S.hatchedAt < 50) {
          this.flash = 1.6;
          this.fire.sparks(top, 60, 14, 2.2);
          for (let k = 0; k < 40; k++) {
            const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.3, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 8);
            this.fire.glow(top, this.group.localToWorld(v.clone()).sub(this.group.position), 0.3, 1.6, WHITE, STAR1, -6, 0.6);
          }
        }
      }
      this.egg.visible = !hatched;
      this.uWhole.value = hatched ? 0 : 1;
      for (const m of this.shells) m.visible = hatched;
      this.flash = Math.max(0, this.flash - dt);
      this.uFlash.value = Math.min(1, this.flash) * 0.5;
      this.glow.scale.setScalar(6 + this.flash * 8);
      if (!hatched || this.flash > 0) fireSrc.push({ x: top.x, y: top.y, z: top.z, r: 0.35 + this.flash * 0.3, g: 0.55 + this.flash * 0.35, b: 1.2 + this.flash * 0.5, range: 9 + this.flash * 8, flicker: 0.05, seed: 77 });
    }
    this.wyrmView(dt, wyrms, tick, fireSrc);
  }

  private makeWyrm(): WyrmView {
    const g = new THREE.Group();
    g.name = 'starwyrm';
    const head = new THREE.Mesh(this.wyrmGeo.head, this.scaleMat);
    head.castShadow = true;
    const segs: THREE.Mesh[] = [];
    for (let k = 0; k < SEGMENTS; k++) {
      const m = new THREE.Mesh(this.wyrmGeo.seg, this.scaleMat);
      const s = 1.15 - (k / SEGMENTS) * 0.85;
      m.scale.setScalar(Math.max(0.2, k < 3 ? 0.8 + k * 0.15 : s));
      m.castShadow = true;
      segs.push(m);
      this.world.add(m);
    }
    const mkWing = (side: number): THREE.Object3D => {
      const pivot = new THREE.Object3D();
      const w = new THREE.Mesh(this.wyrmGeo.wing, this.wingMat);
      w.scale.set(side, 1, 1);
      w.castShadow = true;
      pivot.add(w);
      return pivot;
    };
    const wl = mkWing(1), wr = mkWing(-1);
    g.add(head);
    this.world.add(g, wl, wr);
    return { g, head, segs, wl, wr, pos: new THREE.Vector3(), fwd: new THREE.Vector3(1, 0, 0), trail: [], ph: Math.random() * 6 };
  }

  private wyrmView(dt: number, wyrms: readonly Wyrm[], tick: number, fireSrc: FireSource[]): void {
    const live = new Set<number>();
    const list = this.units();
    for (const w of wyrms) {
      live.add(w.id);
      let v = this.wyrms.get(w.id);
      const ground = this.onGround(w.p, 0);
      const up = ground.clone().normalize();
      const foe = w.foe ? list.find((u) => u.id === w.foe && u.state === ALIVE) : undefined;
      const rising = tick < w.t0;
      let alt = 16;
      if (rising) alt = 2 + (1 - (w.t0 - tick) / SKY_RULES.wyrm.hatchTicks) * 14;
      else if (foe) {
        const fp = this.onGround(foe.p, 0);
        alt = Math.min(alt, 1.4 + fp.distanceTo(ground) * 0.35);
      }
      if (tick - w.struck < 5) alt = 1.6;
      const goal = ground.clone().addScaledVector(up, alt);
      if (rising) {
        // Out of the egg it spirals up.
        const t = 1 - (w.t0 - tick) / SKY_RULES.wyrm.hatchTicks;
        const e1 = new THREE.Vector3(0, 1, 0).cross(up);
        if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0);
        e1.normalize();
        const e2 = new THREE.Vector3().crossVectors(up, e1);
        const a = t * Math.PI * 3;
        goal.addScaledVector(e1, Math.cos(a) * 5 * t).addScaledVector(e2, Math.sin(a) * 5 * t);
      }
      if (!v) {
        v = this.makeWyrm();
        v.pos.copy(ground).addScaledVector(up, 1);
        for (let k = 0; k <= SEGMENTS; k++) v.trail.push(v.pos.clone().addScaledVector(up, -k * 0.05));
        this.wyrms.set(w.id, v);
      }
      const prev = v.pos.clone();
      v.pos.lerp(goal, 1 - Math.exp(-dt * 5));
      const mv = v.pos.clone().sub(prev);
      const flat = mv.clone().addScaledVector(up, -mv.dot(up));
      if (flat.lengthSq() > 1e-8) v.fwd.lerp(flat.normalize(), 1 - Math.exp(-dt * 6)).normalize();
      else if (rising) v.fwd.applyAxisAngle(up, dt * 1.5);
      // The body follows the path the head took.
      // (Points every SEG_GAP along the way, however far it moved this frame.)
      for (let n = 0; n < SEGMENTS + 2 && v.pos.distanceTo(v.trail[0]) > SEG_GAP; n++) {
        const step = v.pos.clone().sub(v.trail[0]).setLength(SEG_GAP);
        v.trail.unshift(v.trail[0].clone().add(step));
        if (v.trail.length > SEGMENTS + 2) v.trail.pop();
      }
      v.ph += dt * (foe && alt < 4 ? 5 : 3.2);
      // Its body sways in slow waves as it flies.
      for (let k = 0; k < SEGMENTS; k++) {
        const a = v.trail[Math.min(k, v.trail.length - 1)], b = v.trail[Math.min(k + 1, v.trail.length - 1)];
        const m = v.segs[k];
        m.position.copy(a).lerp(b, 0.5);
        const side = new THREE.Vector3().crossVectors(up, v.fwd).normalize();
        m.position.addScaledVector(side, Math.sin(v.ph * 1.3 - k * 0.55) * 0.25 * Math.min(1, k / 3));
        const dir = a.clone().sub(b);
        if (dir.lengthSq() < 1e-6) dir.copy(v.fwd);
        m.up.copy(up);
        m.lookAt(m.position.clone().add(dir));
      }
      v.g.position.copy(v.pos);
      v.g.up.copy(up);
      v.g.lookAt(v.pos.clone().add(v.fwd));
      v.g.scale.setScalar(1.4);
      // Wings at the shoulders (the second segment), beating slowly; folded back in a dive.
      const sh = v.segs[1];
      const flap = foe && alt < 4 ? 0.25 + Math.sin(v.ph * 2) * 0.12 : Math.sin(v.ph) * 0.6;
      for (const [wing, s] of [[v.wl, 1], [v.wr, -1]] as const) {
        wing.position.copy(sh.position).addScaledVector(up, 0.35);
        wing.quaternion.copy(sh.quaternion);
        wing.rotateZ(s * flap);
        wing.scale.setScalar(1.15);
      }
      // Star motes stream off it; a glow on whatever it lights.
      if (Math.random() < dt * 40) this.fire.glow(v.segs[Math.floor(Math.random() * SEGMENTS)].position.clone(), new THREE.Vector3(), 0.12, 1.1, STAR0, STAR1, 0.3, 0.5);
      if (tick - w.struck < 3) this.fire.sparks(v.pos, 20, 8, 1.2);
      // A faint star-light on the ground under it (below it, so it doesn't wash out its own dark scales).
      const lp = v.pos.clone().addScaledVector(up, -3);
      fireSrc.push({ x: lp.x, y: lp.y, z: lp.z, r: 0.08, g: 0.14, b: 0.4, range: 12, flicker: 0.1, seed: w.id });
    }
    for (const [id, v] of this.wyrms)
      if (!live.has(id)) {
        for (const m of v.segs) {
          this.fire.glow(m.position.clone(), new THREE.Vector3(0, 0, 0), 0.4, 1.4, STAR0, STAR1, 2, 0.8);
          this.world.remove(m);
        }
        this.world.remove(v.g, v.wl, v.wr);
        this.wyrms.delete(id);
      }
  }
}
