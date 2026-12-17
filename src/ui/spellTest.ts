/**
 * Spell book, batch 0: the Spell Test Range (?spelltest=1). A real match with three changes: your spells never run
 * out (every one full, casts spend nothing), the fog of war is off, and your Spiritcaller starts with a small band
 * about 45 m from a full rival village (Huts, two lodges, Kin and warriors), so every spell can be tried on real
 * buildings and people. The panel brings the rival back, adds people where the camera looks, moves her, sets the
 * game speed, and lists the whole spell book (the spells not built yet greyed, with their batch).
 *
 * Interface only: everything it changes goes through world.issue, as a player's orders do.
 */
import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { ALIVE, CALLER, ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, ROLE_WANDERER } from '../sim/units';
import { SPELLS, SPELL_COUNT, SPELL_STAR } from '../sim/spells';
import { SPHERE_UNITS } from '../sim/cube';
import { LODGE_EMBER, LODGE_SHIELD } from '../sim/buildings';

type V3 = [number, number, number];

/** The whole book as Elliott listed it (his name, the Spiritlands name, the batch it comes in; 0: built). */
export const SPELL_PLAN: readonly { readonly his: string; readonly name: string; readonly batch: string }[] = [
  { his: 'Flatten', name: 'Level Ground', batch: '' },
  { his: 'Erode', name: "Sea's Hunger", batch: '' },
  { his: 'Earthquake', name: 'Earthshake', batch: '' },
  { his: 'Land bridge', name: 'Land Bridge', batch: '' },
  { his: 'Volcano', name: 'Fire Mountain', batch: '' },
  { his: 'Raise Wall', name: 'Wall of Earth', batch: '1' },
  { his: 'Flood', name: 'Rushing Tide', batch: '1' },
  { his: 'Overgrowth', name: 'Wildwood', batch: '1' },
  { his: 'Blast', name: 'Spirit Bolt', batch: '15c' },
  { his: 'Lightning', name: 'Sky Spear', batch: '3' },
  { his: 'Firestorm', name: 'Ember Rain', batch: '3' },
  { his: 'Tornado', name: 'Whirlwind', batch: '15c' },
  { his: 'Swamp', name: 'Sinking Mire', batch: '' },
  { his: 'Swarm', name: 'Stinging Swarm', batch: '15c' },
  { his: 'Angel of Death', name: 'Night Raptor', batch: '5' },
  { his: 'Meteor Strike', name: 'Falling Star', batch: '1' },
  { his: 'Plague', name: 'Wasting Fever', batch: '3' },
  { his: 'Silence', name: 'Hush', batch: '2' },
  { his: 'Convert', name: 'Call of Kin', batch: '4' },
  { his: 'Hypnotise', name: 'Trance Song', batch: '4' },
  { his: 'Illusion', name: 'Mirror Spirit', batch: '4' },
  { his: 'Possession', name: 'Soul Bind', batch: '4' },
  { his: 'Terror', name: 'Dread Howl', batch: '3' },
  { his: 'Bloodlust', name: 'War Fever', batch: '2' },
  { his: 'Magical shield', name: 'Spirit Ward', batch: '2' },
  { his: 'Ghost army', name: 'Shadow Host', batch: '4' },
  { his: 'Invisibility', name: 'Mist Veil', batch: '2' },
  { his: 'Haste', name: 'Swift Wind', batch: '2' },
  { his: 'Restoration', name: 'Mending Rain', batch: '2' },
  { his: 'Sanctuary', name: 'Spirit Haven', batch: '2' },
  { his: 'Teleport', name: 'Spirit Step', batch: '5' },
  { his: 'Portal', name: 'Spirit Gate', batch: '5' },
  { his: 'Levitation', name: 'Feather Walk', batch: '5' },
  { his: 'Armageddon', name: 'Last Gathering', batch: '6' },
  { his: 'Eclipse', name: 'Swallowed Sun', batch: '6' },
];

/** The range's numbers: how far from the rival village her band starts (m), and who is in it. */
export const RANGE = {
  standOffM: 45,
  band: { kin: 6, shield: 4, ember: 3 },
  rival: { huts: 8, kin: 24, wood: 5, shield: 4, ember: 4 },
  squad: 6,
} as const;

export interface SpellTestHooks {
  readonly world: World;
  /** Village directions (unit vectors). */
  villageDir(v: number): V3;
  /** The ground point under the middle of the screen (render units), or null. */
  centreGround(): THREE.Vector3 | null;
  setView(dir: V3, toward: V3, altitude: number): void;
  select(ids: number[]): void;
  setSpeed(n: number): void;
  /** Lodge plots for a village (finished at once). */
  placeLodges(v: number, types: number[]): void;
  /** Aims a spell (the player's caster must be selected). */
  aim(spell: number): void;
  /** Opens the page a spell is on. */
  openPageOf(spell: number): void;
  /** The Spell Workshop: no band and no rival squad (the workshop puts down its own stage). */
  readonly bare?: boolean;
}

const toSphere = (d: readonly number[]): V3 => {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [Math.round((d[0] / l) * SPHERE_UNITS), Math.round((d[1] / l) * SPHERE_UNITS), Math.round((d[2] / l) * SPHERE_UNITS)];
};

export class SpellTestRange {
  readonly el: HTMLElement;
  /** Where her band stands (unit direction) and the rival village's direction. */
  readonly stand: V3;
  readonly rival: V3;
  private started = false;
  private readonly speedBtns: HTMLButtonElement[] = [];

  constructor(private readonly h: SpellTestHooks, planetRadiusM: number) {
    const v0 = new THREE.Vector3(...h.villageDir(0)).normalize();
    const v1 = new THREE.Vector3(...h.villageDir(1)).normalize();
    // On the great circle from the rival village towards home, standOffM along the surface.
    const axis = new THREE.Vector3().crossVectors(v1, v0).normalize();
    const s = v1.clone().applyAxisAngle(axis, RANGE.standOffM / planetRadiusM);
    this.stand = s.toArray() as V3;
    this.rival = v1.toArray() as V3;
    const W = h.world;
    // The rules: unlimited spells for you; the rival village set up (Huts, Kin, wood) with two finished lodges.
    W.issue({ kind: 'spellTest', village: 0, on: true });
    W.issue({ kind: 'setupVillage', village: 1, huts: RANGE.rival.huts, kin: RANGE.rival.kin, wood: RANGE.rival.wood });
    this.el = this.panel();
  }

  get isStarted(): boolean {
    return this.started;
  }

  /** Per frame until done: once her Spiritcaller exists, the band is put down and the camera looks at the rival. */
  update(): void {
    if (this.started) return;
    const W = this.h.world;
    const me = W.units.list.find((u) => u.type === CALLER && u.village === 0 && u.state === ALIVE);
    if (!me || W.tick < 2) return;
    this.started = true;
    this.h.placeLodges(1, [LODGE_SHIELD, LODGE_EMBER]);
    const at = toSphere(this.stand);
    W.issue({ kind: 'warp', ids: [me.id], target: at });
    this.h.setView(this.stand, this.rival, 32);
    this.h.select([me.id]);
    if (this.h.bare) return;
    const back = toSphere(new THREE.Vector3(...this.stand).lerp(new THREE.Vector3(...this.h.villageDir(0)), 0.04).toArray());
    W.issue({ kind: 'spawnAt', village: 0, target: back, count: RANGE.band.kin, role: ROLE_KIN });
    W.issue({ kind: 'spawnAt', village: 0, target: back, count: RANGE.band.shield, role: ROLE_SHIELD });
    W.issue({ kind: 'spawnAt', village: 0, target: back, count: RANGE.band.ember, role: ROLE_EMBER });
    this.rivalWarriors();
  }

  private rivalWarriors(): void {
    const W = this.h.world;
    const c = toSphere(new THREE.Vector3(...this.rival).lerp(new THREE.Vector3(...this.stand), 0.35).toArray());
    W.issue({ kind: 'spawnAt', village: 1, target: c, count: RANGE.rival.shield, role: ROLE_SHIELD });
    W.issue({ kind: 'spawnAt', village: 1, target: c, count: RANGE.rival.ember, role: ROLE_EMBER });
  }

  private caller(): number | null {
    return this.h.world.units.list.find((u) => u.type === CALLER && u.village === 0 && u.state === ALIVE)?.id ?? null;
  }

  private panel(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'hud hud-wood spell-test';
    const head = document.createElement('div');
    head.className = 'spell-test-title';
    head.textContent = 'Spell Test Range';
    const note = document.createElement('div');
    note.className = 'spell-test-note';
    note.textContent = 'Spells never run out. Select your Spiritcaller, pick a spell (Tab turns the page), click the ground.';
    el.append(head, note);
    const row = (label: string, fn: () => void, tip: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'hud-btn';
      b.textContent = label;
      b.dataset.tip = tip;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
      return b;
    };
    const W = this.h.world;
    const centre = (): V3 | null => {
      const g = this.h.centreGround();
      return g ? toSphere(g.toArray()) : null;
    };
    const tools = document.createElement('div');
    tools.className = 'spell-test-tools';
    tools.append(
      row('Restock rival', () => {
        W.issue({ kind: 'setupVillage', village: 1, huts: 4, kin: 12, wood: 0 });
        this.rivalWarriors();
      }, 'New Huts where there is room, 12 more Kin and fresh warriors for the rival village.'),
      row('Rival squad here', () => {
        const c = centre();
        if (c) W.issue({ kind: 'spawnAt', village: 1, target: c, count: RANGE.squad, role: ROLE_SHIELD });
      }, 'Six rival Shieldbearers at the middle of the screen.'),
      row('Rival Kin here', () => {
        const c = centre();
        if (c) W.issue({ kind: 'spawnAt', village: 1, target: c, count: RANGE.squad, role: ROLE_KIN });
      }, 'Six rival Kin at the middle of the screen.'),
      row('Your band here', () => {
        const c = centre();
        if (c) W.issue({ kind: 'spawnAt', village: 0, target: c, count: RANGE.squad, role: ROLE_SHIELD });
      }, 'Six of your Shieldbearers at the middle of the screen (for blessings).'),
      row('Wanderers here', () => {
        const c = centre();
        if (c) W.issue({ kind: 'spawnAt', village: 1, target: c, count: RANGE.squad, role: ROLE_WANDERER });
      }, 'Six Wanderers (no tribe) at the middle of the screen (for Call of Kin).'),
      row('Rival Embers here', () => {
        const c = centre();
        if (c) W.issue({ kind: 'spawnAt', village: 1, target: c, count: 4, role: ROLE_EMBER });
      }, 'Four rival Emberthrowers at the middle of the screen (to throw fire at a Spirit Ward).'),
      row('Rival casts here', () => {
        const c = centre();
        const r = W.units.list.find((u) => u.type === CALLER && u.village === 1 && u.state === ALIVE);
        if (!c || !r) return;
        W.issue({ kind: 'spellTest', village: 1, on: true });
        W.issue({ kind: 'cast', id: r.id, spell: SPELL_STAR, target: c });
      }, 'The rival Spiritcaller walks into reach and drops a Falling Star on the middle of the screen (to try Spirit Ward and Hush).'),
      row('Spiritcaller here', () => {
        const c = centre();
        const id = this.caller();
        if (c && id !== null) {
          W.issue({ kind: 'warp', ids: [id], target: c });
          this.h.select([id]);
        }
      }, 'Moves your Spiritcaller to the middle of the screen and selects her.'),
      row('Look at rival', () => this.h.setView(this.stand, this.rival, 32), 'The camera goes back to the start.'),
    );
    el.append(tools);
    const speeds = document.createElement('div');
    speeds.className = 'spell-test-tools';
    for (const [label, n] of [['Slow', 0.25], ['Normal', 1], ['Fast', 3]] as const) {
      const b = row(label, () => {
        this.h.setSpeed(n);
        this.speedBtns.forEach((x) => x.classList.toggle('hud-on', x === b));
      }, `Game speed ${n}x.`);
      b.classList.toggle('hud-on', n === 1);
      this.speedBtns.push(b);
      speeds.append(b);
    }
    el.append(speeds);
    const book = document.createElement('div');
    book.className = 'spell-test-book';
    for (const p of SPELL_PLAN) {
      const s = SPELLS.findIndex((x) => x.name === p.name);
      const ready = s >= 0 && s < SPELL_COUNT && SPELLS[s].ready;
      const b = document.createElement('button');
      b.className = 'spell-test-spell' + (ready ? '' : ' spell-test-later');
      b.textContent = p.name;
      b.dataset.tip = ready ? `${p.his}: ${SPELLS[s].effect}` : `${p.his}: coming in ${p.batch === '15c' ? 'cloud step 15c' : `batch ${p.batch}`}.`;
      if (ready)
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = this.caller();
          if (id !== null) this.h.select([id]);
          this.h.openPageOf(s);
          this.h.aim(s);
        });
      book.append(b);
    }
    el.append(book);
    for (const t of ['pointerdown', 'pointerup', 'wheel'] as const) el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(el);
    return el;
  }
}
