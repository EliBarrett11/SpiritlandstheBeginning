import * as THREE from 'three/webgpu';
import { abs, attribute, float, normalView, pow, smoothstep, texture, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import type { HoverTarget } from './hoverShape';
import type { TerrainTextures } from './terrainTextures';
import { TRIBE_COLOURS } from './standins';
import { ringGeometry, stoneMaterial } from './watcherHeads';
import { HALL_RULES, type Hall } from '../sim/hall';
import { ALIVE, CALLER, type Unit } from '../sim/units';

/**
 * Step 64: the Hall of the First Ones drawn (render only; reads world.units.hall).
 *
 *  - On its rock (the terrain draws the cliffs): a floor of worn stone slabs, a ring of 8 massive tapered pillars,
 *    two of them broken off, heavy lintels across the intact pairs, and a round altar with carved bands in the middle.
 *    All one merged mesh in the Watcher Heads' stone (one draw).
 *  - A golden flame burns on the altar while any tribe can still be blessed.
 *  - While a Spiritcaller prays, a golden ring fills round the altar in her tribe's colour edge.
 *  - A blessing: a golden column of light for 2.5 s.
 *  - A blessed Spiritcaller carries a soft golden aura and a faint gold ring at her feet until she dies.
 */

const GOLD = new THREE.Color(1.0, 0.72, 0.3);
const PILLAR_H = 5.2;
/** Pillars broken off (by index). */
const BROKEN = new Set([2, 5]);

/** A tapered, worn stone block: w x h x d at the bottom, `taper` of that at the top, its foot at y = 0. */
function block(w: number, h: number, d: number, taper: number, seed: number, jagged = false): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 4, 10, 4);
  g.translate(0, h / 2, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let k = 0; k < p.count; k++) {
    let x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const t = 1 - (1 - taper) * (y / h);
    x *= t;
    z *= t;
    const n = (valueNoise(x * 1.3 + seed, y * 1.3, z * 1.3) - 0.5) * 0.14 + (valueNoise(x * 4 + seed, y * 4, z * 4) - 0.5) * 0.05;
    const l = Math.hypot(x, z) || 1;
    x += (x / l) * n;
    z += (z / l) * n;
    if (jagged && y > h * 0.8) y -= (valueNoise(x * 3 + seed, 0, z * 3) * 0.9 + 0.1) * h * 0.25;
    p.setXYZ(k, x, y, z);
  }
  return g.toNonIndexed();
}

function withAttrs(g: THREE.BufferGeometry, carve = 0): THREE.BufferGeometry {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let k = 0; k < n; k++) c[k] = carve * smoothstep01(valueNoise(p.getX(k) * 2.5, p.getY(k) * 2.5, p.getZ(k) * 2.5));
  g.setAttribute('carve', new THREE.BufferAttribute(c, 1));
  g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.computeVertexNormals();
  return g;
}
const smoothstep01 = (x: number): number => (x < 0.55 ? 0 : x > 0.75 ? 1 : ((x - 0.55) / 0.2) ** 2 * (3 - 2 * ((x - 0.55) / 0.2)));

/** The whole Hall (metres, its floor at y = 0, its middle at the origin). */
function hallGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Floor: a ring of worn slabs and a round middle.
  // Step 64b: smaller, sunk into the turf, its worn edge broken (grass shows round it).
  const floor = new THREE.CylinderGeometry(6.4, 6.6, 0.5, 48, 1);
  {
    const fp = floor.attributes.position;
    for (let k = 0; k < fp.count; k++) {
      const x = fp.getX(k), z = fp.getZ(k), r = Math.hypot(x, z);
      if (r < 6) continue;
      const a = Math.atan2(z, x);
      const f = 1 + 0.06 * Math.sin(a * 5 + 1.3) + 0.04 * Math.sin(a * 11 + 0.4) - 0.05 * Math.max(0, Math.sin(a * 3 + 2));
      fp.setX(k, x * f);
      fp.setZ(k, z * f);
    }
    floor.computeVertexNormals();
  }
  floor.translate(0, -0.27, 0);
  parts.push(withAttrs(floor, 0.4));
  const rr = HALL_RULES.ringCm / 100;
  const tops: (THREE.Vector3 | null)[] = [];
  for (let k = 0; k < HALL_RULES.pillars; k++) {
    const a = (k / HALL_RULES.pillars) * Math.PI * 2;
    const broken = BROKEN.has(k);
    const h = broken ? 2.2 + (k % 3) * 0.3 : PILLAR_H;
    const g = block(1.15, h, 1.15, 0.78, k * 3.7, broken);
    g.rotateY(-a);
    g.translate(Math.sin(a) * rr, 0, Math.cos(a) * rr);
    parts.push(withAttrs(g, 0.5));
    tops.push(broken ? null : new THREE.Vector3(Math.sin(a) * rr, h, Math.cos(a) * rr));
  }
  // Lintels across each intact pair of neighbours.
  for (let k = 0; k < tops.length; k++) {
    const a = tops[k], b = tops[(k + 1) % tops.length];
    if (!a || !b) continue;
    const len = a.distanceTo(b) + 1.0;
    const g = block(len, 0.7, 1.0, 1, k * 5.1);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    g.rotateY(Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2);
    g.translate(mid.x, PILLAR_H - 0.05, mid.z);
    parts.push(withAttrs(g, 0.3));
  }
  // The altar: a squat drum with two carved bands, a cap stone.
  const drum = new THREE.CylinderGeometry(0.75, 0.85, 1.0, 28, 6);
  const dp = drum.getAttribute('position') as THREE.BufferAttribute;
  for (let k = 0; k < dp.count; k++) {
    const y = dp.getY(k);
    const band = Math.exp(-(((y + 0.15) / 0.05) ** 2)) + Math.exp(-(((y - 0.2) / 0.05) ** 2));
    const s = 1 - band * 0.06;
    dp.setXYZ(k, dp.getX(k) * s, y, dp.getZ(k) * s);
  }
  drum.translate(0, 0.5, 0);
  parts.push(withAttrs(drum, 0.6));
  const cap = new THREE.CylinderGeometry(0.95, 0.9, 0.22, 28, 1);
  cap.translate(0, 1.1, 0);
  parts.push(withAttrs(cap, 0.3));
  return mergeGeometries(parts, false)!;
}

export class HallView {
  readonly group = new THREE.Group();
  private readonly flame: THREE.Sprite;
  private readonly uFlame = uniform(1);
  private readonly ring: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicNodeMaterial;
  private readonly beam: THREE.Mesh;
  private readonly uBeam = uniform(0);
  private readonly pick: THREE.Mesh;
  private readonly auras: { sprite: THREE.Sprite; foot: THREE.Mesh }[] = [];
  private readonly ray = new THREE.Raycaster();
  private ringKey = '';
  private flare = 0;
  private lastGiven = 0;
  private regroundAt = 0;

  constructor(
    private readonly hall: Hall | null,
    tex: TerrainTextures,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly units: () => readonly Unit[],
    private readonly feetOf: (id: number) => THREE.Vector3 | null,
  ) {
    this.group.name = 'hall';
    const glowTex = glowTexture();
    // The flame on the altar.
    const fm = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    fm.colorNode = texture(glowTex, uv()).a.mul(vec3(GOLD.r, GOLD.g * 0.8, GOLD.b * 0.5)).mul(this.uFlame).mul(1.1);
    this.flame = new THREE.Sprite(fm);
    this.flame.scale.set(0.9, 1.4, 1);
    this.flame.position.y = 1.9;
    // The prayer ring round the altar.
    this.ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.ringMat.colorNode = attribute('color', 'vec3').mul(smoothstep(0, 0.5, uv().y).mul(smoothstep(1, 0.5, uv().y)).mul(1.6));
    this.ring = new THREE.Mesh(new THREE.BufferGeometry(), this.ringMat);
    this.ring.position.y = 0.1;
    // The blessing column.
    const bm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const core = pow(abs(normalView.z), float(3));
    bm.colorNode = vec3(GOLD.r, GOLD.g, GOLD.b).mul(smoothstep(1, 0, uv().y).pow(2)).mul(smoothstep(0, 0.05, uv().y)).mul(core).mul(this.uBeam).mul(0.7);
    const bg = new THREE.CylinderGeometry(1.2, 2.6, 50, 32, 1, true);
    bg.translate(0, 25, 0);
    this.beam = new THREE.Mesh(bg, bm);
    this.beam.visible = false;
    // (Its pillars, and the rock below them down to the scree.)
    const pg = new THREE.CylinderGeometry(7.5, 11, PILLAR_H + 7, 16);
    pg.translate(0, (PILLAR_H + 7) / 2 - 6.5, 0);
    this.pick = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ visible: false }));
    if (hall) {
      const stone = new THREE.Mesh(hallGeometry(), stoneMaterial(tex, uniform(0)));
      stone.castShadow = true;
      stone.receiveShadow = true;
      this.group.add(stone, this.flame, this.ring, this.beam, this.pick);
      this.reground();
      this.lastGiven = hall.given.length;
    }
    // Auras for blessed Spiritcallers (one per tribe).
    for (let v = 0; v < 4; v++) {
      const am = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      am.colorNode = texture(glowTex, uv()).a.mul(vec3(GOLD.r, GOLD.g, GOLD.b)).mul(0.55);
      const sprite = new THREE.Sprite(am);
      sprite.scale.set(2.2, 3.2, 1);
      sprite.visible = false;
      const foot = new THREE.Mesh(ringGeometry(1, GOLD.clone().multiplyScalar(0.6), 0.9), this.ringMat);
      foot.visible = false;
      this.auras.push({ sprite, foot });
    }
  }

  /** Auras live in the scene, not on the Hall (they follow her). */
  addTo(scene: THREE.Object3D): void {
    scene.add(this.group);
    for (const a of this.auras) scene.add(a.sprite, a.foot);
  }

  private reground(): void {
    const H = this.hall!;
    const up = new THREE.Vector3(H.p[0], H.p[1], H.p[2]).normalize();
    this.group.position.copy(up).multiplyScalar(R + this.ground(up.x, up.y, up.z));
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  }

  /** Step 217: the Hall's own shape, for the line round it. */
  target(): HoverTarget | null {
    const stone = this.group.children[0] as THREE.Mesh | undefined;
    return this.hall && stone ? { key: 'hall', m: stone.matrixWorld, balls: () => [], trunk: () => stone.geometry.clone() } : null;
  }

  /** How far off the Hall is under a screen point, or null (step 217: its rock counts too, and near it from far off). */
  hallAt(x: number, y: number, camera: THREE.Camera): number | null {
    if (!this.hall) return null;
    this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
    const hit = this.ray.intersectObject(this.pick, false)[0];
    if (hit) return hit.distance;
    const p = new THREE.Vector3(0, 2, 0).applyMatrix4(this.group.matrixWorld), t = p.distanceTo(camera.position);
    p.project(camera);
    return p.z < 1 && Math.hypot(((p.x + 1) / 2) * innerWidth - x, ((1 - p.y) / 2) * innerHeight - y) < 24 ? t : null;
  }

  update(now: number, dt: number): void {
    const H = this.hall;
    if (H) {
      if (now - this.regroundAt > 1) {
        this.regroundAt = now;
        this.reground();
      }
      const open = H.used.some((u) => !u);
      this.uFlame.value = open ? 0.8 + 0.2 * Math.sin(now * 9.1) * Math.sin(now * 5.3 + 1) : 0.08;
      this.flame.scale.set(0.9, 1.4 + 0.12 * Math.sin(now * 7.7), 1);
      // The prayer ring: the tribe praying furthest along.
      let who = -1, best = 0;
      for (let v = 0; v < H.prayer.length; v++) if (H.prayer[v] > best) { best = H.prayer[v]; who = v; }
      const frac = who >= 0 ? Math.min(1, best / HALL_RULES.prayTicks) : 0;
      const shown = Math.round(frac * 120) / 120;
      const key = `${shown}:${who}`;
      if (key !== this.ringKey) {
        this.ringKey = key;
        this.ring.geometry.dispose();
        const col = GOLD.clone().lerp(new THREE.Color(TRIBE_COLOURS[(who < 0 ? 0 : who) & 3]), 0.25).multiplyScalar(1.5);
        this.ring.geometry = shown > 0 ? ringGeometry(shown, col, 2.6) : new THREE.BufferGeometry();
      }
      this.ring.visible = shown > 0;
      if (H.given.length !== this.lastGiven) {
        this.lastGiven = H.given.length;
        this.flare = 2.5;
      }
      if (this.flare > 0) {
        this.flare = Math.max(0, this.flare - dt);
        const t = this.flare / 2.5;
        this.beam.visible = true;
        this.uBeam.value = Math.min(1, (1 - t) * 6) * t;
      } else this.beam.visible = false;
    }
    // Blessed Spiritcallers' auras.
    const list = this.units();
    for (let v = 0; v < this.auras.length; v++) {
      const a = this.auras[v];
      const id = H && v < H.blessed.length ? H.blessed[v] : -1;
      const u = id >= 0 ? list.find((x) => x.id === id && x.type === CALLER && x.state === ALIVE) : undefined;
      const feet = u ? this.feetOf(u.id) : null;
      a.sprite.visible = a.foot.visible = !!feet;
      if (!feet) continue;
      const up = feet.clone().normalize();
      a.sprite.position.copy(feet).addScaledVector(up, 1.2);
      (a.sprite.material as THREE.SpriteNodeMaterial).opacity = 1;
      a.sprite.scale.set(2.2 + 0.15 * Math.sin(now * 2.3 + v), 3.2 + 0.2 * Math.sin(now * 1.7 + v), 1);
      a.foot.position.copy(feet).addScaledVector(up, 0.06);
      a.foot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    }
  }
}

/** A soft round glow (white; tinted by the materials). */
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 36, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

