/**
 * Wasting Fever's look: she crumbles a dried seed head in her palm and blows; the dust streams off it and gathers in the
 * air into the plague spirit, a gaunt hooded face of smoke that opens its mouth over them and breathes out. Under it the
 * grass withers in a creeping ring, threads of fungus run through the ground, pale mushrooms come up and a low murk rolls
 * between their legs. The sick: dark veins and drained colour (people.ts), breath one can see, flies, coughs that throw
 * spores; a thread of spores drifts to whoever catches it from them; at last it leaves them in one breath of dust.
 * When: feverRun.ts. Drawn by feverSpirit.ts, feverGround.ts, feverDust.ts, mistBank.ts. Numbers and colours:
 * FEVER_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import type { Blast, Blight } from './blast';
import { across } from './callGround';
import { FeverDust, FLY, SPORE, WISP } from './feverDust';
import { FeverGround } from './feverGround';
import { FeverSpirits } from './feverSpirit';
import { COUGHS, FLIGHT_S, HEAL_S, LAST_BREATH_S, PASS_S, PATCH_S, blightAt, murkAt, smooth, spiritAt } from './feverRun';
import type { FireSource } from './fireLight';
import { MistBank } from './mistBank';
import { FEVER_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';

/** A cast under way: key (one per cast), her palm (null: not drawn), the target, flight 0..1 (below 0: the dust is still in her hand). */
export interface FeverFlight { key: number; palm: THREE.Vector3 | null; to: THREE.Vector3; k: number }
/** A cloud the rules have hanging: id, centre, radius (m), seconds since it landed, seconds left. */
export interface FeverCloud { id: number; at: THREE.Vector3; r: number; t: number; left: number }
/** A sick person: id, the head (m, world), which way they face (unit), the sickness's strength 0..1, seconds since their last fit of coughing began. */
export interface FeverSick { id: number; head: THREE.Vector3; face: THREE.Vector3; pow: number; cough?: number }

const SPIRITS = 2, PATCHES = 4, FAR = 260;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

/** One fever from the blow on: the spirit, then the withered patch. */
interface Call { key: number; id: number; at: THREE.Vector3; up: THREE.Vector3; from: THREE.Vector3; facing: THREE.Vector3; r: number; t: number; left: number; seen: boolean; owed: number }
interface Ill { head: THREE.Vector3; face: THREE.Vector3; pow: number; cough: number; seen: number; breath: number; flies: number; since: number }

export class FeverFx {
  readonly group = new THREE.Group();
  /** Where its breath stirs the grass now, and where the ground has withered. */
  readonly blasts: Blast[] = [];
  readonly blights: Blight[] = [];
  /** For the tools: grains sent off last frame. */
  readonly counts = { puffs: 0 };
  private readonly dust = new FeverDust();
  private readonly spirits = new FeverSpirits(SPIRITS);
  private readonly earth: FeverGround;
  private readonly murk: MistBank;
  private calls: Call[] = [];
  private readonly ill = new Map<number, Ill>();
  private palmT = 0;
  private frame = 0;
  private time = 0;
  private warm = false;

  constructor(private readonly ground: (x: number, y: number, z: number) => number, private readonly dayAt: (p: THREE.Vector3) => number = () => 1) {
    this.group.name = 'wasting-fever';
    this.earth = new FeverGround(ground, PATCHES);
    this.murk = new MistBank(ground, { look: FEVER_LOOK, high: 1.35, banks: SPIRITS, signs: false, order: 9 });
    this.group.add(this.earth.group, this.murk.group, this.dust.mesh, this.spirits.group);
  }

  /** While the game loads (behind its screen) everything here is drawn once. */
  prepare(on: boolean): void { this.warm = on; }

  private n(k: string): number { return lookNum(FEVER_LOOK, k); }

  private onGround(p: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** It looks at the player over them, a little to one side. */
  private faceOf(at: THREE.Vector3, cam: THREE.Vector3, key: number): THREE.Vector3 {
    const up = at.clone().normalize(), d = cam.clone().sub(at);
    d.addScaledVector(up, -d.dot(up));
    if (d.lengthSq() < 0.01) d.copy(across(up)[0]);
    return d.normalize().applyAxisAngle(up, (key % 2 ? 1 : -1) * 0.38);
  }

  private grain(from: THREE.Vector3, bend: THREE.Vector3, to: THREE.Vector3, life: number, size: number, kind: number, wander: number, strength = 1, wait = 0): void {
    this.dust.add({ from, bend, to, life, size, kind, wander, strength, wait });
  }
  /** One that simply drifts off with speed v. */
  private drift(from: THREE.Vector3, v: THREE.Vector3, life: number, size: number, kind: number, wander: number, strength = 1): void {
    const to = from.clone().addScaledVector(v, life * 0.62);
    this.grain(from, from.clone().addScaledVector(v, life * 0.45), to, life, size, kind, wander, strength);
  }

  /** dt: effect time (slowed with the game). headOf: someone alive now, by id (null: dead or out of sight). */
  update(dt: number, camera: THREE.Camera, flights: FeverFlight[], clouds: FeverCloud[], sick: FeverSick[], fireSrc: FireSource[], headOf: (id: number) => THREE.Vector3 | null = () => null): void {
    this.frame++;
    this.time += dt;
    const cam = camera.position, day = this.dayAt(cam), night = 1 - day, before = this.dust.sent;
    this.blasts.length = 0;
    this.blights.length = 0;
    this.spirits.begin(this.time, this.warm);
    this.earth.begin(this.warm);
    this.earth.shrooms.begin(this.time, day);
    this.murk.begin(this.time, camera);
    this.casts(dt, cam, flights, clouds);
    // ---- each fever that was cast
    this.calls.sort((a, b) => a.t - b.t);
    this.calls = this.calls.filter((c) => { const on = (c.id >= 0 || c.seen || c.t < 0.3) && c.t < PATCH_S + HEAL_S; if (!on) this.earth.shrooms.forget(c.key); return on; });
    this.calls.forEach((c, i) => {
      if (cam.distanceTo(c.at) > FAR) return;
      if (i < SPIRITS) this.spirit(c, i, dt, day, fireSrc);
      if (c.t < 0) return;
      if (i < PATCHES) {
        const b = blightAt(c.t), seed = (c.key * 0.618) % 1;
        this.earth.put(i, c.at, b.out * c.r * 1.04, b.there, day, seed, this.time);
        this.earth.shrooms.put(c.key, c.at, c.r, c.t);
        this.blights.push({ at: c.at, out: b.out * c.r * 1.04 + 0.4, there: b.there });
        const li = this.n('groundLight') * night * b.there * smooth(1, 4, c.t), g = lookColour(FEVER_LOOK.nightColour);
        if (li > 0.05) fireSrc.push({ x: c.at.x + c.up.x * 1.2, y: c.at.y + c.up.y * 1.2, z: c.at.z + c.up.z * 1.2, r: g.r * li, g: g.g * li, b: g.b * li, range: c.r + 5, flicker: 0, seed: 8300 + i });
      }
      const m = murkAt(c.t, c.left);
      if (i < SPIRITS && m.thick > 0.01) {
        this.murk.put(i, c.key, c.at, c.r, m.out, m.thick, c.t * 0.32, 0.13 + 0.87 * day);
        // Spores turning in it, that catch the light.
        c.owed += dt * this.n('murkSpores') * m.thick * (cam.distanceTo(c.at) < 120 ? 1 : 0.3);
        const [e1, e2] = across(c.up);
        while (c.owed > 1) {
          c.owed -= 1;
          const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * c.r * m.out, p = this.onGround(c.at.clone().addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d), 0.15 + Math.random() * 1.9);
          this.drift(p, new THREE.Vector3().crossVectors(c.up, p.clone().sub(c.at)).normalize().multiplyScalar(0.45).addScaledVector(c.up, 0.12), 2 + Math.random() * 1.6, 0.022 + Math.random() * 0.03, SPORE, 0.22);
        }
      }
    });
    this.people(dt, cam, sick, headOf);
    this.earth.shrooms.end(this.warm);
    if (this.warm) this.murk.put(0, -7, new THREE.Vector3(0, R, 0), 5, 1, 1, 0, 1);
    this.dust.update(dt, camera, day, this.warm);
    this.counts.puffs = this.dust.sent - before;
  }

  private casts(dt: number, cam: THREE.Vector3, flights: FeverFlight[], clouds: FeverCloud[]): void {
    for (const c of this.calls) { c.t += dt; c.left -= dt; c.seen = false; }
    for (const f of flights) {
      if (f.palm && f.k < 0.8) {
        // Crumbled in her palm it falls between her fingers; blown, it streams off toward them in curling threads.
        const up = f.palm.clone().normalize(), to = this.onGround(f.to, this.n('spiritHigh')), way = to.clone().sub(f.palm);
        this.palmT += dt * (f.k < 0 ? 110 : this.n('dustRate') * (1 - f.k * 0.8));
        for (; this.palmT > 1; this.palmT--) {
          const p = f.palm.clone().add(new THREE.Vector3(rnd(0.05), rnd(0.05), rnd(0.05))).addScaledVector(up, 0.04);
          if (f.k < 0) { this.drift(p, up.clone().multiplyScalar(-0.7).add(new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15))), 0.6 + Math.random() * 0.4, 0.018 + Math.random() * 0.02, SPORE, 0.03); continue; }
          const e = 0.1 + 0.9 * Math.random() ** 1.5, end = f.palm.clone().addScaledVector(way, e).add(new THREE.Vector3(rnd(1), rnd(1), rnd(1)).multiplyScalar(e * 0.8)), wisp = Math.random() < 0.45;
          const bend = f.palm.clone().lerp(end, 0.45).addScaledVector(up, e * (0.3 + Math.random() * 0.7)).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5)).multiplyScalar(e));
          this.grain(p, bend, end, 0.7 + Math.random() * 0.6, wisp ? 0.13 + e * (0.3 + Math.random() * 0.4) : 0.016 + Math.random() * 0.026, wisp ? WISP : SPORE, this.n('dustSpread') * (0.3 + e), 1);
        }
      }
      if (f.k < 0 || !f.palm && !this.calls.some((c) => c.key === f.key)) continue;
      let c = this.calls.find((x) => x.key === f.key);
      if (!c) { const at = this.onGround(f.to, 0); this.calls.push((c = { key: f.key, id: -1, at, up: at.clone().normalize(), from: f.palm!.clone(), facing: this.faceOf(at, cam, f.key), r: 5, t: 0, left: 5, seen: true, owed: 0 })); }
      c.t = (f.k - 1) * FLIGHT_S;
      c.seen = true;
    }
    for (const q of clouds) {
      let c = this.calls.find((x) => x.id === q.id) ?? this.calls.find((x) => x.id < 0 && x.at.distanceTo(q.at) < 3);
      if (!c) { const at = this.onGround(q.at, 0); this.calls.push((c = { key: q.id + 0.5, id: q.id, at, up: at.clone().normalize(), from: at, facing: this.faceOf(at, cam, q.id), r: q.r, t: q.t, left: q.left, seen: true, owed: 0 })); }
      c.id = q.id; c.t = q.t; c.left = q.left; c.r = q.r; c.seen = true;
    }
  }

  private spirit(c: Call, slot: number, dt: number, day: number, fireSrc: FireSource[]): void {
    const s = spiritAt(c.t);
    if (!s) return;
    const e = smooth(-FLIGHT_S * 1.25, 0.05, c.t), over = this.onGround(c.at.clone().addScaledVector(c.facing, -this.n('spiritBack')), this.n('spiritHigh')), way = over.clone().sub(c.from);
    const at = c.from.clone().lerp(over, 0.12 + 0.88 * e).addScaledVector(c.up, Math.sin(Math.PI * e) * 0.7 + Math.sin(this.time * 1.7) * 0.06 - 0.25 * s.breath);
    const size = this.n('spiritSize') * (0.35 + 0.65 * smooth(0, 0.8, s.form)) * (1 + 0.25 * s.apart), drag = way.lengthSq() > 1 ? way.normalize().multiplyScalar(0.8 * (1 - e)) : new THREE.Vector3();
    drag.addScaledVector(c.facing, 0.22).addScaledVector(c.up, -0.35 * s.apart);
    const tilt = -0.2 + 0.14 * s.breath; // (it lifts its face to the player, who looks down on it)
    this.spirits.put(slot, { at, facing: c.facing, tilt, size, form: s.form, jaw: s.jaw, apart: s.apart, there: 1, drag, light: 0.1 + 0.9 * day });
    const li = this.n('spiritLight') * (1 - day) * s.form * (1 - s.apart), g = lookColour(FEVER_LOOK.emberColour);
    if (li > 0.05) fireSrc.push({ x: at.x + c.facing.x, y: at.y + c.facing.y, z: at.z + c.facing.z, r: g.r * li, g: g.g * li, b: g.b * li, range: 9, flicker: 0.2, seed: 8320 + slot });
    if (s.breath <= 0.02) return;
    // Its breath: down over them and out along the ground.
    const mouth = at.clone().addScaledVector(c.up, -0.44 * size).addScaledVector(c.facing, 0.3 * size), [e1, e2] = across(c.up);
    for (let n = dt * this.n('breathRate') * s.breath + Math.random(); n > 1; n--) {
      const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * c.r, wisp = Math.random() < 0.34, to = this.onGround(c.at.clone().addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d), 0.15 + Math.random() * 0.7);
      const from = mouth.clone().add(new THREE.Vector3(rnd(0.09), rnd(0.09), rnd(0.09)).multiplyScalar(size)), bend = this.onGround(c.at, 0.9).lerp(mouth, 0.25).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5)));
      this.grain(from, bend, to, 1 + Math.random() * 0.8, wisp ? 0.45 + Math.random() * 0.6 : 0.03 + Math.random() * 0.045, wisp ? WISP : SPORE, 0.25, wisp ? 0.85 : 1);
    }
    const b = (c.t - 0.15) / 1.3;
    if (b > 0 && b < 1) this.blasts.push({ at: c.at, crater: 0.01, burn: 0, front: 0.5 + 6 * b, push: 0.75 * (1 - b), bend: 0.02 * (1 - b) });
  }

  private people(dt: number, cam: THREE.Vector3, sick: FeverSick[], headOf: (id: number) => THREE.Vector3 | null): void {
    // (Shared out when many are sick.)
    const haze = Math.min(this.n('hazeRate'), this.n('hazeMost') / Math.max(1, sick.length)) * dt, few = Math.min(1, 40 / Math.max(1, sick.length));
    for (const p of sick) {
      const d = cam.distanceTo(p.head), up = p.head.clone().normalize();
      let K = this.ill.get(p.id);
      if (!K) {
        K = { head: new THREE.Vector3(), face: new THREE.Vector3(), pow: p.pow, cough: 9, seen: 0, breath: this.time + Math.random() * 2, flies: this.time + Math.random(), since: this.time };
        this.ill.set(p.id, K);
        if (d < 130 && !this.calls.some((c) => c.t >= 0 && c.left > -0.3 && c.at.distanceTo(p.head) < c.r + 2.5)) this.passed(p, up);
      }
      K.seen = this.frame; K.head.copy(p.head); K.face.copy(p.face); K.pow = p.pow;
      const mouth = p.head.clone().addScaledVector(p.face, 0.13);
      if (d < 130 && Math.random() < haze) {
        const at = p.head.clone().add(new THREE.Vector3(rnd(0.24), rnd(0.24), rnd(0.24))).addScaledVector(up, -0.15 - Math.random() * 0.35);
        this.drift(at, up.clone().multiplyScalar(0.25 + Math.random() * 0.2).add(new THREE.Vector3(rnd(0.1), rnd(0.1), rnd(0.1))), this.n('hazeLife') * (0.7 + Math.random() * 0.6), this.n('hazeSize') * (0.7 + Math.random() * 0.6), WISP, 0.05, 0.6);
      }
      if (d > 80) continue;
      if (this.time > K.flies && d < 45) {
        K.flies = this.time + 3.2;
        for (let k = 0; k < this.n('flies'); k++) if (Math.random() < few) { const q = p.head.clone().addScaledVector(up, 0.05); this.grain(q, q.clone(), q.clone().addScaledVector(p.face, 0.1), 3.6, 0.022, FLY, 0.2); }
      }
      if (this.time > K.breath) {
        // A slow breath one can see.
        K.breath = this.time + 1.7 + Math.random() * 0.9;
        for (let k = 0; k < 2; k++) this.drift(mouth.clone(), p.face.clone().multiplyScalar(0.45).addScaledVector(up, 0.1 + k * 0.08), 1.3, 0.13, WISP, 0.03, 0.7);
      }
      const now = p.cough ?? 9, was = now < K.cough ? -1 : K.cough;
      K.cough = now;
      if (!COUGHS.some((x) => x > was && x <= now)) continue;
      const s = this.n('coughSize') * (0.6 + 0.4 * p.pow);
      for (let k = 0; k < 4; k++) this.drift(mouth.clone(), p.face.clone().multiplyScalar(1.3 + Math.random()).add(new THREE.Vector3(rnd(0.25), rnd(0.25), rnd(0.25))), 0.9 + Math.random() * 0.5, s * (0.7 + Math.random() * 0.6), WISP, 0.05, 0.9);
      for (let k = 0; k < this.n('coughSpores') * few; k++) this.drift(mouth.clone(), p.face.clone().multiplyScalar(1.2 + Math.random() * 2.4).add(new THREE.Vector3(rnd(0.7), rnd(0.7), rnd(0.7))).addScaledVector(up, 0.1), 0.8 + Math.random() * 0.9, 0.012 + Math.random() * 0.022, SPORE, 0.07);
    }
    for (const [id, K] of this.ill) if (K.seen !== this.frame) {
      this.ill.delete(id);
      // Well again: it leaves them in one long breath that goes up and thins away.
      const h = headOf(id);
      if (!h || cam.distanceTo(h) > 110) continue;
      const up = h.clone().normalize(), from = h.clone().addScaledVector(K.face, 0.13);
      for (let k = 0; k < this.n('lastSpores'); k++) {
        const wisp = k % 4 === 0, end = from.clone().addScaledVector(K.face, 0.5 + Math.random() * 0.9).addScaledVector(up, 0.7 + Math.random() * 1.7).add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4)));
        this.grain(from, from.clone().addScaledVector(K.face, 0.7 + Math.random() * 0.4), end, 1.3 + Math.random() * 0.9, wisp ? 0.28 + Math.random() * 0.2 : 0.025 + Math.random() * 0.03, wisp ? WISP : SPORE, 0.14, 1, Math.random() * LAST_BREATH_S * 0.5);
      }
    }
  }

  /** It went from one of the sick to this one: a thread of spores between them. */
  private passed(p: FeverSick, up: THREE.Vector3): void {
    let from: Ill | null = null, best = 4;
    for (const [id, K] of this.ill) { const d = K.head.distanceTo(p.head); if (id !== p.id && this.time - K.since > 0.5 && d < best) { best = d; from = K; } }
    if (!from) return;
    const a = from.head.clone().addScaledVector(from.face, 0.12), side = new THREE.Vector3().crossVectors(up, p.head.clone().sub(a)).normalize().multiplyScalar(Math.random() < 0.5 ? 0.5 : -0.5);
    for (let k = 0; k < this.n('passSpores'); k++) {
      const wisp = k % 6 === 0;
      this.grain(a, a.clone().lerp(p.head, 0.5).addScaledVector(up, 0.55).add(side), p.head.clone().add(new THREE.Vector3(rnd(0.12), rnd(0.12), rnd(0.12))), PASS_S * (0.85 + Math.random() * 0.3), wisp ? 0.16 : 0.03 + Math.random() * 0.03, wisp ? WISP : SPORE, 0.1, 1, Math.random() * 0.8);
    }
  }
}
