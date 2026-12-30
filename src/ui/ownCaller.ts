/**
 * Step 257: a village's own Spiritcaller, for everything that tells the player how she is. Knocked over she is down,
 * not dead; and the likeness a spell makes of her is not her.
 */
import { CALLER, inFight, type Unit } from '../sim/units';

/** Her as she is now (null: none in the world). On her feet or knocked over before a body still lying there. */
export function ownCaller(list: readonly Unit[], village: number): Unit | null {
  let dead: Unit | null = null;
  for (const u of list) {
    if (u.type !== CALLER || u.village !== village || u.phantomT) continue;
    if (inFight(u)) return u;
    dead = u;
  }
  return dead;
}

/** Her while she lives, knocked over or not. */
export function livingCaller(list: readonly Unit[], village: number): Unit | null {
  const u = ownCaller(list, village);
  return u && inFight(u) ? u : null;
}
