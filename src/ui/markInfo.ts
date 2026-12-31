/**
 * Step 194: what floats over things in the world (marks.ts), worked out from the rules: each building's own figures, one
 * line on what matters now, and what can be done with it when it is clicked. Health is never told, only that a building
 * is damaged or burning (Elliott 2026-12-27). Reads the rules, changes nothing.
 */
import type { World } from '../sim';
import { BUILDING_TYPE_NAMES, CAMPFIRE, CIRCLE, HUT, isKinBuilt, isKinMade, isLodge, isYard, woodNeedOf, LODGE_SHADE, LODGE_SHIELD, PROGRESS_FULL, STOREHOUSE, TOWER, WOODPILE, type Building } from '../sim/buildings';
import { secretOf } from '../sim/scouting';
import { BUILD, FOOD, WAR } from '../sim/economy';
import type { Heap } from '../sim/food';
import { HALL_RULES, isBlessed, type Hall } from '../sim/hall';
import { HEAD_RULES, prayerNeed, prayerSeconds, type WatcherHead } from '../sim/heads';
import { isGreat, MANA, Spells, SPELLS } from '../sim/spells';
import { SPRING_RULES, springActId, springLeft, type Spring } from '../sim/springs';
import { ALIVE, CALLER, DEAD, DO_PRAY, DROWNED, EVE_INSIDE, KIN, ORDER_ACT, ORDER_CHOP, type Unit } from '../sim/units';
import { T_FALLEN } from '../sim/wood';
import { glyphIcon, ICON_BALLOON, ICON_BIRTH, ICON_BUILD, ICON_CALLER, ICON_CANOE, ICON_CHOP, ICON_EMBER, ICON_EYE, ICON_FIRE, ICON_GOODS, ICON_HUT, ICON_KIN, ICON_LOOKOUT, ICON_MANA, ICON_PRAY, ICON_SHADE, ICON_SHIELD, ICON_SINGER, ICON_SPRING, ICON_STOP, ICON_STORE, ICON_TIME, ICON_TRAIN, ICON_WOOD } from './icons';
import { buildingInfo, unitInfo } from './inspect';
import { spellGlyph } from './spellBar';
import type { MarkAction, MarkSpec } from './marks';
import type { TradeWatch } from './tradeWatch';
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
    right: b.fromSize >= 0 ? undefined : { icon: ICON_WOOD, v: `${b.woodUsed + b.siteWood} of ${b.woodNeed}`, l: 'wood here' },
    foot: work.text, tone: work.short ? 'bad' : crew ? undefined : 'warn',
    actions: b.fromSize >= 0 ? [] : [{ id: 'cancel', label: 'Cancel', face: ICON_STOP, key: 'Delete', tip: 'The wood goes back to your stores, the Kin to village life' }],
  };
}

/** Who lives in a building, those inside bright. */
function folkOf(w: World, b: Building): { list: Unit[]; folk: NonNullable<MarkSpec['folk']>; free: number } {
  const U = w.units, list = U.list.filter((u) => u.homeId === b.id && u.type === KIN && u.state !== DEAD && u.state !== DROWNED).sort((x, y) => x.role - y.role || x.id - y.id);
  return { list, folk: list.map((u) => ({ id: u.id, role: u.role, tribe: u.tribe, name: ROLE_ONE[u.role] ?? 'Kin', inside: u.inside || (u.eve === EVE_INSIDE && u.hutId === b.id) })), free: Math.max(0, U.capOf(b) - list.length) };
}
/** The next child of a home: when it comes, or why none does. */
function childOf(w: World, b: Building): { icon: string; on: boolean; l: string; tip: string } | null {
  const U = w.units, v = U.villageOfSite(b);
  if (U.raises(b, v)) return { icon: ICON_BIRTH, on: true, l: clock(Math.max(0, Math.ceil((BUILD.birthFull - b.birthT) / Math.max(1, U.birthGain())))), tip: 'Until the next child' };
  if (U.population[v] >= U.popCap) return { icon: ICON_BIRTH, on: false, l: 'tribe is full', tip: 'The tribe is as large as it can be' };
  if (U.food.on && !U.settlementOf(b.id)) return { icon: ICON_BIRTH, on: false, l: 'no Storehouse', tip: 'Your tribe lost the Food here: no child is born until it has a Storehouse on it again' };
  if (U.housed[v] >= U.housing[v]) return { icon: ICON_BIRTH, on: false, l: 'no free place', tip: 'Every home is full: build more Huts, or let your Kin make them bigger' };
  return { icon: ICON_BIRTH, on: false, l: 'waits', tip: 'A child needs two people living here' };
}
const litSign = (w: World, b: Building): { icon: string; on: boolean; l: string; tip: string }[] => ((w.units.homeLight.get(b.id) ?? 0) > 0 ? [{ icon: ICON_FIRE, on: true, l: 'lit', tip: 'Lit by the Campfire of its region: it sees further at night and gives a little mana' }] : []);

/** A home: who lives there, its free places, the next child, and the places its Kin will add with Wood. */
function hutMark(w: World, b: Building): MarkSpec {
  const U = w.units, cap = U.capOf(b), size = b.fromSize >= 0 ? b.fromSize : b.size, { folk, free } = folkOf(w, b), work = workLine(w, b), guards = U.guards(b.id);
  let foot = '', tone: MarkSpec['tone'];
  if (U.storms.get(b.id)?.by) {
    foot = 'Enemies are inside, driving your people out';
    tone = 'bad';
  } else if (work.text) {
    foot = work.text;
    tone = b.fire > 0 || work.short ? 'bad' : 'warn';
  }
  const actions: MarkAction[] = [];
  if (U.staying(b.id)) actions.push({ id: 'out', label: 'All out', face: ICON_KIN, tip: guards ? 'Its guards and everyone you sent inside come out' : 'Everyone you sent inside comes out' });
  const child = childOf(w, b);
  return {
    title: size === 2 ? 'Large home' : size ? 'Medium home' : 'Home',
    folk, free, foot, tone, actions,
    locked: Array.from({ length: BUILD.houses[2] - cap }, () => ({ icon: ICON_WOOD, tip: `Your Kin add places by themselves once this home is full and there is Wood to spare (${U.growCost(b)} for the next)` })),
    needs: [...(child ? [child] : []), ...litSign(w, b)],
  };
}

/** Homes that raise no children because their tribe lost the Storehouse of their region. */
export function homesLost(w: World, v: number): Building[] {
  const U = w.units;
  return U.food.on ? w.buildings.list.filter((h) => h.type === HUT && U.capOf(h) > 0 && U.villageOfSite(h) === v && !U.settlementOf(h.id)) : [];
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

/** A Storehouse: the Huts it and those linked with it allow, who lives and works there, its trade routes. */
function storeMark(w: World, b: Building, trade?: TradeWatch): MarkSpec {
  const U = w.units, F = U.food, work = workLine(w, b);
  if (!F.on) return { title: 'Storehouse', foot: work.text, tone: work.text ? (work.short ? 'bad' : 'warn') : undefined };
  const h = U.hutsOf(b.id), { list, folk, free } = folkOf(w, b), routes = F.routesAt(b.id), raided = routes.some((r) => trade?.raided(w, r)), cut = routes.filter((r) => r.cut).length;
  const foot = U.storms.get(b.id)?.by ? 'Enemies are inside, driving your people out' : work.text || (raided ? 'Its traders are under attack' : cut ? 'A trade route is cut' : '');
  const child = childOf(w, b), n = U.settlement(b.id)?.group.length ?? 1;
  return {
    title: 'Storehouse',
    feed: { v: `${h.n} of ${h.of}`, on: Math.min(h.n, h.of), of: h.of },
    folk, free,
    needs: [
      ...(child ? [child] : []),
      ...(routes.length ? [{ icon: ICON_GOODS, on: !raided && !cut, l: some(routes.length, 'route'), tip: `Linked with ${some(routes.length, 'Storehouse')} next to it: one trader for each, and one more place here. ${n} linked in all, ${FOOD.huts} Huts each` }] : []),
      ...litSign(w, b),
    ],
    actions: U.towerReady(b) ? [{ id: 'lookout', label: 'Tower', face: ICON_LOOKOUT, tip: 'Its tower: call someone up to keep watch' }] : [],
    foot: foot || (list.length ? '' : 'Nobody works here'), tone: work.text && !raided ? (work.short ? 'bad' : 'warn') : foot ? 'bad' : list.length ? undefined : 'warn',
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

/** Who keeps watch on a tower, who is on the way, and the rings that call them. */
function watchSpec(U: World['units'], b: Building, spec: MarkSpec): MarkSpec {
  const folk = U.towerFolk(b.id), up = folk.find((u) => u.onTower), coming = folk.find((u) => !u.onTower);
  const named = (u: Unit): string => (u.type === CALLER ? 'Your Spiritcaller' : `${u.role === 2 ? 'An' : 'A'} ${ROLE_ONE[u.role] ?? 'warrior'}`);
  spec.left = { icon: up ? (up.type === CALLER ? ICON_CALLER : ROLE_ICONS[up.role] ?? ICON_KIN) : ICON_KIN, v: up ? '1 of 1' : '0 of 1', l: 'on guard' };
  spec.right = { icon: ICON_LOOKOUT, v: '45 m', l: 'sight' };
  spec.foot ||= coming ? `${named(coming)} is on the way${up ? ' to take over' : ''}` : up ? `${named(up)} keeps watch` : 'Nobody keeps watch: click it to call someone';
  if (U.towerReady(b)) spec.actions = towerActions(U, b, up, coming);
  return spec;
}

/** Step 277 (Elliott): a Storehouse's own tower, chosen apart from it: a Watch Tower in all but the building. */
export const storeTowerMark = (w: World, b: Building): MarkSpec => watchSpec(w.units, b, { title: 'Storehouse tower' });

/** What floats over a building of the player's own. */
export function buildingMark(w: World, b: Building, dye: string, trade?: TradeWatch): MarkSpec {
  const U = w.units;
  if (isKinMade(b) && U.siteOpen(b)) return siteMark(w, b);
  if (b.type === HUT && U.capOf(b)) return hutMark(w, b);
  if (isLodge(b.type)) return lodgeMark(w, b);
  if (b.type === STOREHOUSE) return storeMark(w, b, trade);
  if (isYard(b.type)) return yardMark(w, b, dye);
  const work = workLine(w, b);
  const spec: MarkSpec = { title: BUILDING_TYPE_NAMES[b.type] ?? 'Building', foot: work.text, tone: work.text ? (work.short ? 'bad' : 'warn') : undefined };
  if (b.type === TOWER) watchSpec(U, b, spec);
  else if (b.type === CIRCLE) {
    const n = prayingHere(w, b);
    spec.ring = { icon: ICON_MANA, v: `+${prayerMana(w, b)}`, part: Math.min(100, (n * 100) / 20), tint: 'spirit' };
    spec.left = { icon: ICON_PRAY, v: String(n), l: 'praying' };
    spec.right = { icon: ICON_TIME, v: '1 min', l: 'for this mana' };
    spec.foot ||= U.callerReturn(U.villageOfSite(b)) >= 0 ? 'Its light is out until your Spiritcaller returns' : 'Kin come to pray by themselves. Right-click it with more, and they stay';
  } else if (b.type === CAMPFIRE) {
    const h = U.hearths.get(b.id), n = h?.folk ?? 0, homes = h?.homes.length ?? 0;
    spec.ring = { icon: ICON_FIRE, v: `${n} of ${BUILD.fireFolk}`, part: Math.trunc((100 * n) / BUILD.fireFolk), tint: 'spirit' };
    spec.left = { icon: ICON_HUT, v: String(homes), l: homes === 1 ? 'home lit' : 'homes lit' };
    spec.foot ||= n >= BUILD.fireFolk ? 'Every place is taken' : 'Right-click it with any unit but Kin: they rest here and give a little mana';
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

/** Step 280: a Spirit Spring: whose it is, what it gives, and how the taking of it goes. */
export function springMark(w: World, v: number, s: Spring, seen: boolean): MarkSpec {
  const title = 'Spirit Spring', R = SPRING_RULES, S = w.units.springs, mine = S.holder(s) === v;
  const right = { icon: ICON_MANA, v: `+${MANA.springMilli / 1000}`, l: 'mana a minute' };
  if (!seen && !mine) return { title, right, foot: 'Out of sight now. Right-click it with anyone chosen to take it' };
  const there = atSite(w, v, springActId(s.id)), n = there.filter((u) => u.acting).length, coming = there.length - n;
  const rival = s.praying.some((k, t) => t !== v && k > 0), by = S.holder(s);
  const left = { icon: ICON_PRAY, v: n > R.capFolk ? String(n) : `${n} of ${R.capFolk}`, l: coming ? `praying, ${coming} coming` : 'praying' };
  const actions = [
    { id: 'head1', label: 'Send one', face: '+', tip: 'The nearest idle Kin goes to pray here' },
    { id: 'head5', label: 'Five more', face: ICON_PRAY, tip: 'The five nearest idle Kin go to pray here' },
    ...(there.length ? [{ id: 'headback', label: 'All back', face: ICON_STOP, tip: 'Everyone you sent here stops praying' }] : []),
  ];
  if (mine && !S.wants(s, v)) return { title, sub: 'Yours', right, ring: { icon: ICON_SPRING, v: 'yours', part: 100, tint: 'spirit' }, foot: 'It is yours until another tribe prays it away: guard it' };
  const secs = Math.ceil(springLeft(s, v) / (Math.max(1, Math.min(R.capFolk, n || 5)) * 10)), part = Math.floor((s.grip * 100) / R.need);
  const whose = by < 0 ? "Nobody's" : mine ? 'Yours' : `Held by the ${TRIBE_NAMES[by % 4]} tribe`;
  let foot = by < 0 ? 'Right-click it with anyone chosen: once they have prayed here it is yours' : mine ? 'Your hold on it was weakened: it comes back by itself' : 'Right-click it with anyone chosen: they pray their hold away, then it is yours', tone: MarkSpec['tone'];
  if (rival) {
    foot = n ? 'Another tribe prays here too: nobody wins it' : mine ? 'Another tribe is taking it from you' : 'Another tribe is praying here';
    tone = 'bad';
  } else if (n) foot = `Yours soon${n < R.capFolk ? '. More people, sooner' : ''}`;
  else if (coming) foot = `${some(coming, 'person is', 'people are')} on the way`;
  return { title, sub: whose, left, right, ring: { icon: ICON_SPRING, v: rival && n ? 'waits' : clock(secs), part, tint: rival && n ? 'bad' : 'spirit' }, foot, tone, actions };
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

/** A Food Source nobody holds: what may be built on it (`chosen`), or whose it is. */
export function sourceMark(w: World, name: string, source: number, chosen: boolean): MarkSpec {
  const U = w.units, by = U.holder(source);
  if (U.food.grove(source)?.bare) return { title: name, foot: 'Under water: nothing can be built here now', tone: 'warn' };
  if (by) return { title: name, foot: `${TRIBE_NAMES[U.villageOfSite(by) % 4]} tribe holds it`, tone: 'bad' };
  return {
    title: name, sub: 'Food Source', needs: [{ icon: ICON_HUT, on: true, l: `${FOOD.huts} more Huts`, tip: `A Storehouse here allows ${FOOD.huts} more Huts, and links by itself with yours next to it` }], foot: chosen ? undefined : 'Click it to build here',
    actions: chosen ? [{ id: 'settle', label: 'Storehouse', face: ICON_STORE, wood: woodNeedOf(STOREHOUSE, 0), tip: `Homes, wood store and lookout in one, for ${FOOD.places} Kin` }] : [],
  };
}
export function heapMark(w: World, h: Heap): MarkSpec {
  return {
    title: 'Wood on the ground', right: { icon: ICON_WOOD, v: String(h.logs.length), l: 'wood' },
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

