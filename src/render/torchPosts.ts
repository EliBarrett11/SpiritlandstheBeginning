/**
 * Step 21: the torch posts by the doors and the braziers along the paths (the rules' Torches), drawn: a carved post
 * with a pitch-wrapped head, or a three-legged brazier with a clay bowl; a flame on each lit one at night; and a
 * soft warm glow painted on the ground round it, so a village reads from far away even where the real lights (the
 * nearest 32 of every fire, src/render/fireLight.ts) do not reach. Four instanced draws in all.
 * Step 108: each has a wrap in its tribe's dye, and its light is tinted with the tribe's colour (a flame's heart stays fire).
 */
import * as shared from './sharedUniforms';
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FireSource } from './fireLight';
import { TRIBE_DYES, TRIBE_LIGHT } from './buildings';
import { PLANET_RADIUS } from './planet';
import { cubeToDir } from './terrainMath';
import { PATH_BRAZIER, type TorchPost } from '../sim/torches';

/* eslint-disable @typescript-eslint/no-explicit-any */
const { attribute, float, vec3, mix, smoothstep, abs, sin, pow, uv, uniform, varying, instanceIndex, int } = tsl as any;
const { fixedArray } = shared as any;

const CAP = 1024;

/** dye 1: takes the tribe's dye instead of c. */
function coloured(g: THREE.BufferGeometry, c: THREE.Color, dye = 0): THREE.BufferGeometry {
  const x = g.index ? g.toNonIndexed() : g;
  const n = x.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
  x.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k);
  x.setAttribute('dye', new THREE.BufferAttribute(new Float32Array(n).fill(dye), 1));
  return x;
}

/** A post: 1.9 m of wood, a bound collar and a pitch-wrapped head. Feet at the origin, Y up. */
function postGeometry(): THREE.BufferGeometry {
  const wood = new THREE.Color(0.2, 0.13, 0.07), bind = new THREE.Color(0.28, 0.2, 0.12), pitch = new THREE.Color(0.05, 0.035, 0.025);
  const pole = new THREE.CylinderGeometry(0.045, 0.06, 1.9, 7); pole.translate(0, 0.95, 0);
  const collar = new THREE.CylinderGeometry(0.07, 0.07, 0.08, 7); collar.translate(0, 1.55, 0);
  const wrap = new THREE.CylinderGeometry(0.078, 0.085, 0.42, 8, 1); wrap.translate(0, 1.28, 0);
  const head = new THREE.CylinderGeometry(0.085, 0.06, 0.24, 8); head.translate(0, 1.9, 0);
  return mergeGeometries([coloured(pole, wood), coloured(collar, bind), coloured(wrap, bind, 1), coloured(head, pitch)])!;
}

/** A brazier: three leaning legs and a clay bowl at 1.05 m. */
function brazierGeometry(): THREE.BufferGeometry {
  const wood = new THREE.Color(0.2, 0.13, 0.07), clay = new THREE.Color(0.33, 0.2, 0.12), coal = new THREE.Color(0.04, 0.03, 0.025);
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const leg = new THREE.CylinderGeometry(0.03, 0.035, 1.15, 5);
    leg.translate(0, 0.575, 0);
    leg.rotateZ(0.2);
    leg.translate(0.2, 0, 0);
    leg.rotateY((k * Math.PI * 2) / 3);
    parts.push(coloured(leg, wood));
  }
  const bowl = new THREE.CylinderGeometry(0.3, 0.16, 0.2, 10, 1, true); bowl.translate(0, 1.1, 0);
  const cloth = new THREE.CylinderGeometry(0.32, 0.27, 0.09, 10, 1, true); cloth.translate(0, 1.13, 0);
  const base = new THREE.CircleGeometry(0.22, 10); base.rotateX(-Math.PI / 2); base.translate(0, 1.13, 0);
  parts.push(coloured(bowl, clay), coloured(cloth, clay, 1), coloured(base, coal));
  return mergeGeometries(parts)!;
}

/** Three crossed cards (two sizes), base at the origin: a flame. */
function flameGeometry(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  for (const [h, w, ph] of [[0.55, 0.3, 0], [0.38, 0.2, 1.7]]) for (let k = 0; k < 3; k++) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2 - 0.03, 0);
    g.rotateY((k * Math.PI) / 3 + ph);
    const n = g.attributes.position.count;
    g.setAttribute('ph', new THREE.BufferAttribute(new Float32Array(n).fill(ph), 1));
    list.push(g);
  }
  return mergeGeometries(list)!;
}

export class TorchPostView {
  readonly group = new THREE.Group();
  private readonly posts: THREE.InstancedMesh;
  private readonly braziers: THREE.InstancedMesh;
  private readonly flames: THREE.InstancedMesh;
  private readonly glows: THREE.InstancedMesh;
  /** Each instance's tribe, per mesh. */
  private readonly tribes = new Map<THREE.InstancedMesh, THREE.InstancedBufferAttribute>();
  /** 0..1 how dark it is where the camera looks (flames and glows show with it). */
  private readonly uNight = uniform(0);
  private readonly uTime = uniform(0);
  /** World positions of the lit flames (x, y, z, brazier 1/0, tribe) for the light list. */
  private lit: number[] = [];
  private seenVersion = -1;
  private seenTick = -1;
  stats = { posts: 0, lit: 0 };
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly y = new THREE.Vector3(0, 1, 0);
  private readonly d = [0, 0, 0];

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'torch-posts';
    const lit = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
    const tribe = int(varying(attribute('iTribe', 'float'), 'vTorchTribe').add(0.5));
    const dye = fixedArray(TRIBE_DYES.map((h) => new THREE.Color(h)), 'color').element(tribe);
    const light = fixedArray(TRIBE_LIGHT.map((c) => new THREE.Color(...c)), 'color').element(tribe);
    lit.colorNode = mix(attribute('color', 'vec3'), dye, attribute('dye', 'float'));
    lit.userData.nightRim = 1;
    this.posts = this.mesh(postGeometry(), lit, true);
    this.braziers = this.mesh(brazierGeometry(), lit, true);

    // The flame: the people's palm flame, larger and slower (src/render/people.ts).
    const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const t = this.uTime.add(attribute('ph', 'float')).add(varying(float(instanceIndex), 'vTorchI').mul(2.3));
    const p = uv(), y = p.y;
    const x = p.x.sub(0.5).mul(2).add(sin(y.mul(8).sub(t.mul(7))).mul(0.17).mul(y)).add(sin(y.mul(15).sub(t.mul(11))).mul(0.07).mul(y));
    const wd = pow(float(1).sub(y), float(0.55)).mul(0.85).mul(float(0.88).add(sin(t.mul(9)).mul(0.12)));
    const body = smoothstep(wd, wd.mul(0.25), abs(x)).mul(smoothstep(1.0, 0.45, y)).mul(smoothstep(0.0, 0.1, y));
    const inner = smoothstep(wd.mul(0.55), float(0), abs(x)).mul(smoothstep(0.75, 0.15, y));
    fm.colorNode = mix(mix(vec3(1.0, 0.24, 0.03), light, 0.7), vec3(1.0, 0.75, 0.33), inner).mul(body).mul(2.4).mul(this.uNight);
    fm.opacityNode = body.mul(this.uNight);
    this.flames = this.mesh(flameGeometry(), fm, false);

    // The ground glow: a soft warm disc (additive), a little above the ground so slopes do not bury it.
    const gm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const r = uv().sub(0.5).length().mul(2);
    const fall = smoothstep(1.0, 0.0, r).pow(2.2);
    gm.colorNode = mix(vec3(0.55, 0.22, 0.05), light.mul(0.5), 0.75).mul(fall).mul(this.uNight).mul(float(0.92).add(sin(this.uTime.mul(5.3).add(varying(float(instanceIndex), 'vGlowI').mul(1.7))).mul(0.08)));
    gm.opacityNode = fall.mul(this.uNight);
    gm.polygonOffset = true;
    gm.polygonOffsetFactor = -4;
    const disc = new THREE.PlaneGeometry(1, 1);
    disc.rotateX(-Math.PI / 2);
    this.glows = this.mesh(disc, gm, false);
    this.glows.renderOrder = 2;
  }

  private mesh(g: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(g, mat, CAP);
    const tribe = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1);
    g.setAttribute('iTribe', tribe);
    this.tribes.set(m, tribe);
    m.count = 0;
    m.frustumCulled = false;
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    m.visible = false;
    this.group.add(m);
    return m;
  }

  /**
   * Places the posts again when the rules' list changed (or every few ticks, as the fog of war moves). `shown`: whether
   * the player knows of this post; `burning`: whether the player can see it is lit (own posts, or in sight now).
   */
  sync(list: readonly TorchPost[], version: number, tick: number, shown: (t: TorchPost) => boolean, burning: (t: TorchPost) => boolean): void {
    if (version === this.seenVersion && tick - this.seenTick < (this.sinking ? 1 : 5) && tick >= this.seenTick) return;
    this.seenVersion = version;
    this.seenTick = tick;
    // (While the land goes down under one of them, they are set on it anew ten times a second.)
    this.sinking = false;
    let np = 0, nb = 0, nf = 0;
    this.lit = [];
    const put = (m: THREE.InstancedMesh, k: number, tribe: number): void => {
      m.setMatrixAt(k, this.m);
      this.tribes.get(m)!.array[k] = tribe & 3;
    };
    for (const t of list) {
      if (!shown(t)) continue;
      cubeToDir(t.face, t.i, t.j, this.d);
      this.up.set(this.d[0], this.d[1], this.d[2]).normalize();
      const h = this.ground(this.up.x, this.up.y, this.up.z);
      const was = this.stoodAt.get(t.id);
      if (was !== undefined && was - h > 0.05) this.sinking = true;
      this.stoodAt.set(t.id, h);
      if (h < -0.8) continue; // (gone under)
      const at = this.up.clone().multiplyScalar(PLANET_RADIUS + h);
      this.q.setFromUnitVectors(this.y, this.up);
      const spin = new THREE.Quaternion().setFromAxisAngle(this.y, (t.id * 2.399) % (Math.PI * 2));
      this.q.multiply(spin);
      const brazier = t.kind === PATH_BRAZIER;
      this.m.compose(at.clone().addScaledVector(this.up, -0.08), this.q, this.s.setScalar(1));
      if (brazier) { if (nb < CAP) put(this.braziers, nb++, t.tribe); }
      else if (np < CAP) put(this.posts, np++, t.tribe);
      if (!t.lit || !burning(t) || nf >= CAP) continue;
      const top = at.clone().addScaledVector(this.up, brazier ? 1.15 : 1.98);
      this.m.compose(top, this.q, this.s.setScalar(brazier ? 1.35 : 0.9));
      put(this.flames, nf, t.tribe);
      const gr = brazier ? 9 : 7;
      this.m.compose(at.clone().addScaledVector(this.up, 0.12), this.q, this.s.set(gr, 1, gr));
      put(this.glows, nf, t.tribe);
      nf++;
      this.lit.push(top.x, top.y, top.z, brazier ? 1 : 0, t.tribe & 3);
    }
    const fin = (m: THREE.InstancedMesh, n: number): void => {
      m.count = n;
      m.visible = n > 0;
      m.instanceMatrix.needsUpdate = true;
      this.tribes.get(m)!.needsUpdate = true;
    };
    fin(this.posts, np);
    fin(this.braziers, nb);
    fin(this.flames, nf);
    fin(this.glows, nf);
    this.stats = { posts: np + nb, lit: nf };
  }

  private sinking = false;
  /** The ground's height at each post when last set, by its id. */
  private readonly stoodAt = new Map<number, number>();

  /** This frame: how dark it is where the camera looks, and the time (flicker). */
  update(night: number, t: number): void {
    this.uNight.value = night;
    this.uTime.value = t;
    const on = night > 0.01;
    this.flames.visible = on && this.flames.count > 0;
    this.glows.visible = on && this.glows.count > 0;
  }

  /** The lit flames for the shared fire light list (only in the dark: by day they are not drawn). */
  lights(out: FireSource[], night: number): void {
    if (night <= 0.01) return;
    const L = this.lit;
    for (let k = 0; k < L.length; k += 5) {
      const b = L[k + 3] === 1;
      const kk = (b ? 7 : 4.2) * night, c = TRIBE_LIGHT[L[k + 4]];
      out.push({ x: L[k], y: L[k + 1], z: L[k + 2], r: kk * c[0], g: kk * c[1], b: kk * c[2], range: b ? 10 : 8, flicker: 0.3, seed: k * 0.37 });
    }
  }
}
