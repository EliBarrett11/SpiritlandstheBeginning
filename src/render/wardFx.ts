/**
 * Spirit Ward's look: she draws a great ring of beadwork on the ground round her people; the tribe's guardian rises out
 * of it, breathes over them, bows and comes apart into threads of light, and those weave a mantle round each one, with
 * three small spirit shields circling. A blow is met by a shield and rings through the weave; one whom a spell would
 * have thrown is held by the guardian's shade; at the end the weave frays and drifts off into the sky.
 * When: wardRun.ts. Shapes: wardShape.ts. Drawn by wardSpirits.ts, wardGround.ts, wardWeave.ts. Numbers and colours:
 * WARD_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import { WARD_LOOK, lookColour, lookNum } from './spellLooks';
import type { Blast } from './blast';
import type { FireSource } from './fireLight';
import { across } from './callGround';
import { R } from './terrainMath';
import { CAST_S, GUARD_S, HOLD_S, RING_GONE, UNRAVEL_S, WEAVE_FROM, guardAt, holdAt, mantleAt, ringAt, smooth, spiritAt } from './wardRun';
import { Guardians } from './wardSpirits';
import { WardGround } from './wardGround';
import { WardWeave } from './wardWeave';

/** One warded person now (id; feet on the ground; seconds since warded; seconds left; tribe 0..3; knocked to the ground). */
export interface WardNow { id: number; feet: THREE.Vector3; t: number; left: number; tribe: number; down?: boolean }
/** A Spirit Ward cast under way (key; her staff's bead or null; the target; 0..1 of the cast till it lands; tribe; her feet). */
export interface WardCast { key: number; staff: THREE.Vector3 | null; at: THREE.Vector3; k: number; tribe: number; feet?: THREE.Vector3 }
/** A ward's landing circle (id; centre; radius m; seconds since it landed; seconds it shows; tribe). */
export interface WardRing { id: number; at: THREE.Vector3; r: number; t: number; last: number; tribe: number }
/** A hit on a ward (whose; where it came from; a spell's, not a weapon's). */
export interface WardHit { id: number; from: THREE.Vector3; spell: boolean }

type Spawn = (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void;
const CALLS = 3, HOLDS = 3, SPIRITS = 2;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

/** One ward as it is laid: from her cast till the ring has gone. */
interface Call { at: THREE.Vector3; feet: THREE.Vector3 | null; facing: THREE.Vector3; tribe: number; t: number; key: number; id: number; sent: Set<number> }
/** One warded: what is on them now, and what lingers when it ends. */
interface One { id: number; feet: THREE.Vector3; up: THREE.Vector3; tribe: number; t: number; left: number; own: number; hits: { from: THREE.Vector3; age: number; slot: number }[]; gone: number; seen: boolean; down: boolean; low: number }
/** The guardian's head before those whom one spell would have thrown together. */
interface Hold { sum: THREE.Vector3; dir: THREE.Vector3; n: number; t: number; tribe: number; facing: THREE.Vector3 }
interface Thread { from: THREE.Vector3; to: One; t: number; last: number; own: number; wide: number; leaves: boolean; tribe: number; end: THREE.Vector3 }

/** The four tribes' marks, drawn in code (white strokes, soft glow) in a 4 x 1 atlas: Bison horns, Lion sun-mane,
 *  Serpent coil, Owl eyes. */
function markAtlas(): THREE.Texture {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S * 4;
  cv.height = S;
  const g = cv.getContext('2d')!;
  g.strokeStyle = '#ffffff';
  g.fillStyle = '#ffffff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = '#ffffff';
  g.shadowBlur = 10;
  g.lineWidth = 7;
  const at = (i: number, f: () => void): void => {
    g.save();
    g.translate(i * S + S / 2, S / 2);
    f();
    g.restore();
  };
  // Bison: two sweeping horns over a brow bar, three dots under.
  at(0, () => {
    g.beginPath(); g.moveTo(-14, 4); g.quadraticCurveTo(-46, 0, -40, -36); g.stroke();
    g.beginPath(); g.moveTo(14, 4); g.quadraticCurveTo(46, 0, 40, -36); g.stroke();
    g.beginPath(); g.moveTo(-18, 8); g.lineTo(18, 8); g.stroke();
    for (const x of [-14, 0, 14]) { g.beginPath(); g.arc(x, 28, 4.5, 0, Math.PI * 2); g.fill(); }
  });
  // Lion: a ring with eight rays (the mane), two eye dots.
  at(1, () => {
    g.beginPath(); g.arc(0, 0, 20, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 29, Math.sin(a) * 29); g.lineTo(Math.cos(a) * (k % 2 ? 40 : 46), Math.sin(a) * (k % 2 ? 40 : 46)); g.stroke();
    }
    for (const x of [-8, 8]) { g.beginPath(); g.arc(x, -3, 3.5, 0, Math.PI * 2); g.fill(); }
  });
  // Serpent: an S coil with a head dot and a forked tongue.
  at(2, () => {
    g.beginPath(); g.moveTo(-30, 34); g.bezierCurveTo(30, 34, 30, 0, 0, 0); g.bezierCurveTo(-30, 0, -30, -34, 26, -34); g.stroke();
    g.beginPath(); g.arc(28, -34, 6, 0, Math.PI * 2); g.fill();
    g.lineWidth = 4; g.beginPath(); g.moveTo(34, -34); g.lineTo(44, -40); g.moveTo(34, -34); g.lineTo(44, -28); g.stroke();
  });
  // Owl: two round eyes with pupils, ear tufts, a beak.
  at(3, () => {
    for (const x of [-17, 17]) { g.beginPath(); g.arc(x, -4, 14, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(x, -4, 4.5, 0, Math.PI * 2); g.fill(); }
    g.beginPath(); g.moveTo(-30, -20); g.lineTo(-36, -40); g.moveTo(30, -20); g.lineTo(36, -40); g.stroke();
    g.beginPath(); g.moveTo(-6, 14); g.lineTo(0, 28); g.lineTo(6, 14); g.stroke();
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class WardFx {
  readonly group = new THREE.Group();
  /** Where the guardian's breath stirs the grass now. */
  readonly blasts: Blast[] = [];
  private readonly ones = new Map<number, One>();
  private readonly spirits: Guardians;
  private readonly rings: WardGround;
  private readonly weave: WardWeave;
  private calls: Call[] = [];
  private threads: Thread[] = [];
  private holds: Hold[] = [];
  private clock = 0;
  private readonly tints = ['bisonColour', 'lionColour', 'serpentColour', 'owlColour'].map((k) => new THREE.Color().copy(lookColour(WARD_LOOK[k]) as THREE.Color));

  constructor(
    private readonly spawn: Spawn,
    private readonly ground: (x: number, y: number, z: number) => number,
    shapes: (THREE.BufferGeometry | null)[] = [],
    private readonly dayAt: (p: THREE.Vector3) => number = () => 1,
  ) {
    this.group.name = 'spirit-wards';
    this.spirits = new Guardians(shapes, SPIRITS + HOLDS);
    this.rings = new WardGround(ground, CALLS);
    this.weave = new WardWeave(typeof document !== 'undefined' ? markAtlas() : new THREE.Texture());
    this.group.add(this.rings.group, this.weave.group, this.spirits.group);
  }

  /** While the game loads (behind its screen) everything here is drawn once: on = that begins, off = the match does. */
  prepare(on: boolean): void { this.spirits.warm = on; }

  private n(k: string): number { return lookNum(WARD_LOOK, k); }
  private onGround(p: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** The guardian looks at the player over its people, a little to one side. */
  private faceOf(at: THREE.Vector3, cam: THREE.Vector3, key: number): THREE.Vector3 {
    const up = at.clone().normalize(), d = cam.clone().sub(at);
    d.addScaledVector(up, -d.dot(up));
    if (d.lengthSq() < 0.01) d.copy(across(up)[0]);
    return d.normalize().applyAxisAngle(up, (key % 2 ? 1 : -1) * 0.5);
  }

  /** dt: effect time (slowed with the workshop's Slow). */
  update(dt: number, camera: THREE.Object3D, wards: WardNow[], casts: WardCast[], rings: WardRing[], hits: WardHit[], fireSrc: FireSource[]): void {
    this.clock += dt;
    this.blasts.length = 0;
    const cam = camera.position, tmp = new THREE.Vector3(), day = this.dayAt(cam), v = new THREE.Vector3(), pale = lookColour(WARD_LOOK.paleColour) as THREE.Color;
    this.spirits.begin(this.clock, day); this.rings.begin(this.spirits.warm); this.weave.begin(this.clock, day);
    // ---- each ward from its cast on (one clock through cast and landing)
    for (const c of this.calls) c.t += dt;
    const casting = new Set<number>();
    for (const c of casts) {
      casting.add(c.key);
      let q = this.calls.find((x) => x.key === c.key);
      if (!q) { const at = this.onGround(c.at, 0); q = { at, feet: null, facing: this.faceOf(at, cam, c.key), tribe: c.tribe, t: 0, key: c.key, id: -1, sent: new Set() }; this.calls.push(q); }
      q.t = (c.k - 1) * CAST_S;
      q.feet = c.feet ?? null;
      if (c.staff) {
        const w = smooth(0, 0.6, c.k), li = this.n('castLight') * w, tint = this.tints[c.tribe];
        fireSrc.push({ x: c.staff.x, y: c.staff.y, z: c.staff.z, r: tint.r * li, g: tint.g * li, b: tint.b * li, range: 8, flicker: 0.1, seed: c.key });
        if (Math.random() < dt * 60) this.spawn(c.staff, v.set(rnd(0.6), rnd(0.6), rnd(0.6)), 0.5, 0.035, 0, tint, 1.5, -0.4);
      }
    }
    for (const z of rings) {
      let q = this.calls.find((x) => x.id === z.id) ?? this.calls.find((x) => x.id < 0 && x.at.distanceTo(z.at) < 3);
      if (!q) { const at = this.onGround(z.at, 0); q = { at, feet: null, facing: this.faceOf(at, cam, z.id), tribe: z.tribe, t: 0, key: -1, id: z.id, sent: new Set() }; this.calls.push(q); }
      q.id = z.id; q.t = z.t;
    }
    this.calls = this.calls.filter((c) => c.t < RING_GONE && (c.id >= 0 || casting.has(c.key) || c.t < 0.25)).slice(-CALLS);
    this.calls.forEach((c, i) => {
      const r = ringAt(c.t), tint = this.tints[c.tribe], up = c.at.clone().normalize(), night = 1 - day;
      this.rings.put(i, c.at, r.drawn, r.glow * this.n('ringGlow'), day, c.tribe, tint, this.clock);
      // Threads of light run through the grass from her feet to the ring, one after another.
      if (c.feet && c.t < 0) for (let k = 0; k < 9; k++) {
        const e = (c.t + 0.72 - k * 0.045) / 0.34;
        if (e <= 0 || e >= 1) continue;
        const a = k * 2.4, [e1, e2] = across(up), to = c.at.clone().addScaledVector(e1, Math.cos(a) * 4.9).addScaledVector(e2, Math.sin(a) * 4.9), side = tmp.crossVectors(up, v.copy(to).sub(c.feet)).normalize().multiplyScalar(Math.sin(e * 9 + k) * 0.35 * (1 - e));
        const p = this.onGround(c.feet.clone().lerp(to, e).add(side), 0.12);
        for (let n = 0; n < 3; n++) this.spawn(p, v.set(rnd(0.15), rnd(0.15), rnd(0.15)).addScaledVector(up, 0.12), 0.35 + Math.random() * 0.25, 0.05, -0.05, n ? tint : pale, 2, 0);
      }
      const s = spiritAt(c.t);
      const lamp = tint.clone().lerp(lookColour(WARD_LOOK.spiritColour) as THREE.Color, 0.6);
      let li = r.glow * this.n('ringLight') * r.drawn * (0.3 + 0.7 * night);
      if (s && i < SPIRITS) {
        const size = this.n('spiritSize') * [1.08, 1.02, 1.2, 1][c.tribe], back = c.at.clone().addScaledVector(c.facing, -this.n('spiritBack'));
        const pose = { at: this.onGround(back, 0), facing: c.facing, size, rise: s.rise, breath: s.breath, bow: s.bow, melt: s.melt, glow: 1 + 0.35 * s.breath };
        this.spirits.put(i, c.tribe, tint, pose);
        li += this.n('spiritLight') * s.rise * (1 - s.melt) * (0.12 + 0.88 * night);
        // Mist rolls off the ring as it comes up; its breath presses the grass outward and stirs cloaks.
        if (s.rise < 0.98 && Math.random() < dt * 90) { const [e1, e2] = across(up), a = Math.random() * 6.283, d = 1 + Math.random() * 3.6; this.spawn(this.onGround(c.at.clone().addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d), 0.2), v.copy(up).multiplyScalar(0.8 + Math.random() * 2.2), 0.9, 0.05 + Math.random() * 0.05, -0.03, Math.random() < 0.3 ? pale : tint, 1.2, 0); }
        const e = (c.t - 0.32) / 0.8;
        if (e > 0 && e < 1) this.blasts.push({ at: c.at, crater: 0.01, burn: 0, front: 1 + 9 * (1 - (1 - e) ** 2), push: 0.85 * (1 - e), bend: 0.035 * (1 - e) });
        // Coming apart: threads leave it for each one it stands over.
        if (c.t > WEAVE_FROM - 0.45) for (const w of wards) {
          if (c.sent.has(w.id) || w.feet.distanceTo(c.at) > 7.5 || w.t > 4) continue;
          c.sent.add(w.id);
          const o = this.one(w);
          for (let k = 0; k < this.n('threads'); k++) this.threads.push({ from: Guardians.from(pose.at, c.facing, size * (0.95 - 0.2 * s.bow), new THREE.Vector3()), to: o, t: -Math.random() * 0.45, last: 0.95 + Math.random() * 0.35, own: Math.random(), wide: 0.012 + Math.random() * 0.012, leaves: false, tribe: w.tribe, end: new THREE.Vector3() });
        }
      }
      if (li > 0.5) fireSrc.push({ x: c.at.x + up.x * 3, y: c.at.y + up.y * 3, z: c.at.z + up.z * 3, r: lamp.r * li, g: lamp.g * li, b: lamp.b * li, range: 15, flicker: 0, seed: 8100 + i });
    });
    // ---- each warded one
    for (const o of this.ones.values()) o.seen = false;
    for (const w of wards) { const o = this.one(w); o.seen = true; o.feet.copy(w.feet); o.up.copy(w.feet).normalize(); o.t = w.t; o.left = w.left; o.tribe = w.tribe; o.gone = 0; o.down = !!w.down; }
    for (const h of hits) {
      const o = this.ones.get(h.id);
      if (!o) continue;
      const mid = o.feet.clone().addScaledVector(o.up, 1.05), dir = h.from.clone().sub(mid).normalize();
      // The nearest shield that isn't already meeting a blow.
      let slot = 0, best = -9;
      for (let k = 0; k < 3; k++) { const d = this.circling(o, k, tmp).sub(mid).normalize().dot(dir) - (o.hits.some((x) => x.slot === k && x.age < GUARD_S) ? 2 : 0); if (d > best) { best = d; slot = k; } }
      o.hits = [{ from: dir, age: 0, slot }, ...o.hits].slice(0, 3);
      if (h.spell) {
        const near = this.holds.find((x) => x.tribe === o.tribe && x.t < 0.55 && tmp.copy(x.sum).divideScalar(x.n).distanceTo(o.feet) < 5);
        if (near) { if (near.t < 0.2) { near.sum.add(o.feet); near.dir.add(dir); near.n++; } else near.t = 0.2; } // (held on, as in a Whirlwind's core)
        else { this.holds.push({ sum: o.feet.clone(), dir: dir.clone(), n: 1, t: 0, tribe: o.tribe, facing: this.faceOf(o.feet, cam, o.id) }); if (this.holds.length > HOLDS) this.holds.shift(); }
      }
      const at = mid.clone().addScaledVector(dir, 0.72), tint = this.tints[o.tribe];
      for (let k = 0; k < this.n('hitSparks'); k++) this.spawn(at, v.copy(dir).multiplyScalar(1.5 + Math.random() * 3).add(tmp.set(rnd(2.6), rnd(2.6), rnd(2.6))).addScaledVector(o.up, 1), 0.25 + Math.random() * 0.4, 0.03 + Math.random() * 0.03, -0.04, k % 3 ? tint : pale, 1.2, 7);
    }
    // Those a spell would have thrown: the guardian's head stands before them and holds.
    for (const x of this.holds) x.t += dt;
    this.holds = this.holds.filter((x) => x.t < HOLD_S);
    this.holds.forEach((x, i) => {
      const k = holdAt(x.t), mid = x.sum.clone().divideScalar(x.n), up = mid.clone().normalize(), z = x.dir.clone().divideScalar(x.n), tint = this.tints[x.tribe], size = this.n('holdSize') * Math.min(1.4, 1 + 0.12 * (x.n - 1)) * (0.75 + 0.25 * smooth(0, 0.12, x.t));
      z.addScaledVector(up, -z.dot(up));
      if (z.length() < 0.65) z.copy(x.facing); // (a blow in their midst comes from no one side: it looks out at the player)
      z.normalize();
      const [hy, hz] = Guardians.head(x.tribe), out = 0.9 + 0.3 * (size - 1.7) + 0.25 * Math.exp(-x.t * 9);
      this.spirits.put(SPIRITS + i, x.tribe, tint, { at: mid.addScaledVector(z, out - hz * size).addScaledVector(up, 1.15 + 0.55 * (size - 1.7) - hy * size), facing: z, size, rise: 1, breath: 1.1 * k, bow: 0, melt: smooth(0.35, HOLD_S, x.t), glow: 0.82 * k, headOnly: true });
      const li = this.n('holdLight') * k, lamp = lookColour(WARD_LOOK.spiritColour) as THREE.Color;
      fireSrc.push({ x: mid.x + up.x * 1.5, y: mid.y + up.y * 1.5, z: mid.z + up.z * 1.5, r: lamp.r * li, g: lamp.g * li, b: lamp.b * li, range: 7, flicker: 0, seed: 8180 + i });
    });
    let lights = 0;
    const near = [...this.ones.values()].sort((a, b) => a.feet.distanceToSquared(cam) - b.feet.distanceToSquared(cam));
    for (const o of near) {
      if (!o.seen) { if (o.gone === 0) this.unravel(o); o.gone += dt; }
      for (const h of o.hits) h.age += dt;
      o.low += Math.min(1, dt * (o.down ? 7 : 3)) * ((o.down ? 1 : 0) - o.low); // (it hangs on no one who lies on the ground)
      if (o.gone > UNRAVEL_S) { this.ones.delete(o.id); continue; }
      const m = mantleAt(o.t, o.left, o.own), tint = this.tints[o.tribe], off = o.gone > 0 ? smooth(0, UNRAVEL_S * 0.75, o.gone) : 0, h = o.hits[0], mid = tmp.copy(o.feet).addScaledVector(o.up, 1.05).clone();
      this.weave.mantle(o.feet, o.up, tint, o.tribe, o.own, m.weave, m.glow * this.n('mantle') * (1 - off) * (o.low > 0.98 ? 0 : 1 - o.low), Math.min(1.1, m.fray + off * 1.1), h ? h.from : o.up, h ? h.age : 9);
      let flare = 0;
      for (let k = 0; k < 3; k++) {
        const at = this.circling(o, k, new THREE.Vector3()), hit = o.hits.find((x) => x.slot === k), g = hit ? guardAt(hit.age) : null, come = smooth(2.1 + k * 0.12, 2.5 + k * 0.12, o.t) * (1 - off);
        if (g && hit) { const guard = mid.clone().addScaledVector(hit.from, 0.72 - 0.12 * g.flare); at.lerp(guard, g.there); flare = Math.max(flare, g.flare); }
        const out = at.clone().sub(mid); out.addScaledVector(o.up, -out.dot(o.up) * (g ? 1 - g.there : 1)).normalize();
        const size = this.n('shieldSize') * (1 + 0.55 * (g?.there ?? 0)) * (0.4 + 0.6 * come);
        this.weave.shield(at, size, out, Math.max(come * m.glow * 0.85, g ? Math.min(1, g.there * 1.5) : 0) * (1 - off), tint, g?.flare ?? 0, o.up, o.tribe);
      }
      // Its own soft light on the grass and the face, by night; and the flash of a blow.
      const lamp = tint.clone().lerp(lookColour(WARD_LOOK.spiritColour) as THREE.Color, 0.6), li = this.n('mantleLight') * m.glow * (1 - off) * (1 - day) + this.n('hitLight') * flare;
      if (li > 0.4 && lights < 12) { lights++; fireSrc.push({ x: mid.x, y: mid.y, z: mid.z, r: lamp.r * li, g: lamp.g * li, b: lamp.b * li, range: 4.5, flicker: 0, seed: 8200 + (o.id % 97) }); }
      if (o.seen && o.left < 4 && Math.random() < dt * 7) this.spawn(mid.clone().add(v.set(rnd(0.4), rnd(0.4), rnd(0.4))), v.copy(o.up).multiplyScalar(0.5 + Math.random() * 0.5), 1.1, 0.03, -0.02, tint, 0.5, -0.3);
    }
    // ---- the threads
    for (const x of this.threads) { x.t += dt; if (!x.leaves || x.to.gone === 0) x.end.copy(x.to.feet); }
    this.threads = this.threads.filter((x) => x.t < x.last);
    for (const x of this.threads) if (x.t > 0) this.weave.thread(x.from, x.end, x.end.clone().normalize(), x.t / x.last, x.own, x.own < 0.3 ? pale : this.tints[x.tribe], x.wide, x.leaves);
    this.weave.end(this.spirits.warm);
  }

  private one(w: WardNow): One {
    let o = this.ones.get(w.id);
    if (!o) { o = { id: w.id, feet: w.feet.clone(), up: w.feet.clone().normalize(), tribe: w.tribe, t: w.t, left: w.left, own: (w.id * 0.6180339) % 1, hits: [], gone: 0, seen: true, down: false, low: 0 }; this.ones.set(w.id, o); }
    return o;
  }

  /** Where shield k circles now. */
  private circling(o: One, k: number, out: THREE.Vector3): THREE.Vector3 {
    const [e1, e2] = across(o.up), a = this.clock * this.n('circle') + o.own * 6.283 + (k * Math.PI * 2) / 3, r = this.n('shieldOut');
    return out.copy(o.feet).addScaledVector(o.up, 1.12 + 0.09 * Math.sin(this.clock * 1.7 + k * 2.1 + o.own * 9)).addScaledVector(e1, Math.cos(a) * r).addScaledVector(e2, Math.sin(a) * r);
  }

  /** The end: its threads let go and drift up into the sky. */
  private unravel(o: One): void {
    const n = this.ones.size > 24 ? 6 : 16;
    for (let k = 0; k < n; k++) this.threads.push({ from: o.feet.clone(), to: o, t: -Math.random() * 0.5, last: 2 + Math.random() * 1.2, own: Math.random(), wide: 0.007 + Math.random() * 0.007, leaves: true, tribe: o.tribe, end: o.feet.clone() });
    for (let k = 0; k < 10; k++) this.spawn(o.feet.clone().addScaledVector(o.up, Math.random() * 1.5).add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), o.up.clone().multiplyScalar(0.5 + Math.random()), 1.4, 0.03, -0.015, this.tints[o.tribe], 0.4, -0.4);
  }
}
