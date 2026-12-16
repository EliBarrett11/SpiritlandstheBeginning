/**
 * Spell book batch 2: how the blessings look. Every zone's edge glows with motes of its colour; a Spirit Ward is a
 * faint dome; Mending Rain falls as soft green drops; Spirit Haven sends up golden motes; a Hush darkens with violet
 * smoke. People carrying a blessing show it: War Fever red embers, Swift Wind pale streaks at the feet, Mist Veil a
 * grey mist round them. A spell or fireball that breaks on a ward flashes the dome. All CPU particles through FireFx.
 * Batch 3 (strikes): the Sky Spear's bolt and flash, Ember Rain's burning stones (thrown fireballs from the sky),
 * sickly motes on people with Wasting Fever and dark wisps on panicking ones.
 */
import * as THREE from 'three/webgpu';
import { R } from './terrainMath';
import type { FireFx } from './fire';
import type { FireSource } from './fireLight';
import type { World } from '../sim/world';
import { SPHERE_UNITS } from '../sim/cube';
import { ALIVE, DOWN } from '../sim/units';
import { LAND, SPELL_BIND, SPELL_CALL, SPELL_HOST, SPELL_MIRROR, SPELL_TRANCE, SPELL_FEVER, SPELL_HAVEN, SPELL_HOWL, SPELL_HUSH, SPELL_MEND, SPELL_SICK, SPELL_SWIFT, SPELL_VEIL, SPELL_WARD } from '../sim/spells';

const COL: Record<number, [THREE.Color, THREE.Color]> = {
  [SPELL_FEVER]: [new THREE.Color(3.2, 0.7, 0.25), new THREE.Color(0.5, 0.05, 0.02)],
  [SPELL_WARD]: [new THREE.Color(0.9, 1.8, 2.6), new THREE.Color(0.1, 0.3, 0.6)],
  [SPELL_VEIL]: [new THREE.Color(0.9, 0.95, 1.0), new THREE.Color(0.3, 0.32, 0.35)],
  [SPELL_SWIFT]: [new THREE.Color(1.2, 2.0, 1.5), new THREE.Color(0.1, 0.3, 0.2)],
  [SPELL_MEND]: [new THREE.Color(0.8, 2.4, 1.0), new THREE.Color(0.05, 0.4, 0.1)],
  [SPELL_HAVEN]: [new THREE.Color(2.6, 2.0, 0.8), new THREE.Color(0.5, 0.3, 0.05)],
  [SPELL_HUSH]: [new THREE.Color(1.1, 0.6, 2.2), new THREE.Color(0.15, 0.05, 0.3)],
  [SPELL_SICK]: [new THREE.Color(1.4, 1.8, 0.3), new THREE.Color(0.2, 0.25, 0.02)],
  [SPELL_HOWL]: [new THREE.Color(1.6, 0.2, 0.25), new THREE.Color(0.15, 0.0, 0.02)],
  [SPELL_CALL]: [new THREE.Color(2.4, 2.2, 1.2), new THREE.Color(0.4, 0.3, 0.1)],
  [SPELL_TRANCE]: [new THREE.Color(1.8, 0.8, 2.4), new THREE.Color(0.2, 0.05, 0.3)],
  [SPELL_MIRROR]: [new THREE.Color(0.8, 1.6, 2.4), new THREE.Color(0.05, 0.2, 0.4)],
  [SPELL_BIND]: [new THREE.Color(2.4, 0.9, 1.8), new THREE.Color(0.3, 0.05, 0.2)],
  [SPELL_HOST]: [new THREE.Color(0.7, 1.2, 2.2), new THREE.Color(0.05, 0.1, 0.3)],
};
const SHADE0 = new THREE.Color(0.25, 0.3, 0.4);
const SHADE1 = new THREE.Color(0.12, 0.14, 0.2);
const BOLT0 = new THREE.Color(4, 5, 7);
const BOLT1 = new THREE.Color(0.6, 0.8, 1.6);
const SICK0 = new THREE.Color(0.35, 0.4, 0.12);
const SICK1 = new THREE.Color(0.25, 0.28, 0.1);
const DREAD0 = new THREE.Color(0.06, 0.03, 0.04);
const DREAD1 = new THREE.Color(0.15, 0.1, 0.1);
const MIST0 = new THREE.Color(0.75, 0.78, 0.8);
const MIST1 = new THREE.Color(0.55, 0.58, 0.62);
const HUSH0 = new THREE.Color(0.12, 0.08, 0.18);
const HUSH1 = new THREE.Color(0.25, 0.2, 0.32);
const DOMES = 8;

export class BlessView {
  readonly group = new THREE.Group();
  private readonly domes: THREE.Mesh[] = [];
  private readonly domeMat: THREE.MeshBasicMaterial;
  private breakSeen = -1;
  private spearSeen = 0;
  private stoneSeen = 0;
  private popSeen = -1;
  /** Whose phantoms show their shimmer (the player's village; the other side sees them as real). */
  viewer = 0;
  private readonly bolts: { at: THREE.Vector3; t: number }[] = [];
  private readonly flashes: { at: THREE.Vector3; t: number }[] = [];
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  constructor(private readonly world: World, private readonly fire: FireFx, private readonly ground: (x: number, y: number, z: number) => number) {
    this.domeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.5, 0.8), transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const geo = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    for (let k = 0; k < DOMES; k++) {
      const m = new THREE.Mesh(geo, this.domeMat);
      m.visible = false;
      m.frustumCulled = true;
      m.name = 'spirit-ward';
      this.domes.push(m);
      this.group.add(m);
    }
    this.group.name = 'blessings';
  }

  /** A sphere position on the drawn ground (m), lifted. */
  private onGround(s: readonly number[], out: THREE.Vector3, lift = 0): THREE.Vector3 {
    out.set(s[0], s[1], s[2]).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  /** A random spot within r m of a ground point (on the ground, lifted). */
  private spot(at: THREE.Vector3, r: number, edge: boolean, lift: number, out: THREE.Vector3): THREE.Vector3 {
    const up = this.w.copy(at).normalize();
    const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
    const e2 = up.clone().cross(e1);
    const a = Math.random() * Math.PI * 2, d = edge ? r : Math.sqrt(Math.random()) * r;
    out.copy(at).addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + lift);
  }

  update(dt: number, tick: number, fireSrc: FireSource[]): void {
    const S = this.world.units.spells;
    const fire = this.fire;
    let dome = 0;
    for (const z of S.zones) {
      const at = this.onGround(z.at, new THREE.Vector3());
      const up = at.clone().normalize();
      const rM = (z.r * R) / SPHERE_UNITS;
      const [c0, c1] = COL[z.spell];
      const left = z.until - tick;
      const fade = Math.min(1, left / 20, (tick - z.t0 + 1) / 5);
      // The edge: motes rising slowly round the ring.
      const n = Math.ceil(dt * rM * 6 * fade);
      for (let k = 0; k < n; k++) {
        const p = this.spot(at, rM, true, 0.1, this.v);
        fire.glow(p, up.clone().multiplyScalar(0.4 + Math.random() * 0.4), 0.09, 1.2 + Math.random() * 0.8, c0, c1, 0.2, 0.6);
      }
      if (z.spell === SPELL_WARD && dome < DOMES) {
        const m = this.domes[dome++];
        m.visible = true;
        m.position.copy(at);
        m.quaternion.copy(this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up));
        m.scale.setScalar(rM);
      } else if (z.spell === SPELL_MEND) {
        // Soft drops falling from 8 m.
        const k = Math.ceil(dt * 90 * fade);
        for (let i = 0; i < k; i++) {
          const p = this.spot(at, rM, false, 8, this.v);
          fire.glow(p, up.clone().multiplyScalar(-9), 0.05, 0.85, c0, c1, 0, 0);
        }
      } else if (z.spell === SPELL_HAVEN) {
        const k = Math.ceil(dt * 14 * fade);
        for (let i = 0; i < k; i++) fire.glow(this.spot(at, rM, false, 0.2, this.v), up.clone().multiplyScalar(0.8), 0.07, 2.4, c0, c1, 0.3, 0.5);
        const s = 4 * fade;
        fireSrc.push({ x: at.x + up.x * 3, y: at.y + up.y * 3, z: at.z + up.z * 3, r: 1.0 * s, g: 0.8 * s, b: 0.35 * s, range: rM + 3, flicker: 0.05, seed: z.id });
      } else if (z.spell === SPELL_HUSH) {
        if (Math.random() < dt * 8 * fade) fire.puffs(this.spot(at, rM, false, 0.2, this.v), 1, 0.8, 1.2, 3, HUSH0, HUSH1, 0.15, 0.2);
      }
    }
    for (let k = dome; k < DOMES; k++) this.domes[k].visible = false;
    // People carrying a blessing (the view shows every tribe's: the test range only has the player's).
    for (const u of this.world.units.list) {
      if (u.state !== ALIVE && u.state !== DOWN) continue;
      const fev = u.feverT > tick, sw = u.swiftT > tick, ve = u.veilT > tick, sick = u.sickT > tick, fear = u.fearT > tick;
      const tr = u.tranceT > tick, ph = u.phantomT > 0 && u.village === this.viewer;
      if (!fev && !sw && !ve && !sick && !fear && !tr && !ph) continue;
      const p = this.onGround(u.p, this.v, 0.9);
      const up = this.w.copy(p).normalize();
      if (fev && Math.random() < dt * 10) {
        const [a, b] = COL[SPELL_FEVER];
        fire.glow(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5)), up.clone().multiplyScalar(1.2), 0.035, 0.8, a, b, 0.5, 0.5);
      }
      if (sw && u.speed > 0 && Math.random() < dt * 14) {
        const [a, b] = COL[SPELL_SWIFT];
        const foot = p.clone().addScaledVector(up, -0.8);
        fire.glow(foot, new THREE.Vector3(-u.h[0], -u.h[1], -u.h[2]).normalize().multiplyScalar(2), 0.05, 0.5, a, b, 0, 2);
      }
      if (ve && Math.random() < dt * 5) fire.puffs(p, 1, 0.4, 0.5, 1.6, MIST0, MIST1, 0.1, 0.15);
      if (sick && Math.random() < dt * 4) {
        fire.puffs(p, 1, 0.3, 0.35, 1.8, SICK0, SICK1, 0.05, 0.2);
        const [a, b] = COL[SPELL_SICK];
        fire.glow(p, up.clone().multiplyScalar(0.5), 0.03, 1.2, a, b, 0.1, 0.5);
      }
      if (tr && Math.random() < dt * 8) {
        const [a, b] = COL[SPELL_TRANCE];
        const t = performance.now() / 300 + u.id;
        const q = p.clone().addScaledVector(up, 1.1).add(new THREE.Vector3(Math.cos(t), Math.sin(t), Math.cos(t * 0.7)).multiplyScalar(0.25));
        fire.glow(q, up.clone().multiplyScalar(0.2), 0.04, 0.7, a, b, 0, 1);
      }
      if (ph && Math.random() < dt * 10) {
        const [a, b] = COL[SPELL_HOST];
        fire.glow(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 0.6)), up.clone().multiplyScalar(0.3), 0.03, 0.9, a, b, 0.2, 0.8);
      }
      if (fear && Math.random() < dt * 6) fire.puffs(p.clone().addScaledVector(up, 0.6), 1, 0.25, 0.3, 0.9, DREAD0, DREAD1, 0.3, 0.6);
    }
    // Sky Spear: a jagged bolt from high up to where it struck, a blinding flash, sparks and a small fire.
    for (const sp of S.spears) {
      if (sp.id <= this.spearSeen) continue;
      this.spearSeen = sp.id;
      const at = this.onGround(sp.at, new THREE.Vector3(), 0.2);
      const up = at.clone().normalize();
      const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
      const e2 = up.clone().cross(e1);
      const top = 70;
      let x = 0, y = 0;
      for (let h = top; h > 0; h -= 0.35) {
        x += (Math.random() - 0.5) * 0.9;
        y += (Math.random() - 0.5) * 0.9;
        const k = h / top;
        const q = at.clone().addScaledVector(up, h).addScaledVector(e1, x * k).addScaledVector(e2, y * k);
        fire.glow(q, new THREE.Vector3(), 0.16, 0.22 + Math.random() * 0.1, BOLT0, BOLT1, 0, 0);
      }
      fire.sparks(at, 50, 9, 1.2);
      fire.blaze(at, 3, 0.7);
      this.bolts.push({ at, t: 0 });
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t += dt;
      if (b.t > 0.4) {
        this.bolts.splice(i, 1);
        continue;
      }
      const s = 160 * (1 - b.t / 0.4) * (b.t < 0.08 || b.t > 0.16 ? 1 : 0.3);
      const up = b.at.clone().normalize();
      fireSrc.push({ x: b.at.x + up.x * 4, y: b.at.y + up.y * 4, z: b.at.z + up.z * 4, r: 0.6 * s, g: 0.75 * s, b: 1.0 * s, range: 40, flicker: 0, seed: i + 31 });
    }
    // Ember Rain: each stone is a burning ball thrown from high up and to the side, landing when the rules say.
    const fall = LAND.embers.fallTicks / 10;
    for (const st of S.stones) {
      if (st.id <= this.stoneSeen) continue;
      this.stoneSeen = st.id;
      const to = this.onGround(st.at, new THREE.Vector3(), 0.1);
      const up = to.clone().normalize();
      const e1 = new THREE.Vector3(0, 1, 0).cross(up).normalize();
      fire.throw(to.clone().addScaledVector(up, 40).addScaledVector(e1, 14), to, fall);
    }
    // A phantom gone: a puff of grey-blue smoke and a few motes.
    for (const pp of this.world.units.pops) {
      if (pp.at <= this.popSeen) continue;
      const at = this.onGround(pp.p, new THREE.Vector3(), 0.9);
      fire.puffs(at, 8, 0.4, 0.6, 1.4, SHADE0, SHADE1, 0.4, 0.6);
      const [a, b] = COL[SPELL_HOST];
      for (let i = 0; i < 16; i++) fire.glow(at, new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(3), 0.04, 0.8, a, b, 0.5, 1.5);
    }
    const pops = this.world.units.pops;
    if (pops.length) this.popSeen = Math.max(this.popSeen, pops[pops.length - 1].at);
    // Breaks on a ward: a bright flash.
    for (const b of S.breaks) {
      if (b.tick <= this.breakSeen) continue;
      this.breakSeen = b.tick;
      const at = this.onGround(b.at, new THREE.Vector3(), 0.6);
      this.flashes.push({ at, t: 0 });
      const [c0, c1] = COL[SPELL_WARD];
      const up = at.clone().normalize();
      for (let i = 0; i < 30; i++) {
        const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(8).addScaledVector(up, 2);
        fire.glow(at, v, 0.05, 0.6 + Math.random() * 0.4, c0, c1, -4, 1.2);
      }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      if (f.t > 0.5) {
        this.flashes.splice(i, 1);
        continue;
      }
      const s = 30 * (1 - f.t / 0.5);
      fireSrc.push({ x: f.at.x, y: f.at.y, z: f.at.z, r: 0.4 * s, g: 0.8 * s, b: 1.2 * s, range: 10, flicker: 0, seed: i });
    }
    this.domeMat.opacity = 0.1 + 0.03 * Math.sin(tick * 0.3);
  }
}
