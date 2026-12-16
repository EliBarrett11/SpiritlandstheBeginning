/**
 * Step 12a: casting as the player does it. With your Spiritcaller selected the spell bar shows; a button or its key
 * (Q W E R) starts aiming: the targeting ghost follows the cursor and a left-click casts there (she walks into range
 * first, then casts). Right-click or Esc stops aiming; right-click a button switches its charging. Right-click the
 * ground with her selected (not aiming) moves her. Debug (` on): K fills your tribe's spells (Shift+K every tribe).
 */
import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { CALLER, ALIVE } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';
import { LAND, SPELLS, SPELL_BRIDGE, SPELL_COUNT, SPELL_HUNGER, SPELL_LEVEL, SPELL_MIRE, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_BOLT, SPELL_SWARM, SPELL_WIND, MAGIC, Spells } from '../sim/spells';
import type { GameCamera } from '../render/camera';
import { GHOST_LAVA, GHOST_OK, SpellGhost } from '../render/spellGhost';
import { R } from '../render/terrainMath';
import { SpellBar, SPELL_KEYS } from '../ui/spellBar';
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
  private readonly _v = new THREE.Vector3();
  /** Step 16a: the vessel under a screen point (0 none); main sets it. */
  vesselAt: (x: number, y: number) => number = () => 0;

  constructor(
    private readonly world: World,
    private readonly cam: GameCamera,
    private readonly selected: Set<number>,
    private readonly ghost: SpellGhost,
    private readonly hud: Hud,
    private readonly debug: () => boolean,
  ) {
    this.bar = new SpellBar({
      pick: (s) => this.aim(s),
      toggle: (s) => this.toggle(s),
    });
    const taken = cam.keyTaken;
    // Q W E R T Y U I O are the spells while she is selected (Q E: the camera's turn keys otherwise; T Y: the clock).
    cam.keyTaken = (code) => ((SPELL_KEYS as readonly string[]).includes(code) && this.caster() !== null) || taken(code);
    window.addEventListener('pointermove', (e) => {
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  /** Your Spiritcaller, if she is selected (alive). */
  caster(): number | null {
    for (const u of this.world.units.list) if (u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE && this.selected.has(u.id)) return u.id;
    return null;
  }

  aim(s: number): void {
    if (this.caster() === null) return;
    this.aiming = this.aiming === s ? -1 : s;
  }

  toggle(s: number): void {
    const T = this.world.units.spells.tribes[PLAYER_VILLAGE];
    if (T) this.world.issue({ kind: 'spellCharge', village: PLAYER_VILLAGE, spell: s, on: !T.on[s] });
  }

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
    const s = (SPELL_KEYS as readonly string[]).indexOf(e.code);
    if (s >= 0 && this.caster() !== null) this.aim(s);
  }

  /** A left-click while aiming: cast at the ground there. Returns true if it was taken. */
  click(x: number, y: number): boolean {
    const id = this.caster();
    if (this.aiming < 0 || id === null) return false;
    const g = this.cam.screenToGround(x, y);
    if (!g) return true;
    const d = g.clone().normalize().multiplyScalar(SPHERE_UNITS);
    this.world.issue({ kind: 'cast', id, spell: this.aiming, target: [Math.round(d.x), Math.round(d.y), Math.round(d.z)] });
    this.aiming = -1;
    return true;
  }

  /** A right-click: stops aiming, or moves her. Returns true if it was taken. */
  rightClick(x: number, y: number): boolean {
    if (this.aiming >= 0) {
      this.aiming = -1;
      return true;
    }
    const id = this.caster();
    if (id === null) return false;
    // Step 16a: a vessel clicked: she climbs in. In one, a right-click steers it.
    const me = this.world.units.byId(id);
    const vAt = this.vesselAt(x, y);
    if (me && !me.vessel && vAt > 0) {
      this.world.issue({ kind: 'board', ids: [id], vessel: vAt });
      return true;
    }
    const g = this.cam.screenToGround(x, y);
    if (!g) return true;
    const d = g.clone().normalize().multiplyScalar(SPHERE_UNITS);
    const target: [number, number, number] = [Math.round(d.x), Math.round(d.y), Math.round(d.z)];
    if (me?.vessel) this.world.issue({ kind: 'sail', village: PLAYER_VILLAGE, vessel: me.vessel, target });
    else this.world.issue({ kind: 'moveUnits', ids: [id], target });
    return true;
  }

  /** Per frame: the bar, mana in the top bar, and the ghost. */
  update(now: number): void {
    const S = this.world.units.spells;
    const T = S.tribes[PLAYER_VILLAGE];
    if (!T) return;
    const id = this.caster();
    if (id === null) this.aiming = -1;
    this.bar.show(id !== null);
    this.bar.update(T, this.aiming);
    let charging = 0;
    for (let s = 0; s < SPELL_COUNT; s++) if (T.on[s] && T.charges[s] < SPELLS[s].max) charging++;
    this.hud.setMana(T.reserve, T.income, T.kin, T.praying, T.dancing, charging);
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
    if (s === SPELL_BRIDGE) {
      // From where she will stand: at the edge of her reach if the target is beyond it she walks closer first.
      this.ghost.ribbon(from, at, LAND.bridge.halfWidthCm / 100, SPELLS[s].rangeCm / 100, 0.55);
    } else if (s === SPELL_LEVEL) {
      const r = LAND.level.radiusCm / 100, e = LAND.level.edgeCm / 100;
      this.ghost.ring(at, 0, r, GHOST_OK, 0.12, 0.16);
      this.ghost.ring(at, r - 0.25, r + 0.25, GHOST_OK, 0.7, 0.7);
      this.ghost.ring(at, r, r + e, GHOST_OK, 0.18, 0);
    } else if (s === SPELL_HUNGER) {
      const r = LAND.hunger.radiusCm / 100, b = LAND.hunger.beachCm / 100;
      this.ghost.ring(at, 0, LAND.hunger.coreCm / 100, GHOST_OK, 0.22, 0.18);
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
        const cells = Spells.lavaPreview(gph, H, [Math.round(d.x), Math.round(d.y), Math.round(d.z)]);
        this.fan = cells.map((p) => new THREE.Vector3(gph.pos[p * 3], gph.pos[p * 3 + 1], gph.pos[p * 3 + 2]).normalize().multiplyScalar(R));
      }
      this.ghost.dots(this.fan, 2.6, GHOST_LAVA, 0.45);
    } else if (s === SPELL_QUAKE) {
      const r = LAND.quake.radiusCm / 100, k = LAND.quake.knockCm / 100;
      this.ghost.ring(at, 0, r, GHOST_LAVA, 0.14, 0.04);
      this.ghost.ring(at, r - 0.3, r + 0.3, GHOST_LAVA, 0.75, 0.75);
      this.ghost.ring(at, k - 0.12, k + 0.12, GHOST_OK, 0.4, 0.4);
    } else if (s === SPELL_MIRE) {
      const r = LAND.mire.radiusCm / 100;
      this.ghost.ring(at, 0, r, GHOST_OK, 0.22, 0.1);
      this.ghost.ring(at, r - 0.25, r + 0.25, GHOST_OK, 0.75, 0.75);
    } else if (s === SPELL_BOLT || s === SPELL_SWARM) {
      const r = (s === SPELL_BOLT ? MAGIC.bolt.radiusCm : MAGIC.swarm.radiusCm) / 100;
      this.ghost.ring(at, 0, r, GHOST_LAVA, 0.2, 0.1);
      this.ghost.ring(at, r - 0.2, r + 0.2, GHOST_LAVA, 0.75, 0.75);
    } else if (s === SPELL_WIND) {
      // Its path: from the target on, away from her, for the length it travels.
      const len = (MAGIC.wind.speedCm * MAGIC.wind.ticks) / 100;
      const dir = at.clone().sub(from);
      const end = at.clone().addScaledVector(dir.normalize(), len).normalize().multiplyScalar(R);
      this.ghost.ribbon(at, end, MAGIC.wind.radiusCm / 100, len + 1, 0.45);
    }
    void SPELL_COUNT;
    this.ghost.end();
  }
}
