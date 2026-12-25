/**
 * Sky Spear's look (step 27, coordinator's design with Elliott's change): while she thrusts her staff to the sky a
 * small knot of dark storm cloud swirls together over the target, flickering violet inside, with a thin arc
 * crackling from her staff tip up into it. Then the strike: a jagged white-violet bolt, thick at the top, forking
 * near the ground, flickers 2-3 times in a fraction of a second with a new shape each time; the screen flashes white,
 * a huge light hits the land; a blinding ball and a fast ring of dust; arcs crawl over the ground and jump to the
 * people the rules chained it to, who spark and twitch; the one struck smokes; a star-shaped burn scar with glowing
 * veins fades over ~20 s; a sharp, short camera shake.
 *
 * Every number and colour is in SPEAR_LOOK (src/render/spellLooks.ts). Graphics only: the rules say where and when
 * (spells.spears, the caster's cast); this draws it. No sound yet (the game has no sound system).
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { shakeGate } from './shakeGate';
import { SPEAR_LOOK, lookColour, lookNum } from './spellLooks';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';

/** A Sky Spear being cast this frame: who (a key per cast), over where, how far along (0..1), her staff tip. */
export interface SpearCast {
  key: number;
  at: THREE.Vector3;
  k: number;
  staff: THREE.Vector3 | null;
}

interface Knot { key: number; at: THREE.Vector3; up: THREE.Vector3; c: THREE.Vector3; k: number; age: number; gone: number; struck: boolean; staff: THREE.Vector3 | null; arcT: number; arc: THREE.Vector3[]; carry: number; flick: number }
interface Line { pts: THREE.Vector3[]; w: number[] }
interface Strike {
  at: THREE.Vector3; up: THREE.Vector3; top: THREE.Vector3; t: number;
  shapes: Line[][]; chain: THREE.Vector3[]; chainArcs: Line[]; ground: Line[]; arcT: number;
  scar: Scar | null; staff: THREE.Vector3 | null; staffArc: THREE.Vector3[];
}
interface Scar { dark: THREE.Mesh; veins: THREE.Mesh; t: number; busy: boolean }

const MAX_SEG = 3200;
const SCARS = 5;

/** The scar's two layers: the dark star-shaped burn (normal blending) and the glowing veins (additive). */
function scarMaterial(kind: 'dark' | 'veins'): THREE.MeshBasicNodeMaterial {
  const amp = tsl.uniform(1), col = tsl.uniform(new THREE.Color(1, 0.5, 0.2)), seed = tsl.uniform(0);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: kind === 'veins' ? THREE.AdditiveBlending : THREE.NormalBlending });
  const p = tsl.uv().sub(0.5);
  const d = tsl.length(p).mul(2);
  const a = tsl.atan(p.y, p.x).add(seed);
  // The star: 7 ragged points, longer and shorter.
  const pts = tsl.abs(tsl.cos(a.mul(3.5))).pow(3).mul(0.45).add(tsl.abs(tsl.cos(a.mul(5.5).add(1.3))).pow(6).mul(0.25));
  const rad = pts.add(0.3).add(tsl.sin(a.mul(17)).mul(0.03)).add(tsl.sin(a.mul(31)).mul(0.02));
  if (kind === 'dark') {
    const burn = tsl.smoothstep(rad, rad.mul(0.35), d);
    mat.colorNode = tsl.vec3(0.025, 0.02, 0.02);
    mat.opacityNode = burn.mul(0.92).mul(amp);
  } else {
    // Veins: thin wavering rays out from the middle, hottest at the centre.
    const wav = a.mul(4.5).add(tsl.sin(d.mul(14).add(seed)).mul(0.35));
    const ray = tsl.smoothstep(tsl.float(0.86), tsl.float(1), tsl.abs(tsl.cos(wav)));
    const inside = tsl.smoothstep(rad.mul(1.1), rad.mul(0.2), d);
    const heart = tsl.smoothstep(tsl.float(0.35), tsl.float(0), d).pow(2).mul(1.5);
    mat.colorNode = col.mul(ray.mul(inside).add(heart)).mul(amp);
  }
  mat.name = 'spear-scar-' + kind;
  SCAR_UNI.set(mat, { amp: amp as unknown as { value: number }, col: col as unknown as { value: THREE.Color }, seed: seed as unknown as { value: number } });
  return mat;
}
const SCAR_UNI = new WeakMap<THREE.Material, { amp: { value: number }; col: { value: THREE.Color }; seed: { value: number } }>();

const KNOT0 = new THREE.Color(0.035, 0.035, 0.05);
const KNOT1 = new THREE.Color(0.1, 0.1, 0.13);
const DUST0 = new THREE.Color(0.22, 0.18, 0.14);
const DUST1 = new THREE.Color(0.36, 0.32, 0.27);
const SMOKE0 = new THREE.Color(0.08, 0.075, 0.07);
const SMOKE1 = new THREE.Color(0.24, 0.23, 0.22);

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const rv = (s: number): THREE.Vector3 => new THREE.Vector3(rnd(s), rnd(s), rnd(s));

export class SpearFx {
  readonly group = new THREE.Group();
  private readonly ribbon: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly knots = new Map<number, Knot>();
  private readonly strikes: Strike[] = [];
  private readonly scars: Scar[] = [];
  private readonly twitch: { p: THREE.Vector3; up: THREE.Vector3; t: number; main: boolean }[] = [];
  private seg = 0;
  private realDt = 0;
  private readonly camPos = new THREE.Vector3();
  /** Camera shake to apply (m) and the white over the screen (0..1), read by main.ts each frame. */
  shake = 0;
  flash = 0;

  constructor(
    private readonly fire: FireFx,
    private readonly spawn: (x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag?: number, up?: number) => void,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'sky-spear';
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
    const across = tsl.float(1).sub(tsl.abs(tsl.uv().y.mul(2).sub(1)));
    mat.colorNode = tsl.attribute('color', 'vec3').mul(across.pow(1.4));
    mat.name = 'spear-ribbon';
    this.ribbon = new THREE.Mesh(g, mat);
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 6;
    this.group.add(this.ribbon);
    for (let i = 0; i < SCARS; i++) {
      const plane = new THREE.PlaneGeometry(1, 1);
      const dark = new THREE.Mesh(plane, scarMaterial('dark'));
      const veins = new THREE.Mesh(plane, scarMaterial('veins'));
      dark.visible = veins.visible = false;
      dark.frustumCulled = veins.frustumCulled = false;
      dark.renderOrder = 3;
      veins.renderOrder = 4;
      this.group.add(dark, veins);
      this.scars.push({ dark, veins, t: 0, busy: false });
    }
  }

  private n(k: string): number {
    return lookNum(SPEAR_LOOK, k);
  }

  /** A point on the drawn ground under p, lifted by `lift` m. */
  private onGround(p: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** A jagged line from a to b (midpoint displacement), widths w0 at a to w1 at b. */
  private jag(a: THREE.Vector3, b: THREE.Vector3, rough: number, depth: number, w0: number, w1: number): Line {
    let pts = [a.clone(), b.clone()];
    let amp = a.distanceTo(b) * rough;
    const dir = b.clone().sub(a).normalize();
    for (let d = 0; d < depth; d++) {
      const next: THREE.Vector3[] = [pts[0]];
      for (let i = 0; i + 1 < pts.length; i++) {
        const m = pts[i].clone().add(pts[i + 1]).multiplyScalar(0.5);
        const off = rv(1);
        off.addScaledVector(dir, -off.dot(dir));
        m.addScaledVector(off, amp);
        next.push(m, pts[i + 1]);
      }
      pts = next;
      amp *= 0.55;
    }
    const w = pts.map((_, i) => w0 + ((w1 - w0) * i) / (pts.length - 1));
    return { pts, w };
  }

  /** One shape of the bolt: the main channel from the knot to the ground, and its forks near the ground. */
  private boltShape(top: THREE.Vector3, at: THREE.Vector3, up: THREE.Vector3): Line[] {
    const W = this.n('mainWidth'), taper = this.n('taper');
    const start = top.clone().add(rv(1.2));
    const main = this.jag(start, at, this.n('jag'), 6, W, W * taper);
    const out: Line[] = [main];
    const forks = Math.max(0, Math.round(this.n('forks')));
    const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
    for (let f = 0; f < forks; f++) {
      // From the lower part of the channel, down and out to the ground a few metres off.
      const i = Math.floor(main.pts.length * (0.55 + Math.random() * 0.3));
      const from = main.pts[i];
      const ang = (f / forks) * Math.PI * 2 + rnd(0.8);
      const len = this.n('forkLength') * (0.6 + Math.random() * 0.6);
      const end = this.onGround(at.clone().addScaledVector(e1, Math.cos(ang) * len).addScaledVector(e2, Math.sin(ang) * len), 0.05);
      const w = main.w[i] * 0.45;
      out.push(this.jag(from, end, 0.22, 4, w, w * 0.3));
      // Now and then a small twig off the fork.
      if (Math.random() < 0.6) {
        const tw = out[out.length - 1];
        const j = Math.floor(tw.pts.length * (0.3 + Math.random() * 0.4));
        const tEnd = tw.pts[j].clone().add(rv(1.6)).addScaledVector(up, -1.2);
        out.push(this.jag(tw.pts[j], tEnd, 0.3, 3, w * 0.4, 0.02));
      }
    }
    return out;
  }

  /** A crackling arc from a to b that hugs the ground (chain jumps, ground crawl). */
  private groundArc(a: THREE.Vector3, b: THREE.Vector3, lift: number, w: number): Line {
    const l = this.jag(a, b, 0.25, 4, w, w * 0.4);
    for (let i = 1; i + 1 < l.pts.length; i++) {
      const p = l.pts[i];
      const h = p.length() - R - this.ground(p.x / p.length(), p.y / p.length(), p.z / p.length());
      if (h < lift) this.onGround(p, lift + Math.random() * 0.2, p);
    }
    return l;
  }

  /** Called when the rules' strike happens: at (where it struck), the chained people's spots. */
  strike(at: THREE.Vector3, chain: THREE.Vector3[]): void {
    const hit = this.onGround(at, 0);
    const up = hit.clone().normalize();
    // The knot this came from (the nearest one cast over here), or one high above.
    let knot: Knot | null = null, best = 12 * 12;
    for (const k of this.knots.values()) {
      if (k.struck) continue;
      const d = k.at.distanceToSquared(hit);
      if (d < best) { best = d; knot = k; }
    }
    const top = knot ? knot.c.clone() : hit.clone().addScaledVector(up, this.n('knotHeight'));
    if (knot) { knot.struck = true; knot.gone = 0; }
    const shapes: Line[][] = [];
    for (let i = 0; i < Math.max(1, Math.round(this.n('flickers'))); i++) shapes.push(this.boltShape(top, hit, up));
    const chainPts = chain.map((c) => this.onGround(c, 1));
    const s: Strike = { at: hit, up, top, t: 0, shapes, chain: chainPts, chainArcs: [], ground: [], arcT: 0, scar: null, staff: knot?.staff ?? null, staffArc: [] };
    this.strikes.push(s);
    this.impact(s);
    for (const p of chainPts) this.twitch.push({ p, up: p.clone().normalize(), t: 0, main: false });
    this.twitch.push({ p: hit.clone().addScaledVector(up, 0.4), up, t: 0, main: true });
  }

  /** The moment it lands: blinding ball, sparks, dust ring, scar, shake. */
  private impact(s: Strike): void {
    const core = lookColour(SPEAR_LOOK.coreColour), glow = lookColour(SPEAR_LOOK.glowColour);
    const { at, up } = s;
    const lift = at.clone().addScaledVector(up, 0.5);
    const B = this.n('ballSize');
    this.spawn(lift, new THREE.Vector3(), 0.16, B * 0.5, B * 6, core.clone().multiplyScalar(this.n('ballGlow')), 0);
    this.spawn(lift, new THREE.Vector3(), 0.4, B, B * 3, glow.clone().multiplyScalar(this.n('ballGlow') * 0.3), 0);
    const sp = this.n('sparkSpeed');
    for (let i = 0; i < this.n('sparks'); i++) {
      const v = rv(1).normalize().multiplyScalar(sp * (0.3 + Math.random())).addScaledVector(up, sp * (0.2 + Math.random() * 0.7));
      this.spawn(lift, v, 0.4 + Math.random() * 0.8, 0.03 + Math.random() * 0.05, -0.03, (Math.random() < 0.5 ? core : glow).clone().multiplyScalar(3), 1.5, -9);
    }
    // A fast ring of dust racing out low, and earth kicked up in the middle.
    const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize(), e2 = up.clone().cross(e1);
    const ds = this.n('dustSpeed');
    for (let i = 0; i < this.n('dustRing'); i++) {
      const a = (i / this.n('dustRing')) * Math.PI * 2 + rnd(0.1);
      const v = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)).multiplyScalar(ds * (0.8 + Math.random() * 0.4)).addScaledVector(up, 0.6);
      this.fire.cloud(at.clone().addScaledVector(up, 0.3), v, 0.6, 1.6, 1.2 + Math.random() * 0.5, DUST0, DUST1, 0.15, 2.6);
    }
    this.fire.puffs(at, 8, 0.6, 1.0, 2.2, DUST0, DUST1, 0.6, 1.4);
    // The scar.
    const slot = this.scars.find((x) => !x.busy) ?? this.scars.reduce((a, b) => (a.t > b.t ? a : b));
    slot.busy = true;
    slot.t = 0;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
    const size = this.n('scarSize');
    for (const [m, h] of [[slot.dark, 0.12], [slot.veins, 0.14]] as const) {
      m.position.copy(at).addScaledVector(up, h);
      m.quaternion.copy(q);
      m.scale.setScalar(size);
      m.visible = true;
      SCAR_UNI.get(m.material as THREE.Material)!.seed.value = Math.random() * 6.28;
    }
    s.scar = slot;
    // Shake: sharp, full within 20 m of the camera, none past 80 m.
    const d = this.camPos.distanceTo(at);
    this.shake = Math.max(this.shake, this.n('shake') * Math.max(0, Math.min(1, (80 - d) / 60)) * shakeGate.felt(at));
  }

  /** How bright the bolt is at t s after the strike (its strokes), and which shape shows. */
  private stroke(t: number, count: number): { i: number; b: number } {
    const T = this.n('strikeTime');
    if (t >= T + 0.15) return { i: count - 1, b: 0 };
    if (t >= T) return { i: count - 1, b: 0.5 * (1 - (t - T) / 0.15) };
    const per = T / count, i = Math.min(count - 1, Math.floor(t / per)), f = (t - i * per) / per;
    // Each stroke: bright at once, a dip between strokes; later strokes a little weaker.
    const b = (f < 0.7 ? 1 : 0.12) * (1 - 0.15 * i);
    return { i, b };
  }

  /** dt: effect time (slowed with the game); realDt: wall time (smoke lives in it, so the knot's smoke is made by it). */
  update(dt: number, camera: THREE.Camera, casts: SpearCast[], fireSrc: FireSource[], realDt = dt): void {
    this.realDt = realDt;
    this.camPos.copy(camera.position);
    const L = SPEAR_LOOK;
    const core = lookColour(L.coreColour), glow = lookColour(L.glowColour), deep = lookColour(L.deepColour);
    this.seg = 0;
    // Storm knots: one per cast, building as the cast goes; struck ones linger, then thin away.
    const live = new Set<number>();
    for (const c of casts) {
      live.add(c.key);
      let k = this.knots.get(c.key);
      if (!k) {
        const at = this.onGround(c.at, 0);
        const up = at.clone().normalize();
        k = { key: c.key, at, up, c: at.clone().addScaledVector(up, this.n('knotHeight')), k: 0, age: 0, gone: 0, struck: false, staff: null, arcT: 0, arc: [], carry: 0, flick: 0 };
        this.knots.set(c.key, k);
      }
      k.k = Math.max(k.k, c.k);
      k.staff = c.staff ? c.staff.clone() : null;
    }
    for (const [key, k] of this.knots) {
      k.age += dt;
      if (!live.has(key) || k.struck) k.gone += dt;
      const fade = k.struck ? Math.max(0, 1 - k.gone / 1.6) : Math.max(0, 1 - k.gone / 0.4);
      if (fade <= 0) { this.knots.delete(key); continue; }
      this.knotFx(k, dt, fade, glow, deep, core, fireSrc);
    }
    // Strikes: the strokes, the light and the white over the screen, the arcs.
    let flash = 0;
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.t += dt;
      const { i: si, b } = this.stroke(s.t, s.shapes.length);
      if (b > 0) {
        const G = this.n('boltGlow');
        // A short leader at first: the channel reaches down from the knot in the first 30 ms.
        const reach = Math.min(1, s.t / 0.03);
        for (const line of s.shapes[si]) {
          const n = Math.max(2, Math.ceil(line.pts.length * reach));
          const pts = line.pts.slice(0, n), w = line.w.slice(0, n);
          this.put(pts, w, 1, glow, deep, b * G * 0.6);
          this.put(pts, w.map((x) => x * this.n('coreWidth') / this.n('mainWidth')), 1, core, core, b * G * 2.2);
        }
        const li = this.n('light') * b;
        const lp = s.at.clone().addScaledVector(s.up, 6);
        fireSrc.push({ x: lp.x, y: lp.y, z: lp.z, r: 0.85 * li, g: 0.8 * li, b: 1.0 * li, range: this.n('lightRange'), flicker: 0, seed: 7100 + i });
        const d = this.camPos.distanceTo(s.at);
        flash = Math.max(flash, this.n('screenFlash') * b * Math.max(0, Math.min(1, (160 - d) / 120)));
      }
      // Her staff to the cloud: one last bright crack with the strike.
      if (s.staff && s.t < 0.3) {
        const a = this.jag(s.staff, s.top, 0.12, 5, 0.12, 0.3);
        this.put(a.pts, a.w, 1, glow, deep, 2.5 * (1 - s.t / 0.3));
        this.put(a.pts, a.w.map((x) => x * 0.25), 1, core, core, 4 * (1 - s.t / 0.3));
      }
      // Arcs crawling over the ground and jumping to the chained, new shapes every 40 ms.
      const AT = this.n('arcTime');
      if (s.t < AT) {
        s.arcT -= dt;
        if (s.arcT <= 0) {
          s.arcT = 0.04;
          s.ground = [];
          const e1 = new THREE.Vector3(0, 1, 0).cross(s.up).normalize(), e2 = s.up.clone().cross(e1);
          for (let g = 0; g < this.n('groundArcs'); g++) {
            const ang = Math.random() * Math.PI * 2, len = this.n('groundArcLength') * (0.4 + Math.random() * 0.8);
            const end = this.onGround(s.at.clone().addScaledVector(e1, Math.cos(ang) * len).addScaledVector(e2, Math.sin(ang) * len), 0.1);
            s.ground.push(this.groundArc(this.onGround(s.at, 0.15), end, 0.08, 0.18));
          }
          s.chainArcs = [];
          let from = this.onGround(s.at, 1);
          for (let c = 0; c < s.chain.length; c++) {
            // Each jump starts a little after the one before.
            if (s.t >= c * 0.035) s.chainArcs.push(this.groundArc(from, s.chain[c], 0.6, 0.3));
            from = s.chain[c];
          }
        }
        const fa = 1 - s.t / AT;
        const flick = 0.5 + 0.5 * Math.random();
        for (const g of s.ground) this.put(g.pts, g.w, 1, glow, deep, 2.2 * fa * flick), this.put(g.pts, g.w.map((x) => x * 0.25), 1, core, core, 3 * fa * flick);
        for (const g of s.chainArcs) this.put(g.pts, g.w, 1, glow, deep, 2.6 * fa * flick), this.put(g.pts, g.w.map((x) => x * 0.25), 1, core, core, 3.5 * fa * flick);
        if (s.chain.length) {
          const mid = s.chain[0];
          const li = 30 * fa * flick;
          fireSrc.push({ x: mid.x, y: mid.y, z: mid.z, r: glow.r * li, g: glow.g * li, b: glow.b * li, range: 14, flicker: 0.4, seed: 7200 + i });
        }
      }
      if (s.t > Math.max(AT, this.n('strikeTime') + 0.2)) this.strikes.splice(i, 1);
    }
    this.flash = flash;
    this.twitchFx(dt, glow, core);
    this.scarFx(dt);
    const g = this.ribbon.geometry;
    g.setDrawRange(0, this.seg * 6);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.ribbon.visible = this.seg > 0;
  }

  /** A storm knot: dark puffs swirling into a tight cloud, violet flickers inside, her staff's arc into it. */
  private knotFx(k: Knot, dt: number, fade: number, glow: THREE.Color, deep: THREE.Color, core: THREE.Color, fireSrc: FireSource[]): void {
    const build = Math.min(1, k.age / 0.45) * fade;
    const e1 = new THREE.Vector3(0, 1, 0).cross(k.up).normalize(), e2 = k.up.clone().cross(e1);
    const Rk = this.n('knotRadius') * (1.4 - 0.5 * build);
    const spin = this.n('knotSpin') * Math.PI * 2;
    // Smoke drawn in round a turning ring (tangential, pulled in).
    if (!k.struck || k.gone < 0.6) {
      k.carry += Math.min(this.realDt, 0.1) * this.n('knotSmoke') * (0.4 + 0.6 * build);
      for (; k.carry >= 1; k.carry--) {
        // Puffs start on the rim and drift round and in (a slow swirl; the turning reads from many of them).
        const a = Math.random() * Math.PI * 2, r = Rk * (0.5 + Math.random() * 0.5);
        const rad = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
        const tan = e1.clone().multiplyScalar(-Math.sin(a)).addScaledVector(e2, Math.cos(a));
        const p = k.c.clone().addScaledVector(rad, r).addScaledVector(k.up, rnd(0.5));
        const v = tan.multiplyScalar(spin * r * 0.18).addScaledVector(rad, -r * 0.9);
        this.fire.cloud(p, v, 1.8 + Math.random() * 1.2, 0.5, 0.9 + Math.random() * 0.4, KNOT0, KNOT1, 0, 1.6);
      }
    }
    // Violet flickers inside it, faster as the strike nears; the knot's light.
    if (!k.struck) {
      k.flick -= dt * this.n('knotFlicker') * (0.5 + build);
      if (k.flick <= 0) {
        k.flick = 0.4 + Math.random() * 0.8;
        const p = k.c.clone().add(rv(Rk * 0.6));
        this.spawn(p, new THREE.Vector3(), 0.08, 1.2 + 1.5 * build, 2, deep.clone().multiplyScalar(2.2 * build), 0);
        const q = k.c.clone().add(rv(Rk * 0.7));
        const a = this.jag(p, q, 0.3, 3, 0.15, 0.05);
        k.arc = a.pts;
        k.arcT = 0.06;
        const li = 25 * build;
        fireSrc.push({ x: p.x, y: p.y, z: p.z, r: glow.r * li, g: glow.g * li, b: glow.b * li, range: 25, flicker: 0.5, seed: k.key % 97 });
      }
      if (k.arcT > 0) {
        k.arcT -= dt;
        this.put(k.arc, k.arc.map(() => 0.12), 1, glow, deep, 2.5 * build);
      }
      // Her staff's arc into the cloud: from when her staff is up.
      if (k.staff && this.n('staffArc') > 0 && k.k > 0.35 && Math.random() < 0.7) {
        const a = this.jag(k.staff, k.c, 0.1, 6, 0.12, 0.25);
        const f = (0.4 + 0.6 * Math.random()) * this.n('staffArc');
        this.put(a.pts, a.w, 1, glow, deep, 1.6 * f);
        this.put(a.pts, a.w.map((x) => x * 0.3), 1, core, core, 2.4 * f);
        if (Math.random() < dt * 30) this.spawn(k.staff, rv(1.5), 0.2, 0.05, 0, core.clone().multiplyScalar(2.5), 2, 0);
      }
    }
  }

  /** People hit by the chain spark and twitch; the one struck smokes. */
  private twitchFx(dt: number, glow: THREE.Color, core: THREE.Color): void {
    const TT = this.n('twitchTime'), ST = this.n('smokeTime');
    for (let i = this.twitch.length - 1; i >= 0; i--) {
      const w = this.twitch[i];
      w.t += dt;
      const end = w.main ? Math.max(TT, ST) : TT;
      if (w.t > end) { this.twitch.splice(i, 1); continue; }
      if (w.t < TT && Math.random() < dt * 14) {
        const a = w.p.clone().add(rv(0.4)).addScaledVector(w.up, rnd(0.5));
        const l = this.jag(a, a.clone().add(rv(0.7)), 0.35, 2, 0.08, 0.03);
        this.put(l.pts, l.w, 1, glow, glow, 2.5 * (1 - w.t / TT));
        this.spawn(a, rv(2).addScaledVector(w.up, 1.5), 0.25, 0.03, 0, core.clone().multiplyScalar(2.5), 1.5, -6);
      }
      if (w.main && w.t < ST && Math.random() < dt * 10 * (1 - w.t / ST)) this.fire.puffs(w.p, 1, 0.3, 0.35, 2, SMOKE0, SMOKE1, 0.5, 0.6);
    }
  }

  private scarFx(dt: number): void {
    const T = this.n('scarTime'), V = this.n('scarVeins');
    const ember = lookColour(SPEAR_LOOK.emberColour), core = lookColour(SPEAR_LOOK.coreColour);
    for (const s of this.scars) {
      if (!s.busy) continue;
      s.t += dt;
      const k = Math.min(1, s.t / T);
      const du = SCAR_UNI.get(s.dark.material as THREE.Material)!, vu = SCAR_UNI.get(s.veins.material as THREE.Material)!;
      du.amp.value = Math.min(1, s.t / 0.05) * (1 - k * k);
      vu.amp.value = V * Math.min(1, s.t / 0.05) * Math.pow(1 - k, 2.5) * (0.85 + 0.15 * Math.sin(s.t * 7));
      vu.col.value.copy(ember).lerp(core, Math.max(0, 1 - s.t / 0.25));
      if (k >= 1) {
        s.busy = false;
        s.dark.visible = s.veins.visible = false;
      }
    }
  }

  /** A camera-facing ribbon along pts (widths w x scale), colour c0 -> c1 along it, brightness gain. */
  private put(pts: THREE.Vector3[], w: number[], scale: number, c0: THREE.Color, c1: THREE.Color, gain: number): void {
    const P = this.pos, C = this.col, cam = this.camPos;
    const t = this._t, view = this._v, s0 = this._s0, s1 = this._s1;
    const side = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      t.copy(q).sub(o);
      view.copy(cam).sub(p);
      return out.crossVectors(t, view).normalize().multiplyScalar(w[i] * scale * 0.5);
    };
    const n = pts.length;
    side(0, s0);
    for (let j = 0; j + 1 < n && this.seg < MAX_SEG; j++) {
      side(j + 1, s1);
      const a = pts[j], b = pts[j + 1];
      const o = this.seg * 18;
      P.set([a.x - s0.x, a.y - s0.y, a.z - s0.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x - s1.x, b.y - s1.y, b.z - s1.z,
        b.x - s1.x, b.y - s1.y, b.z - s1.z, a.x + s0.x, a.y + s0.y, a.z + s0.z, b.x + s1.x, b.y + s1.y, b.z + s1.z], o);
      const fa = j / (n - 1), fb = (j + 1) / (n - 1);
      const ra = (c0.r + (c1.r - c0.r) * fa) * gain, ga = (c0.g + (c1.g - c0.g) * fa) * gain, ba = (c0.b + (c1.b - c0.b) * fa) * gain;
      const rb = (c0.r + (c1.r - c0.r) * fb) * gain, gb = (c0.g + (c1.g - c0.g) * fb) * gain, bb = (c0.b + (c1.b - c0.b) * fb) * gain;
      C.set([ra, ga, ba, ra, ga, ba, rb, gb, bb, rb, gb, bb, ra, ga, ba, rb, gb, bb], o);
      this.seg++;
      s0.copy(s1);
    }
  }
  private readonly _t = new THREE.Vector3();
  private readonly _v = new THREE.Vector3();
  private readonly _s0 = new THREE.Vector3();
  private readonly _s1 = new THREE.Vector3();

  /** For tools: knots, strikes and scars alive. */
  get counts(): { knots: number; strikes: number; scars: number } {
    return { knots: this.knots.size, strikes: this.strikes.length, scars: this.scars.filter((s) => s.busy).length };
  }
}
