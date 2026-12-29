/**
 * Spirit Step: they step through the spirit world, and it is seen under their feet. She draws a circle; the ground in it
 * turns to still, dark water with the spirit world's sky in it (stepPool.ts), and a second pool opens where they are
 * going. Everyone's spirit stands below them, foot to foot (stepShades.ts), and moves first. They drop through, one just
 * after another (stepRun.ts), a river of stars carries them under the ground, and they leap up out of the far pool with
 * the water standing round them (stepDrops.ts). Then each pool draws together to one drop that falls upward. Graphics
 * only: who goes, when and where to is the rules'.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { Blast, Hollow, HollowWay } from './blast';
import { across, Footprints } from './callGround';
import type { FireSource } from './fireLight';
import type { PeopleAssets } from './people';
import { STEP_LOOK, lookColour, lookNum } from './spellLooks';
import { HANG, LAST, RUN, StepDrops } from './stepDrops';
import { StepPool, StepRiver } from './stepPool';
import { CAST_S, STEP_GONE, UNDER_S, divesAt, farPool, landsAt, lastDrop, leapsAt, nearPool, ownOf, reaches, river, smooth, stepBody, swayAt } from './stepRun';
import { StepShades, type Shade } from './stepShades';
import type { Ground } from './swarmGround';
import { R } from './terrainMath';

export interface Figure { man: boolean; size: number; fwd: THREE.Vector3 }
/** One who steps: from where to where (before they go: `b` is not known), and where they stand now. */
export interface StepOne { id: number; a: THREE.Vector3; b: THREE.Vector3 | null; now: THREE.Vector3 | null; figure: Figure | null }
/** A step: `t` seconds from the moment they go (before: negative). `key`: hers. */
export interface StepScene { key: number; from: THREE.Vector3; to: THREE.Vector3; fwd: THREE.Vector3; t: number; ones: StepOne[] }

const FAR_M = 260, WAYS = 2, PRINT_S = 4.5;
const rnd = (s: number): number => (Math.random() * 2 - 1) * s;

class Way {
  scene: StepScene | null = null;
  was = -99;
  left = 0;
  seed = Math.random();
  readonly near: StepPool;
  readonly far: StepPool;
  readonly river: StepRiver;
  readonly steps = new Map<number, { at: THREE.Vector3; foot: number }>();
  constructor(radius: number, ground: Ground) {
    this.near = new StepPool(radius, ground);
    this.far = new StepPool(radius, ground);
    this.river = new StepRiver(ground);
  }
}

export class StepWorld {
  readonly group = new THREE.Group();
  readonly blasts: Blast[] = [];
  readonly hollows: Hollow[] = [];
  readonly ways: HollowWay[] = [];
  /** Tools: what is drawn now. */
  readonly counts = { scenes: 0, shades: 0, drops: 0 };
  private readonly list: Way[];
  private readonly shades: StepShades;
  private readonly drops = new StepDrops();
  private readonly prints: Footprints;
  private readonly glow = tsl.uniform(1);
  private warm = false;
  private t = 0;

  constructor(private readonly radius: number, private readonly ground: Ground, people: PeopleAssets | null, private readonly dayAt: (p: THREE.Vector3) => number) {
    this.group.name = 'spirit-step';
    this.list = Array.from({ length: WAYS }, () => new Way(radius, ground));
    this.shades = new StepShades(people);
    this.prints = new Footprints(lookColour(STEP_LOOK.edgeColour), lookColour(STEP_LOOK.starColour), 400, PRINT_S, this.glow, ground);
    for (const w of this.list) this.group.add(w.near.sheet.mesh, w.far.sheet.mesh, w.river.mesh);
    this.group.add(this.shades.group, this.drops.mesh, this.drops.crowns, this.prints.mesh);
  }

  /** While the game loads: everything of it drawn once, so that the first step does not wait for its shaders. */
  prepare(on: boolean): void { this.warm = on; for (const w of this.list) for (const m of [w.near.sheet.mesh, w.far.sheet.mesh, w.river.mesh]) m.visible = on; this.prints.mesh.visible = on; if (on) { this.shades.begin(0); this.shades.end(true); this.drops.mesh.visible = this.drops.crowns.visible = true; } }

  private top(x: THREE.Vector3, h = 0): THREE.Vector3 { const l = x.length() || 1; return x.setLength(R + Math.max(0, this.ground(x.x / l, x.y / l, x.z / l)) + h); }

  /** dt: effect time (slowed with the game). */
  update(dt: number, camera: THREE.Camera, scenes: readonly StepScene[], fireSrc: FireSource[]): void {
    this.t += dt;
    this.blasts.length = this.hollows.length = this.ways.length = 0;
    this.counts.shades = 0;
    const cam = camera.position, sight = (s: StepScene): number => Math.min(cam.distanceTo(s.from), cam.distanceTo(s.to));
    const near = scenes.filter((s) => sight(s) < FAR_M).sort((a, b) => sight(a) - sight(b)).slice(0, WAYS);
    // Each step keeps its own pools from the cast to the end; one that is broken off draws its pools shut.
    for (const w of this.list) {
      const s = near.find((q) => q.key === w.scene?.key);
      if (s) { if (s.t < w.was - 0.5) { w.was = -CAST_S; w.near.forget(); w.far.forget(); w.steps.clear(); } w.river.lay(s.from, s.to); w.scene = s; w.left = 1; } else if (w.scene) { w.left -= dt * (w.scene.t > 0.5 ? 99 : 2.5); if (w.left <= 0) { w.scene = null; w.near.sheet.mesh.visible = w.far.sheet.mesh.visible = w.river.mesh.visible = false; } }
    }
    for (const s of near) {
      if (this.list.some((w) => w.scene?.key === s.key)) continue;
      const w = this.list.find((q) => !q.scene);
      if (!w) continue;
      w.scene = s; w.left = 1; w.was = Math.min(s.t, -CAST_S); w.seed = Math.random(); w.steps.clear();
      w.near.forget(); w.far.forget();
      w.river.lay(s.from, s.to);
    }
    this.counts.scenes = this.list.filter((w) => w.scene).length;
    let day = 1;
    this.shades.begin(this.t);
    for (const w of this.list) if (w.scene) day = Math.min(day, this.draw(w, w.scene, fireSrc));
    this.shades.end(this.warm);
    if (this.counts.scenes) this.glow.value = lookNum(STEP_LOOK, 'prints') * (0.35 + 0.65 * day);
    this.drops.update(dt, camera, day, this.warm);
    this.prints.update(dt);
    if (this.warm) this.prints.mesh.visible = true;
  }

  private draw(w: Way, s: StepScene, fireSrc: FireSource[]): number {
    const t = s.t, was = w.was, now = (x: number): boolean => was < x && t >= x, day = this.dayAt(s.from), light = lookNum(STEP_LOOK, 'day') * day + lookNum(STEP_LOOK, 'night') * (1 - day);
    w.was = t;
    const up = s.from.clone().normalize(), up2 = s.to.clone().normalize(), [e1, e2] = across(up);
    const n = nearPool(t), f = farPool(t), k = w.left, turn = -Math.atan2(s.fwd.dot(e2), s.fwd.dot(e1)) / 6.2832;
    if (n.drawn > 0.01 && t < 1.25) w.near.put(s.from, t < -0.3 ? n.drawn : 0, n.open * k, n.there * k, f.open, light, day, w.seed, ((turn % 1) + 1) % 1, this.t); else w.near.sheet.mesh.visible = false;
    if (f.drawn > 0.01 && t < UNDER_S + 2.45) w.far.put(s.to, 0, f.open * k, f.there * k, Math.max(n.open, 0.55 * f.open), light, day, w.seed + 0.41, 0, this.t); else w.far.sheet.mesh.visible = false;
    const v = river(t);
    w.river.put(v.from, v.to, v.wide, v.there * k, light, day, this.t);
    // No plant stands in the water; those beside the river bow as it comes by.
    if (n.open > 0.02) this.hollows.push({ at: s.from, r: n.open * k * this.radius });
    if (f.open > 0.02) this.hollows.push({ at: s.to, r: f.open * k * this.radius });
    const L = w.river.length;
    if (v.there > 0.02 && L > 1) {
      this.ways.push({ side: w.river.side.value as THREE.Vector3, a: s.from.clone().normalize(), from: v.from * L, to: v.to * L, half: v.wide * 1.5, long: L });
      const head = THREE.MathUtils.clamp((t + 0.35) / (UNDER_S + 0.35), 0, 1), at = w.river.point(head, new THREE.Vector3());
      const strong = smooth(-0.35, -0.1, t) * (1 - smooth(UNDER_S - 0.1, UNDER_S + 0.35, t));
      if (strong > 0.02) this.blasts.push({ at, crater: 0, burn: 0, front: 1.6, push: 0.9 * strong, bend: 0 });
    }
    // Light from the water on whoever stands over it.
    const g = lookColour(STEP_LOOK.glowColour), lit = lookNum(STEP_LOOK, 'poolLight') * (1 - 0.8 * day);
    const lamp = (at: THREE.Vector3, u: THREE.Vector3, o: number, seed: number, h: number, range: number): void => { if (o > 0.03) fireSrc.push({ x: at.x + u.x * h, y: at.y + u.y * h, z: at.z + u.z * h, r: g.r * o, g: g.g * o, b: g.b * o, range, flicker: 0.06, seed }); };
    lamp(s.from, up, lit * n.open * n.there * k, 9601, 0.7, 13);
    lamp(s.to, up2, lit * f.open * f.there * k, 9602, 0.7, 13);
    if (t > -0.3 && t < UNDER_S + 0.4) { const at = w.river.point(THREE.MathUtils.clamp((t + 0.35) / (UNDER_S + 0.35), 0, 1), new THREE.Vector3()); lamp(at, at.clone().normalize(), lit * 0.8, 9603, 0.9, 12); }

    for (const [i, o] of s.ones.entries()) this.one(w, s, o, i, now, light, n, f);

    // The last drop of each pool falls upward.
    for (const [far, at, u] of [[false, s.from, up], [true, s.to, up2]] as const) {
      const d = lastDrop(t, far), before = lastDrop(was, far);
      if (d !== null && before === null) {
        const x = at.clone().addScaledVector(u, 0.15);
        this.drops.drop(LAST, x, new THREE.Vector3(), u, 11, 1.05, 0.26, 1);
        for (let q = 0; q < 14; q++) this.drops.drop(LAST, x.clone().add(new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4))), new THREE.Vector3(), u, 4 + 6 * Math.random(), 0.9 + 0.5 * Math.random(), 0.05 + 0.05 * Math.random(), 0.9, 0.03 + 0.3 * Math.random());
      }
      if (d !== null) lamp(at.clone().addScaledVector(u, 11 * d ** 3), u, lit * 0.7 * (1 - d), 9604, 0.3, 9);
    }
    return day;
  }

  private one(w: Way, s: StepScene, o: StepOne, i: number, now: (x: number) => boolean, light: number, n: { open: number; there: number }, f: { open: number; there: number }): void {
    const t = s.t, own = ownOf(o.id), size = o.figure?.size ?? 1, b = stepBody(t, own), up = o.a.clone().normalize(), fwd = (o.figure?.fwd ?? s.fwd).clone();
    const shade = (feet: THREE.Vector3, u: THREE.Vector3, dir: THREE.Vector3, x: Partial<Shade>): void => {
      const d = dir.clone().addScaledVector(u, -dir.dot(u));
      if (d.lengthSq() < 1e-6) d.copy(across(u)[0]);
      this.counts.shades++;
      this.shades.put({ man: o.figure?.man ?? true, feet, fwd: d.normalize(), up: u, size, y: 0, reach: 0, stride: -1, bright: 1, seed: own, water: s.from, wide: 0, river: false, ...x });
    };
    const lit = light * lookNum(STEP_LOOK, 'shade');
    // Below them in the first pool, until they meet.
    if (t < divesAt(own) + 0.45) {
      const r = reaches(t, own);
      shade(o.a, up, fwd, { reach: r, y: b.y, bright: lit * n.there * smooth(0.02, 0.4, n.open), wide: n.open * this.radius });
      // Rings: as it reaches up, and as they go through.
      if (now(-1.1 + 0.25 * own)) w.near.ring(o.a, 0.35, this.t);
      if (now(-0.8 + 0.2 * own)) w.near.ring(o.a, 0.5, this.t);
    }
    if (now(divesAt(own) + 0.06)) { w.near.ring(o.a, 1, this.t); this.drops.splash(o.a, size, Math.round(lookNum(STEP_LOOK, 'dropsIn'))); }
    if (!o.b) return;
    const end = o.b, up2 = end.clone().normalize();
    // Running in the river.
    const u0 = (t - divesAt(own) - 0.2) / (leapsAt(own) - divesAt(own) - 0.1), run = u0 > 0 ? u0 ** (0.6 + 0.9 * ownOf(o.id * 7 + 3)) : 0;
    if (run > 0 && run < 1 && w.river.length > 6) {
      const side = ((i * 0.618) % 1) * 2 - 1, at = w.river.point(run, new THREE.Vector3(), side * 0.85), u = at.clone().normalize();
      shade(this.top(at, 0.08), u, w.river.way(u), { stride: (t + 2) * 2.6 + own, bright: lit * smooth(0, 0.12, run) * smooth(1, 0.88, run), river: true, water: w.river.side.value as THREE.Vector3, wide: 1.4, sway: swayAt(run * w.river.length, w.river.length) });
    }
    if (now(leapsAt(own) + 0.2)) { w.far.ring(end, 1, this.t); this.drops.splash(end, size * 1.15, Math.round(lookNum(STEP_LOOK, 'dropsOut'))); }
    if (now(landsAt(own))) {
      w.far.ring(end, 0.9, this.t);
      const [a1, a2] = across(up2);
      for (let q = 0; q < 12; q++) { const a = Math.random() * 6.283, d = a1.clone().multiplyScalar(Math.cos(a)).addScaledVector(a2, Math.sin(a)); this.drops.drop(HANG, end.clone().addScaledVector(d, 0.3 * size), d.multiplyScalar(0.5 + Math.random() * 0.8), up2, 0.15 + 0.4 * Math.random(), 0.55 + 0.25 * Math.random(), 0.03 + 0.03 * Math.random()); }
    }
    // Starlight runs off them like water.
    const since = t - leapsAt(own) - 0.2;
    if (since > 0 && since < 1.6) {
      const x = o.now ?? end, many = lookNum(STEP_LOOK, 'runs') * (1 - since / 1.6) / 60;
      for (let q = many; q > 0; q--) if (Math.random() < q) {
        const h = (0.35 + 1.35 * Math.random()) * size + b.y;
        if (h > 0.15) this.drops.drop(RUN, x.clone().addScaledVector(up2, h).add(new THREE.Vector3(rnd(0.24), rnd(0.24), rnd(0.24))), new THREE.Vector3(rnd(0.12), rnd(0.12), rnd(0.12)), up2, h, Math.sqrt((2 * h) / 9.8) + 0.12, 0.022 + 0.028 * Math.random(), 0.95);
      }
    }
    if (t > leapsAt(own) && f.open > 0.05) shade(end, up2, fwd, { y: b.y, reach: 1 - smooth(leapsAt(own) + 0.3, landsAt(own) + 0.2, t), bright: lit * f.there * smooth(0.02, 0.3, f.open), wide: f.open * this.radius });
    // Wet, glittering footprints.
    if (o.now && t > landsAt(own)) {
      const p = w.steps.get(o.id);
      if (!p) { w.steps.set(o.id, { at: o.now.clone(), foot: 1 }); this.prints.press(o.now, fwd, 1, 0.4 * size); this.prints.press(o.now, fwd, -1, 0.4 * size); } else if (p.at.distanceTo(o.now) > 0.62) { this.prints.press(o.now, o.now.clone().sub(p.at), (p.foot = -p.foot), 0.4 * size); p.at.copy(o.now); }
    }
  }
}
export { STEP_GONE };
