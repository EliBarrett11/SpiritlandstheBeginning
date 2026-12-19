import * as THREE from 'three/webgpu';
import { abs, float, fract, length, mix, sin, smoothstep, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { World } from '../sim';
import { ECONOMY } from '../sim/economy';
import { T_FALLEN, T_FULL, T_GONE, T_SAPLING, T_STUMP } from '../sim/wood';
import { PINE } from '../sim/trees';
import { SPECIALS, type TreeSpecial, type TreeView } from './trees';
import type { KinFx } from './kinFx';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Step 9a: felled trees, drawn from the rules' wood state (src/sim/wood.ts). The rules decide when a tree falls and
 * which way; this only animates it.
 *  - The fall: a short creak and shake, a lean, then the fall (easing in, about 2 s), one bounce and a settle on the
 *    slope; a puff of dust and needles (leaves for a birch) along it on impact. No wind on it after.
 *  - Lying: its branches are trimmed from the top side (a sweep from the crown down after it settles); it gets
 *    shorter log by log from the stump end as Kin cut it; when the last log is cut it is gone.
 *  - The stump (the tree's own bottom 45 cm, with a cut face) stays; it sinks into the ground as the sapling grows.
 *  - The sapling: the tree itself, growing smoothly in scale.
 * Trees not full are taken out of the normal tree drawing and drawn as the tree view's specials.
 */
const STUMP_M = 0.45;
/** The fall's timing (s): the creak, the fall itself, the bounce. */
const CREAK = 0.55;
const FALL = 1.45;
const BOUNCE = 0.5;
/** The trim sweep after it settles (s). */
const TRIM_DELAY = 0.6;
const TRIM_TIME = 3.5;

interface Rec {
  k: number;
  /** Fall direction (world, tangent) and in the tree's own frame; the rotation axis (own frame). */
  dir: THREE.Vector3;
  dl: THREE.Vector3;
  axis: THREE.Vector3;
  /** Final angle (rad), the stump height (own units), the tree's top (own units), its scale. */
  phi: number;
  c: number;
  top: number;
  s: number;
  pine: boolean;
  /** The clip shown (own units, eased), the impact done, the crown gone. */
  clip: number;
  hit: boolean;
  gone: boolean;
  trimFx: number;
}

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _up = new THREE.Vector3();
const _x = new THREE.Vector3();
const _z = new THREE.Vector3();

export class FellView {
  readonly group = new THREE.Group();
  private readonly recs = new Map<number, Rec>();
  private readonly pool: TreeSpecial[] = [];
  private readonly list: TreeSpecial[] = [];
  private readonly hidden = new Set<number>();
  private readonly caps: THREE.InstancedMesh;
  private readonly seen = new Set<number>();
  /** Trees drawn as specials this frame (stats). */
  shown = 0;

  constructor(
    private readonly trees: TreeView,
    private readonly fx: KinFx,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    for (let i = 0; i < SPECIALS; i++) this.pool.push({ k: 0, m: new THREE.Matrix4(), clip: 0, wind: 1, trimA: 0, trimY: 1e4 });
    // Cut faces: end grain with growth rings and a dark bark rim.
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
    const r: N = length((uv() as N).sub(vec2(0.5, 0.5))).mul(2);
    const rings = smoothstep(0.35, 0.5, abs(fract(r.mul(9).add(sin(r.mul(23)).mul(0.08))).sub(0.5)));
    const wood = mix(vec3(0.62, 0.47, 0.3), vec3(0.78, 0.62, 0.42), rings.mul(0.6).add(r.mul(0.25)));
    const col = mix(wood, vec3(0.2, 0.15, 0.11), smoothstep(0.86, 0.93, r));
    mat.colorNode = vec4(col, float(1));
    this.caps = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14), mat, SPECIALS * 2);
    this.caps.count = 0;
    this.caps.frustumCulled = false;
    this.caps.castShadow = false;
    this.caps.receiveShadow = true;
    this.caps.name = 'tree-cut-faces';
    this.group.add(this.caps);
  }

  private rec(world: World, k: number): Rec {
    let r = this.recs.get(k);
    if (r) return r;
    const W = world.woods;
    const info = this.trees.shapeInfo(k);
    const M = this.trees.placedMatrix(k, _m);
    const X = _x.setFromMatrixColumn(M, 0).normalize();
    const Z = _z.setFromMatrixColumn(M, 2).normalize();
    const dir = new THREE.Vector3(W.fall[k * 3], W.fall[k * 3 + 1], W.fall[k * 3 + 2]).normalize();
    const dl = new THREE.Vector3(dir.dot(X), 0, dir.dot(Z)).normalize();
    // Rotating local up towards dl: about up x dl.
    const axis = new THREE.Vector3(0, 1, 0).cross(dl).normalize();
    // Lie along the ground: the drop over 6 m along the fall.
    const base = _v.setFromMatrixPosition(M);
    const up = _up.copy(base).normalize();
    const far = _w.copy(up).multiplyScalar(R).addScaledVector(dir, 6).normalize();
    const h0 = this.ground(up.x, up.y, up.z), h1 = this.ground(far.x, far.y, far.z);
    const phi = Math.PI / 2 + Math.max(-0.45, Math.min(0.45, Math.atan2(h0 - h1, 6)));
    // Step 12a: an uprooted tree turns about its root (no stump, nothing cut).
    // Step 64e: driftwood came ashore without a stump: it lies from its root, like an uprooted tree.
    const root = W.uprooted[k] > 0 || world.trees.drift[k] > 0;
    r = { k, dir, dl, axis, phi, c: root ? 0 : STUMP_M / info.scale, top: info.top, s: info.scale, pine: world.trees.species[k] === PINE, clip: STUMP_M / info.scale, hit: false, gone: false, trimFx: 0 };
    this.recs.set(k, r);
    return r;
  }

  /** Per frame, after the rules: which trees are drawn how. */
  update(world: World, alpha: number, camera: THREE.Camera, dt: number): void {
    const W = world.woods;
    const now = world.tick - 1 + alpha;
    let n = 0;
    let caps = 0;
    this.seen.clear();
    for (const k of W.active) {
      const st = W.state[k];
      if (st === T_FULL) continue;
      this.seen.add(k);
      if (!this.hidden.has(k)) {
        this.hidden.add(k);
        this.trees.setHidden(k, true);
      }
      // Step 9b: cleared off a Hut plot (stump and all): nothing left to draw.
      if (st === T_GONE) continue;
      const r = this.rec(world, k);
      const M = this.trees.placedMatrix(k, _m);
      const uprooted = W.uprooted[k] > 0;
      // Step 12a: uprooted trees topple at once (no creak) and sink away before they go.
      const ageS = (now - W.since[k]) / 10 + (uprooted ? CREAK : 0);
      // The stump: the tree's bottom, sinking as the sapling grows.
      let grow = 0;
      if (st === T_SAPLING) grow = Math.min(1, Math.max(0, (now - W.since[k] - ECONOMY.saplingTicks) / (ECONOMY.regrowTicks - ECONOMY.saplingTicks)));
      const up = _up.setFromMatrixPosition(M).normalize();
      if (n < SPECIALS && !uprooted && !world.trees.drift[k]) {
        const sp = this.pool[n++];
        sp.k = k;
        _t.makeTranslation(up.x * -grow * 0.55, up.y * -grow * 0.55, up.z * -grow * 0.55);
        sp.m.multiplyMatrices(_t, M);
        sp.clip = -r.c;
        sp.bare = false;
        sp.wind = 0;
        sp.trimY = 1e4;
        if (grow < 0.98) caps = this.cap(caps, sp.m, r.c, r, false);
      }
      if (st === T_FALLEN && n < SPECIALS) {
        const sp = this.pool[n++];
        sp.k = k;
        // The fall: creak (small shakes), the fall easing in, a bounce, settled.
        let th: number;
        if (ageS < CREAK) th = 0.02 * (ageS / CREAK) + 0.006 * Math.sin(ageS * 47) * (ageS / CREAK);
        else if (ageS < CREAK + FALL) {
          const u = (ageS - CREAK) / FALL;
          th = 0.02 + (r.phi - 0.02) * u * u * (0.6 + 0.4 * u);
        } else {
          const b = ageS - CREAK - FALL;
          th = r.phi - (b < BOUNCE ? 0.09 * Math.sin((Math.PI * b) / BOUNCE) * (1 - b / BOUNCE) : 0);
        }
        if (!r.hit && ageS >= CREAK + FALL) {
          r.hit = true;
          if (ageS < CREAK + FALL + 1) this.impact(r, M);
        }
        // Shorter log by log from the stump end (the crown stays till the last).
        const lm = W.logMax(k);
        // (Step 64b: a giant or driftwood lies whole, no log cut yet: nothing taken off.)
        const done = Math.max(0, lm - W.logs[k] - 1);
        const want = uprooted ? 0 : r.c + (done / (lm - 1)) * 0.62 * r.top;
        r.clip += (want - r.clip) * Math.min(1, dt * 3);
        // Pivot at the stump cut: M * T(0, c) * R * T(0, -c).
        _q.setFromAxisAngle(r.axis, th);
        _m2.makeTranslation(0, r.c, 0).multiply(_t.makeRotationFromQuaternion(_q)).multiply(_t.makeTranslation(0, -r.c, 0));
        sp.m.multiplyMatrices(M, _m2);
        // It comes to rest a little lower than the cut (on its branches).
        if (ageS >= CREAK + FALL) {
          const sink = Math.min(1, (ageS - CREAK - FALL) / BOUNCE) * 0.22 + (uprooted ? Math.max(0, ageS - CREAK - FALL - 1.2) * 0.9 : 0);
          // Step 64g: driftwood turns about its root at ground level: lift it by about its trunk's radius so the trunk
          // lies on the sand instead of half under it (only the branch stubs showed).
          const drift = world.trees.drift[k] > 0 ? 0.22 + 0.2 * r.s : 0;
          _t.makeTranslation(-up.x * (sink - drift), -up.y * (sink - drift), -up.z * (sink - drift));
          sp.m.premultiply(_t);
        }
        sp.clip = r.clip;
        sp.bare = world.trees.drift[k] > 0;
        sp.wind = th > 0.2 ? 0 : 1 - th / 0.2;
        sp.trimA = Math.atan2(-r.dl.z, -r.dl.x);
        const tt = uprooted ? 0 : ageS - CREAK - FALL - TRIM_DELAY;
        sp.trimY = tt <= 0 ? 1e4 : r.top * (1 - Math.min(1, tt / TRIM_TIME)) + r.c * Math.min(1, tt / TRIM_TIME) + 0.4;
        if (tt > 0 && tt < TRIM_TIME && (r.trimFx -= dt) <= 0) {
          // Branches coming off: a few needles where the sweep is.
          r.trimFx = 0.35;
          _v.set(0, sp.trimY, 0).applyMatrix4(sp.m);
          if (_v.distanceToSquared(camera.position) < 80 * 80) this.fx.burst(r.pine ? 'needle' : 'leaf', _v, 5, up, 0.6);
        }
        if (th > 0.5) caps = this.cap(caps, sp.m, r.clip, r, true);
      }
      if (st === T_STUMP && !r.gone && r.hit) {
        // The last log cut: what was left of the crown goes (a puff of needles where it lay).
        r.gone = true;
        _v.set(0, r.top * 0.75, 0).applyMatrix4(this.fallenMatrix(r, M));
        if (_v.distanceToSquared(camera.position) < 120 * 120) this.fx.burst(r.pine ? 'needle' : 'leaf', _v, 16, up, 1.2);
      }
      if (st === T_SAPLING && n < SPECIALS) {
        const sp = this.pool[n++];
        sp.k = k;
        const g = 0.06 + 0.94 * grow * grow * (3 - 2 * grow);
        sp.m.multiplyMatrices(M, _t.makeScale(g, g, g));
        sp.clip = 0;
        sp.bare = false;
        sp.wind = 1;
        sp.trimY = 1e4;
      }
    }
    // Trees back to full: drawn the normal way again.
    for (const k of this.hidden)
      if (!this.seen.has(k)) {
        this.hidden.delete(k);
        this.recs.delete(k);
        this.trees.setHidden(k, false);
      }
    this.list.length = 0;
    for (let i = 0; i < n; i++) this.list.push(this.pool[i]);
    this.trees.setSpecials(this.list);
    this.caps.count = caps;
    if (caps) this.caps.instanceMatrix.needsUpdate = true;
    this.shown = n;
  }

  /** The fallen tree's matrix at rest (for effects after it is gone). */
  private fallenMatrix(r: Rec, M: THREE.Matrix4): THREE.Matrix4 {
    _q.setFromAxisAngle(r.axis, r.phi);
    _m2.makeTranslation(0, r.c, 0).multiply(_t.makeRotationFromQuaternion(_q)).multiply(_t.makeTranslation(0, -r.c, 0));
    return _m2.premultiply(M);
  }

  /** On impact: dust at the stump and along the trunk, needles (or leaves) shaken off the crown. */
  private impact(r: Rec, M: THREE.Matrix4): void {
    const F = this.fallenMatrix(r, M);
    const up = _up.setFromMatrixPosition(M).normalize();
    for (let f = 0.15; f <= 1; f += 0.17) {
      _v.set(0, r.top * f, 0).applyMatrix4(F);
      this.fx.burst('puff', _v, f < 0.5 ? 6 : 4, up, 0.9);
      if (f > 0.35) this.fx.burst(r.pine ? 'needle' : 'leaf', _v.addScaledVector(up, 0.6), 9, up, 1.4);
    }
  }

  /** A cut face at local height y (own units) of matrix m: its centre, facing up the trunk (or back down it). */
  private cap(i: number, m: THREE.Matrix4, y: number, r: Rec, back: boolean): number {
    if (i >= SPECIALS * 2) return i;
    const yy = Math.min(1, y / r.top);
    const rad = r.pine ? 0.235 * (1 - 0.86 * yy) : 0.14 * (1 - 0.82 * yy);
    _v.set(0, y + (back ? -0.003 : 0.003), 0).applyMatrix4(m);
    // The trunk's axis in the world (column 1 of m) and the cap's own frame.
    _w.setFromMatrixColumn(m, 1).normalize();
    if (back) _w.negate();
    _q.setFromUnitVectors(_z.set(0, 0, 1), _w);
    const s = rad * r.s * 1.02;
    _t.compose(_v, _q, _x.set(s, s, s));
    this.caps.setMatrixAt(i, _t);
    return i + 1;
  }
}
