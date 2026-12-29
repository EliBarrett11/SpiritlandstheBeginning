/**
 * Stinging Swarm's look. A honeycomb of amber light opens round her feet; hornets crawl out of its cells, climb round her
 * and gather at the bead she whirls. At her thrust they pour off it in one long folding river, draw together above the
 * target into a giant hornet made of thousands of them, which rears up, drives its sting into the ground and bursts into
 * the swarm. That hunts where the rules send it (rules: src/sim/units.ts swarmTick), streams of hornets coiling after one
 * another; its shadow flickers on the ground, the grass shivers under it, and a knot of them goes after everyone it
 * panics. By night they glow like embers. At the end they tire, coil upwards and go out.
 *
 * The hornets: hornets.ts and hornetShape.ts; the ground: swarmGround.ts; the timing: swarmRun.ts; every number and colour:
 * SWARM_LOOK (spellLooks.ts). Graphics only.
 */
import * as THREE from 'three/webgpu';
import type { Blast } from './blast';
import { daylight } from './boltFx';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import { Hornets, FLOCKS, PAST, PAST_S, type Flock, type Knot } from './hornets';
import { SWARM_LOOK, lookColour, lookNum } from './spellLooks';
import { SwarmGround } from './swarmGround';
import { END, ending, giantAt, STRIKE, THROW } from './swarmRun';
import { R } from './terrainMath';

/** A swarm the rules have: id, centre (world, on the ground), radius (m), seconds since it landed, seconds left. */
export interface SwarmCloud { id: number; at: THREE.Vector3; r: number; t: number; left: number }
/** Someone it panicked: their head (world), how much it still goes on (0..1). */
export interface SwarmChased { id: number; at: THREE.Vector3; k: number }
/** Her cast: key (one per cast), seconds into it, how long it is, her bead, her feet, the target. */
export interface SwarmCast { key: number; t: number; lands: number; bead: THREE.Vector3 | null; feet: THREE.Vector3; to: THREE.Vector3 }

const smooth = (a: number, b: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };

interface Drawn {
  flock: Flock; key: number; id: number; to: THREE.Vector3; seen: number; struck: boolean; thrown: boolean; r: number; left: number;
  /** The path it has gone: where, when (newest last). */
  path: { p: THREE.Vector3; t: number }[];
}

export class SwarmFx {
  readonly group = new THREE.Group();
  /** For the tools: what was drawn last frame. */
  counts = { clouds: 0, knots: 0, streams: 0, bugs: 0 };
  /** What it does to the grass and the air (blast.ts). */
  readonly blasts: Blast[] = [];
  private readonly hornets = new Hornets();
  private readonly soil: SwarmGround;
  private drawn: Drawn[] = [];
  private readonly heads = new Map<number, { at: THREE.Vector3; v: THREE.Vector3; seen: number; sting: number; seed: number }>();
  private frame = 0;
  private now = 0;

  constructor(private readonly fire: FireFx, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'stinging-swarm';
    this.soil = new SwarmGround(ground, FLOCKS);
    this.group.add(this.hornets.group, this.soil.group);
  }

  private onGround(p: THREE.Vector3, lift: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p).normalize();
    return out.multiplyScalar(R + Math.max(0, this.ground(out.x, out.y, out.z)) + lift);
  }

  private start(key: number, id: number, at: THREE.Vector3, feet: THREE.Vector3): Drawn {
    const zero = (): THREE.Vector3 => new THREE.Vector3(), p = this.onGround(at, 0, zero());
    const D: Drawn = {
      key, id, to: at.clone(), seen: this.frame, struck: false, thrown: false, r: 4.5, left: 99, path: [{ p: p.clone(), t: this.now }],
      flock: { at: p, r: 4.5, t: -9, cast: 9, bead: feet.clone(), feet: feet.clone(), giant: p.clone(), fwd: zero(), up: zero(), beat: 0, end: 0, seed: (this.now * 0.618 + key * 0.37) % 1, light: 1, past: [] },
    };
    this.drawn.push(D);
    return D;
  }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, clouds: readonly SwarmCloud[], chased: readonly SwarmChased[], casts: readonly SwarmCast[], fires: FireSource[]): void {
    this.frame++;
    this.now += dt;
    this.blasts.length = 0;
    this.soil.begin();
    const n = (k: string): number => lookNum(SWARM_LOOK, k), cam = camera.position, light = Math.min(1, Math.max(0, (daylight() - 0.24) / 0.76)), glow = lookColour(SWARM_LOOK.glowColour);

    // ---- her cast, and the swarm the rules make of it: one flock from first to last
    for (const c of casts) {
      const D = this.drawn.find((d) => d.key === c.key) ?? this.start(c.key, -1, c.to, this.onGround(c.feet, 0, new THREE.Vector3())), F = D.flock;
      D.seen = this.frame;
      F.cast = c.t;
      F.t = c.t - c.lands;
      if (F.t < THROW && c.bead) F.bead.copy(c.bead);
      if (F.t < THROW) this.onGround(c.feet, 0, F.feet);
    }
    for (const c of clouds) {
      let D = this.drawn.find((d) => d.id === c.id);
      if (!D) {
        D = this.drawn.find((d) => d.id < 0 && d.to.clone().setLength(R).distanceTo(c.at.clone().setLength(R)) < 3 && d.flock.t > -0.6);
        if (D) D.id = c.id;
        // (Seen only from here on: it is simply there, or, just landed, comes from high up.)
        else D = this.start(-1 - c.id, c.id, c.at, this.onGround(c.at, 14, new THREE.Vector3()));
      }
      D.seen = this.frame;
      const F = D.flock;
      F.t = c.t; F.cast = Math.max(F.cast, c.t + 1.6); F.r = D.r = c.r; D.left = c.left;
      F.end = ending(c.left);
      F.at.lerp(this.onGround(c.at, 0, new THREE.Vector3()), 1 - Math.exp(-dt * n('follow')));
      this.onGround(F.at, 0, F.at);
    }
    this.drawn = this.drawn.filter((D) => {
      if (D.seen === this.frame) return true;
      // (A cast broken off, or a swarm the rules have ended: it goes out as at its end.)
      D.flock.t += dt; D.flock.cast += dt;
      D.flock.end = Math.max(D.flock.end, D.id < 0 ? 0.35 : 0) + dt / END * (D.id < 0 ? 2 : 1);
      return D.flock.end < 1;
    });

    const flocks: Flock[] = [];
    let combs = 0;
    this.drawn.forEach((D) => {
      const F = D.flock, far = Math.min(cam.distanceTo(F.at), cam.distanceTo(F.feet));
      if (far > 420 || flocks.length >= FLOCKS) return;
      const up = F.at.clone().normalize(), G = giantAt(F.t);
      // The giant one looks from her to the target, its nose up as it rears.
      const fwd = F.at.clone().sub(F.bead); fwd.addScaledVector(up, -fwd.dot(up));
      if (fwd.lengthSq() < 0.01) fwd.set(0, 1, 0).cross(up);
      fwd.normalize();
      F.giant.copy(F.at).addScaledVector(up, G.high);
      F.fwd.copy(fwd).multiplyScalar(Math.cos(G.nose)).addScaledVector(up, Math.sin(G.nose));
      F.up.copy(up).multiplyScalar(Math.cos(G.nose)).addScaledVector(fwd, -Math.sin(G.nose));
      F.beat = G.beat; F.light = light;
      // Where it has been, evenly in time.
      const P = D.path; P.push({ p: F.at.clone(), t: this.now });
      while (P.length > 2 && P[1].t < this.now - PAST * PAST_S) P.shift();
      const past: THREE.Vector3[] = [];
      for (let k = 0, i = P.length - 1; k < PAST; k++) {
        const t = this.now - k * PAST_S;
        while (i > 0 && P[i].t > t) i--;
        const a = P[i], b = P[Math.min(P.length - 1, i + 1)], w = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
        past.push(a.p.clone().lerp(b.p, w));
      }
      F.past = past;
      const slot = flocks.push(F) - 1;

      // ---- the ground: the comb at her feet; the shadow, the glow and the shivering grass under the swarm
      if (F.cast < 4) this.soil.comb(combs++, F.feet, 4.2 * smooth(0, 0.75, F.cast) ** 0.8, smooth(0, 0.12, F.cast) * (1 - smooth(1.7, 3.2, F.cast)) * (1 - F.end), 0.25 + 0.75 * light, this.now);
      const here = smooth(-0.1, 0.5, F.t) * (1 - smooth(0.2, 0.9, F.end));
      this.soil.shade(slot, F.at, F.t < STRIKE ? 3 : D.r * 1.15, here, light, F.seed, this.now);
      if (here > 0.05) {
        const u = (this.now * n('shiver') + F.seed) % 1, s = F.t - STRIKE;
        if (s > 0 && s < 0.9) this.blasts.push({ at: F.at, crater: 0.01, burn: 0, front: 11 * (1 - Math.exp(-s * 3.4)), push: 0.9 * (1 - s / 0.9), bend: 0.05 * (1 - s / 0.9) });
        else this.blasts.push({ at: F.at, crater: 0.01, burn: 0, front: u * D.r * 1.2, push: n('shiverPush') * Math.sin(Math.PI * u) * here, bend: 0 });
      }
      // Ember light on everything near it, by night.
      const dark = (1 - light) * n('lamp');
      if (dark > 0.02) {
        const p = here > 0.1 ? F.at.clone().addScaledVector(up, 2.2) : F.bead, k = dark * (here > 0.1 ? here : smooth(0.1, 0.8, F.cast) * (1 - F.end)) * (0.9 + 0.1 * Math.sin(this.now * 23));
        fires.push({ x: p.x, y: p.y, z: p.z, r: glow.r * k, g: glow.g * k, b: glow.b * k, range: 11, flicker: 0.1, seed: 9400 + D.flock.seed * 50 });
      }
      // ---- the strike
      if (F.t >= STRIKE && !D.struck) {
        D.struck = true;
        if (F.t < STRIKE + 0.4 && cam.distanceTo(F.at) < 200) this.strike(F.at, up, light);
      }
    });

    // ---- everyone it chases
    const knots: Knot[] = [], seen = this.heads;
    for (const c of chased) {
      const near = cam.distanceTo(c.at);
      if (near > 170) continue;
      let H = seen.get(c.id);
      if (!H) seen.set(c.id, (H = { at: c.at.clone(), v: new THREE.Vector3(), seen: 0, sting: Math.random() * 0.4, seed: (c.id * 0.618) % 1 }));
      H.seen = this.frame;
      if (dt > 0) H.v.lerp(c.at.clone().sub(H.at).divideScalar(dt).clampLength(0, 8), 1 - Math.exp(-dt * 6));
      H.at.copy(c.at);
      knots.push({ at: H.at, v: H.v, k: c.k, seed: H.seed });
      // A small amber spark for each sting.
      H.sting -= dt;
      if (H.sting < 0 && near < 110) {
        H.sting = 0.22 + Math.random() * 0.45;
        const up = c.at.clone().normalize(), at = c.at.clone().addScaledVector(up, -Math.random() * 0.75).add(new THREE.Vector3().randomDirection().multiplyScalar(0.24));
        const c0 = glow.clone().multiplyScalar(n('spark'));
        this.fire.glow(at, H.v.clone().multiplyScalar(0.8), 0.2, 0.22, c0, c0.clone().multiplyScalar(0.3));
        for (let i = 0; i < 4; i++) this.fire.glow(at.clone(), H.v.clone().multiplyScalar(0.7).add(new THREE.Vector3().randomDirection().multiplyScalar(1.7)), 0.045, 0.35, c0, c0.clone().multiplyScalar(0.2), -3);
      }
    }
    for (const [id, H] of seen) if (H.seen !== this.frame) seen.delete(id);
    const bugs = this.hornets.update(this.now, light, cam, flocks, knots);
    this.counts = { clouds: clouds.length, knots: knots.length, streams: casts.length, bugs };
  }

  /** The giant one's sting goes into the ground. */
  private strike(at: THREE.Vector3, up: THREE.Vector3, light: number): void {
    const gold = lookColour(SWARM_LOOK.glowColour), d0 = lookColour(SWARM_LOOK.dustColour).clone().multiplyScalar(0.3 + 0.7 * light), d1 = d0.clone().multiplyScalar(0.7);
    const e = new THREE.Vector3(0, 1, 0).cross(up).normalize(), f = up.clone().cross(e);
    this.fire.glow(at.clone().addScaledVector(up, 0.5), new THREE.Vector3(), 2.6, 0.28, gold.clone().multiplyScalar(1.6), gold.clone().multiplyScalar(0.2));
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * 6.283, out = e.clone().multiplyScalar(Math.cos(a)).addScaledVector(f, Math.sin(a));
      this.fire.glow(at.clone().addScaledVector(up, 0.3), out.clone().multiplyScalar(3 + Math.random() * 7).addScaledVector(up, 2 + Math.random() * 5), 0.07 + Math.random() * 0.05, 0.5 + Math.random() * 0.5, gold.clone().multiplyScalar(2.2), gold.clone().multiplyScalar(0.3), -9);
      if (i % 2) this.fire.cloud(at.clone().addScaledVector(out, 0.5).addScaledVector(up, 0.25), out.multiplyScalar(5 + Math.random() * 4).addScaledVector(up, 0.6), 0.7 + Math.random() * 0.5, 1.4, 0.9 + Math.random() * 0.6, d0, d1, 0.2, 3);
    }
  }
}
