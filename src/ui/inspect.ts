/**
 * Step 133 (Elliott's brother: "can't select enemy units or buildings to see what they are"): what another tribe's unit
 * or building is, once clicked: its name, its tribe and one line on what it does. Read only. A disguised Shade reads as
 * the Kin it poses as until the click has revealed it (the rules' `reveal`); a building out of sight shows no state,
 * since the player can't know it. Step 194: it floats over them in the world (marks.ts), and no health is told.
 */
import type { World } from '../sim';
import { CALLER, isWarrior, ROLE_SHADE, ROLE_WANDERER, type Unit } from '../sim/units';
import { BUILDING_TYPE_NAMES, PROGRESS_FULL, type Building } from '../sim/buildings';
import { TRIBE_NAMES } from '../sim/matchOptions';

export interface InspectInfo {
  title: string;
  /** 0..3, or -1 for nobody's. */
  tribe: number;
  owner: string;
  state: string;
  about: string;
}

const UNIT_NAMES = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade'] as const;
const UNIT_ABOUT = [
  'Chops wood, builds and prays. Every warrior starts as one.',
  'A front-line fighter behind a heavy shield. Strong up close, no reach.',
  'Throws fire from a distance and sets buildings alight. Weak up close.',
  'Its chant makes people sit and listen until they join its tribe. Strike it to break the chant.',
  'Scouts from hiding, and walks among you as one of your Kin to steal secrets and set fires. Click a suspect to unmask it; a Shade of yours on a Watch Tower sees through them.',
] as const;
/** By building type (src/sim/buildings.ts). */
const BUILDING_ABOUT = [
  'Houses Kin, and new ones are born here.',
  'Kin rest, dance and pray here. Prayer makes most of a tribe\'s mana.',
  'Kin pray here, which makes most of the tribe\'s mana. Their Spiritcaller returns here after she falls.',
  "Holds the tribe's wood.",
  'Trains Shieldbearers, the front line.',
  'Trains Emberthrowers, who throw fire from a distance.',
  'Trains Truthsingers, who win your people over.',
  'Trains Shades, who scout, steal secrets in disguise and set fires.',
  'Sees far around, and a warrior can stand on top.',
  'Kin make canoes here.',
  'Kin make balloons here.',
  'Keeps wood and food for the tribe.',
  'Gathers food far from home and sends it along a path. Someone can keep watch on top.',
] as const;

const ownerOf = (tribe: number): string => (tribe < 0 ? 'No tribe' : `${TRIBE_NAMES[tribe % 4]} tribe`);

export function unitInfo(u: Unit): InspectInfo {
  if (u.role === ROLE_WANDERER) return { title: 'Wanderer', tribe: -1, owner: ownerOf(-1), state: '', about: 'Belongs to no tribe. Your Spiritcaller can win Wanderers over with Call of Kin.' };
  if (u.type === CALLER) return { title: 'Spiritcaller', tribe: u.tribe, owner: ownerOf(u.tribe), state: '', about: "Casts her tribe's spells. While she is fallen, they have none." };
  const masked = u.role === ROLE_SHADE && u.disguisedAs >= 0;
  const role = masked || !isWarrior(u) ? 0 : u.role;
  const tribe = masked ? u.disguisedAs : u.tribe;
  return { title: UNIT_NAMES[role], tribe, owner: ownerOf(tribe), state: '', about: UNIT_ABOUT[role] };
}

export function buildingInfo(w: World, b: Building, seen: boolean): InspectInfo {
  const v = w.units.villageOfSite(b);
  const tribe = v < 0 ? -1 : v % 4;
  const state = !seen ? 'Out of sight now' : b.fire > 0 ? 'On fire' : b.progress < PROGRESS_FULL ? `Being built: ${Math.floor((b.progress * 100) / PROGRESS_FULL)}%` : '';
  return { title: BUILDING_TYPE_NAMES[b.type] ?? 'Building', tribe, owner: ownerOf(tribe), state, about: BUILDING_ABOUT[b.type] ?? '' };
}
