import { DOCK, type Building } from '../sim/buildings';
import { PLANET_RADIUS_M } from '../sim/planetConstants';
import { SPHERE_UNITS } from '../sim/cube';
import { ORDER_CHOP, ORDER_MOVE } from '../sim/units';
import { BALLOON, BOAT, VESSEL, type Vessel } from '../sim/vessels';
import type { World } from '../sim';

/** Step 189: what a finished Dock or Balloon Hut says of itself (step 194: floating over it, markInfo.ts), from the rules. */

/** One vehicle being made. */
export interface YardJob {
  /** Its maker (unit id). */
  id: number;
  /** What is happening: 'On the way · 84 m', 'Building', 'Needs wood'. */
  doing: string;
  /** Waiting for something (the row turns amber). */
  wait: boolean;
  /** How far on (0..100), logs here for it, and the time left ('' when it can't be told). */
  part: number;
  logs: number;
  left: string;
}

export interface YardInfo {
  boat: boolean;
  title: string;
  /** Tribe dye. */
  dye: string;
  seats: number;
  wood: number;
  secs: number;
  /** The tribe's vehicles, and the most it can keep. */
  have: number;
  most: number;
  jobs: YardJob[];
  /** How many more can be begun now, and why none (''). */
  room: number;
  full: string;
  /** A line under the rows: where the wood comes from, or what to do next. */
  note: string;
  /** Finished ones of this kind standing empty, and the time until the first falls apart ('' none). */
  ready: number;
  fade: string;
}

const TICKS = 10;
/** An empty one is counted down in the panel once it has this long left (ticks). */
const FADE_TICKS = 900;

/** The tribe's finished vehicles of the yard's kind that stand empty (and can be climbed into), the oldest first. */
export function readyVessels(world: World, b: Building): Vessel[] {
  const U = world.units, VS = U.vessels, kind = b.type === DOCK ? BOAT : BALLOON;
  return VS.list.filter((v) => v.village === U.villageOfSite(b) && v.kind === kind && v.gone < 0 && VS.aboard(v) === 0 && v.emptySince >= 0 && (v.kind === BOAT || v.grounded))
    .sort((x, y) => x.emptySince - y.emptySince || x.id - y.id);
}

/** Every vehicle being made at a yard, the furthest on first. The logs at the yard go to them in that order. */
export function yardJobs(world: World, b: Building): YardJob[] {
  const U = world.units, k = b.type === DOCK ? BOAT : BALLOON;
  const need = VESSEL.craftTicks[k], wood = VESSEL.wood[k], v = U.villageOfSite(b);
  const c = U.info(b).c, m = PLANET_RADIUS_M / SPHERE_UNITS;
  let logs = U.yardWood.get(b.id) ?? 0;
  const cutting = U.list.some((u) => u.village === v && u.self === 1 && u.order === ORDER_CHOP);
  return U.makersAt(b.id).map((u) => {
    const mine = Math.min(wood, logs);
    logs -= mine;
    if (u.order === ORDER_MOVE) return { id: u.id, doing: `Kin on the way · ${Math.round(Math.hypot(u.p[0] - c[0], u.p[1] - c[1], u.p[2] - c[2]) * m)} m`, wait: false, part: 0, logs: mine, left: '' };
    // (The last stroke waits for its last log.)
    const stuck = u.craftT >= need - 1 && mine < wood;
    return {
      id: u.id, doing: stuck ? (cutting ? 'Needs wood · Kin cut it' : 'Needs wood') : 'Building', wait: stuck,
      part: Math.min(100, Math.floor((u.craftT * 100) / need)), logs: mine, left: stuck ? '' : `${Math.max(1, Math.ceil((need - u.craftT) / TICKS))} s`,
    };
  });
}

export function yardInfo(world: World, b: Building, dye: string): YardInfo {
  const U = world.units, boat = b.type === DOCK, k = boat ? BOAT : BALLOON, v = U.villageOfSite(b);
  const jobs = yardJobs(world, b);
  const have = U.vessels.countOf(v), room = U.yardRoom(b);
  const ready = readyVessels(world, b);
  const what = boat ? 'canoe' : 'balloon';
  const full = room > 0 ? '' : jobs.length >= VESSEL.yardMost ? `${VESSEL.yardMost} are being made here: wait for one to finish` : `Your tribe keeps at most ${VESSEL.perTribe} vehicles`;
  const left = ready.length ? VESSEL.decayTicks - (world.tick - ready[0].emptySince) : Infinity;
  const secs = Math.max(0, Math.ceil(left / TICKS));
  let note = '';
  if (full) note = `${full}.`;
  else if (!jobs.length && ready.length) note = `Select up to ${VESSEL.seats[k]} people and right-click the ${what} to climb in. Then right-click where it should go.`;
  else if (!jobs.length) note = `Nothing is being made. Press Build and the nearest Kin comes to make a ${what}.`;
  return {
    boat, title: boat ? 'Dock' : 'Balloon Hut', dye, seats: VESSEL.seats[k], wood: VESSEL.wood[k], secs: VESSEL.craftTicks[k] / TICKS,
    have, most: VESSEL.perTribe, jobs, room, full, note, ready: ready.length,
    fade: left <= FADE_TICKS ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : '',
  };
}
