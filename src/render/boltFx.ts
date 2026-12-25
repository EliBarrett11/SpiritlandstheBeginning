/**
 * Spirit Bolt's look (Elliott 2026-12-17): three cyan bolts leave her free hand, arc to the target weaving round each
 * other, each drawing a line of light behind it (a ribbon with a white-hot core), and crash down together: a flash,
 * a shockwave racing out over the ground, a burst of spirit sparks and embers, dust, a glowing scorch that fades, a
 * flash of light on everything near, and a thump of the camera.
 *
 * Every number and colour is in BOLT_LOOK (src/render/spellLooks.ts). Graphics only: the rules say where and when
 * (units.bolts); this draws it.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { shakeGate } from './shakeGate';
import { BOLT_LOOK, lookColour, lookNum } from './spellLooks';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

/** What the rules give for one bolt in flight this frame. */
export interface BoltNow {
  id: number;
  /** Start (her palm, or above her) and landing spot (world, m), and how far along it is (0..1). */
  from: THREE.Vector3;
  to: THREE.Vector3;
  k: number;
  /** Blast radius (m). */
  r: number;
}

interface Strand { pts: THREE.Vector3[]; age: number[] }
interface Flight { from: THREE.Vector3; to: THREE.Vector3; r: number; strands: Strand[]; k: number; landed: boolean; after: number; carry: number }
interface Hit { at: THREE.Vector3; up: THREE.Vector3; r: number; t: number; shock: THREE.Mesh; scorch: THREE.Mesh }

/** Ribbon segments drawn at most (6 vertices each). */
const MAX_SEG = 2400;
const POOL = 6;

/** A ground disc: a ring that races out (shock) or a glowing burnt patch that fades (scorch). */
function groundMaterial(kind: 'shock' | 'scorch'): { mat: THREE.MeshBasicNodeMaterial; t: { value: number }; col: { value: THREE.Color }; amp: { value: number } } {
  const t = tsl.uniform(0), col = tsl.uniform(new THREE.Color(0.2, 1, 1)), amp = tsl.uniform(1);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const d = tsl.length(tsl.uv().sub(0.5)).mul(2);
  if (kind === 'shock') {
    // A bright thin front at radius t with a soft wash inside it, fading as it goes.
    const front = tsl.smoothstep(tsl.float(0.12), tsl.float(0), tsl.abs(d.sub(t))).pow(2);
    const wash = tsl.smoothstep(t, t.mul(0.2), d).mul(0.25);
    mat.colorNode = col.mul(front.add(wash)).mul(tsl.float(1).sub(t).pow(1.5)).mul(amp).mul(tsl.step(d, tsl.float(1)));
  } else {
    // A cyan-hot patch cooling to nothing, with a ragged edge (rings of noise from the angle).
    const a = tsl.atan(tsl.uv().y.sub(0.5), tsl.uv().x.sub(0.5));
    const rag = tsl.sin(a.mul(9)).mul(0.05).add(tsl.sin(a.mul(23)).mul(0.03)).add(0.75);
    const patch = tsl.smoothstep(rag, rag.mul(0.3), d);
    mat.colorNode = col.mul(patch.pow(1.5)).mul(amp);
  }
  mat.name = 'bolt-' + kind;
  UNI.set(mat, { t: t as unknown as { value: number }, col: col as unknown as { value: THREE.Color }, amp: amp as unknown as { value: number } });
  return { mat, t: t as unknown as { value: number }, col: col as unknown as { value: THREE.Color }, amp: amp as unknown as { value: number } };
}

export class BoltFx {
  readonly group = new THREE.Group();
  private readonly ribbon: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly flights = new Map<number, Flight>();
  private readonly hits: Hit[] = [];
  private readonly pool: { shock: THREE.Mesh; scorch: THREE.Mesh; busy: boolean }[] = [];
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  /** Camera thump to apply (m), read and reset by the caller each frame. */
  shake = 0;
  private readonly camPos = new THREE.Vector3();

  constructor(private readonly fire: FireFx, private readonly spawn: (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void) {
    this.group.name = 'spirit-bolts';
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 6 * 3);
    this.col = new Float32Array(MAX_SEG * 6 * 3);
    const uvs = new Float32Array(MAX_SEG * 6 * 2);
    for (let s = 0; s < MAX_SEG; s++) uvs.set([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], s * 12);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // Soft across the ribbon: brightest down its middle line.
    const across = tsl.float(1).sub(tsl.abs(tsl.uv().y.mul(2).sub(1)));
    mat.colorNode = tsl.attribute('color', 'vec3').mul(across.pow(1.6));
    mat.name = 'bolt-ribbon';
    this.ribbon = new THREE.Mesh(g, mat);
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 5;
    this.group.add(this.ribbon);
    for (let i = 0; i < POOL; i++) {
      const plane = new THREE.PlaneGeometry(1, 1);
      const shock = new THREE.Mesh(plane, groundMaterial('shock').mat);
      const scorch = new THREE.Mesh(plane, groundMaterial('scorch').mat);
      shock.visible = scorch.visible = false;
      shock.frustumCulled = scorch.frustumCulled = false;
      shock.renderOrder = scorch.renderOrder = 4;
      this.group.add(shock, scorch);
      this.pool.push({ shock, scorch, busy: false });
    }
  }

  private n(k: string): number {
    return lookNum(BOLT_LOOK, k);
  }

  /** Where strand i of a bolt is at k (0..1), into out. */
  private strandAt(f: Flight, i: number, count: number, k: number, out: THREE.Vector3): THREE.Vector3 {
    const up = this.v.copy(f.to).normalize();
    const along = this.w.copy(f.to).sub(f.from);
    const dist = along.length();
    const arc = Math.sin(k * Math.PI) * Math.min(this.n('arcMax'), dist * this.n('arc'));
    out.copy(f.from).lerp(f.to, k).addScaledVector(up, arc);
    // The weave: round the path, wide in the middle of the flight, together at both ends.
    const fwd = along.normalize();
    const side = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const nrm = new THREE.Vector3().crossVectors(side, fwd);
    const turn = (i / count) * Math.PI * 2 + k * this.n('weaveTurns') * Math.PI * 2;
    const rad = this.n('weaveRadius') * Math.pow(Math.sin(k * Math.PI), 0.8) * (1 + 0.15 * Math.sin(k * 11 + i * 2));
    return out.addScaledVector(side, Math.cos(turn) * rad).addScaledVector(nrm, Math.sin(turn) * rad);
  }

  update(dt: number, camera: THREE.Camera, now: BoltNow[], fireSrc: FireSource[]): void {
    this.camPos.copy(camera.position);
    const L = BOLT_LOOK;
    const core = lookColour(L.coreColour), tint = lookColour(L.trailColour), deep = lookColour(L.deepColour);
    const count = Math.max(1, Math.round(this.n('strands')));
    const seen = new Set<number>();
    for (const b of now) {
      seen.add(b.id);
      let f = this.flights.get(b.id);
      if (!f) {
        f = { from: b.from.clone(), to: b.to.clone(), r: b.r, strands: [], k: 0, landed: false, after: 0, carry: 0 };
        for (let i = 0; i < count; i++) f.strands.push({ pts: [], age: [] });
        this.flights.set(b.id, f);
      }
      f.to.copy(b.to);
      // Fill in the path since last frame (a fast bolt would draw a broken line otherwise).
      const k0 = f.k, k1 = Math.max(k0, b.k);
      const steps = Math.max(1, Math.ceil((k1 - k0) * 40));
      for (let s = 1; s <= steps; s++) {
        const k = k0 + ((k1 - k0) * s) / steps;
        for (let i = 0; i < count; i++) {
          const st = f.strands[i];
          st.pts.push(this.strandAt(f, i, count, k, new THREE.Vector3()));
          st.age.push((dt * (steps - s)) / steps);
        }
      }
      f.k = k1;
      // Heads: a white-hot point in a cyan halo; sparks shed behind.
      for (let i = 0; i < count; i++) {
        const head = f.strands[i].pts[f.strands[i].pts.length - 1];
        if (!head) continue;
        this.spawn(head, new THREE.Vector3(), Math.max(0.03, dt * 1.5), this.n('headSize'), 0, core.clone().multiplyScalar(this.n('headGlow')), 0);
        this.spawn(head, new THREE.Vector3(), Math.max(0.03, dt * 1.5), this.n('haloSize'), 0, tint.clone().multiplyScalar(this.n('haloGlow')), 0);
      }
      f.carry += dt * this.n('sparkRate') * count;
      for (; f.carry >= 1; f.carry--) {
        const st = f.strands[Math.floor(Math.random() * count)];
        const head = st.pts[st.pts.length - 1];
        if (!head) continue;
        const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(3);
        this.spawn(head, v, 0.25 + Math.random() * 0.35, 0.035, -0.04, (Math.random() < 0.5 ? core : tint).clone().multiplyScalar(2.2), 2, -4);
      }
      const mid = this.strandAt(f, 0, 1, f.k, new THREE.Vector3());
      const li = this.n('light');
      fireSrc.push({ x: mid.x, y: mid.y, z: mid.z, r: tint.r * li, g: tint.g * li, b: tint.b * li, range: this.n('lightRange'), flicker: 0.15, seed: b.id });
    }
    // Landed: every bolt the rules no longer carry hits where it was going (all strands meet there at once).
    for (const [id, f] of this.flights) {
      if (seen.has(id) || f.landed) continue;
      f.landed = true;
      for (let i = 0; i < count; i++) f.strands[i].pts.push(f.to.clone()), f.strands[i].age.push(0);
      this.impact(f.to, f.r);
    }
    // Trails age and fall away; a landed bolt goes once its trail is gone.
    const life = this.n('trailLife');
    for (const [id, f] of this.flights) {
      let any = false;
      for (const st of f.strands) {
        for (let j = 0; j < st.age.length; j++) st.age[j] += dt;
        let cut = 0;
        while (cut < st.age.length && st.age[cut] > life) cut++;
        if (cut) { st.pts.splice(0, cut); st.age.splice(0, cut); }
        if (st.pts.length > 1) any = true;
      }
      if (f.landed && !any) this.flights.delete(id);
    }
    this.drawRibbons(camera, life, core, tint, deep);
    this.updateHits(dt, fireSrc, core, tint);
  }

  /** The ribbons: per strand a wide cyan glow and a thin white-hot core, both fading toward the tail. */
  private drawRibbons(camera: THREE.Camera, life: number, core: THREE.Color, tint: THREE.Color, deep: THREE.Color): void {
    const cam = camera.position;
    let seg = 0;
    const P = this.pos, C = this.col;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), s0 = new THREE.Vector3(), s1 = new THREE.Vector3(), view = new THREE.Vector3();
    const glowW = this.n('ribbonWidth'), coreW = this.n('coreWidth'), glow = this.n('trailGlow');
    const sideAt = (i: number, pts: THREE.Vector3[], w: number, out: THREE.Vector3): THREE.Vector3 => {
      const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      t.copy(q).sub(o);
      view.copy(cam).sub(p);
      return out.crossVectors(t, view).normalize().multiplyScalar(w);
    };
    const put = (pts: THREE.Vector3[], age: number[], w: number, c0: THREE.Color, c1: THREE.Color, gain: number): void => {
      for (let j = 0; j + 1 < pts.length && seg < MAX_SEG; j++) {
        const fa = Math.max(0, 1 - age[j] / life), fb = Math.max(0, 1 - age[j + 1] / life);
        if (fa <= 0 && fb <= 0) continue;
        sideAt(j, pts, w * (0.25 + 0.75 * fa), s0);
        sideAt(j + 1, pts, w * (0.25 + 0.75 * fb), s1);
        a.copy(pts[j]); b.copy(pts[j + 1]);
        const o = seg * 18;
        // (a - s0, 0) (a + s0, 1) (b - s1, 0) | (b - s1, 0) (a + s0, 1) (b + s1, 1): uv.y across, uv.x along.
        const vs = [a.x - s0.x, a.y - s0.y, a.z - s0.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x - s1.x, b.y - s1.y, b.z - s1.z,
          b.x - s1.x, b.y - s1.y, b.z - s1.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x + s1.x, b.y + s1.y, b.z + s1.z];
        P.set(vs, o);
        const ca = fa * fa * gain, cb = fb * fb * gain;
        // Colour: c0 at the head, c1 toward the tail.
        const ra = c0.r * fa + c1.r * (1 - fa), ga = c0.g * fa + c1.g * (1 - fa), ba = c0.b * fa + c1.b * (1 - fa);
        const rb = c0.r * fb + c1.r * (1 - fb), gb = c0.g * fb + c1.g * (1 - fb), bb = c0.b * fb + c1.b * (1 - fb);
        C.set([ra * ca, ga * ca, ba * ca, ra * ca, ga * ca, ba * ca, rb * cb, gb * cb, bb * cb, rb * cb, gb * cb, bb * cb, ra * ca, ga * ca, ba * ca, rb * cb, gb * cb, bb * cb], o);
        seg++;
      }
    };
    for (const f of this.flights.values())
      for (const st of f.strands) {
        if (st.pts.length < 2) continue;
        put(st.pts, st.age, glowW, tint, deep, glow);
        put(st.pts, st.age, coreW, core, tint, glow * 2.2);
      }
    const g = this.ribbon.geometry;
    g.setDrawRange(0, seg * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.ribbon.visible = seg > 0;
  }

  /** The landing: flash, shockwave, sparks, embers, dust, scorch, light and thump. */
  private impact(at: THREE.Vector3, r: number): void {
    const L = BOLT_LOOK;
    const core = lookColour(L.coreColour), tint = lookColour(L.trailColour);
    const up = at.clone().normalize();
    const lift = at.clone().addScaledVector(up, 0.3);
    // Flash: a white-hot ball and a wider cyan bloom.
    this.spawn(lift, new THREE.Vector3(), 0.14, this.n('flashSize') * 0.4, this.n('flashSize') * 3, core.clone().multiplyScalar(this.n('flashGlow')), 0);
    this.spawn(lift, new THREE.Vector3(), 0.3, this.n('flashSize'), this.n('flashSize') * 2, tint.clone().multiplyScalar(this.n('flashGlow') * 0.35), 0);
    // A column of light kicked up, and spirit sparks bursting out and falling.
    for (let i = 0; i < 24; i++) this.spawn(lift, up.clone().multiplyScalar(6 + Math.random() * 10).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.5)), 0.35 + Math.random() * 0.3, 0.12, -0.15, core.clone().multiplyScalar(2), 3, -6);
    const sp = this.n('burstSpeed');
    for (let i = 0; i < this.n('burst'); i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(sp * (0.4 + Math.random() * 0.9)).addScaledVector(up, sp * (0.3 + Math.random() * 0.6));
      this.spawn(lift, v, 0.6 + Math.random() * 0.7, 0.04 + Math.random() * 0.08, -0.04, (Math.random() < 0.35 ? core : tint).clone().multiplyScalar(2.5), 1.2, -9);
    }
    // Glowing embers skidding out low over the ground.
    const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
    for (let i = 0; i < this.n('embers'); i++) {
      const a = Math.random() * Math.PI * 2;
      const v = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)).multiplyScalar(r * (1.5 + Math.random() * 2.5)).addScaledVector(up, 1 + Math.random() * 2);
      this.spawn(lift, v, 0.8 + Math.random() * 0.8, 0.05, -0.03, tint.clone().multiplyScalar(1.8), 2.2, -5);
    }
    // Dust and earth thrown up round the crater.
    const dust = this.n('dust');
    if (dust > 0) {
      this.fire.puffs(at, Math.round(dust), r * 0.35, this.n('dustSize'), 2.6, DUST0, DUST1, 0.8, 1.6);
      this.fire.puffs(at, Math.round(dust * 0.6), r * 0.8, this.n('dustSize') * 0.7, 1.8, DUST0, DUST1, 0.3, 0.5);
    }
    // Shockwave and scorch: two ground discs from the pool.
    const slot = this.pool.find((p) => !p.busy) ?? this.pool[0];
    slot.busy = true;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
    for (const m of [slot.shock, slot.scorch]) {
      m.position.copy(at).addScaledVector(up, 0.08);
      m.quaternion.copy(q);
      m.visible = true;
    }
    slot.scorch.position.addScaledVector(up, 0.02);
    this.hits.push({ at: at.clone(), up, r, t: 0, shock: slot.shock, scorch: slot.scorch });
    // The thump: full within 15 m of the camera, gone by 60 m.
    const d = this.camPos.distanceTo(at);
    this.shake = Math.max(this.shake, this.n('shake') * Math.max(0, Math.min(1, (60 - d) / 45)) * shakeGate.felt(at));
  }

  private updateHits(dt: number, fireSrc: FireSource[], core: THREE.Color, tint: THREE.Color): void {
    const shockT = this.n('shockTime'), scorchT = this.n('scorchTime'), lightT = this.n('impactTime');
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      h.t += dt;
      const ks = Math.min(1, h.t / shockT);
      const sm = h.shock.material as THREE.MeshBasicNodeMaterial, cm = h.scorch.material as THREE.MeshBasicNodeMaterial;
      const su = uniformsOf(sm), cu = uniformsOf(cm);
      const size = h.r * this.n('shockRadius') * 2;
      h.shock.scale.setScalar(size);
      h.shock.visible = ks < 1;
      su.t.value = 1 - Math.pow(1 - ks, 2.2);
      su.amp.value = this.n('shockGlow');
      su.col.value.copy(tint);
      const kc = Math.min(1, h.t / scorchT);
      h.scorch.scale.setScalar(h.r * 2.2);
      cu.t.value = kc;
      cu.amp.value = this.n('scorchGlow') * Math.pow(1 - kc, 2) * Math.min(1, h.t / 0.05);
      cu.col.value.copy(tint).lerp(core, Math.max(0, 1 - h.t / 0.3));
      const s = Math.max(0, 1 - h.t / lightT) ** 2 * this.n('impactLight');
      if (s > 0) fireSrc.push({ x: h.at.x + h.up.x * 1.5, y: h.at.y + h.up.y * 1.5, z: h.at.z + h.up.z * 1.5, r: tint.r * s, g: tint.g * s, b: tint.b * s, range: h.r * 4 + 8, flicker: 0, seed: 9000 + i });
      if (kc >= 1 && ks >= 1 && h.t > lightT) {
        h.shock.visible = h.scorch.visible = false;
        const slot = this.pool.find((p) => p.shock === h.shock);
        if (slot) slot.busy = false;
        this.hits.splice(i, 1);
      }
    }
  }
}

const DUST0 = new THREE.Color(0.2, 0.15, 0.1);
const DUST1 = new THREE.Color(0.34, 0.29, 0.23);

/** The uniforms each ground disc material was built with (kept on the material). */
const UNI = new WeakMap<THREE.Material, { t: { value: number }; col: { value: THREE.Color }; amp: { value: number } }>();
function uniformsOf(m: THREE.Material): { t: { value: number }; col: { value: THREE.Color }; amp: { value: number } } {
  return UNI.get(m)!;
}
