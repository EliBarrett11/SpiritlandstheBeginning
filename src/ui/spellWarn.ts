/**
 * Step 133 (Elliott's brother: more alerts when big spells are cast): what the player is told as an enemy Spiritcaller
 * begins a big spell. Pure: reads the rules, writes nothing.
 *  - 'warn': it falls on or near something of the player's (or it touches every tribe): the large warning.
 *  - 'note': elsewhere, but the player sees the place or the caster: a line in the alert feed.
 *  - null: hidden by the fog and far from anything of theirs: nothing is given away.
 */
import type { World } from '../sim';
import { ALIVE, CALLER, isWarrior, ORDER_CAST, ROLE_WANDERER, unitsFromCm, type Unit } from '../sim/units';
import { BUILDING_TYPE_NAMES, DESTROYED } from '../sim/buildings';
import { pointIndex } from '../sim/cube';
import { SPELL_GATHER, SPELL_SUN, SPELLS } from '../sim/spells';
import { TRIBE_NAMES } from '../sim/matchOptions';

type V3 = readonly [number, number, number] | readonly number[];

/** How near a big spell's target counts as theirs (m): the widest reach of one (a Fire Mountain's bombs) and a little more. */
export const WARN_M = 28;
/** A target this near a village's middle is "on your village" (m). */
const VILLAGE_M = 45;

export interface SpellWarning {
  level: 'warn' | 'note';
  text: string;
  /** Where to look. */
  at: V3;
}

/** Whether a Spiritcaller is casting a big spell now (the cast itself, not her walk into range). */
export function bigCast(u: Unit): boolean {
  return u.type === CALLER && u.state === ALIVE && u.order === ORDER_CAST && u.castTick >= 0 && u.spell >= 0 && SPELLS[u.spell].big;
}

/** What of `me`'s stands near a place, in words ("on your village", "near your Kin"), or '' when nothing does. */
export function nearYours(w: World, me: number, at: V3): string {
  const units = w.units;
  const within = (p: V3, m: number): boolean => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) <= unitsFromCm(m * 100);
  const g = units.graph;
  let building = '';
  for (const b of w.buildings.list) {
    if (b.state === DESTROYED || units.villageOfSite(b) !== me) continue;
    const p = g.idOf[b.face][pointIndex(b.i, b.j)];
    if (!within([g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]], WARN_M)) continue;
    building = BUILDING_TYPE_NAMES[b.type] ?? 'building';
    break;
  }
  if (building && within(units.villagePos(me), VILLAGE_M)) return 'on your village';
  let kin = false, war = false;
  for (const u of units.list) {
    if (u.village !== me || u.state !== ALIVE || u.role === ROLE_WANDERER || !within(u.p, WARN_M)) continue;
    if (u.type === CALLER) return 'near your Spiritcaller';
    if (isWarrior(u)) war = true;
    else kin = true;
  }
  return building ? `near your ${building}` : war ? 'near your warriors' : kin ? 'near your Kin' : '';
}

export function spellWarning(w: World, me: number, u: Unit, sees: (p: V3) => boolean): SpellWarning | null {
  if (u.village === me || !bigCast(u)) return null;
  const what = `The ${TRIBE_NAMES[u.tribe % TRIBE_NAMES.length]} Spiritcaller is casting ${SPELLS[u.spell].name}`;
  if (u.spell === SPELL_GATHER || u.spell === SPELL_SUN) return { level: 'warn', text: what, at: [...u.p] };
  const where = nearYours(w, me, u.castAt);
  if (where) return { level: 'warn', text: `${what} ${where}`, at: [...u.castAt] };
  if (sees(u.castAt)) return { level: 'note', text: what, at: [...u.castAt] };
  if (sees(u.p)) return { level: 'note', text: what, at: [...u.p] };
  return null;
}
