/**
 * Step 65: the Sky Stone, drawn (rules in src/sim/skystone.ts and units.ts).
 *
 *  - In its crater (the terrain draws the bowl): a fallen star, a dark glassy egg-shaped stone half sunk in the floor,
 *    ringed by scorched rocks thrown out when it fell. A faint cold light breathes inside it.
 *  - As Kin hammer it, glowing veins spread over it from the top down (how far it has cracked); every few blows
 *    throw sparks. When it breaks: a white flash and a burst of shards, the shell lies open in two halves, and the
 *    Starwyrm rises from it (wyrmFx.ts).
 */
import * as THREE from 'three/webgpu';
import { abs, float, mix, positionLocal, sin, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import { noise3, stoneMaterial } from './watcherHeads';
import { SKY_RULES, skyCracked, type SkyStone } from '../sim/skystone';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const STAR0 = new THREE.Color(0.55, 0.85, 1.6);
const STAR1 = new THREE.Color(0.08, 0.12, 0.35);
const WHITE = new THREE.Color(2.4, 2.4, 2.6);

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

export class SkyStoneView {
  readonly group = new THREE.Group();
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
  /** The rocks as one mesh (each was a draw in every pass: 78 a frame for their shadows alone): where each stands, and its corners. */
  private readonly rocks: { x: number; y: number; z: number; from: number; to: number }[] = [];
  private readonly rockMesh: THREE.Mesh;
  private readonly scorch: THREE.Mesh;

  constructor(
    private readonly sky: SkyStone | null,
    tex: TerrainTextures,
    private readonly fire: FireFx,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'sky-stone';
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
    gm.colorNode = texture(glowTexture(), uv()).a.mul(vec3(STAR0.r, STAR0.g, STAR0.b)).mul(this.uCrack.mul(0.35).add(0.08).mul(this.uWhole));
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
  }

  addTo(scene: THREE.Object3D): void {
    scene.add(this.group);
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

  update(now: number, dt: number, tick: number, fireSrc: FireSource[]): void {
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
      this.glow.scale.setScalar(6);
      if (!hatched || this.flash > 0) fireSrc.push({ x: top.x, y: top.y, z: top.z, r: 0.35 + this.flash * 0.3, g: 0.55 + this.flash * 0.35, b: 1.2 + this.flash * 0.5, range: 9 + this.flash * 8, flicker: 0.05, seed: 77 });
    }
  }
}
