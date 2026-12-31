import * as THREE from 'three/webgpu';
import { abs, attribute, dot, float, length, max, mix, normalView, normalize, positionLocal, positionViewDirection, pow, sin, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import type { HoverTarget } from './hoverShape';
import type { TerrainTextures } from './terrainTextures';
import { TRIBE_DYES, TRIBE_LIGHT } from './buildings';
import { noise3, ringGeometry, stoneMaterial } from './watcherHeads';
import { SPRING_RULES, type Spring, type Springs } from '../sim/springs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Step 280: the Spirit Springs drawn. Render only: reads world.units.springs, writes nothing to the rules.
 *
 *  - A pool of spirit water about 5 m across in a rim of worn boulders, the light coming up from deep in it, slow ripples
 *    and threads of light wandering over it. Flat stones lie round it, sunk in the turf.
 *  - Five standing stones behind it, each with a carved spiral, the tallest in the middle; its front lies open.
 *  - Nobody's: spirit blue. Held: the water's edge, the carvings and the motes take the tribe's colour, strips of cloth in
 *    its dye hang from the stones, and a faint column of its light stands over the pool, to be known from far off.
 *  - While people pray, a ring round it fills with their colour (grey while two tribes do).
 *
 * Everything is made at the start (as many as a match can have), so nothing is built when the springs are laid out.
 */
const MOST = Math.max(...SPRING_RULES.count);
const SPIRIT = new THREE.Color(0.2, 0.85, 1.0);
const POOL_R = 2.45, WATER_Y = 0.3, RING_R = 3.95;
const MOTES = 34, MIST = 12, MOTE_S = 5.5, MIST_S = 9;
const PICK_R = 4, PICK_PX = 24;
/** The standing stones: angle from the back (degrees), height and width (m). */
const STONES = [[0, 3.5, 1.05], [-37, 2.7, 0.9], [38, 2.9, 0.85], [-76, 1.75, 0.8], [79, 2.1, 0.75]] as const;
const STONE_R = 3.0;

const hash = (x: number): number => { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); };

function plain(g: THREE.BufferGeometry, carve?: Float32Array, glow?: Float32Array): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  g.deleteAttribute('uv');
  g.setAttribute('carve', new THREE.BufferAttribute(carve ?? new Float32Array(n), 1));
  g.setAttribute('glow', new THREE.BufferAttribute(glow ?? new Float32Array(n), 1));
  return g;
}

/** A worn boulder or slab: a ball pressed to w x h x d. */
function boulder(w: number, h: number, d: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 20, 14), p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    // Squarer than a ball, with broad facets.
    const q = Math.pow(Math.abs(x) ** 3 + Math.abs(y) ** 3 + Math.abs(z) ** 3, 1 / 3), s = (1 / q) * (0.86 + 0.3 * valueNoise(x * 1.6 + seed, y * 1.6, z * 1.6) + 0.08 * valueNoise(x * 5, y * 5 + seed, z * 5));
    p.setXYZ(k, x * s * w, y * s * h, z * s * d);
  }
  g.computeVertexNormals();
  return plain(g);
}

/** How deep in a carved spiral a place on a stone's face lies (0..1), the spiral's middle at 0, 0 (metres). */
function spiral(x: number, y: number, r: number): number {
  const d = Math.hypot(x, y);
  if (d > r * 1.06) return 0;
  const turns = 2.6, a = Math.atan2(y, x) / (Math.PI * 2), t = (d / r) * turns - a, off = Math.abs(t - Math.round(t));
  return Math.max(0, 1 - off / 0.17) * Math.min(1, (r * 1.06 - d) / (r * 0.08));
}

/** A standing stone, its carved face along +z, its foot at y = 0 (sunk a little). */
function menhir(h: number, w: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, 44, 96, 12), p = g.getAttribute('position') as THREE.BufferAttribute;
  const carve = new Float32Array(p.count), glow = new Float32Array(p.count), r = w * 0.33, cy = h * 0.66;
  for (let k = 0; k < p.count; k++) {
    const u = p.getX(k) * 2, t = p.getY(k) + 0.5, v = p.getZ(k) * 2;
    // Rounded corners, a taper, a slanting top, and a slow bend.
    const l = Math.max(1, Math.pow(Math.abs(u) ** 5 + Math.abs(v) ** 5, 1 / 5)), wide = (w / 2) * (1 - 0.34 * t * t) * (1 + 0.16 * (valueNoise(seed, t * 3.2, 0.5) - 0.5) * 2), deep = 0.23 * (1 - 0.3 * t);
    let x = (u / l) * wide, z = (v / l) * deep, y = t * h * (1 - 0.07 * u) - 0.35;
    const top = Math.max(0, t - 0.93) / 0.07;
    x *= 1 - 0.3 * top * top;
    z *= 1 - 0.45 * top * top;
    const wear = (valueNoise(x * 2.2 + seed, y * 2.2, z * 2.2) - 0.5) * 0.12 + (valueNoise(x * 8, y * 8 + seed, z * 8) - 0.5) * 0.035;
    const c = v > 0.9 ? spiral(x, y + 0.35 - cy, r) : 0;
    x += (u / l) * wear * 0.5;
    z += (v / l) * wear * 0.6 - c * 0.035;
    x += Math.sin(t * 2.1 + seed) * 0.07;
    y += (valueNoise(x * 4 + seed, 1, z * 4) - 0.5) * 0.12 * top;
    p.setXYZ(k, x, y, z);
    carve[k] = c * 0.8;
    glow[k] = c;
  }
  g.computeVertexNormals();
  return plain(g, carve, glow);
}

/** Rim, flat stones and standing stones, in one. */
function stoneGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rim = 21;
  for (let k = 0; k < rim; k++) {
    const a = ((k + 0.3 * hash(k + 3)) / rim) * Math.PI * 2, big = 0.8 + 0.45 * hash(k + 11), front = Math.max(0, Math.cos(a));
    const g = boulder(0.44 * big, (0.36 - 0.1 * front) * big, 0.34 * big, k * 2.3);
    g.rotateY(a + (hash(k + 29) - 0.5) * 0.6);
    g.translate(Math.sin(a) * (POOL_R + 0.12 + 0.12 * hash(k + 5)), 0.12, Math.cos(a) * (POOL_R + 0.12 + 0.12 * hash(k + 5)));
    parts.push(g);
  }
  for (let k = 0; k < 15; k++) {
    const a = (k / 15) * Math.PI * 2 + 0.2 * hash(k + 41), r = 3.35 + 0.65 * hash(k + 17), s = 0.4 + 0.32 * hash(k + 53);
    const g = boulder(s, 0.1, s * (0.7 + 0.3 * hash(k + 61)), 60 + k);
    g.rotateY(hash(k + 71) * 6);
    g.translate(Math.sin(a) * r, 0.02, Math.cos(a) * r);
    parts.push(g);
  }
  STONES.forEach(([deg, h, w], k) => {
    const a = Math.PI + (deg * Math.PI) / 180, g = menhir(h, w, 7.3 * (k + 1));
    // Leaning in a little over the water, its face to the pool.
    g.rotateX(0.05 + 0.03 * hash(k + 83));
    g.rotateZ((hash(k + 91) - 0.5) * 0.1);
    g.rotateY(a + Math.PI);
    g.translate(Math.sin(a) * STONE_R, 0, Math.cos(a) * STONE_R);
    parts.push(g);
  });
  return mergeGeometries(parts, false)!;
}

/** The cloth: a band round each standing stone, and three strips hanging from it. uv.y: 0 at the band, 1 at the hem. */
function clothGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  STONES.forEach(([deg, h, w], k) => {
    const a = Math.PI + (deg * Math.PI) / 180, y = h * 0.36, part: THREE.BufferGeometry[] = [];
    const band = new THREE.CylinderGeometry(0.5, 0.5, 0.13, 28, 1, true);
    band.scale(w * 1.03, 1, 0.56);
    const bu = band.getAttribute('uv') as THREE.BufferAttribute;
    for (let n = 0; n < bu.count; n++) bu.setY(n, 0);
    band.translate(0, y, 0);
    part.push(band);
    for (let s = 0; s < 3; s++) {
      const len = 0.42 + 0.3 * hash(k * 5 + s), strip = new THREE.PlaneGeometry(0.09 + 0.03 * hash(k + s * 7), len, 2, 8), su = strip.getAttribute('uv') as THREE.BufferAttribute;
      for (let n = 0; n < su.count; n++) su.setY(n, 1 - su.getY(n));
      strip.rotateZ((hash(k * 3 + s) - 0.5) * 0.25);
      strip.translate((s - 1) * w * 0.2 + 0.03, y - len / 2, 0.29);
      part.push(strip);
    }
    const g = mergeGeometries(part, false)!;
    g.rotateY(a + Math.PI);
    g.translate(Math.sin(a) * STONE_R, 0, Math.cos(a) * STONE_R);
    parts.push(g);
  });
  return mergeGeometries(parts, false)!;
}

/** What the player knows of a spring: as it is, or as they last saw it. */
export interface SpringLook { readonly holder: number; readonly who: number; readonly part: number; readonly tribes: number }

interface View {
  readonly group: THREE.Group;
  readonly stone: THREE.Mesh;
  readonly cloth: THREE.Mesh;
  readonly ring: THREE.Mesh;
  readonly beam: THREE.Mesh;
  readonly pick: THREE.Mesh;
  readonly uCol: N;
  readonly uDye: N;
  readonly uHeld: N;
  readonly uFlare: N;
  readonly col: THREE.Color;
  look: SpringLook | null;
  ringKey: string;
  held: number;
  flare: number;
}

export class SpiritSpringsView {
  readonly group = new THREE.Group();
  private readonly views: View[] = [];
  private readonly uTime: N = uniform(0);
  private readonly ray = new THREE.Raycaster();
  private readonly at = new THREE.Vector3();
  private regroundAt = -1;
  /** Whether the player sees a point now. */
  sees: (point: number) => boolean = () => true;
  /** Whose people the player leads: they always know their own springs. */
  me = 0;

  constructor(private readonly springs: Springs, tex: TerrainTextures, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'spirit-springs';
    const stones = stoneGeometry(), cloth = clothGeometry(), water = new THREE.CircleGeometry(POOL_R + 0.2, 72), glow = new THREE.CircleGeometry(6.4, 48);
    water.rotateX(-Math.PI / 2);
    glow.rotateX(-Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(1.5, 2.2, 26, 32, 1, true);
    beamGeo.translate(0, 13, 0);
    const pickGeo = new THREE.CylinderGeometry(3.4, PICK_R, 3.4, 16);
    pickGeo.translate(0, 1.6, 0);
    const ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    ringMat.colorNode = attribute('color', 'vec3').mul(smoothstep(0, 0.5, uv().y).mul(smoothstep(1, 0.5, uv().y)).mul(1.6));
    const motes = this.motes(MOTES, 1), mist = this.motes(MIST, 2);
    for (let k = 0; k < MOST; k++) {
      const group = new THREE.Group();
      group.name = `spirit-spring-${k}`;
      group.visible = false;
      const uCol: N = uniform(SPIRIT.clone()), uDye: N = uniform(new THREE.Color(1, 1, 1)), uHeld: N = uniform(0), uFlare: N = uniform(0);
      const sm = stoneMaterial(tex, uniform(0));
      const breathe: N = sin(this.uTime.mul(0.9)).mul(0.18).add(0.82);
      sm.emissiveNode = uCol.mul(attribute('glow', 'float')).mul(breathe.mul(0.7).add(uHeld.mul(0.5)).add(uFlare.mul(2.5)))
        // (The pool's light on the stones round it.)
        .add(uCol.mul(smoothstep(1.5, 0.1, positionLocal.y)).mul(smoothstep(3.4, 2.3, length(positionLocal.xz))).mul(0.07));
      sm.name = 'spring-stone';
      const stone = new THREE.Mesh(stones, sm);
      stone.castShadow = stone.receiveShadow = true;
      group.add(stone);
      const pool = new THREE.Mesh(water, this.waterMaterial(uCol, uHeld, uFlare));
      pool.position.y = WATER_Y;
      pool.renderOrder = 1;
      group.add(pool);
      const gm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const far: N = length(uv().sub(vec2(0.5))).mul(2);
      gm.colorNode = uCol.mul(pow(max(float(1).sub(far), 0), 2)).mul(uFlare.mul(0.4).add(0.09));
      const shine = new THREE.Mesh(glow, gm);
      shine.position.y = 0.08;
      group.add(shine);
      const cm = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.95, metalness: 0 });
      cm.colorNode = uDye.mul(noise3(positionLocal.mul(28)).mul(0.35).add(0.75));
      const sway: N = sin(this.uTime.mul(1.7).add(positionLocal.x.mul(5)).add(positionLocal.z.mul(3))).mul(uv().y.mul(uv().y)).mul(0.07);
      cm.positionNode = positionLocal.add(vec3(sway, 0, sway.mul(0.6)));
      cm.name = 'spring-cloth';
      const rag = new THREE.Mesh(cloth, cm);
      rag.castShadow = true;
      rag.visible = false;
      group.add(rag);
      const ring = new THREE.Mesh(new THREE.BufferGeometry(), ringMat);
      ring.position.y = 0.2;
      ring.renderOrder = 2;
      group.add(ring);
      const bm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      // (Brightest where one looks through its middle.)
      bm.colorNode = uCol.mul(pow(abs(dot(normalize(normalView), positionViewDirection)), 4)).mul(pow(float(1).sub(uv().y), 2)).mul(smoothstep(0, 0.05, uv().y)).mul(uHeld.mul(0.11).add(uFlare.mul(0.9)));
      const beam = new THREE.Mesh(beamGeo, bm);
      beam.visible = false;
      group.add(beam);
      for (const [geo, soft] of [[motes, false], [mist, true]] as const) {
        const m = new THREE.Mesh(geo, this.moteMaterial(uCol, uFlare, soft));
        m.frustumCulled = false;
        m.renderOrder = 4;
        group.add(m);
      }
      const pick = new THREE.Mesh(pickGeo, new THREE.MeshBasicMaterial({ visible: false }));
      pick.userData.spring = k;
      group.add(pick);
      this.group.add(group);
      this.views.push({ group, stone, cloth: rag, ring, beam, pick, uCol, uDye, uHeld, uFlare, col: SPIRIT.clone(), look: null, ringKey: '', held: 0, flare: 0 });
    }
  }

  /** Spirit water: dark and deep at the edge of the stones, lit from below in the middle; threads of light, a bright shore. */
  private waterMaterial(uCol: N, uHeld: N, uFlare: N): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.34, metalness: 0 });
    const p: N = positionLocal.xz, t = this.uTime, d: N = length(p).div(POOL_R);
    const warp: N = vec2(noise3(vec3(p.x.mul(1.3), t.mul(0.16), p.y.mul(1.3))), noise3(vec3(p.y.mul(1.3).add(9), t.mul(0.16), p.x.mul(1.3)))).sub(0.5);
    const q: N = p.add(warp.mul(1.1));
    // Threads of light: where two slow noises meet.
    const thread = (s: number, v: number): N => pow(float(1).sub(abs(noise3(vec3(q.x.mul(s), t.mul(v), q.y.mul(s))).sub(noise3(vec3(q.y.mul(s).add(31), t.mul(v).add(7), q.x.mul(s)))))), 14);
    const threads: N = thread(1.5, 0.22).add(thread(3.1, 0.3).mul(0.5));
    // Rings spreading from the middle.
    const rings: N = pow(sin(d.mul(17).sub(t.mul(1.5)).add(warp.x.mul(3))).mul(0.5).add(0.5), 6).mul(smoothstep(1, 0.15, d));
    const deep: N = smoothstep(0.95, 0.0, d.add(warp.x.mul(0.25)));
    m.colorNode = mix(vec3(0.012, 0.06, 0.075), vec3(0.02, 0.2, 0.24), deep);
    // (The heart stays spirit blue whoever holds it; the tribe's colour comes in from the shore.)
    const heart: N = mix(vec3(SPIRIT.r, SPIRIT.g, SPIRIT.b), uCol, smoothstep(0.25, 0.9, d));
    const shore: N = smoothstep(0.72, 0.98, d.add(warp.y.mul(0.18)));
    m.emissiveNode = heart.mul(pow(deep, 2.2).mul(0.62).add(threads.mul(0.42)).add(rings.mul(0.1)).add(shore.mul(uHeld.mul(0.45).add(0.12))).add(uFlare.mul(1.2)));
    m.opacityNode = smoothstep(1.09, 1.0, d).mul(0.96);
    m.name = 'spring-water';
    return m;
  }

  /** Quads (4 corners at one place) with a place and a beat of their own: motes rise, mist drifts; all of it in the shader. */
  private motes(n: number, seed: number): THREE.BufferGeometry {
    const pos: number[] = [], uvs: number[] = [], own: number[] = [], idx: number[] = [];
    for (let k = 0; k < n; k++) {
      const a = hash(k * 3.1 + seed) * Math.PI * 2, r = Math.sqrt(hash(k * 7.7 + seed)) * POOL_R * 0.95;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        pos.push(Math.cos(a) * r, WATER_Y, Math.sin(a) * r);
        uvs.push(u, v);
        own.push(hash(k * 1.9 + seed), hash(k * 5.3 + seed), hash(k * 9.1 + seed));
      }
      idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('own', new THREE.Float32BufferAttribute(own, 3));
    g.setIndex(idx);
    return g;
  }

  /** The camera's right and up in a spring's own space (all springs share the shader; each has its own two). */
  private readonly sides: { right: N; up: N }[] = [];

  private moteMaterial(uCol: N, uFlare: N, soft: boolean): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: soft ? THREE.NormalBlending : THREE.AdditiveBlending, side: THREE.DoubleSide });
    const s = { right: uniform(new THREE.Vector3(1, 0, 0)) as N, up: uniform(new THREE.Vector3(0, 1, 0)) as N };
    this.sides.push(s);
    const own: N = attribute('own', 'vec3'), life = soft ? MIST_S : MOTE_S, a: N = this.uTime.div(life).add(own.x).fract();
    const c: N = uv().sub(0.5), size: N = soft ? a.mul(1.3).add(1.1) : own.y.mul(0.05).add(0.05).mul(float(1).sub(a.mul(0.5)));
    const rise: N = soft ? a.mul(0.75) : a.mul(own.z.mul(2.2).add(1.6));
    const curl: N = vec3(sin(a.mul(6).add(own.y.mul(20))), 0, sin(a.mul(5).add(own.z.mul(20)))).mul(soft ? 0.5 : 0.28).mul(a);
    m.positionNode = positionLocal.add(vec3(0, rise, 0)).add(curl).add(s.right.mul(c.x.mul(size))).add(s.up.mul(c.y.mul(size)));
    const round: N = pow(max(float(1).sub(length(c).mul(2)), 0), 2), show: N = smoothstep(0, 0.15, a).mul(smoothstep(1, soft ? 0.4 : 0.6, a));
    if (soft) {
      m.colorNode = mix(vec3(0.55, 0.68, 0.72), uCol, 0.35);
      m.opacityNode = round.mul(show).mul(0.13);
    } else m.colorNode = mix(uCol, vec3(1, 1, 1), 0.25).mul(round).mul(show).mul(uFlare.mul(3).add(1.9));
    return m;
  }

  /** Step 217's rule, as for the Watcher Heads: a spring's own shape, for the line round it. */
  target(id: number): HoverTarget | null {
    const stone = this.springs.list[id] && this.views[id]?.stone;
    return stone ? { key: `s${id}`, m: stone.matrixWorld, balls: () => [], trunk: () => stone.geometry.clone() } : null;
  }

  /** The spring under a screen point (its number, and how far off it is), or null. */
  springAt(x: number, y: number, camera: THREE.Camera): { id: number; t: number } | null {
    const live = this.views.slice(0, this.springs.list.length);
    this.ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
    const hit = this.ray.intersectObjects(live.map((v) => v.pick), false)[0];
    if (hit) return { id: hit.object.userData.spring as number, t: hit.distance };
    let best: { id: number; t: number } | null = null, bd = PICK_PX * PICK_PX;
    live.forEach((v, id) => {
      const p = this.at.set(0, 1.5, 0).applyMatrix4(v.group.matrixWorld), t = p.distanceTo(camera.position);
      p.project(camera);
      const d = (((p.x + 1) / 2) * innerWidth - x) ** 2 + (((1 - p.y) / 2) * innerHeight - y) ** 2;
      if (p.z < 1 && d < bd) { bd = d; best = { id, t }; }
    });
    return best;
  }

  private lookAt(s: Spring): SpringLook {
    let tribes = 0;
    for (const n of s.praying) if (n > 0) tribes++;
    return { holder: this.springs.holder(s), who: s.who, part: s.grip / SPRING_RULES.need, tribes };
  }

  /** Whose a spring is as far as the player knows (-1: nobody's). */
  holderShown(id: number): number {
    return this.views[id]?.look?.holder ?? -1;
  }

  private reground(): void {
    const up = this.at, y = new THREE.Vector3(0, 1, 0), spin = new THREE.Quaternion();
    this.springs.list.forEach((s, k) => {
      const g = this.views[k].group;
      up.set(s.p[0], s.p[1], s.p[2]).normalize();
      g.position.copy(up).multiplyScalar(R + this.ground(up.x, up.y, up.z));
      // Its standing stones on the north side, give or take, so that the usual view (north up) looks over the open side.
      g.quaternion.setFromUnitVectors(y, up);
      const north = new THREE.Vector3(0, 1, 0).applyQuaternion(spin.copy(g.quaternion).invert());
      g.quaternion.multiply(spin.setFromAxisAngle(y, Math.atan2(-north.x, -north.z) + (((s.turn % 80) - 40) * Math.PI) / 180));
      g.updateMatrixWorld();
    });
  }

  private readonly q = new THREE.Quaternion();
  private readonly want = new THREE.Color();

  update(now: number, dt: number, camera: THREE.Camera): void {
    this.uTime.value = now % 3600;
    if (now - this.regroundAt > 1 || this.regroundAt < 0) {
      this.regroundAt = now;
      this.reground();
    }
    this.views.forEach((v, k) => {
      const s = this.springs.list[k];
      v.group.visible = !!s;
      if (!s) return;
      const was = v.look, own = this.springs.holder(s) === this.me || was?.holder === this.me;
      if (!was || own || this.sees(s.point)) v.look = this.lookAt(s);
      const { holder, who, part, tribes } = v.look!;
      if (was && holder >= 0 && holder !== was.holder) v.flare = 1;
      v.flare = Math.max(0, v.flare - dt / 2.4);
      v.uFlare.value = v.flare * v.flare;
      if (holder >= 0) {
        const l = TRIBE_LIGHT[holder % 4];
        this.want.setRGB(l[0], l[1], l[2]);
        v.uDye.value.set(TRIBE_DYES[holder % 4]);
      } else this.want.copy(SPIRIT);
      const f = Math.min(1, dt * 2);
      v.col.lerp(this.want, f);
      v.uCol.value.copy(v.col);
      v.held += ((holder >= 0 ? 1 : 0) - v.held) * f;
      v.uHeld.value = v.held;
      v.cloth.visible = holder >= 0;
      v.beam.visible = v.held > 0.02 || v.flare > 0;
      // The ring: how far the prayer is (a hold that is whole needs none).
      const shown = holder >= 0 && part >= 1 ? 0 : Math.round(part * 120) / 120, key = `${shown}:${tribes > 1 ? -2 : who}`;
      if (key !== v.ringKey) {
        v.ringKey = key;
        v.ring.geometry.dispose();
        const c = tribes > 1 || who < 0 ? new THREE.Color(0x8a8a8a) : new THREE.Color(TRIBE_DYES[who % 4]);
        v.ring.geometry = shown > 0 ? ringGeometry(shown, c.lerp(new THREE.Color(1, 1, 1), 0.25).multiplyScalar(1.4), RING_R) : new THREE.BufferGeometry();
      }
      v.ring.visible = shown > 0;
      // The motes face the camera.
      this.q.copy(v.group.quaternion).invert().multiply(camera.quaternion);
      for (const side of [this.sides[k * 2], this.sides[k * 2 + 1]]) {
        side.right.value.set(1, 0, 0).applyQuaternion(this.q);
        side.up.value.set(0, 1, 0).applyQuaternion(this.q);
      }
    });
  }
}
