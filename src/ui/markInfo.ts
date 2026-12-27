/**
 * Step 194: what floats over things in the world (marks.ts), worked out from the rules: each building's own figures, one
 * line on what matters now, and what can be done with it when it is clicked. Health is never told, only that a building
 * is damaged or burning (Elliott 2026-12-27). Reads the rules, changes nothing.
 */
import type { World } from '../sim';
import { BUILDING_TYPE_NAMES, CAMPFIRE, CIRCLE, HUT, isKinMade, isLodge, isYard, LODGE_SHADE, LODGE_SHIELD, PROGRESS_FULL, STOREHOUSE, TOWER, WOODPILE, type Building } from '../sim/buildings';
import { BUILD, FOOD, HERD, WAR } from '../sim/economy';
import { CARRY_FOOD, CARRY_WOOD, FED_HUNGRY, FED_WELL, type Grove, type Heap } from '../sim/food';
import { Herds, type Herd } from '../sim/herds';
import { MANA, Spells } from '../sim/spells';
import { ALIVE, CALLER, DO_PRAY, KIN, ORDER_ACT, ORDER_CHOP, ORDER_NONE, ORDER_WANDER, type Unit } from '../sim/units';
import { T_FALLEN } from '../sim/wood';
import { ICON_BALLOON, ICON_BIRTH, ICON_BUILD, ICON_CANOE, ICON_CHOP, ICON_EMBER, ICON_EYE, ICON_FIRE, ICON_FOOD, ICON_GOODS, ICON_HERD, ICON_KIN, ICON_LIFE, ICON_LOOKOUT, ICON_MANA, ICON_PRAY, ICON_SHADE, ICON_SHIELD, ICON_SINGER, ICON_STOP, ICON_TIME, ICON_TRAIN, ICON_WOOD } from './icons';
import { buildingInfo, unitInfo } from './inspect';
import type { MarkAction, MarkSpec } from './marks';
import { yardInfo } from './yardInfo';

const ROLE_ICONS = [ICON_KIN, ICON_SHIELD, ICON_EMBER, ICON_SINGER, ICON_SHADE];
const ROLE_ONE = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade'];
const SIZES = ['small', 'medium', 'large'];
export const clock = (secs: number): string => `${Math.floor(secs / 60)}:${String(Math.max(0, secs) % 60).padStart(2, '0')}`;
const some = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Work on a building: what it waits for or how it goes, '' with none; `short`: no wood can be had for it. */
export function workLine(w: World, b: Building): { text: string; short: boolean } {
  const U = w.units, open = U.siteOpen(b), mending = !open && U.repairable(b);
  if (b.fire > 0) return { text: 'Burning: send Kin to beat out the fire', short: true };
  if (!open && !mending) return { text: '', short: false };
  const v = U.villageOfSite(b) % w.terrain.villages.length, crew = U.crewOf(b.id), need = U.needOf(b);
  const short = need > 0 && b.incoming === 0 && !U.canSupply(v, b);
  if (short) return { text: 'No wood nearby', short };
  if (mending) return { text: crew ? 'Damaged: Kin are mending it' : 'Damaged. Send Kin to repair it', short };
  const trees = b.trees.filter((t) => w.woods.state[t] !== 4).length;
  if (trees) return { text: `Clearing ${trees === 1 ? 'a tree' : `${trees} trees`}`, short };
  if (b.levelNeed > 0 && b.levelWork < b.levelNeed) return { text: b.type === LODGE_SHADE ? 'Digging the pit' : 'Levelling the ground', short };
  if (need > 0) return { text: b.incoming ? `${b.incoming} wood on the way` : 'Waiting for wood', short };
  return { text: crew ? '' : 'Waiting for builders', short };
}

/** A plot, or a building going up (a Hut growing too). */
function siteMark(w: World, b: Building): MarkSpec {
  const work = workLine(w, b), crew = w.units.crewOf(b.id), part = Math.round((b.progress * 100) / PROGRESS_FULL);
  return {
    title: b.fromSize >= 0 ? `Hut, growing to ${SIZES[b.size]}` : BUILDING_TYPE_NAMES[b.type],
    left: { icon: ICON_KIN, v: String(crew), l: 'building' },
    ring: { icon: ICON_BUILD, v: `${part}%`, part, tint: 'gold' },
    right: { icon: ICON_WOOD, v: `${b.woodUsed + b.siteWood} of ${b.woodNeed}`, l: 'wood here' },
    foot: work.text, tone: work.short ? 'bad' : crew ? undefined : 'warn',
    actions: [{ id: 'cancel', label: b.fromSize >= 0 ? 'Stop growing' : 'Cancel', face: ICON_STOP, key: 'Delete', tip: 'The wood goes back to your stores, the Kin to village life' }],
  };
}

/** The Kin who could go into a bed now: with nothing to do, not already helping in a Hut. */
export const freeKin = (u: Unit, v: number): boolean => u.village === v && u.type === KIN && u.role === 0 && u.state === ALIVE && !u.inside && !u.log && !u.basket && !u.vessel && !u.craft && (u.order === ORDER_WANDER || u.order === ORDER_NONE);

function hutMark(w: World, b: Building): MarkSpec {
  const U = w.units, v = U.villageOfSite(b), beds = U.bedsOf(b), occ = Math.min(beds, U.occupants.get(b.id) ?? 0), cap = U.capOf(b), empty = beds - occ;
  const room = U.birthRoom(v), full = U.population[v] >= U.popCap, fed = U.food.fed[v];
  const secs = Math.max(0, Math.ceil((BUILD.birthFull - b.birthT) / Math.max(1, U.birthGain(b, v, occ))));
  const grow = U.canGrow(b), ripe = grow && b.growT >= BUILD.growTicks[b.size] * 100, cost = grow ? U.growCost(b) : 0, staying = U.staying(b.id);
  const work = workLine(w, b);
  let foot = '', tone: MarkSpec['tone'];
  if (work.text) {
    foot = work.text;
    tone = b.fire > 0 || work.short ? 'bad' : 'warn';
  } else if (full) foot = 'The tribe is as large as it can be';
  else if (!room) {
    foot = 'No births: every home is taken. Build a Hut';
    tone = 'bad';
  } else if (fed === FED_HUNGRY) {
    foot = 'Hunger slows births';
    tone = 'bad';
  } else if (empty) {
    foot = `${some(empty, 'empty bed')} ${empty === 1 ? 'slows' : 'slow'} births`;
    tone = 'warn';
  } else foot = fed === FED_WELL ? 'Births at top speed: every bed filled, well fed' : 'Every bed is filled: births at full speed';
  const actions: MarkAction[] = [];
  if (staying < beds) actions.push({ id: 'in', label: 'Send one in', face: ICON_LIFE, tip: 'The nearest idle Kin goes inside and stays. Or select people and right-click the Hut' });
  if (staying) actions.push({ id: 'out', label: 'All out', face: ICON_KIN, tip: 'Everyone sent inside comes out' });
  if (grow) actions.push({ id: 'grow', label: 'Grow now', wood: cost, off: U.spareWood(v) < cost, tip: ripe ? 'It grows by itself as soon as there is wood' : 'Grow without waiting: it takes more wood the earlier it is' });
  return {
    title: 'Hut',
    left: { icon: ICON_KIN, v: `${U.residents.get(b.id) ?? 0} of ${cap}`, l: 'live here' },
    ring: { icon: ICON_BIRTH, v: room ? clock(secs) : 'full', part: (b.birthT * 100) / BUILD.birthFull, tint: room ? 'gold' : 'bad' },
    right: { icon: ICON_BUILD, v: grow ? `${Math.min(100, Math.floor(b.growT / BUILD.growTicks[b.size]))}%` : 'Large', l: grow ? 'grown' : 'fully grown' },
    pips: { icon: ICON_LIFE, on: occ, of: beds, l: 'beds filled' }, foot, tone, actions,
  };
}

function lodgeMark(w: World, b: Building): MarkSpec {
  const U = w.units, role = b.type - LODGE_SHIELD + 1, q = U.queueOf(b.id), line = q?.ids ?? [];
  const first = line.length ? U.byId(line[0]) : undefined, inside = !!first?.inside;
  const cost = WAR.trainMana[role - 1] * 1000, got = inside ? Math.min(cost, q!.got) : 0;
  const T = U.spells.tribes[U.villageOfSite(b)], rate = T ? Spells.shares(T).lodge / 60 : 0;
  const waiting = line.length - (inside ? 1 : 0), work = workLine(w, b);
  const left = inside && rate > 0 && !q!.off ? clock(Math.max(1, Math.ceil((cost - got) / rate))) : '';
  let foot = work.text;
  let tone: MarkSpec['tone'] = work.text ? (work.short ? 'bad' : 'warn') : undefined;
  if (!foot && q?.off) {
    foot = 'Paused: it takes no mana';
    tone = 'warn';
  }
  foot ||= inside ? `${ROLE_ONE[role]} ready in ${left || 'a while: no mana comes'}` : line.length ? 'The first in line is going in' : q?.made ? `${q.made} trained so far` : `Nobody is training. ${Math.round(cost / 1000)} mana for each`;
  return {
    title: BUILDING_TYPE_NAMES[b.type],
    left: { icon: ICON_KIN, v: String(waiting), l: 'waiting' },
    ring: { icon: ROLE_ICONS[role], v: `${Math.floor((got * 100) / cost)}%`, part: (got * 100) / cost, tint: 'spirit' },
    right: { icon: ICON_MANA, v: `${Math.floor(got / 1000)} of ${Math.round(cost / 1000)}`, l: 'mana' },
    foot, tone,
    actions: [
      { id: 'train', label: 'Train one', face: '+', key: 'T', tip: 'The nearest idle Kin comes to train. Or select Kin and right-click the lodge' },
      { id: 'train5', label: 'Five more', face: ICON_TRAIN, key: 'Shift + T', tip: 'The five nearest Kin come to train' },
      { id: 'repeat', label: q?.repeat ? 'Keeps training' : 'Keep training', face: ROLE_ICONS[role], key: 'Y', on: !!q?.repeat, tip: 'It calls the next idle Kin itself, one after another, and leaves your last four' },
      { id: 'mana', label: q?.off ? 'Go on' : 'Pause', face: ICON_MANA, key: 'N', on: !!q?.off, tip: 'Paused it takes no mana, so other lodges and spells get more' },
      ...(line.length ? [{ id: 'cancel', label: 'Send one back', face: ICON_STOP, key: 'Delete', tip: 'The last in line goes back to village life' }] : []),
    ],
  };
}

function storeMark(w: World, b: Building): MarkSpec {
  const U = w.units, v = U.villageOfSite(b), food = U.food.stored(b.id), wood = w.woods.pile.get(b.id) ?? 0, work = workLine(w, b);
  const near = U.grovesNear(b), ids = new Set(near.map((g) => g.id));
  const hands = U.list.filter((u) => u.village === v && u.grove > 0 && ids.has(u.grove)).length;
  const r = U.food.routes.get(b.id), stores = U.stores[v] ?? [], to = r && stores.find((s) => s.id === r.to);
  let foot = work.text;
  if (!foot && r) foot = `${U.carriersOn(r)} carry ${r.what === (CARRY_FOOD | CARRY_WOOD) ? 'food and wood' : r.what === CARRY_FOOD ? 'food' : 'wood'} to another Storehouse`;
  if (!foot && U.food.on) {
    const eat = U.mouths(v), lasts = Math.trunc(U.foodLasts(v) / 600);
    if (U.food.fed[v] === FED_HUNGRY) foot = 'Your tribe is hungry: bring food here';
    else if (eat) foot = `Your food feeds ${eat} people for ${lasts >= 1 ? some(lasts, 'minute') : 'less than a minute'}`;
    else foot = near.length ? `${some(near.length, 'food source')} in reach` : 'No fruit in reach: Kin bring it from further off when told to';
  }
  const route: MarkAction[] = r ? [
    { id: `route${CARRY_FOOD | CARRY_WOOD}`, label: 'Send both', face: ICON_GOODS, on: r.what === (CARRY_FOOD | CARRY_WOOD), off: !to?.food },
    { id: `route${CARRY_FOOD}`, label: 'Only food', face: ICON_FOOD, on: r.what === CARRY_FOOD, off: !to?.food },
    { id: `route${CARRY_WOOD}`, label: 'Only wood', face: ICON_WOOD, on: r.what === CARRY_WOOD },
    { id: 'route0', label: 'Stop', face: ICON_STOP },
  ] : [];
  return {
    title: 'Storehouse',
    left: { icon: ICON_KIN, v: String(hands), l: 'gathering' },
    ring: { icon: ICON_FOOD, v: String(food), part: (food * 100) / FOOD.storeMax, tint: 'food' },
    right: { icon: ICON_WOOD, v: String(wood), l: 'wood' },
    sub: stores.length > 1 && !r ? 'Click it, then right-click another Storehouse to send goods there' : undefined,
    foot, tone: work.text ? (work.short ? 'bad' : 'warn') : U.food.on && U.food.fed[v] === FED_HUNGRY ? 'bad' : undefined, actions: route,
  };
}

function yardMark(w: World, b: Building, dye: string): MarkSpec {
  const i = yardInfo(w, b, dye), lead = i.jobs[0], what = i.boat ? 'canoe' : 'balloon', work = workLine(w, b), icon = i.boat ? ICON_CANOE : ICON_BALLOON;
  const more = i.jobs.length - 1;
  return {
    title: i.title, art: { boat: i.boat, dye, part: lead ? Math.max(3, lead.part) : 0 },
    left: { icon: ICON_WOOD, v: lead ? `${lead.logs} of ${i.wood}` : String(i.wood), l: lead ? 'wood brought' : 'wood each' },
    right: { icon: ICON_TIME, v: lead ? lead.left || '...' : `${i.secs} s`, l: lead ? 'until it is ready' : 'to build one' },
    sub: `${i.boat ? 'Canoe' : 'Balloon'}: ${i.seats} seats, ${i.boat ? 'on water' : 'over land and sea'}`,
    pips: { icon, on: i.have, soon: i.jobs.length, of: i.most, l: `${i.have} of ${i.most} canoes and balloons` },
    foot: work.text || (lead ? `${lead.doing}${more > 0 ? `. ${more} more after it` : ''}` : i.full || (i.ready ? `${i.ready} ready: select people and right-click it to climb in` : 'Nothing is being made')),
    tone: work.text ? (work.short ? 'bad' : 'warn') : lead?.wait ? 'warn' : undefined,
    actions: [
      { id: 'make', label: lead ? `Build another ${what}` : `Build a ${what}`, face: '+', wood: i.wood, time: `${i.secs} s`, key: 'T', off: i.room <= 0, tip: i.full || 'The nearest idle Kin comes and makes one' },
      { id: 'make3', label: 'Build three', face: icon, key: 'Shift + T', off: i.room <= 0, tip: i.full || 'Three at once, each by its own Kin' },
      ...(i.ready ? [{ id: 'show', label: `Show ${i.ready} ready`, face: ICON_EYE, time: i.fade, tip: i.fade ? `Left empty, the first falls apart in ${i.fade}` : 'Fly to the next empty one' }] : []),
      ...(lead ? [{ id: 'cancel', label: 'Call one off', face: ICON_STOP, key: 'Delete', tip: 'The last begun: its Kin goes back to the village, the wood stays' }] : []),
    ],
  };
}

/** What floats over a building of the player's own. */
export function buildingMark(w: World, b: Building, dye: string): MarkSpec {
  const U = w.units;
  if (isKinMade(b) && U.siteOpen(b)) return siteMark(w, b);
  if (b.type === HUT && U.capOf(b)) return hutMark(w, b);
  if (isLodge(b.type)) return lodgeMark(w, b);
  if (b.type === STOREHOUSE) return storeMark(w, b);
  if (isYard(b.type)) return yardMark(w, b, dye);
  const work = workLine(w, b);
  const spec: MarkSpec = { title: BUILDING_TYPE_NAMES[b.type] ?? 'Building', foot: work.text, tone: work.text ? (work.short ? 'bad' : 'warn') : undefined };
  if (b.type === TOWER) {
    const up = U.list.find((u) => u.onTower && u.tower === b.id);
    spec.left = { icon: up ? ROLE_ICONS[up.role] ?? ICON_KIN : ICON_KIN, v: up ? '1 of 1' : '0 of 1', l: 'on guard' };
    spec.right = { icon: ICON_LOOKOUT, v: '45 m', l: 'sight' };
    spec.foot ||= up ? `${up.type === CALLER ? 'Your Spiritcaller' : `A ${ROLE_ONE[up.role] ?? 'warrior'}`} keeps watch` : 'Right-click it with warriors to post one';
  } else if (b.type === CIRCLE) {
    const n = U.list.filter((u) => u.order === ORDER_ACT && u.act === DO_PRAY && u.actId === b.id && u.state === ALIVE).length;
    spec.ring = { icon: ICON_MANA, v: `+${Math.round((n * MANA.busyMilli) / 1000)}`, part: Math.min(100, (n * 100) / 8), tint: 'spirit' };
    spec.left = { icon: ICON_PRAY, v: String(n), l: 'praying' };
    spec.right = { icon: ICON_TIME, v: '1 min', l: 'for this mana' };
    spec.foot ||= n ? 'Prayer adds mana every minute' : 'Right-click it with Kin: prayer adds mana';
  } else if (b.type === CAMPFIRE) {
    spec.ring = { icon: ICON_FIRE, v: '', part: 100, tint: 'food' };
    spec.foot ||= 'Lights the night. Your people gather here in the evening';
  } else if (b.type === WOODPILE) spec.ring = { icon: ICON_WOOD, v: String(w.woods.pile.get(b.id) ?? 0), part: 100, tint: 'wood' };
  return spec;
}

/** Another tribe's building that the player has found; the clicked one also says what it is for. */
export function foreignMark(w: World, b: Building, seen: boolean, more = false): MarkSpec {
  const i = buildingInfo(w, b, seen);
  return { title: i.title, sub: i.owner, foot: [i.state, more ? i.about : ''].filter(Boolean).join('. '), tone: b.fire > 0 && seen ? 'bad' : undefined };
}

/** Another tribe's person, or a Wanderer, that was clicked. */
export function personMark(u: Unit): MarkSpec {
  const i = unitInfo(u);
  return { title: i.title, sub: i.owner, foot: i.about };
}

/** Whether a Storehouse of the tribe has a food source in reach (step 194: the one it starts with seldom has). */
export const foodInReach = (w: World, v: number): boolean => (w.units.stores[v] ?? []).some((s) => {
  const b = s.food && w.units.building(s.id);
  return !!b && w.units.grovesNear(b).length > 0;
});

export function groveMark(w: World, v: number, name: string, g: Grove): MarkSpec {
  const reach = (w.units.stores[v] ?? []).some((s) => s.food && w.units.building(s.id) && w.units.grovesNear(w.units.building(s.id)!).includes(g));
  return {
    title: name, ring: { icon: ICON_FOOD, v: `${g.food}`, part: (g.food * 100) / Math.max(1, g.max), tint: 'food' },
    foot: g.bare ? 'Picked bare: it grows back slowly' : reach ? 'Idle Kin gather it for your Storehouse' : w.units.hasStorehouse(v) ? 'Right-click it with Kin, or build a Storehouse close by' : 'Build a Storehouse close by to gather it',
    tone: g.bare ? 'warn' : undefined,
  };
}
export function herdMark(w: World, v: number, h: Herd): MarkSpec {
  const live = Herds.live(h), meat = Herds.meat(h);
  return {
    title: 'Herd', left: { icon: ICON_HERD, v: String(live), l: 'animals' }, right: { icon: ICON_FOOD, v: String(meat || HERD.baskets), l: meat ? 'baskets to fetch' : 'baskets each' },
    foot: !w.units.hasStorehouse(v) ? 'Build a Storehouse to hunt' : live >= 2 ? 'Right-click it with up to four Kin to hunt' : live ? 'Too few to grow back' : 'Hunted out: another will come', tone: live < 2 ? 'warn' : undefined,
  };
}
export function heapMark(w: World, h: Heap): MarkSpec {
  return {
    title: 'Goods on the ground', left: { icon: ICON_FOOD, v: String(h.food), l: 'food' }, right: { icon: ICON_WOOD, v: String(h.logs.length), l: 'wood' },
    foot: `Anyone can take them. Gone in ${some(Math.max(1, Math.ceil((h.until - w.tick) / 600)), 'minute')}`,
  };
}
export function treeMark(w: World, t: number): MarkSpec {
  if (t === w.trees.old) return { title: 'The Old Giant', foot: 'It cannot be felled, but it drops logs' };
  const n = w.woods.logs[t], hands = w.units.list.filter((u) => u.order === ORDER_CHOP && u.tree === t).length;
  return { title: w.woods.state[t] === T_FALLEN ? 'Fallen tree' : 'Tree', sub: undefined, right: { icon: ICON_WOOD, v: String(n), l: n === 1 ? 'log left' : 'logs left' }, left: { icon: ICON_CHOP, v: String(hands), l: 'chopping' } };
}

/** Beds that stand empty in the tribe's Huts, and who would fill them: one order for each Hut, the nearest Kin first. */
export function fillHuts(w: World, v: number): { empty: number; orders: { hut: number; ids: number[] }[] } {
  const U = w.units, orders: { hut: number; ids: number[] }[] = [];
  const idle = new Set(U.list.filter((u) => freeKin(u, v)));
  // Those at home fill their own Hut's beds already: only the ones over its beds are free to go elsewhere.
  const over = new Map<number, number>();
  for (const u of idle) if (u.homeId && u.order === ORDER_WANDER) over.set(u.homeId, (over.get(u.homeId) ?? 0) + 1);
  for (const [id, n] of over) {
    const b = U.building(id);
    over.set(id, n + (b ? U.staying(id) - U.bedsOf(b) : 0));
  }
  let empty = 0;
  for (const b of w.buildings.list) {
    if (b.type !== HUT || U.villageOfSite(b) !== v || b.fire > 0) continue;
    const beds = U.bedsOf(b);
    let free = beds - Math.max(Math.min(beds, U.occupants.get(b.id) ?? 0), U.staying(b.id));
    if (free <= 0) continue;
    empty += free;
    const d = U.info(b).door, far = (u: Unit): number => (u.p[0] - d[0]) ** 2 + (u.p[1] - d[1]) ** 2 + (u.p[2] - d[2]) ** 2;
    const ids: number[] = [];
    for (const u of [...idle].sort((x, y) => far(x) - far(y) || x.id - y.id)) {
      if (!free) break;
      const home = u.order === ORDER_WANDER ? u.homeId : 0;
      if (home && (over.get(home) ?? 0) <= 0) continue;
      if (home) over.set(home, over.get(home)! - 1);
      idle.delete(u);
      ids.push(u.id);
      free--;
    }
    if (ids.length) orders.push({ hut: b.id, ids });
  }
  return { empty, orders };
}

/** Homes as good as taken: births stop when the Kin outnumber them (the rules' birthSlack). */
export function homesState(w: World, v: number): 'room' | 'nearly' | 'full' | 'most' {
  const U = w.units;
  if (U.population[v] >= U.popCap) return 'most';
  if (!U.birthRoom(v)) return 'full';
  return U.kinPop[v] >= U.housing[v] - 1 ? 'nearly' : 'room';
}

