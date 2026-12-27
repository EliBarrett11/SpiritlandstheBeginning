/** Step 192: what the music needs to know of a match (reads the rules, writes nothing): how big a fight the player is in. */
import type { World } from '../sim';
import { inFight, ROLE_WANDERER, type Unit } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';

type V3 = readonly number[];
/** Is a place (sphere units) within `m` metres of a direction? */
export function within(p: V3, dir: V3, m: number, radiusM: number): boolean {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return (p[0] * dir[0] + p[1] * dir[1] + p[2] * dir[2]) / (l * SPHERE_UNITS) > Math.cos(m / radiusM);
}

/** People in the fights the player should hear about: their own wherever they fight, and anyone seen fighting near the
 *  middle of the view. An enemy the player cannot see never counts, so the music gives nothing away. */
export function fightSize(world: World, me: number, focus: V3, radiusM: number, sees: (u: Unit) => boolean): number {
  let n = 0;
  for (const u of world.units.list) {
    if (!inFight(u) || u.role === ROLE_WANDERER || !(u.foeU || u.foeB)) continue;
    if (u.village === me || (within(u.p, focus, 60, radiusM) && sees(u))) n++;
  }
  return n;
}
