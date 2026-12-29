/**
 * Step 12a: casting as the player does it. With your Spiritcaller selected the spell bar shows; a button or its key
 * (Q W E R) starts aiming: the targeting ghost follows the cursor and a left-click casts there (she walks into range
 * first, then casts). Right-click or Esc stops aiming; right-click a button switches its charging. Not aiming,
 * a right-click is an order (orders.ts). Debug (` on): K fills your tribe's spells (Shift+K every tribe).
 */
import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { CALLER, ALIVE } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';
import { LAND, SPELLS, SPELL_GATHER, SPELL_SUN, SPELL_FEATHER, SPELL_GATE, SPELL_DRAKE, SPELL_STEP, SPELL_BIND, SPELL_BOLT, SPELL_SWARM, SPELL_WIND, MAGIC, SPELL_CALL, SPELL_HOST, SPELL_MIRROR, SPELL_TRANCE, SPELL_EMBERS, SPELL_HOWL, SPELL_SICK, SPELL_SPEAR, SPELL_FEVER, SPELL_HAVEN, SPELL_HUSH, SPELL_MEND, SPELL_SWIFT, SPELL_VEIL, SPELL_WARD, SPELL_BRIDGE, SPELL_COUNT, SPELL_HUNGER, SPELL_LEVEL, SPELL_MIRE, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_STAR, SPELL_TIDE, SPELL_WALL, SPELL_WILD, Spells } from '../sim/spells';
import type { GameCamera } from '../render/camera';
import { aimText, lastsLonger } from '../sim/spellNature';
import { GHOST_LAVA, GHOST_OK, SpellGhost } from '../render/spellGhost';

/** Step 102: her reach: pale, and amber when the aim is past it (she will walk closer first). */
const REACH = new THREE.Color(0.95, 0.92, 0.8);
const REACH_FAR = new THREE.Color(1.0, 0.62, 0.2);
/** Step 158: the ring round a spell the ground (or a thunderstorm) makes stronger. */
const GHOST_BONUS = new THREE.Color(1.0, 0.78, 0.3);
const GHOST_WATER = new THREE.Color(0.35, 0.65, 1.0);
const GHOST_LEAF = new THREE.Color(0.45, 0.9, 0.3);
/** Batch 2: each blessing's ring colour (shared with the view's zone rings). */
export const BLESS_COLOURS: Readonly<Record<number, THREE.Color>> = {
  [SPELL_FEVER]: new THREE.Color(1.0, 0.32, 0.18),
  [SPELL_WARD]: new THREE.Color(0.55, 0.85, 1.0),
  [SPELL_VEIL]: new THREE.Color(0.8, 0.85, 0.9),
  [SPELL_SWIFT]: new THREE.Color(0.75, 1.0, 0.85),
  [SPELL_MEND]: new THREE.Color(0.45, 1.0, 0.55),
  [SPELL_HAVEN]: new THREE.Color(1.0, 0.85, 0.45),
  [SPELL_HUSH]: new THREE.Color(0.6, 0.4, 0.95),
  [SPELL_SPEAR]: new THREE.Color(0.7, 0.85, 1.0),
  [SPELL_EMBERS]: new THREE.Color(1.0, 0.45, 0.15),
  [SPELL_SICK]: new THREE.Color(0.75, 0.9, 0.2),
  [SPELL_HOWL]: new THREE.Color(0.9, 0.15, 0.2),
  [SPELL_CALL]: new THREE.Color(1.0, 0.9, 0.5),
  [SPELL_TRANCE]: new THREE.Color(0.8, 0.45, 1.0),
  [SPELL_MIRROR]: new THREE.Color(0.5, 0.8, 1.0),
  [SPELL_BIND]: new THREE.Color(1.0, 0.45, 0.8),
  [SPELL_HOST]: new THREE.Color(0.45, 0.6, 1.0),
  [SPELL_STEP]: new THREE.Color(0.3, 1.0, 0.95),
  [SPELL_GATE]: new THREE.Color(0.3, 0.9, 1.0),
  [SPELL_FEATHER]: new THREE.Color(0.95, 0.95, 1.0),
  [SPELL_DRAKE]: new THREE.Color(0.65, 0.35, 1.0),
  [SPELL_GATHER]: new THREE.Color(0.9, 0.2, 0.2),
  [SPELL_SUN]: new THREE.Color(0.3, 0.25, 0.4),
};
const BLESS_CM: Readonly<Record<number, number>> = {
  [SPELL_FEVER]: LAND.fever.radiusCm, [SPELL_WARD]: LAND.ward.radiusCm, [SPELL_VEIL]: LAND.veil.radiusCm, [SPELL_SWIFT]: LAND.swift.radiusCm,
  [SPELL_MEND]: LAND.mend.radiusCm, [SPELL_HAVEN]: LAND.haven.radiusCm, [SPELL_HUSH]: LAND.hush.radiusCm,
  [SPELL_SPEAR]: LAND.spear.pickCm, [SPELL_EMBERS]: LAND.embers.radiusCm, [SPELL_SICK]: LAND.sick.radiusCm, [SPELL_HOWL]: LAND.howl.radiusCm,
  [SPELL_CALL]: LAND.call.radiusCm, [SPELL_TRANCE]: LAND.trance.radiusCm, [SPELL_MIRROR]: 150, [SPELL_BIND]: LAND.bind.pickCm, [SPELL_HOST]: 400,
  [SPELL_STEP]: LAND.step.takeCm, [SPELL_GATE]: LAND.gate.ringCm, [SPELL_FEATHER]: LAND.feather.radiusCm, [SPELL_DRAKE]: LAND.drake.knotCm,
  [SPELL_GATHER]: 300, [SPELL_SUN]: 300,
};
import { R } from '../render/terrainMath';
import { SpellBar, SPELL_KEYS, spellKey } from '../ui/spellBar';
import { budget } from '../ui/budget';
import type { Unit } from '../sim/units';
import type { Hud } from '../ui/hud';
import { PLAYER_VILLAGE } from './orders';

export class SpellInput {
  readonly bar: SpellBar;
  /** The spell being aimed (-1 none). */
  aiming = -1;
  private readonly pointer = { x: -1, y: -1 };
  private fan: THREE.Vector3[] = [];
  private fanAt = new THREE.Vector3(1e9, 0, 0);
  private fanT = 0;
  /** Step 158: what the spell aimed gains where it is aimed, in words beside the cursor. */
  private readonly bonus = document.createElement('div');
  private readonly _v = new THREE.Vector3();

  constructor(
    private readonly world: World,
    private readonly cam: GameCamera,
    private readonly selected: Set<number>,
    private readonly ghost: SpellGhost,
    private readonly hud: Hud,
    private readonly debug: () => boolean,
    /** Step 152: the enemy under a screen point (a Spirit Bolt follows it), or null. */
    private readonly enemyAt: (x: number, y: number) => Unit | null = () => null,
  ) {
    // Step 31: her picture, the mana orb and the spell stones, in the left panel.
    this.bar = new SpellBar({
      pick: (s) => this.pickFromBar(s),
      toggle: (s) => this.toggle(s),
      pray: (by) => this.pray(by),
    });
    hud.mountSpells(this.bar.spirit, this.bar.el);
    this.bonus.className = 'spell-aim-bonus';
    this.bonus.style.display = 'none';
    document.body.append(this.bonus);
    const taken = cam.keyTaken;
    // The number row is the spells' while she is selected.
    cam.keyTaken = (code) => ((SPELL_KEYS as readonly string[]).includes(code) && this.caster() !== null) || taken(code);
    window.addEventListener('pointermove', (e) => {
      // (Step 194: over a panel nothing on the ground behind it is pointed at.)
      this.pointer.x = e.target instanceof HTMLCanvasElement ? e.clientX : -1;
      this.pointer.y = e.clientY;
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  /** Your Spiritcaller, if she is selected (alive). */
  caster(): number | null {
    for (const u of this.world.units.list) if (u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE && this.selected.has(u.id)) return u.id;
    return null;
  }

  /** Step 31: your Spiritcaller, alive (selected or not). */
  private her_(): Unit | undefined {
    return this.world.units.list.find((u) => u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE);
  }

  /** Her banner (step 194; her medallion until then): selects her alone; clicked again (or a double-click) the camera flies to her. Gone: to the Spirit Circle. */
  her(double: boolean): void {
    const me = this.her_();
    if (!me) {
      const c = this.world.units.circleCentreOf(PLAYER_VILLAGE);
      if (c) this.cam.rig.flyTo(this._v.set(c[0], c[1], c[2]).normalize().clone());
      return;
    }
    const again = this.selected.size === 1 && this.selected.has(me.id);
    this.selected.clear();
    this.selected.add(me.id);
    if (again || double) this.cam.rig.flyTo(this._v.set(me.p[0], me.p[1], me.p[2]).normalize().clone());
  }

  /**
   * Step 31: a tablet clicked. She is selected first if she isn't (so the player never has to find her). A spell with
   * a charge (or unlimited) is aimed; one with none that is switched off is switched on; else nothing to aim yet.
   */
  pickFromBar(s: number): void {
    const T = this.world.units.spells.tribes[PLAYER_VILLAGE];
    if (!T) return;
    if (T.charges[s] <= 0 && !T.unlimited) {
      if (!T.on[s]) this.toggle(s);
      return;
    }
    const me = this.her_();
    if (!me) return;
    if (this.caster() === null) {
      this.selected.clear();
      this.selected.add(me.id);
    }
    this.aim(s);
  }

  aim(s: number): void {
    if (this.caster() === null) return;
    this.aiming = this.aiming === s ? -1 : s;
  }

  toggle(s: number): void {
    const T = this.world.units.spells.tribes[PLAYER_VILLAGE];
    if (T) this.world.issue({ kind: 'spellCharge', village: PLAYER_VILLAGE, spell: s, on: !T.on[s] });
  }

  /** Step 208: more or fewer Kin kept at prayer: from as many as pray now, or were asked for (just now, if the button was pressed again before the rules took it). */
  pray(by: number): void {
    const U = this.world.units, now = performance.now();
    const from = now - this.prayAt < 1500 ? this.prayWant : Math.max(U.prayersOf(PLAYER_VILLAGE).length, U.prayers[PLAYER_VILLAGE] ?? 0);
    this.prayWant = Math.max(0, from + by);
    this.prayAt = now;
    this.world.issue({ kind: 'prayers', village: PLAYER_VILLAGE, count: this.prayWant });
  }
  private prayWant = 0;
  private prayAt = -1e9;
  /** Kin at prayer, counted once a tick. */
  private praying = 0;
  private prayTick = -1;

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (e.code === 'KeyK' && this.debug() && !e.repeat) {
      for (let v = 0; v < this.world.units.spells.tribes.length; v++) if (e.shiftKey || v === PLAYER_VILLAGE) this.world.issue({ kind: 'fillSpells', village: v });
      return;
    }
    if (e.code === 'Escape' && this.aiming >= 0) {
      this.aiming = -1;
      e.stopPropagation();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    const k = (SPELL_KEYS as readonly string[]).indexOf(spellKey(e.code, e.shiftKey));
    const s = k >= 0 ? this.bar.spellAt(k) : -1;
    if (s >= 0 && this.caster() !== null) this.aim(s);
  }

  /** A left-click while aiming: cast at the ground there. Returns true if it was taken. */
  click(x: number, y: number): boolean {
    const id = this.caster();
    if (this.aiming < 0 || id === null) return false;
    const foe = this.aiming === SPELL_BOLT ? this.enemyAt(x, y) : null;
    if (foe) {
      this.world.issue({ kind: 'cast', id, spell: this.aiming, target: [foe.p[0], foe.p[1], foe.p[2]], unit: foe.id });
      this.aiming = -1;
      return true;
    }
    const g = this.cam.screenToGround(x, y);
    if (!g) return true;
    const d = g.clone().normalize().multiplyScalar(SPHERE_UNITS);
    this.world.issue({ kind: 'cast', id, spell: this.aiming, target: [Math.round(d.x), Math.round(d.y), Math.round(d.z)] });
    this.aiming = -1;
    return true;
  }

  /** A right-click while aiming: puts the spell away (step 133: her other orders are given with everyone's, in orders.ts). */
  stopAiming(): void {
    this.aiming = -1;
  }

  private previewKey = '';
  private previewT = 0;
  private lastFrame = 0;
  /** Step 47: Spells.shape (the rules' own) for this aim, shown by the ghost's LandPreview. */
  private landPreview(s: number, from: readonly number[], at: THREE.Vector3, now: number): void {
    const W = this.world, gph = W.units.graph;
    const toS = (v: readonly number[] | THREE.Vector3): [number, number, number] => {
      const d = (v instanceof THREE.Vector3 ? v.clone() : new THREE.Vector3(v[0], v[1], v[2])).normalize().multiplyScalar(SPHERE_UNITS);
      return [Math.round(d.x), Math.round(d.y), Math.round(d.z)];
    };
    const aim = toS(at);
    const c = gph.nearest(aim, gph.locate(aim));
    const H = (p: number): number => W.terrain.heights[gph.face[p]][gph.idx[p]];
    const key = `${s}:${c}:${s === SPELL_BRIDGE ? gph.nearest(from, gph.locate(from)) : 0}:${W.units.spells.morphs.length}`;
    this.ghost.land.tick(Math.min(0.1, Math.max(0, (now - this.lastFrame) / 1000)));
    this.lastFrame = now;
    if (key === this.previewKey && now - this.previewT < 1000) {
      this.ghost.land.group.visible = true;
      return;
    }
    if (now - this.previewT < 80 && this.previewKey) return;
    this.previewKey = key;
    this.previewT = now;
    const sh = Spells.shape(gph, H, s, toS(from), aim, 0, (p) => W.units.spells.riftMark[p] === 1, W.units.strengthAt(s, aim));
    this.ghost.land.show(gph, sh.pts, sh.h1, H, 1, s === SPELL_HUNGER);
  }

  /** Step 158: how far round its target a spell works (m, before the ground's help), for the gold ring. */
  private reachOf(s: number): number {
    const cm = s === SPELL_HUNGER ? LAND.hunger.radiusCm : s === SPELL_MOUNTAIN ? LAND.mountain.radiusCm : s === SPELL_QUAKE ? LAND.quake.radiusCm : s === SPELL_SWARM ? MAGIC.swarm.radiusCm : s === SPELL_WIND ? MAGIC.wind.pullCm : BLESS_CM[s] ?? 300;
    return cm / 100;
  }

  /** Per frame: the spell stones with the mana, and the ghost. */
  update(now: number): void {
    const S = this.world.units.spells;
    const T = S.tribes[PLAYER_VILLAGE];
    if (!T) return;
    const id = this.caster();
    if (id === null) this.aiming = -1;
    budget.measure('Spirit console', () => {
      if (this.prayTick !== this.world.tick) {
        this.prayTick = this.world.tick;
        this.praying = this.world.units.prayersOf(PLAYER_VILLAGE).length;
      }
      this.bar.update(T, this.aiming, this.praying, this.world.units.prayers[PLAYER_VILLAGE] ?? 0);
      this.hud.setSpells(this.bar.ready, id !== null);
    });
    this.bonus.style.display = 'none';
    if (this.aiming < 0 || id === null || this.pointer.x < 0) {
      this.ghost.hide();
      return;
    }
    const g = this.cam.screenToGround(this.pointer.x, this.pointer.y);
    if (!g) {
      this.ghost.hide();
      return;
    }
    const me = this.world.units.byId(id)!;
    const from = this._v.set(me.p[0], me.p[1], me.p[2]).normalize().multiplyScalar(R).clone();
    const at = g.clone();
    this.ghost.begin();
    const s = this.aiming;
    // Step 158: how strong it is on the ground there (per cent), said beside the cursor.
    const spot = at.clone().normalize().multiplyScalar(SPHERE_UNITS), aim = [Math.round(spot.x), Math.round(spot.y), Math.round(spot.z)];
    const U = this.world.units, pct = U.strengthAt(s, aim), wide = lastsLonger(s) ? 1 : pct / 100;
    const words = aimText(s, U.terrainOf(aim), s === SPELL_SPEAR ? U.skyAt(aim) : 0);
    if (words) {
      this.bonus.textContent = words;
      this.bonus.style.display = '';
      this.bonus.style.left = `${this.pointer.x + 22}px`;
      this.bonus.style.top = `${this.pointer.y + 18}px`;
    }
    // Step 102: how far she reaches from where she stands (past it she walks closer first).
    const reach = this.world.units.spellRangeCm(me, s) / 100;
    const near = from.clone().normalize().angleTo(at.clone().normalize()) * R <= reach;
    this.ghost.ring(from, reach - 0.22, reach + 0.22, near ? REACH : REACH_FAR, 0.6, 0.6, 128);
    this.ghost.ring(from, reach - 3, reach - 0.22, near ? REACH : REACH_FAR, 0, 0.13, 128);
    // Step 47: the land as the spell will leave it (a ghostly surface), worked out again when the aim moves.
    if (s === SPELL_LEVEL || s === SPELL_BRIDGE || s === SPELL_HUNGER) this.landPreview(s, me.p, at, now);
    else this.ghost.land.hide();
    if (s === SPELL_BRIDGE) {
      // From where she will stand: at the edge of her reach if the target is beyond it she walks closer first.
      this.ghost.ribbon(from, at, LAND.bridge.halfWidthCm / 100, SPELLS[s].rangeCm / 100, 0.55);
    } else if (s === SPELL_LEVEL) {
      const r = LAND.level.radiusCm / 100, e = LAND.level.edgeCm / 100;
      this.ghost.ring(at, 0, r, GHOST_OK, 0.12, 0.16);
      this.ghost.ring(at, r - 0.25, r + 0.25, GHOST_OK, 0.7, 0.7);
      this.ghost.ring(at, r, r + e, GHOST_OK, 0.18, 0);
    } else if (s === SPELL_HUNGER) {
      const r = (LAND.hunger.radiusCm / 100) * wide, b = LAND.hunger.beachCm / 100;
      this.ghost.ring(at, 0, (LAND.hunger.coreCm / 100) * wide, GHOST_OK, 0.22, 0.18);
      this.ghost.ring(at, r - 0.3, r + 0.3, GHOST_OK, 0.75, 0.75);
      this.ghost.ring(at, r + b - 0.15, r + b + 0.15, GHOST_OK, 0.35, 0.35);
    } else if (s === SPELL_MOUNTAIN) {
      const r = LAND.mountain.radiusCm / 100;
      this.ghost.ring(at, r - 0.3, r + 0.3, GHOST_OK, 0.75, 0.75);
      this.ghost.ring(at, LAND.mountain.craterCm / 100 - 0.2, LAND.mountain.craterCm / 100 + 0.2, GHOST_LAVA, 0.8, 0.8);
      this.ghost.ring(at, 0, r, GHOST_OK, 0.06, 0.1);
      // The lava fan: worked out again when the aim moved a metre (at most 4 times a second).
      if (at.distanceTo(this.fanAt) > 1 && now - this.fanT > 250) {
        this.fanT = now;
        this.fanAt.copy(at);
        const W = this.world;
        const gph = W.units.graph;
        const H = (p: number): number => W.terrain.heights[gph.face[p]][gph.idx[p]];
        const d = at.clone().normalize().multiplyScalar(SPHERE_UNITS);
        const cells = Spells.lavaPreview(gph, H, [Math.round(d.x), Math.round(d.y), Math.round(d.z)], pct);
        this.fan = cells.map((p) => new THREE.Vector3(gph.pos[p * 3], gph.pos[p * 3 + 1], gph.pos[p * 3 + 2]).normalize().multiplyScalar(R));
      }
      this.ghost.dots(this.fan, 2.6, GHOST_LAVA, 0.45);
    } else if (s === SPELL_QUAKE) {
      const r = (LAND.quake.radiusCm / 100) * wide, k = (LAND.quake.knockCm / 100) * wide;
      this.ghost.ring(at, 0, r, GHOST_LAVA, 0.14, 0.04);
      this.ghost.ring(at, r - 0.3, r + 0.3, GHOST_LAVA, 0.75, 0.75);
      this.ghost.ring(at, k - 0.12, k + 0.12, GHOST_OK, 0.4, 0.4);
    } else if (s === SPELL_MIRE) {
      const r = LAND.mire.radiusCm / 100;
      this.ghost.ring(at, 0, r, GHOST_OK, 0.22, 0.1);
      this.ghost.ring(at, r - 0.25, r + 0.25, GHOST_OK, 0.75, 0.75);
    } else if (s === SPELL_WALL) {
      // Across her line of sight at the target (from where she stands now; she casts from the edge of her reach).
      const toS = (v: THREE.Vector3): [number, number, number] => {
        const d = v.clone().normalize().multiplyScalar(SPHERE_UNITS);
        return [Math.round(d.x), Math.round(d.y), Math.round(d.z)];
      };
      const [a, b] = Spells.wallEnds(toS(from), toS(at));
      const A = new THREE.Vector3(...a).normalize().multiplyScalar(R), B = new THREE.Vector3(...b).normalize().multiplyScalar(R);
      this.ghost.ribbon(A, B, LAND.wall.coreCm / 100, 1e9, 0.6);
    } else if (s === SPELL_TIDE) {
      const r = LAND.tide.radiusCm / 100, k = LAND.tide.waveCm / 100;
      this.ghost.ring(at, 0, r, GHOST_WATER, 0.16, 0.05);
      this.ghost.ring(at, r - 0.25, r + 0.25, GHOST_WATER, 0.7, 0.7);
      this.ghost.ring(at, k - 0.15, k + 0.15, GHOST_OK, 0.45, 0.45);
    } else if (s === SPELL_WILD) {
      const r = LAND.wild.radiusCm / 100;
      this.ghost.ring(at, 0, r, GHOST_LEAF, 0.2, 0.08);
      this.ghost.ring(at, r - 0.25, r + 0.25, GHOST_LEAF, 0.75, 0.75);
    } else if (s === SPELL_STAR) {
      const S = LAND.star;
      this.ghost.ring(at, 0, S.killCm / 100, GHOST_LAVA, 0.22, 0.12);
      this.ghost.ring(at, S.radiusCm / 100 - 0.2, S.radiusCm / 100 + 0.2, GHOST_LAVA, 0.8, 0.8);
      this.ghost.ring(at, S.hurtCm / 100 - 0.15, S.hurtCm / 100 + 0.15, GHOST_OK, 0.4, 0.4);
    } else if (BLESS_CM[s] !== undefined) {
      const r = (BLESS_CM[s] / 100) * wide, c = BLESS_COLOURS[s];
      this.ghost.ring(at, 0, r, c, 0.16, 0.06);
      this.ghost.ring(at, r - 0.2, r + 0.2, c, 0.75, 0.75);
    } else if (s === SPELL_BOLT || s === SPELL_SWARM) {
      const r = ((s === SPELL_BOLT ? MAGIC.bolt.radiusCm : MAGIC.swarm.radiusCm) / 100) * wide;
      this.ghost.ring(at, 0, r, GHOST_LAVA, 0.2, 0.1);
      this.ghost.ring(at, r - 0.2, r + 0.2, GHOST_LAVA, 0.75, 0.75);
    } else if (s === SPELL_WIND) {
      // Its path: from the target on, away from her, for the length it travels.
      const len = ((MAGIC.wind.speedCm * MAGIC.wind.ticks) / 100) * wide;
      const dir = at.clone().sub(from);
      const end = at.clone().addScaledVector(dir.normalize(), len).normalize().multiplyScalar(R);
      this.ghost.ribbon(at, end, MAGIC.wind.radiusCm / 100, len + 1, 0.45);
    }
    void SPELL_COUNT;
    // Step 158: a gold ring just outside its own.
    if (words) {
      const r = this.reachOf(s) * wide + 0.6;
      this.ghost.ring(at, r - 0.12, r + 0.28, GHOST_BONUS, 0.95, 0.95);
      this.ghost.ring(at, r + 0.28, r + 1.8, GHOST_BONUS, 0.4, 0);
    }
    this.ghost.end();
  }
}
