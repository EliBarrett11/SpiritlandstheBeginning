/**
 * Step 296 (Elliott): hints for new players, one at a time, in the order a first match needs them: the view, the goal,
 * homes, mana, giving orders, more land, warriors, scouting, winning. A hint comes only once it can be followed and the
 * player has not done it by themselves for a while (`after`), and goes when it is done.
 * Step 297 (Elliott): they float in the world, over what they speak of (`stands`), and every match tells them anew;
 * each can be closed for the match, or all turned off (settings.hints, until switched on again).
 *
 * Here: the hints, what they look at (`hintFacts`), and which one is up (`HintGuide`): no page needed, tested in
 * test/hints296.test.ts. Drawn by hintView.ts. It reads the rules and changes nothing.
 */
import type { Command, World } from '../sim';
import { CAMPFIRE, DESTROYED, HUT, isLodge, LODGE_SHIELD, PROGRESS_FULL, STOREHOUSE, type Building } from '../sim/buildings';
import { pointIndex } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import { SPELL_BOLT, SPELL_CALL } from '../sim/spells';
import { SPRING_ID } from '../sim/springs';
import { ALIVE, CALLER, isWarrior, KIN } from '../sim/units';
import { ICON_ATTACK, ICON_EYE, ICON_FIRE, ICON_HUT, ICON_KIN, ICON_MANA, ICON_SCOUT, ICON_SHIELD, ICON_SPRING, ICON_STORE, ICON_TRAIN } from './icons';
import { nearestFree } from './settling';

type P = readonly number[];

export interface HintFacts {
  tick: number;
  /** The player has moved, turned or zoomed the view. */
  moved: boolean;
  wood: number;
  people: number;
  army: number;
  /** Of the player's: Huts (plots too, and finished ones), finished Storehouses, Storehouses begun, Campfires, lodges. */
  huts: number;
  homes: number;
  stores: number;
  storeSites: number;
  fires: number;
  lodges: number;
  /** Where hints stand: the player's first Storehouse (else the village), a finished Hut, a Kin (idle if any), a warrior, the Spiritcaller (ids, 0 none). */
  home: P;
  hut: P | null;
  kin: number;
  warrior: number;
  her: number;
  /** A finished lodge with nobody training, while the tribe has no warriors. */
  idleLodge: P | null;
  /** A spell switched on; a charge ready (but for the Call of Kin every match begins with: it needs Wanderers); spells cast; she lives. */
  charging: boolean;
  charged: boolean;
  casts: number;
  caller: boolean;
  /** The nearest free Food Source and Spirit Spring the player knows of and can walk to. */
  land: { id: number; p: P } | null;
  spring: P | null;
  /** A rival's building the player has found, best a Storehouse. */
  rival: P | null;
}

/** What shines while a hint is up: a building's stone (its rules type), a spell's stone. */
export interface Glow { build?: number; spell?: number }

/** What a hint floats over: a place (`up` metres over the ground), someone (over the head, going with them), or open land where this can be built. */
export type Stand = { p: P; up: number } | { who: number } | { room: number };

export interface Hint {
  readonly id: string;
  readonly icon: string;
  /** {Hut}: a name of ours with what it means; [F2]: a key. */
  readonly title: string;
  readonly text: string;
  /** Seconds it must have been of use before it is told. */
  readonly after: number;
  when(f: HintFacts): boolean;
  /** An order by the player's own hand that shows they know it. */
  did?(c: Command): boolean;
  /** Something in the world that shows it. */
  done?(f: HintFacts): boolean;
  /** Only to be read: this long (seconds), then it counts as known. */
  readonly read?: number;
  /** What it floats over (the player's own home when this is gone). */
  stands(f: HintFacts): Stand | null;
  glow?(f: HintFacts): Glow;
}

const over = (p: P | null | undefined, up: number): Stand | null => (p ? { p, up } : null);
const head = (who: number): Stand | null => (who ? { who } : null);
/** Over the player's Storehouse, or the Spirit Circle before there is one. */
export const atHome = (f: HintFacts): { p: P; up: number } => ({ p: f.home, up: f.stores ? 11 : 6 });
const placed = (c: Command, is: (type: number) => boolean): boolean => c.kind === 'placeHut' && is(c.type ?? HUT);

export const HINTS: readonly Hint[] = [
  {
    id: 'look', icon: ICON_EYE, after: 3,
    title: 'Look around your land', text: 'Move with [W] [A] [S] [D], zoom with the wheel, turn with [Q] and [E].',
    when: () => true, done: (f) => f.moved, stands: atHome,
  },
  {
    id: 'goal', icon: ICON_STORE, after: 5, read: 16,
    title: 'To win, destroy every rival {Storehouse}', text: 'Guard your own: without one you have 3 minutes to finish another.',
    when: () => true, stands: atHome,
  },
  {
    id: 'hut', icon: ICON_HUT, after: 4,
    title: 'Build a {Hut} here', text: 'Click its glowing stone on the left, then this land. Children are born while there is room.',
    when: (f) => f.stores > 0 && !f.huts, did: (c) => placed(c, (t) => t === HUT), glow: () => ({ build: HUT }), stands: () => ({ room: HUT }),
  },
  {
    id: 'charge', icon: ICON_MANA, after: 6,
    title: 'Charge a spell', text: 'Open Spells and click the glowing stone: your {mana} fills it. Charge several together.',
    when: (f) => f.caller && !f.charging, did: (c) => c.kind === 'spellCharge' && c.on, done: (f) => f.charging, glow: () => ({ spell: SPELL_BOLT }), stands: (f) => head(f.her),
  },
  {
    id: 'send', icon: ICON_KIN, after: 12,
    title: 'Give an order', text: 'Drag a box round your {Kin}, then right-click where they should go. By themselves they build, cut wood and pray.',
    when: (f) => f.people > 0, did: (c) => c.kind !== 'placeHut' && 'ids' in c && c.ids.length > 0, stands: (f) => head(f.kin),
  },
  {
    id: 'explore', icon: ICON_SCOUT, after: 15,
    title: 'Find the next {Food Source}', text: 'Send someone out to look: they lie all round, a short walk apart.',
    when: (f) => f.homes >= 2 && f.storeSites < 2 && !f.land, done: (f) => f.homes >= 2 && !!f.land, stands: (f) => head(f.kin),
  },
  {
    id: 'land', icon: ICON_STORE, after: 8,
    title: 'Take this {Food Source}', text: 'Click it and build a {Storehouse} here. Each one allows 4 more {Hut|Huts}.',
    when: (f) => f.homes >= 2 && f.storeSites < 2 && f.wood >= 8 && !!f.land, did: (c) => placed(c, (t) => t === STOREHOUSE),
    glow: () => ({ build: STOREHOUSE }), stands: (f) => over(f.land?.p, 8),
  },
  {
    id: 'lodge', icon: ICON_SHIELD, after: 8,
    title: 'Build a {Shieldbearer lodge} here', text: 'Its warriors are your front line. The other lodges train fire throwers, singers and spies.',
    when: (f) => f.homes >= 2 && f.people >= 16 && f.wood >= 8 && !f.lodges, did: (c) => placed(c, isLodge), glow: () => ({ build: LODGE_SHIELD }), stands: () => ({ room: LODGE_SHIELD }),
  },
  {
    id: 'train', icon: ICON_TRAIN, after: 6,
    title: 'Train warriors', text: 'Click this lodge, then Train one or Keep training. Each takes {mana}.',
    when: (f) => !!f.idleLodge, did: (c) => c.kind === 'trainCall' || c.kind === 'trainAt' || c.kind === 'repeatTrain', stands: (f) => over(f.idleLodge, 9),
  },
  {
    id: 'cast', icon: ICON_MANA, after: 5,
    title: 'Your {Spiritcaller} has a spell ready', text: 'Click its stone, then the place. She must stand near enough: choose her with [F4].',
    when: (f) => f.caller && f.charged && !f.casts, done: (f) => f.casts > 0, stands: (f) => head(f.her),
  },
  {
    id: 'fire', icon: ICON_FIRE, after: 10,
    title: 'Light a {Campfire}', text: 'Your people see further by night, and lit homes give {mana}. One for each {Storehouse}.',
    when: (f) => f.homes >= 2 && f.wood >= 2 && !f.fires, did: (c) => placed(c, (t) => t === CAMPFIRE), glow: () => ({ build: CAMPFIRE }), stands: (f) => over(f.hut, 8),
  },
  {
    id: 'spring', icon: ICON_SPRING, after: 10,
    title: 'Win this {Spirit Spring}', text: 'Choose some people and right-click it. Once they have prayed there it gives you {mana} every minute.',
    when: (f) => !!f.spring && f.people >= 12, did: (c) => c.kind === 'worship' && c.head >= SPRING_ID, stands: (f) => over(f.spring, 7),
  },
  {
    id: 'scout', icon: ICON_SCOUT, after: 15,
    title: 'Find your rivals', text: 'Send a few people far out. What they see stays on your map.',
    when: (f) => f.army >= 4 && !f.rival, done: (f) => !!f.rival, stands: (f) => head(f.warrior),
  },
  {
    id: 'attack', icon: ICON_ATTACK, after: 10,
    title: 'Strike this rival', text: 'Choose your warriors with [F2] and right-click this building. Bring your {Spiritcaller} and her spells.',
    when: (f) => f.army >= 8 && !!f.rival, did: (c) => c.kind === 'attack' && !!c.building, stands: (f) => over(f.rival, 10),
  },
];

/** How long a hint stays (seconds), how long it then rests, after how many times it is given up, the gap between two, and how long a followed one shows it. */
export const HINT_TIMES = { shown: 45, rest: 150, most: 3, gap: 3, tick: 1.6 } as const;

/** Which hint is up. `known`: those followed, closed or given up in this match; `learn` is called with each new one. */
export class HintGuide {
  now: Hint | null = null;
  /** The one up was just followed. */
  followed = false;
  private readonly waited = new Map<string, number>();
  private readonly rest = new Map<string, number>();
  private readonly times = new Map<string, number>();
  private shown = 0;
  private gap = 0;

  constructor(private readonly known: (id: string) => boolean, private readonly learn: (id: string) => void, private readonly hints: readonly Hint[] = HINTS) {}

  /** An order the player gave with their own hand. */
  gave(c: Command): void {
    for (const h of this.hints) if (h.did?.(c)) this.knows(h);
  }

  /** Closed by the player: not told again in this match. */
  dismiss(): void {
    if (!this.now) return;
    if (!this.known(this.now.id)) this.learn(this.now.id);
    this.drop();
  }

  private knows(h: Hint): void {
    if (this.known(h.id)) return;
    this.learn(h.id);
    if (this.now === h) {
      this.followed = true;
      this.shown = 0;
    }
  }

  private drop(): void {
    this.now = null;
    this.followed = false;
    this.shown = 0;
    this.gap = HINT_TIMES.gap;
  }

  update(f: HintFacts, dt: number): void {
    for (const h of this.hints) if (h.done?.(f)) this.knows(h);
    for (const h of this.hints) {
      this.waited.set(h.id, !this.known(h.id) && h.when(f) ? (this.waited.get(h.id) ?? 0) + dt : 0);
      this.rest.set(h.id, Math.max(0, (this.rest.get(h.id) ?? 0) - dt));
    }
    const h = this.now;
    if (h) {
      this.shown += dt;
      if (this.followed) {
        if (this.shown >= HINT_TIMES.tick) this.drop();
      } else if (!h.when(f)) this.drop();
      else if (this.shown >= (h.read ?? HINT_TIMES.shown)) {
        const n = (this.times.get(h.id) ?? 0) + 1;
        this.times.set(h.id, n);
        this.rest.set(h.id, HINT_TIMES.rest);
        if (h.read || n >= HINT_TIMES.most) this.learn(h.id);
        this.drop();
      }
      return;
    }
    this.gap -= dt;
    if (this.gap > 0) return;
    this.now = this.hints.find((x) => !this.known(x.id) && !this.rest.get(x.id) && x.when(f) && this.waited.get(x.id)! >= x.after) ?? null;
  }
}

/** What the player can see of the world (fog of war): a place found, and the buildings as they remember them. */
export interface HintEyes {
  moved: boolean;
  knows(point: number): boolean;
  buildings: readonly Building[];
  /** Hints still to come: what nobody needs is not looked for. */
  wants(id: string): boolean;
  /** The way the view looks down (any length): hints stand near it where they can, so they are seen. */
  near?: P;
  /** Whom the hint up now stands over: it stays with them while it can. */
  stays?: number;
}

/** The ground the view looks at, as far from the middle as `home` is. */
const seenAt = (v: P, home: P): P => { const k = Math.hypot(...home) / (Math.hypot(...v) || 1); return [v[0] * k, v[1] * k, v[2] * k]; };
const d2 = (a: P, b: P): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** From where one can walk home: looked at anew when the land has moved, at most every half minute (it takes some milliseconds). */
const ways = new WeakMap<World, { at: number; land: number; seen: Uint8Array }>();
function canWalk(w: World, home: P, point: number): boolean {
  let k = ways.get(w);
  if (!k || (k.land !== w.terrain.version && Math.abs(w.tick - k.at) > 300)) {
    const g = w.units.graph;
    ways.set(w, (k = { at: w.tick, land: w.terrain.version, seen: w.units.paths.reachFrom(g.nearest(home, g.locate(home))) }));
  }
  return !!k.seen[point];
}

export function hintFacts(w: World, me: number, eyes: HintEyes): HintFacts {
  const U = w.units, home = U.villagePos(me), g = U.graph, T = U.spells.tribes[me];
  const at = (b: Building): P => { const k = g.idOf[b.face][pointIndex(b.i, b.j)] * 3; return [g.pos[k], g.pos[k + 1], g.pos[k + 2]]; };
  const f: HintFacts = {
    tick: w.tick, moved: eyes.moved, wood: w.woods.wood[me] ?? 0, people: 0, army: 0, huts: 0, homes: 0, stores: 0, storeSites: 0, fires: 0, lodges: 0, idleLodge: null,
    charging: !!T?.on.some(Boolean), charged: !!T?.charges.some((n, s) => n > 0 && s !== SPELL_CALL), casts: U.casts[me] ?? 0, caller: false, home, hut: null, kin: 0, warrior: 0, her: 0, land: null, spring: null, rival: null,
  };
  const near = eyes.near ? seenAt(eyes.near, home) : home;
  let kd = Infinity, wd = Infinity;
  for (const u of U.list) {
    if (u.village !== me || u.state !== ALIVE || u.phantomT) continue;
    if (u.type === CALLER) { f.caller = true; f.her = u.id; }
    else if (u.type === KIN && u.role <= 4) {
      f.people++;
      const fights = isWarrior(u);
      if (fights) f.army++;
      if (u.inside) continue;
      // (The nearest to the middle of the view; of the Kin, an idle one before one at work.)
      const d = u.id === eyes.stays ? -1 : d2(u.p, near) * (fights || U.idles(u) ? 1 : 1000);
      if (fights ? d < wd : d < kd) {
        if (fights) { f.warrior = u.id; wd = d; }
        else { f.kin = u.id; kd = d; }
      }
    }
  }
  for (const b of w.buildings.list) {
    if (b.state === DESTROYED || U.villageOfSite(b) !== me) continue;
    const ready = b.progress >= PROGRESS_FULL;
    if (b.type === HUT) { f.huts++; if (ready) { f.homes++; const p = at(b); if (!f.hut || d2(p, near) < d2(f.hut, near)) f.hut = p; } }
    else if (b.type === STOREHOUSE) { f.storeSites++; if (ready && !f.stores++) f.home = at(b); }
    else if (b.type === CAMPFIRE) f.fires++;
    else if (isLodge(b.type)) {
      f.lodges++;
      if (ready && !f.army && !f.idleLodge && !U.queueOf(b.id)?.ids.length) f.idleLodge = at(b);
    }
  }
  let rd = Infinity, heart = false;
  for (const b of eyes.buildings) {
    const v = U.villageOfSite(b);
    if (v < 0 || v === me || b.state === DESTROYED || w.match.isOut(v)) continue;
    const store = b.type === STOREHOUSE, p = at(b), d = d2(p, home);
    if (store === heart ? d < rd : store) { f.rival = p; rd = d; heart = store; }
  }
  // (Looked for only while its hint is still to come: the nearest first, and only what can be walked to from home.)
  if (U.food.on && f.homes >= 2 && f.storeSites < 2 && (eyes.wants('land') || eyes.wants('explore'))) {
    const known = new Set(U.food.groves.filter((o) => eyes.knows(o.point)).map((o) => o.id));
    for (let id = nearestFree(w, known, home); id; id = nearestFree(w, known, home)) {
      const o = U.food.grove(id)!;
      if (canWalk(w, home, o.point) && U.sourceFree(me, id) === 'ok') { f.land = { id, p: o.p }; break; }
      known.delete(id);
    }
  }
  if (f.people >= 12 && eyes.wants('spring')) {
    const near = U.springs.list.filter((s) => eyes.knows(s.point) && U.springs.holder(s) !== me).sort((a, b) => d2(a.p, home) - d2(b.p, home));
    f.spring = near.find((s) => canWalk(w, home, s.point))?.p ?? null;
  }
  return f;
}

/** Open land near the player's home where they could build this now (a hint to build stands there), the nearest to where the view looks; or null. */
export function openLand(w: World, me: number, type: number, view?: P): P | null {
  const U = w.units, g = U.graph, home = U.villagePos(me), near = view ? seenAt(view, home) : home, n = GRID_N;
  const own = w.buildings.list.find((b) => b.type === STOREHOUSE && b.state !== DESTROYED && U.villageOfSite(b) === me) ?? w.terrain.villages[me];
  const spots: { i: number; j: number; p: P; d: number }[] = [];
  for (let i = Math.max(0, own.i - 14); i <= Math.min(n, own.i + 14); i++) for (let j = Math.max(0, own.j - 14); j <= Math.min(n, own.j + 14); j++) {
    if (Math.max(Math.abs(i - own.i), Math.abs(j - own.j)) < 4) continue;
    const k = g.idOf[own.face][pointIndex(i, j)] * 3, p = [g.pos[k], g.pos[k + 1], g.pos[k + 2]];
    spots.push({ i, j, p, d: d2(p, near) });
  }
  spots.sort((a, b) => a.d - b.d);
  return spots.find((s) => U.canPlaceHut(me, own.face, s.i, s.j, 0, type) === 'ok')?.p ?? null;
}
