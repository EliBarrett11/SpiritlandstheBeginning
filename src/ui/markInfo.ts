/**
 * Step 194: what floats over things in the world (marks.ts), worked out from the rules: each building's own figures, one
 * line on what matters now, and what can be done with it when it is clicked. Health is never told, only that a building
 * is damaged or burning (Elliott 2026-12-27). Reads the rules, changes nothing.
 */
import type { World } from '../sim';
import { BUILDING_TYPE_NAMES, CAMPFIRE, CIRCLE, DESTROYED, HUT, isKinBuilt, isKinMade, isLodge, isYard, LODGE_SHADE, LODGE_SHIELD, OUTPOST, PROGRESS_FULL, STOREHOUSE, TOWER, WOODPILE, type Building } from '../sim/buildings';
import { secretOf } from '../sim/scouting';
import { BUILD, FOOD, HERD, TRADE, WAR } from '../sim/economy';
import { CARRY_FOOD, CARRY_WOOD, HERD_ID, type Grove, type Heap } from '../sim/food';
import { Herds, type Herd } from '../sim/herds';
import { HALL_RULES, isBlessed, type Hall } from '../sim/hall';
import { HEAD_RULES, prayerNeed, prayerSeconds, type WatcherHead } from '../sim/heads';
import { isGreat, MANA, Spells, SPELLS } from '../sim/spells';
import { ALIVE, CALLER, DEAD, DO_PRAY, DROWNED, EVE_INSIDE, KIN, ORDER_ACT, ORDER_CHOP, unitsFromCm, type Unit } from '../sim/units';
import { T_FALLEN } from '../sim/wood';
import { glyphIcon, ICON_BALLOON, ICON_BIRTH, ICON_BUILD, ICON_CALLER, ICON_CANOE, ICON_CHOP, ICON_EMBER, ICON_EYE, ICON_FIRE, ICON_FOOD, ICON_HERD, ICON_HUT, ICON_KIN, ICON_LOOKOUT, ICON_MANA, ICON_PRAY, ICON_SHADE, ICON_SHIELD, ICON_SINGER, ICON_STOP, ICON_TIME, ICON_TRADE, ICON_TRAIN, ICON_WOOD } from './icons';
import { buildingInfo, unitInfo } from './inspect';
import { spellGlyph } from './spellBar';
import type { MarkAction, MarkSpec } from './marks';
import { tradeText, type TradeWatch } from './tradeWatch';
import { routeRate, wayMetres } from './outpostPlan';
import { yardInfo } from './yardInfo';
import { boarding } from '../input/vesselPick';
import { BALLOON, VESSEL, VESSEL_NAMES, type Vessel } from '../sim/vessels';
import { TRIBE_NAMES } from '../sim/matchOptions';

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

/** Step 247 (Elliott): a home: who lives there, its free places and what opens the locked ones, the next child, the wood for its next size. */
function hutMark(w: World, b: Building): MarkSpec {
  const U = w.units, v = U.villageOfSite(b), cap = U.capOf(b), size = b.fromSize >= 0 ? b.fromSize : b.size;
  const folk = U.list.filter((u) => u.homeId === b.id && u.type === KIN && u.state !== DEAD && u.state !== DROWNED).sort((x, y) => x.role - y.role || x.id - y.id);
  const near = U.food.on ? U.homeStoreNear(b, v) : null, fed = U.homeFed(b, v), fire = U.homeFire(b, v), free = Math.max(0, cap - folk.length), raises = U.raises(b, v), staying = U.staying(b.id);
  const secs = Math.max(0, Math.ceil((BUILD.birthFull - b.birthT) / Math.max(1, U.birthGain(b)))), next = SIZES[size + 1];
  const cost = !next ? 0 : b.growNeed || (near ? U.growCost(near.id, v) : 0), light = U.homeLight.get(b.id) ?? 0, metres = BUILD.homeReachCm / 100;
  const work = workLine(w, b), guards = U.guards(b.id);
  let foot = '', tone: MarkSpec['tone'];
  if (U.storms.get(b.id)?.by) {
    foot = 'Enemies are inside, driving your people out';
    tone = 'bad';
  } else if (work.text) {
    foot = work.text;
    tone = b.fire > 0 || work.short ? 'bad' : 'warn';
  } else if (!near && U.food.on) {
    foot = `Build a Storehouse by food, within ${metres} m, and children come`;
    tone = 'warn';
  } else if (free && U.population[v] >= U.popCap) foot = 'The tribe is as large as it can be';
  else if (!fed && free) {
    foot = 'Its Storehouse has no food left: no child comes until there is';
    tone = 'warn';
  } else if (raises) foot = 'Raising a child';
  else if (free) {
    foot = 'A child needs two people living here';
    tone = 'warn';
  } else if (!next) foot = 'Full, and as large as a home gets';
  else foot = near && U.homeStore(b, v, CARRY_WOOD) ? `Full: it takes wood to grow ${next}` : `Full: it waits for wood to grow ${next}`;
  const actions: MarkAction[] = staying ? [{ id: 'out', label: 'All out', face: ICON_KIN, tip: guards ? 'Its guards and everyone you sent inside come out' : 'Everyone you sent inside comes out' }] : [];
  // What opens each place still locked: food the first two, wood the rest.
  const hungry = size === 0 ? Math.max(0, BUILD.houses[0] - cap) : 0;
  return {
    title: `${['Small', 'Medium', 'Large'][size]} home`,
    left: { icon: ICON_KIN, v: `${folk.length} of ${cap}`, l: 'live here' },
    ring: { icon: ICON_BIRTH, v: raises && fed ? clock(secs) : free ? 'waits' : 'full', part: free ? (b.birthT * 100) / BUILD.birthFull : 100, tint: free && !(raises && fed) ? 'bad' : 'gold' },
    right: { icon: ICON_WOOD, v: next ? (cost ? `${b.growT} of ${cost}` : 'none') : 'Large', l: next ? `to ${next}` : 'fully grown' },
    folk: folk.map((u) => ({ id: u.id, role: u.role, tribe: u.tribe, name: ROLE_ONE[u.role] ?? 'Kin', inside: u.inside || (u.eve === EVE_INSIDE && u.hutId === b.id) })),
    free, foot, tone, actions,
    locked: [
      ...Array.from({ length: hungry }, () => ({ icon: ICON_FOOD, tip: `Opened by a Storehouse with food within ${metres} m` })),
      ...Array.from({ length: BUILD.houses[2] - Math.max(cap, BUILD.houses[0]) }, () => ({ icon: ICON_WOOD, tip: 'Opened with wood, once every other place is taken' })),
    ],
    needs: [
      { icon: ICON_FOOD, on: fed, l: fed ? 'Fed' : 'No food', tip: `Food and wood come from the nearest Storehouse within ${metres} m that has a food source` },
      { icon: ICON_FIRE, on: light > 0, l: light ? `+${light}%` : fire ? 'Nobody at the fire' : 'No fire', tip: `The more people sit at a Campfire within ${metres} m, the faster children come: twice as fast with ${BUILD.fireFolk}` },
    ],
  };
}

/** Step 201: how many of a tribe's homes a building at a place would serve, or serves (Storehouse, Campfire, Spirit Circle). */
/** Step 216 (Elliott): which of a tribe's homes have no Campfire in reach, and which no supplied Storehouse (step 247). */
export function homesLacking(w: World, v: number): { fire: Building[]; store: Building[] } {
  const U = w.units, homes = w.buildings.list.filter((h) => U.capOf(h) > 0 && U.villageOfSite(h) === v);
  return { fire: homes.filter((h) => !U.homeFire(h, v)), store: U.food.on ? homes.filter((h) => !U.homeStoreNear(h, v)) : [] };
}

/** Step 247: where the Storehouse and the Campfire stand that a home at a place would use (null: none in reach). */
export function servesAt(w: World, v: number, p: readonly number[]): { store: readonly number[] | null; fire: readonly number[] | null } {
  const U = w.units, r = unitsFromCm(BUILD.homeReachCm) ** 2, d = (c: readonly number[]): number => c.reduce((n, x, k) => n + (x - p[k]) ** 2, 0);
  const store = (U.stores[v] ?? []).filter((s) => s.food && d(s.drop) <= r && U.supplied(s)).sort((a, b) => d(a.drop) - d(b.drop))[0];
  const fire = [...U.hearths.values()].filter((h) => h.village === v && d(h.centre) <= r).sort((a, b) => b.folk - a.folk || a.id - b.id)[0];
  return { store: store?.drop ?? null, fire: fire?.centre ?? null };
}

/** Step 216: what a home built at a place would lack: '' if nothing. */
export function lackingAt(w: World, v: number, p: readonly number[]): string {
  const U = w.units, r = unitsFromCm(BUILD.homeReachCm) ** 2;
  const near = (t: (b: Building) => boolean): boolean => w.buildings.list.some((b) => t(b) && b.state !== DESTROYED && U.villageOfSite(b) === v && U.info(b).c.reduce((n, x, k) => n + (x - p[k]) ** 2, 0) <= r);
  const fire = near((b) => b.type === CAMPFIRE), store = !U.food.on || near((b) => b.type === STOREHOUSE);
  return fire && store ? '' : `no ${[fire ? '' : 'Campfire', store ? '' : 'Storehouse'].filter(Boolean).join(' or ')} within ${BUILD.homeReachCm / 100} m`;
}

export function homesInReach(w: World, v: number, p: readonly number[]): number {
  const U = w.units, r = unitsFromCm(BUILD.homeReachCm) ** 2;
  return w.buildings.list.filter((h) => U.capOf(h) > 0 && U.villageOfSite(h) === v && U.info(h).c.reduce((n, x, k) => n + (x - p[k]) ** 2, 0) <= r).length;
}

function lodgeMark(w: World, b: Building): MarkSpec {
  const U = w.units, role = b.type - LODGE_SHIELD + 1, q = U.queueOf(b.id), line = q?.ids ?? [];
  const first = line.length ? U.byId(line[0]) : undefined, inside = !!first?.inside;
  const cost = WAR.trainMana[role - 1] * 1000, got = inside ? Math.min(cost, q!.got) : 0;
  const T = U.spells.tribes[U.villageOfSite(b)], rate = T && T.training ? (T.lodgeGain * 10) / T.training : 0;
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

/** Step 251: how many of a tribe's Kin gather food at the sources round a store. */
function gatherersAt(U: World['units'], b: Building, v: number): { sources: number; hands: number } {
  const herds = U.herdsNear(b), ids = new Set([...U.grovesNear(b).map((g) => g.id), ...herds.map((h) => HERD_ID + h.id)]);
  const at = U.list.filter((u) => u.village === v && u.grove > 0 && ids.has(u.grove)).length, fetch = U.list.filter((u) => u.village === v && U.worksFor(u.id, b.id, CARRY_FOOD)).length;
  return { sources: ids.size, hands: Math.max(at, fetch) };
}

/** Step 251: an Outpost: what lies there, what its traders carry off, who keeps watch. */
function outpostMark(w: World, b: Building, trade?: TradeWatch): MarkSpec {
  const U = w.units, v = U.villageOfSite(b), F = U.food, food = F.stored(b.id), wood = w.woods.pile.get(b.id) ?? 0, work = workLine(w, b);
  const r = F.routes.get(b.id), to = r?.to ? w.buildings.byId(r.to) : undefined, t = r && trade?.trade(w, r), n = r ? U.carriersOn(r) : 0, { sources, hands } = gatherersAt(U, b, v);
  const cut = U.list.filter((u) => u.village === v && U.worksFor(u.id, b.id, CARRY_WOOD)).length;
  const full = !!to && F.stored(to.id) >= FOOD.storeMax && (w.woods.pile.get(to.id) ?? 0) >= TRADE.woodLow;
  const bad = work.text ? work.short : !!t?.raided || !r?.to || r.cut;
  const foot = work.text || (t?.raided ? 'Its traders are under attack' : !r?.to ? 'It sends nowhere: click it, then right-click one of your Storehouses' : r.cut ? 'Its path is cut: goods wait until there is a way again'
    : to && U.siteOpen(to) ? 'Its Storehouse is still being built' : !sources && !food ? 'No fruit or herd in reach' : full ? 'Its Storehouse is full: gathering rests' : t && (t.food || t.wood) ? `Sent ${tradeText(t)}` : n ? 'Its first goods are on the way' : 'Its goods wait for Kin who have nothing better to do');
  const folk = U.towerFolk(b.id), up = folk.find((u) => u.onTower), coming = folk.find((u) => !u.onTower), metres = r ? Math.round(wayMetres(r.pts)) : 0;
  return {
    title: 'Outpost',
    left: { icon: ICON_KIN, v: `${n} of ${TRADE.carriers}`, l: 'traders' },
    ring: { icon: ICON_FOOD, v: String(food), part: Math.min(100, (food * 100) / TRADE.keep), tint: 'food' },
    right: { icon: ICON_WOOD, v: String(wood), l: 'wood' },
    needs: [
      { icon: ICON_FOOD, on: hands > 0, l: `${hands} gather`, tip: `${some(sources, 'food source')} in reach. Kin gather while its Storehouse has room` },
      { icon: ICON_CHOP, on: cut > 0, l: `${cut} cut wood`, tip: `Kin cut wood here only while its Storehouse has fewer than ${TRADE.woodLow} logs` },
      { icon: ICON_LOOKOUT, on: !!up, l: up ? 'watched' : coming ? 'on the way' : 'no watch', tip: 'One person can keep watch on top and sees 45 m round' },
      ...(r?.to ? [{ icon: ICON_TRADE, on: !r.cut, l: `${metres} m`, tip: `At this length four traders carry about ${routeRate(metres, sources || Infinity)} baskets a minute` }] : []),
    ],
    sub: r?.to ? 'Right-click another Storehouse to send its goods there' : undefined,
    foot, tone: bad ? 'bad' : work.text || (!sources && !food) ? 'warn' : undefined,
    actions: U.towerReady(b) ? towerActions(U, b, up, coming) : [],
  };
}

function storeMark(w: World, b: Building, trade?: TradeWatch): MarkSpec {
  const U = w.units, v = U.villageOfSite(b), food = U.food.stored(b.id), wood = w.woods.pile.get(b.id) ?? 0, work = workLine(w, b), { sources, hands } = gatherersAt(U, b, v);
  let foot = work.text;
  // Step 216: what comes in (step 251: from any number of Outposts).
  const ways = [...U.food.routes.values()].filter((q) => q.to === b.id && q.village === v && U.stores[v]?.some((s) => s.id === q.from)), sum = { food: 0, wood: 0 };
  let raided = false;
  for (const q of ways) {
    const t = trade?.trade(w, q);
    sum.food += t?.food ?? 0;
    sum.wood += t?.wood ?? 0;
    raided ||= !!t?.raided;
  }
  const from = ways.length === 1 ? 'its Outpost' : `${ways.length} Outposts`;
  if (!foot && ways.length) foot = raided ? 'Traders on the way here are under attack' : sum.food || sum.wood ? `Got ${tradeText(sum)} from ${from}` : `${ways.length === 1 ? 'Its Outpost sends' : `${ways.length} Outposts send`} goods here`;
  const stores = U.stores[v] ?? [], st = stores.find((s) => s.id === b.id), served = w.buildings.list.filter((h) => U.capOf(h) > 0 && U.villageOfSite(h) === v && U.homeStoreNear(h, v)?.id === b.id).length;
  const cut = U.list.filter((u) => u.village === v && U.worksFor(u.id, b.id, CARRY_WOOD)).length;
  const ok = !U.food.on || (!!st && U.supplied(st));
  if (!foot && U.food.on) foot = !ok ? 'No fruit or herd in reach: homes here have no food' : !food ? 'No food left: no children come until there is' : sources ? `${some(sources, 'food source')} in reach` : 'No food source in reach: what it has will run out';
  return {
    title: 'Storehouse',
    left: { icon: ICON_HUT, v: String(served), l: served === 1 ? 'home shares it' : 'homes share it' },
    ring: { icon: ICON_FOOD, v: String(food), part: (food * 100) / FOOD.storeMax, tint: 'food' },
    right: { icon: ICON_WOOD, v: `${wood} of ${FOOD.woodFull}`, l: 'wood' },
    needs: [
      { icon: ICON_FOOD, on: hands > 0, l: `${hands} gather`, tip: `Up to ${BUILD.foodHands} Kin at each food source, while there is room` },
      { icon: ICON_CHOP, on: cut > 0, l: `${cut} of ${BUILD.woodHands} cut wood`, tip: 'Kin do this by themselves until the store is full' },
      ...(served ? [{ icon: ICON_BUILD, on: true, l: `${U.growCost(b.id, v)} wood`, tip: 'What the next bigger home here costs. Each one makes the next dearer' }] : []),
    ],
    foot, tone: work.text ? (work.short ? 'bad' : 'warn') : raided ? 'bad' : !ok || (U.food.on && !food) ? 'warn' : undefined,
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

/** Step 212: a canoe or balloon: whose it is, its seats, and what can be done with it. `chosen`: people of yours are selected. */
export function vesselMark(w: World, v: Vessel, me: number, chosen: boolean): MarkSpec {
  const VS = w.units.vessels, name = VESSEL_NAMES[v.kind], what = name.toLowerCase(), n = VS.aboard(v), mine = v.village === me, b = boarding(VS, v, me);
  const coming = w.units.list.filter((u) => u.village === me && u.state === ALIVE && u.board === v.id).length, right = chosen ? 'right-click' : 'select people, then right-click';
  const left = n || v.emptySince < 0 || w.units.atHome(v) ? Infinity : Math.ceil((VESSEL.decayTicks - (w.tick - v.emptySince)) / 10);
  const up = v.kind === BALLOON && !v.grounded;
  let foot = '';
  let tone: MarkSpec['tone'];
  if (coming) foot = `${coming === 1 ? 'One of yours is' : `${coming} of yours are`} on the way to climb in`;
  else if (b === 'held') foot = 'Enemies are aboard: it can be taken only when it is empty';
  else if (b === 'take') foot = `Empty: ${right} to climb in, and it is yours`;
  else if (mine && n) foot = up ? 'Click it to choose everyone aboard, then right-click where to go. L lands it' : 'Click it to choose everyone aboard, then right-click where to go';
  else if (b === 'climb') foot = `Empty: ${right} to climb in`;
  else if (b === 'away') foot = up ? 'In the air' : 'Out of reach from the shore';
  if (left <= 90 && !coming) {
    foot = `Left alone here, it falls apart in ${clock(left)}`;
    tone = 'warn';
  }
  return {
    title: name, sub: mine ? `Your ${what}` : `${TRIBE_NAMES[v.village % 4]} tribe`,
    pips: { icon: v.kind === BALLOON ? ICON_BALLOON : ICON_CANOE, on: n, soon: Math.min(coming, v.seats.length - n), of: v.seats.length, l: `${n} of ${v.seats.length} seats taken` },
    foot, tone,
  };
}

/** Step 208: Kin at prayer at a Spirit Circle, or on their way there. */
const prayingHere = (w: World, b: Building): number => w.units.list.filter((u) => u.state === ALIVE && w.units.prayingAt(u) === b.id).length;
/** The mana a minute that comes from those there: their share of the tribe's. */
function prayerMana(w: World, b: Building): number {
  const T = w.units.spells.tribes[w.units.villageOfSite(b)], n = w.units.list.filter((u) => u.state === ALIVE && u.acting && w.units.prayingAt(u) === b.id).length;
  if (!T || !n) return 0;
  const mana = Spells.income(T.from) - T.from.caller * MANA.callerMilli;
  return Math.round((mana * n * MANA.pray) / Math.max(1, Spells.spirit(T.from)) / 1000);
}
/** Step 241 (Elliott): a ring for each kind a Watch Tower can call; the ring of whoever is up chooses that one. */
function towerActions(U: World['units'], b: Building, up: Unit | undefined, coming: Unit | undefined): MarkAction[] {
  const rings: MarkAction[] = [1, 2, 3, 4, 0].map((role) => {
    const name = role ? ROLE_ONE[role] : 'Spiritcaller', id = `tower${role}`, face = role ? ROLE_ICONS[role] : ICON_CALLER, one = role ? `The nearest ${name}` : 'Your Spiritcaller';
    if (up && U.towerKind(up) === role) return { id, face, label: 'Choose', on: true, tip: `${role ? `The ${name}` : 'Your Spiritcaller'} up here is chosen, to be given orders` };
    if (coming && U.towerKind(coming) === role) return { id, face, label: name, off: true, tip: 'On the way here' };
    const none = !U.towerAble(b, role).length;
    return { id, face, label: name, off: none, tip: none ? (role ? `No ${name} is free to come` : 'Your Spiritcaller is not free to come') : `${one} comes to keep watch${up ? '; whoever is up stays until then' : ''}` };
  });
  if (up || coming) rings.push({ id: 'towerout', label: up ? 'Come down' : 'Call back', face: ICON_STOP, tip: up ? 'The tower is left empty; whoever was up stands at its foot' : 'Whoever is on the way stops' });
  return rings;
}

/** What floats over a building of the player's own. */
export function buildingMark(w: World, b: Building, dye: string, trade?: TradeWatch): MarkSpec {
  const U = w.units;
  if (isKinMade(b) && U.siteOpen(b)) return siteMark(w, b);
  if (b.type === HUT && U.capOf(b)) return hutMark(w, b);
  if (isLodge(b.type)) return lodgeMark(w, b);
  if (b.type === STOREHOUSE) return storeMark(w, b, trade);
  if (b.type === OUTPOST) return outpostMark(w, b, trade);
  if (isYard(b.type)) return yardMark(w, b, dye);
  const work = workLine(w, b);
  const spec: MarkSpec = { title: BUILDING_TYPE_NAMES[b.type] ?? 'Building', foot: work.text, tone: work.text ? (work.short ? 'bad' : 'warn') : undefined };
  if (b.type === TOWER) {
    const folk = U.towerFolk(b.id), up = folk.find((u) => u.onTower), coming = folk.find((u) => !u.onTower);
    const named = (u: Unit): string => (u.type === CALLER ? 'Your Spiritcaller' : `${u.role === 2 ? 'An' : 'A'} ${ROLE_ONE[u.role] ?? 'warrior'}`);
    spec.left = { icon: up ? (up.type === CALLER ? ICON_CALLER : ROLE_ICONS[up.role] ?? ICON_KIN) : ICON_KIN, v: up ? '1 of 1' : '0 of 1', l: 'on guard' };
    spec.right = { icon: ICON_LOOKOUT, v: '45 m', l: 'sight' };
    spec.foot ||= coming ? `${named(coming)} is on the way${up ? ' to take over' : ''}` : up ? `${named(up)} keeps watch` : 'Nobody keeps watch: click it to call someone';
    if (U.towerReady(b)) spec.actions = towerActions(U, b, up, coming);
  } else if (b.type === CIRCLE) {
    const n = prayingHere(w, b);
    spec.ring = { icon: ICON_MANA, v: `+${prayerMana(w, b)}`, part: Math.min(100, (n * 100) / 20), tint: 'spirit' };
    spec.left = { icon: ICON_PRAY, v: String(n), l: 'praying' };
    spec.right = { icon: ICON_TIME, v: '1 min', l: 'for this mana' };
    spec.foot ||= U.callerReturn(U.villageOfSite(b)) >= 0 ? 'Its light is out until your Spiritcaller returns' : 'Kin come to pray by themselves. Right-click it with more, and they stay';
  } else if (b.type === CAMPFIRE) {
    const h = U.hearths.get(b.id), n = h?.folk ?? 0, homes = h?.homes.length ?? 0, light = Math.trunc((100 * n) / BUILD.fireFolk);
    spec.ring = { icon: ICON_FIRE, v: `${n} of ${BUILD.fireFolk}`, part: light, tint: 'spirit' };
    spec.left = { icon: ICON_BIRTH, v: `+${light}%`, l: 'faster growth' };
    spec.right = { icon: ICON_HUT, v: String(homes), l: homes === 1 ? 'home lit' : 'homes lit' };
    spec.foot ||= n >= BUILD.fireFolk ? 'Full: homes grow twice as fast' : homes ? 'Idle Kin come by themselves. Right-click it with anyone else' : `Homes within ${BUILD.homeReachCm / 100} m will have its light`;
  } else if (b.type === WOODPILE) spec.ring = { icon: ICON_WOOD, v: String(w.woods.pile.get(b.id) ?? 0), part: 100, tint: 'wood' };
  return spec;
}

// ---------------------------------------------------------------- step 217: the ancient sites
/** Everyone of a tribe's who prays at a Watcher Head or the Hall (its actId), or is on the way there. */
export const atSite = (w: World, v: number, actId: number): Unit[] => w.units.list.filter((u) => u.village === v && u.state === ALIVE && u.order === ORDER_ACT && u.act === DO_PRAY && u.actId === actId);

/** From where someone can walk to a point (by grid point, 1: they can). Kept until the land moves. */
const walks = new WeakMap<World, Map<number, { land: number; at: number; seen: Uint8Array }>>();
export function walkTo(w: World, point: number): Uint8Array {
  let m = walks.get(w);
  if (!m) walks.set(w, (m = new Map()));
  const had = m.get(point);
  if (had && had.land === w.terrain.version && w.tick - had.at < 100) return had.seen;
  const seen = w.units.paths.reachFrom(point);
  m.set(point, { land: w.terrain.version, at: w.tick, seen });
  return seen;
}

/** A Watcher Head: the spell it offers, how far the prayer is, who prays, and what comes next. */
export function headMark(w: World, v: number, h: WatcherHead, seen: boolean): MarkSpec {
  const title = 'Watcher Head', H = w.units.heads, R = HEAD_RULES;
  if (!seen) return { title, foot: 'Out of sight now. Right-click it with anyone chosen to pray there' };
  if (!H.awake(h)) {
    const secs = Math.max(0, Math.ceil((h.sleepUntil - w.tick) / 10));
    return { title, sub: 'Asleep', ring: { icon: ICON_TIME, v: clock(secs), part: 100 - (secs * 1000) / R.sleepTicks, tint: 'gold' }, foot: 'It wakes with three new spells' };
  }
  const spell = H.showing(h), S = SPELLS[spell], need = prayerNeed(spell), got = Math.min(need, h.progress[v] ?? 0);
  const there = atSite(w, v, R.idBase + h.id), n = there.filter((u) => u.acting).length, coming = there.length - n;
  const rival = h.praying.some((k, t) => t !== v && k > 0), part = Math.floor((got * 100) / need);
  const gives = isGreat(spell) ? `a quarter of the mana for ${S.name}` : `one charge of ${S.name}`;
  let foot = `Right-click it with anyone chosen: prayer gives ${gives}`, tone: MarkSpec['tone'];
  if (rival) {
    foot = n ? 'Another tribe prays here too: it fills for nobody' : 'Another tribe is praying here';
    tone = 'bad';
  } else if (n) foot = `Gives ${gives}${n < R.capKin ? '. More people, sooner' : ''}`;
  else if (coming) foot = `${some(coming, 'person is', 'people are')} on the way`;
  return {
    title, sub: S.name,
    left: { icon: ICON_PRAY, v: n > R.capKin ? String(n) : `${n} of ${R.capKin}`, l: n > R.capKin ? `praying, ${R.capKin} count` : coming && n ? `praying, ${coming} coming` : 'praying' },
    ring: { icon: glyphIcon(spellGlyph(S.name)), v: `${part}%`, part, tint: rival && n ? 'bad' : 'spirit' },
    right: { icon: ICON_TIME, v: rival && n ? 'waits' : clock(prayerSeconds(need, got, n || R.refKin)), l: n ? 'left' : `with ${R.refKin} people` },
    pips: { icon: ICON_MANA, on: R.perWake - h.done, of: R.perWake, l: `${R.perWake - h.done === 1 ? 'spell' : 'spells'} left` },
    foot, tone,
    actions: [
      { id: 'head1', label: 'Send one', face: '+', tip: 'The nearest idle Kin goes to pray here' },
      { id: 'head5', label: 'Five more', face: ICON_PRAY, tip: 'The five nearest idle Kin go to pray here' },
      ...(there.length ? [{ id: 'headback', label: 'All back', face: ICON_STOP, tip: 'Everyone you sent here stops praying' }] : []),
    ],
  };
}

/** The Hall of the First Ones: what its blessing gives, and how the prayer goes. */
export function hallMark(w: World, v: number, H: Hall, seen: boolean): MarkSpec {
  const R = HALL_RULES, title = 'Hall of the First Ones';
  const left = { icon: ICON_KIN, v: `+${R.speedPct - 100}%`, l: 'speed' }, right = { icon: ICON_EYE, v: `+${R.rangePct - 100}%`, l: 'spell reach' };
  if (H.used[v]) {
    const on = isBlessed(H, v, H.blessed[v]) && w.units.byId(H.blessed[v])?.state === ALIVE;
    return { title, left, right, ring: { icon: ICON_PRAY, v: on ? 'blessed' : 'given', part: on ? 100 : 0, tint: 'gold' }, foot: on ? 'Your Spiritcaller is blessed until they fall' : 'Your tribe was blessed here. It is given once a match' };
  }
  const got = H.prayer[v] ?? 0, there = atSite(w, v, R.actId).length > 0, secs = Math.ceil((R.prayTicks - got) / 10);
  const rival = seen && H.prayer.some((p, t) => t !== v && p > 0);
  return {
    title, sub: 'Blesses one Spiritcaller of each tribe', left, right,
    ring: { icon: ICON_PRAY, v: clock(secs), part: (got * 100) / R.prayTicks, tint: 'gold' },
    foot: got ? 'Your Spiritcaller prays: leaving starts it over' : there ? 'Your Spiritcaller is on the way' : rival ? 'Another Spiritcaller is praying here' : `Right-click it with your Spiritcaller. The blessed also take ${100 - R.hurtPct}% less harm`,
    tone: !got && rival ? 'bad' : undefined,
    actions: there ? [] : [{ id: 'hall', label: 'Send your Spiritcaller', face: ICON_PRAY, tip: 'Your Spiritcaller goes to the altar to pray' }],
  };
}

/** Another tribe's building that the player has found; the clicked one also says what it is for. */
export function foreignMark(w: World, b: Building, seen: boolean, more = false, spies = false): MarkSpec {
  const i = buildingInfo(w, b, seen);
  // Step 234: with Shades chosen, what they would do there.
  if (spies && !b.fire && (isKinBuilt(b.type) || secretOf(b.type) >= 0)) return { title: i.title, sub: i.owner, foot: isKinBuilt(b.type) ? 'Right-click: set it on fire from behind' : 'Right-click in disguise: steal its secrets' };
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
  return !!b && w.units.grovesNear(b).length + w.units.herdsNear(b).length > 0;
});

export function groveMark(w: World, v: number, name: string, g: Grove): MarkSpec {
  const reach = (w.units.stores[v] ?? []).some((s) => s.food && w.units.building(s.id) && w.units.grovesNear(w.units.building(s.id)!).some((o) => o.id === g.id));
  return {
    title: name, ring: { icon: ICON_FOOD, v: `${g.pickers.filter((id) => w.units.byId(id)?.village === v).length} of ${BUILD.foodHands}`, part: g.bare ? 0 : 100, tint: 'food' },
    foot: g.bare ? 'Under water: nothing grows here now' : reach ? 'Kin gather it for your Storehouse. It never runs out' : w.units.hasStorehouse(v) ? 'Right-click it with Kin, or build a Storehouse close by' : 'Build a Storehouse close by to gather it',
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

/** How full a tribe's homes are: children stop when no place is free. */
export function homesState(w: World, v: number): 'room' | 'nearly' | 'full' | 'most' {
  const U = w.units;
  if (U.population[v] >= U.popCap) return 'most';
  const free = U.housing[v] - U.population[v];
  return free <= 0 ? 'full' : free <= 2 ? 'nearly' : 'room';
}

