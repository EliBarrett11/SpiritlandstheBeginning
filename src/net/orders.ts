/**
 * Step 160: what a player may order in an online match: their own people, buildings and vessels, with the orders the
 * interface gives. Everything else (the debug keys' commands, another tribe's people) is left out, by every game alike,
 * just before the rules take it. Pure: whole numbers and the world only.
 */
import type { Command, World } from '../sim/world';

/** Orders to people, by their ids: only the player's own are kept. */
const TO_PEOPLE: ReadonlySet<string> = new Set([
  'moveUnits', 'chop', 'stop', 'wander', 'build', 'enterHut', 'trainAt', 'gather', 'attack', 'attackMove', 'patrol', 'guard', 'postTower', 'holdGround',
  'sneak', 'lookout', 'autoScout', 'mark', 'steal', 'pray', 'fireside', 'worship', 'crack', 'chant', 'repair', 'craft', 'board',
]);
/** Orders to one person, by its id. */
const TO_ONE: ReadonlySet<string> = new Set(['disguise', 'cast', 'hallPray', 'setFire']);
/** Orders to a building, and the field that names it. */
const TO_BUILDING: Readonly<Record<string, string>> = {
  cancelSite: 'id', growHome: 'home', leaveHut: 'hut', trainCall: 'lodge', repeatTrain: 'lodge', lodgeMana: 'lodge', cancelTrain: 'lodge', rally: 'lodge', towerCall: 'tower', towerOut: 'tower', yardCall: 'building', yardCancel: 'building',
};
/** Orders that name the village they are for. */
const FOR_VILLAGE: ReadonlySet<string> = new Set(['placeHut', 'placeOutpost', 'setBusy', 'link', 'spellCharge', 'sail', 'land']);

/** Is it an order the interface gives in a match (whoever it is for)? */
export function isOrder(kind: string): boolean {
  return TO_PEOPLE.has(kind) || TO_ONE.has(kind) || kind in TO_BUILDING || FOR_VILLAGE.has(kind) || kind === 'reveal';
}

/** The command as this village's player may give it, or null. */
export function allowed(world: World, village: number, cmd: Command): Command | null {
  const c = cmd as unknown as Record<string, unknown> & { kind: string };
  const own = (id: unknown): boolean => typeof id === 'number' && world.units.byId(id)?.village === village;
  if (!isOrder(c.kind)) return null;
  if (c.ids !== undefined) {
    if (!Array.isArray(c.ids)) return null;
    const ids = (c.ids as unknown[]).filter(own);
    // (A new building may be placed with nobody picked: the nearest idle Kin go.)
    if (!ids.length && c.kind !== 'placeHut' && c.kind !== 'placeOutpost') return null;
    if (ids.length !== c.ids.length) return allowed(world, village, { ...c, ids } as unknown as Command);
  } else if (TO_PEOPLE.has(c.kind) || c.kind === 'placeHut' || c.kind === 'placeOutpost') return null;
  if (TO_ONE.has(c.kind) && !own(c.id)) return null;
  if (FOR_VILLAGE.has(c.kind) && c.village !== village) return null;
  if (c.kind in TO_BUILDING) {
    const b = world.buildings.byId(c[TO_BUILDING[c.kind]] as number);
    if (!b || world.units.villageOfSite(b) !== village) return null;
  }
  return cmd;
}
