/**
 * Step 133 (Elliott's brother: "can't select enemy units or buildings to see what they are"): a small card for another
 * tribe's unit or building that was clicked: its name, its tribe, its health and one line on what it does. Read only.
 * A disguised Shade reads as the Kin it poses as until the click has revealed it (the rules' `reveal`); a building out
 * of sight shows no state, since the player can't know it.
 */
import type { World } from '../sim';
import { CALLER, isWarrior, ROLE_SHADE, ROLE_WANDERER, type Unit } from '../sim/units';
import { BUILDING_TYPE_NAMES, HEALTH_FULL, PROGRESS_FULL, type Building } from '../sim/buildings';
import { TRIBE_NAMES } from '../sim/matchOptions';

export interface InspectInfo {
  title: string;
  /** 0..3, or -1 for nobody's. */
  tribe: number;
  owner: string;
  /** 0..1, or null when it can't be seen now. */
  health: number | null;
  state: string;
  about: string;
}

const UNIT_NAMES = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade'] as const;
const UNIT_ABOUT = [
  'Chops wood, builds and prays. Every warrior starts as one.',
  'A front-line fighter behind a heavy shield. Strong up close, no reach.',
  'Throws fire from a distance and sets buildings alight. Weak up close.',
  'Its chant makes people sit and listen until they join its tribe. Strike it to break the chant.',
  'Scouts from hiding, and walks among you as one of your Kin to steal secrets and set fires. Click a suspect to unmask it.',
] as const;
/** By building type (src/sim/buildings.ts). */
const BUILDING_ABOUT = [
  'Houses Kin, and new ones are born here.',
  'Kin rest and dance here, which earns mana.',
  'Kin pray here for mana. Their Spiritcaller returns here after she falls.',
  "Holds the tribe's wood.",
  'Trains Shieldbearers, the front line.',
  'Trains Emberthrowers, who throw fire from a distance.',
  'Trains Truthsingers, who win your people over.',
  'Trains Shades, who scout, steal secrets in disguise and set fires.',
  'Sees far around, and a warrior can stand on top.',
  'Kin make canoes here.',
  'Kin make balloons here.',
  'Keeps wood and food for the tribe.',
] as const;

const ownerOf = (tribe: number): string => (tribe < 0 ? 'No tribe' : `${TRIBE_NAMES[tribe % 4]} tribe`);

export function unitInfo(w: World, u: Unit): InspectInfo {
  const health = Math.max(0, Math.min(1, u.hp / Math.max(1, w.units.hpMax(u))));
  if (u.role === ROLE_WANDERER) return { title: 'Wanderer', tribe: -1, owner: ownerOf(-1), health, state: '', about: 'Belongs to no tribe. Your Spiritcaller can win Wanderers over with Call of Kin.' };
  if (u.type === CALLER) return { title: 'Spiritcaller', tribe: u.tribe, owner: ownerOf(u.tribe), health, state: '', about: "Casts her tribe's spells. While she is fallen, they have none." };
  const masked = u.role === ROLE_SHADE && u.disguisedAs >= 0;
  const role = masked || !isWarrior(u) ? 0 : u.role;
  const tribe = masked ? u.disguisedAs : u.tribe;
  return { title: UNIT_NAMES[role], tribe, owner: ownerOf(tribe), health, state: '', about: UNIT_ABOUT[role] };
}

export function buildingInfo(w: World, b: Building, seen: boolean): InspectInfo {
  const v = w.units.villageOfSite(b);
  const tribe = v < 0 ? -1 : v % 4;
  const state = !seen ? 'Out of sight now' : b.fire > 0 ? 'On fire' : b.progress < PROGRESS_FULL ? `Being built: ${Math.floor((b.progress * 100) / PROGRESS_FULL)}%` : '';
  return { title: BUILDING_TYPE_NAMES[b.type] ?? 'Building', tribe, owner: ownerOf(tribe), health: seen ? Math.max(0, Math.min(1, b.health / HEALTH_FULL)) : null, state, about: BUILDING_ABOUT[b.type] ?? '' };
}

export class InspectCard {
  readonly el = document.createElement('div');
  private readonly title = document.createElement('b');
  private readonly owner = document.createElement('span');
  private readonly bar = document.createElement('i');
  private readonly state = document.createElement('div');
  private readonly about = document.createElement('div');
  private last = '';

  constructor(private readonly dyes: readonly (string | number)[]) {
    this.el.className = 'hud hud-wood inspect-card';
    this.el.style.display = 'none';
    const head = document.createElement('div');
    head.className = 'inspect-head';
    head.append(this.title, this.owner);
    const track = document.createElement('div');
    track.className = 'inspect-bar';
    track.append(this.bar);
    this.state.className = 'inspect-state';
    this.about.className = 'inspect-about';
    this.el.append(head, track, this.state, this.about);
    document.body.append(this.el);
  }

  update(i: InspectInfo | null): void {
    const key = i ? JSON.stringify(i) : '';
    if (key === this.last) return;
    this.last = key;
    this.el.style.display = i ? '' : 'none';
    if (!i) return;
    const dye = i.tribe < 0 ? '#9a948a' : this.dyes[i.tribe % this.dyes.length];
    const colour = typeof dye === 'number' ? `#${dye.toString(16).padStart(6, '0')}` : dye;
    this.title.textContent = i.title;
    this.owner.textContent = i.owner;
    this.owner.style.background = colour;
    (this.bar.parentElement as HTMLElement).style.display = i.health === null ? 'none' : '';
    this.bar.style.width = `${Math.round((i.health ?? 0) * 100)}%`;
    this.state.textContent = [i.health === null ? '' : `Health ${Math.round(i.health * 100)}%`, i.state].filter(Boolean).join(' · ');
    this.about.textContent = i.about;
  }
}
