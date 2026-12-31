/**
 * Step 17d: the alert feed. A short column of notes beside the left panel for what a player must not miss:
 *  - your people or a building under attack (one note a place every 10 s; places within 30 m count as one; step 233:
 *    people and buildings each by themselves, and a building off the screen is told by a drum);
 *  - a building of yours finished; warriors ready from a lodge;
 *  - step 133: an enemy's big spell as it is cast (a large warning when it falls near you); the Sky Stone cracking and its
 *    Starwyrm;
 *  - your Spiritcaller fallen, and back; the enemy Spiritcaller sighted (after 30 s unseen).
 * Each note fades after 9 s. Click a note (or press Space for the newest) and the camera flies there. Big events also
 * flash on the minimap (the caller passes a ping function). Checked twice a second; reads the rules, writes nothing.
 */
import { named } from './names';
import { MANA } from '../sim/spells';
import type { World } from '../sim';
import { ALIVE, CALLER, isWarrior, ROLE_WANDERER, unitsFromCm, type Unit } from '../sim/units';
import { pointIndex } from '../sim/cube';
import type { Building } from '../sim/buildings';
import { TRIBE_NAMES } from '../sim/matchOptions';
import { skyCracked } from '../sim/skystone';
import { VESSEL_NAMES } from '../sim/vessels';
import { about, crackSeconds } from './skyText';
import { secretTitle } from './secrets';
import type { Fallen } from '../render/passing';
import { ic, ICON_ATTACK, ICON_BALLOON, ICON_BUILD, ICON_CANOE, ICON_EMBER, ICON_FIRE, ICON_FOOD, ICON_HUT, ICON_MANA, ICON_SHADE, ICON_SHIELD, ICON_SINGER, ICON_TIME } from './icons';
import { homesState, homesLost } from './markInfo';
import { bigCast, spellWarning } from './spellWarn';
import type { EffectName } from './effects';
import { BUILDING_TYPE_NAMES, DESTROYED, isStore, PROGRESS_FULL } from '../sim/buildings';

type V3 = [number, number, number];
type Kind = 'attack' | 'good' | 'caller' | 'spell';
/** Step 213: what a note sounds like when it has no sound of its own. */
const SOUNDS: Readonly<Record<Kind, EffectName>> = { attack: 'warn', good: 'good', caller: 'note', spell: 'omen' };

/** Step 194: the sign beside a note, by what it speaks of. */
const SIGNS: readonly [RegExp, string][] = [
  [/no campfire/i, ICON_FIRE], [/homes?\b|births|storehouse near/i, ICON_HUT], [/food|hungry/i, ICON_FOOD], [/canoe/i, ICON_CANOE], [/balloon/i, ICON_BALLOON], [/under attack|has fallen/i, ICON_ATTACK],
  [/shieldbearer/i, ICON_SHIELD], [/emberthrower/i, ICON_EMBER], [/truthsinger/i, ICON_SINGER], [/shade|stolen/i, ICON_SHADE], [/night/i, ICON_TIME],
  [/spiritcaller|mana|sky stone|starwyrm/i, ICON_MANA],
];
const signOf = (text: string, kind: string): string => SIGNS.find(([r]) => r.test(text))?.[1] ?? (kind === 'spell' ? ICON_FIRE : kind === 'attack' ? ICON_ATTACK : ICON_BUILD);

interface Note {
  /** Step 258: its words as they are now (a countdown), and the words they are in. */
  live?: () => string;
  words?: HTMLElement;
  el: HTMLElement;
  at: V3;
  t: number;
}

const KIND_NAME = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade'];

export class AlertFeed {
  readonly el = document.createElement('div');
  private readonly notes: Note[] = [];
  /** Step 198: told of each note as it comes up (its sound). */
  heard: ((sound: EffectName) => void) | null = null;
  private last: Note | null = null;
  private lastCheck = 0;
  private readonly attackAt: { at: V3; t: number; home: boolean }[] = [];
  private readonly finished = new Set<number>();
  private readonly warriors = new Set<number>();
  /** Step 154: the secrets told (village and kind), by when each runs out. */
  private readonly secretTold = new Map<number, number>();
  /** Step 234: the tick of the last unmasking told. */
  private unmaskT = -1;
  /** Step 246: the tick of the last scout told to be done. */
  private scoutT = -1;
  private enemySeen = -1e9;
  private primed = false;
  /** Step 133: the large warning, when it was shown and where it points; casts already told (caster, the tick it began). */
  private readonly warnEl = document.createElement('div');
  private warnT = -1e9;
  private warnAt: V3 | null = null;
  private readonly told = new Map<number, number>();
  /** Step 133: the Sky Stone's quarters told, whether its hatching was, and your Starwyrm's kills while it hunts (-1: none). */
  private skyQuarter = 0;
  private skyHatched = false;
  private wyrmKills = -1;
  /** Step 247: Storehouses that have had food in them, and when it was last told that one ran out. */
  private nightTold = false;
  /** Step 216: homes told to lack a fire or a Storehouse ('f' or 's' and the id), and when the last such note came. */
  private readonly lacksTold = new Set<number>();
  private lacksAt = -1e9;
  /** Step 194: the tick the homes were last told to be nearly full (or full), and which of the two. */
  private homesAt = -1e9;
  private homesTold = '';
  /** Step 189: the vehicles (ids) told ready. */
  private readonly vessels = new Set<number>();
  /** Step 212: whose each vehicle was when last looked at (village). */
  private readonly owners = new Map<number, number>();

  constructor(
    private readonly world: World,
    private readonly player: () => number,
    /** Whether the player sees a unit now (fog of war). */
    private readonly sees: (u: Unit) => boolean,
    private readonly fly: (at: V3) => void,
    private readonly ping: (at: V3, colour: string) => void,
    /** Step 133: whether the player sees a place now, and an arrow on the screen's edge towards one. */
    private readonly seesAt: (p: readonly number[]) => boolean = () => true,
    private readonly point: (at: V3) => void = () => {},
    /** Step 233: whether the player is looking at a place now, near enough to see what happens there. */
    private readonly looksAt: (at: V3) => boolean = () => false,
  ) {
    this.warnEl.className = 'spell-warning';
    this.warnEl.style.display = 'none';
    this.warnEl.addEventListener('click', () => this.warnAt && this.fly(this.warnAt));
    document.body.appendChild(this.warnEl);
    this.el.className = 'lk alert-feed';
    for (const t of ['pointerdown', 'pointerup', 'contextmenu', 'wheel'] as const) this.el.addEventListener(t, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        this.jump();
      }
    });
  }

  private pos(b: Building): V3 {
    const g = this.world.units.graph, p = g.idOf[b.face][pointIndex(b.i, b.j)];
    return [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  }

  /** Whether a building's end is told of here (yours, and not a small thing). */
  tellsOf(b: Building): boolean { return b.type !== 1 && b.type !== 2 && b.type !== 3 && this.world.units.villageOfSite(b) === this.player(); }

  /** Space: fly to the newest note's place. */
  jump(): void {
    if (this.last) this.fly(this.last.at);
  }

  private add(text: string, at: readonly number[], kind: Kind, now: number, sound: EffectName | null = SOUNDS[kind]): Note {
    if (sound) this.heard?.(sound);
    const el = document.createElement('button');
    el.className = `strap alert-note alert-${kind}`;
    // Step 194: the news in large letters, what follows a colon under it, and a sign of what it is about.
    const cut = text.indexOf(': '), words = document.createElement('span'), head = document.createElement('b');
    head.textContent = named(cut < 0 ? text : text.slice(0, cut));
    words.append(head);
    if (cut >= 0) {
      const more = document.createElement('span');
      more.textContent = named(text.charAt(cut + 2).toUpperCase() + text.slice(cut + 3));
      words.append(more);
    }
    el.innerHTML = ic(signOf(text, kind), 34);
    el.append(words);
    const n: Note = { el, at: [at[0], at[1], at[2]], t: now, words: head };
    el.addEventListener('click', () => this.fly(n.at));
    this.el.prepend(el);
    this.notes.unshift(n);
    this.last = n;
    while (this.notes.length > 5) this.notes.pop()?.el.remove();
    this.ping(n.at, kind === 'attack' || kind === 'spell' ? '#ff5a3c' : kind === 'caller' ? '#ffd36a' : '#bff3e6');
    return n;
  }

  /** Step 258: a Spiritcaller has fallen (render/passing.ts): what happened, by name. Nothing of one the player neither saw nor felled. */
  fallen(f: Fallen, now: number): void {
    const me = this.player(), n = Math.round(f.milli / 1000), clan = (v: number): string => `the ${TRIBE_NAMES[v % 4]} Clan`;
    if (f.village === me) {
      const how = f.by >= 0 ? `has fallen to ${clan(f.by)}` : f.drowned ? 'has drowned' : 'has fallen';
      this.add(`Your Spiritcaller ${how}${n && f.by >= 0 ? `: they took ${n} of your mana` : ''}`, f.at, 'caller', now, null);
    } else if (f.by === me) this.add(`You have felled the Spiritcaller of ${clan(f.village)}${n ? `: you took ${n} mana` : ''}`, f.seen ? f.at : this.world.units.villagePos(me), 'good', now, null);
    else if (f.seen) this.add(`The Spiritcaller of ${clan(f.village)} ${f.by >= 0 ? `has fallen to ${clan(f.by)}` : f.drowned ? 'has drowned' : 'has fallen'}`, f.at, 'caller', now, null);
  }

  /** Step 258: where and when yours comes back, counting down. */
  awaited(now: number): void {
    const U = this.world.units, me = this.player(), at = U.circleCentreOf(me);
    if (U.callerReturn(me) < 0) return;
    if (!at) { this.add('Build a Spirit Circle: your Spiritcaller can only return to one', U.villagePos(me), 'caller', now, null); return; }
    const words = (): string => {
      const s = Math.ceil(U.callerReturn(me) / 10);
      return s < 0 ? 'Your Spiritcaller is back' : `Your Spiritcaller returns in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    this.add(`${words()}: at your Spirit Circle`, at, 'caller', now, null).live = words;
  }

  /** Step 258: yours is back. */
  returned(at: readonly number[], now: number): void { this.add('Your Spiritcaller has returned', at, 'good', now, 'herback'); }

  /** Step 246: something a scouting Shade came across. */
  tell(text: string, at: readonly number[], now: number): void {
    this.add(text, at, 'good', now);
  }

  /** Step 246: a scout with nothing left to explore. */
  private watchScouts(me: number, now: number): void {
    let latest = this.scoutT;
    for (const u of this.world.units.list) {
      if (u.scouted <= this.scoutT) continue;
      latest = Math.max(latest, u.scouted);
      if (this.primed && u.village === me && u.state === ALIVE) this.add('Your Shade has seen all the land it can reach: it goes back to the Spirit Circle', u.p, 'good', now);
    }
    this.scoutT = latest;
  }

  /** Step 133: every frame (a cast can be short): an enemy Spiritcaller beginning a big spell. */
  private watchSpells(now: number): void {
    const me = this.player();
    for (const u of this.world.units.list) {
      if (u.type !== CALLER || u.village === me || !bigCast(u) || this.told.get(u.id) === u.castTick) continue;
      this.told.set(u.id, u.castTick);
      const s = spellWarning(this.world, me, u, this.seesAt);
      if (!s) continue;
      this.add(s.text, s.at, 'spell', now);
      if (s.level !== 'warn') continue;
      this.warnAt = [s.at[0], s.at[1], s.at[2]];
      this.warnT = now;
      this.warnEl.textContent = named(s.text);
      const hint = document.createElement('small');
      hint.textContent = 'Space or click: look there';
      this.warnEl.append(hint);
      this.warnEl.style.display = '';
      this.point(this.warnAt);
    }
    if (this.warnAt) {
      const age = now - this.warnT;
      this.warnEl.style.opacity = String(Math.min(1, Math.max(0, 6 - age)));
      if (age > 6) {
        this.warnAt = null;
        this.warnEl.style.display = 'none';
      }
    }
  }

  /** Step 133: the Sky Stone: how far your Kin have cracked it (each quarter), whose Starwyrm hatched, and what yours did. */
  private watchSky(me: number, now: number): void {
    const S = this.world.units.sky;
    if (!S) return;
    const q = Math.floor(skyCracked(S) / 250);
    const hands = S.hammering[me] ?? 0;
    if (this.primed && q > this.skyQuarter && q < 4 && hands > 0) this.add(`Sky Stone ${q * 25}% cracked: ${about(crackSeconds(S, hands))} to go`, S.p, 'good', now, 'skycrack');
    this.skyQuarter = q;
    const hatched = S.hatchedAt >= 0;
    if (this.primed && hatched && !this.skyHatched) {
      if (S.releasedBy === me) this.add('Your Starwyrm has hatched: it hunts your enemies for 3 min', S.p, 'good', now, 'hatch');
      else this.add(`A Starwyrm has hatched for the ${TRIBE_NAMES[S.releasedBy % 4]} tribe: it hunts your people for 3 min`, S.p, 'attack', now, 'hatch');
    }
    this.skyHatched = hatched;
    const mine = this.world.units.wyrms.find((w) => w.village === me);
    if (mine) this.wyrmKills = mine.kills;
    else if (this.wyrmKills >= 0) {
      this.add(`Your Starwyrm has flown off: ${this.wyrmKills} ${this.wyrmKills === 1 ? 'kill' : 'kills'}`, S.p, 'good', now);
      this.wyrmKills = -1;
    }
  }

  /** Step 280: Spirit Springs won and lost, and one of yours another tribe prays at (its people feel it, wherever they are). */
  private watchSprings(me: number, now: number): void {
    const S = this.world.units.springs, T = this.world.tick;
    for (const t of S.taken) {
      if (t.tick <= this.springT) continue;
      const s = S.list[t.spring];
      if (!this.primed || !s) continue;
      if (t.village === me) this.add(`A Spirit Spring is yours: ${MANA.springMilli / 1000} more mana every minute`, s.p, 'good', now);
      else if (t.from === me) this.add('A Spirit Spring is lost: another tribe prayed your hold on it away', s.p, 'attack', now);
    }
    this.springT = T;
    for (const s of S.list) {
      if (S.holder(s) !== me || s.pressed < T - 20 || s.pressed < 0) continue;
      if (this.primed && T - (this.pressTold.get(s.id) ?? -1e9) > 600) this.add('Another tribe is taking your Spirit Spring: send people to it', s.p, 'attack', now);
      this.pressTold.set(s.id, T);
    }
  }
  private springT = -1;
  private readonly pressTold = new Map<number, number>();

  /** Step 189: a new canoe or balloon of yours, once its maker has left it: where it is and how to use it. */
  private watchVessels(me: number, now: number): void {
    for (const v of this.world.units.vessels.list) {
      // Step 212: one that changes hands.
      const was = this.owners.get(v.id), what = VESSEL_NAMES[v.kind].toLowerCase();
      this.owners.set(v.id, v.village);
      if (this.primed && was !== undefined && was !== v.village && v.gone < 0) {
        if (v.village === me) this.add(`An enemy ${what} is yours now`, v.p, 'good', now);
        else if (was === me) this.add(`An enemy took your ${what}`, v.p, 'attack', now);
      }
      if (!v.home || this.vessels.has(v.id) || v.emptySince < 0 || v.target) continue;
      this.vessels.add(v.id);
      if (this.primed && v.village === me && v.gone < 0) this.add(`${VESSEL_NAMES[v.kind]} ready: select people and right-click it to climb in`, v.p, 'good', now, 'craft');
    }
  }

  /** Step 194 (Elliott): births stop when every home is taken: said as it comes near, and again as it happens. */
  private watchHomes(me: number, now: number): void {
    const T = this.world.tick, s = homesState(this.world, me);
    if (T < 900) return; // (A match begins with its homes just full enough.)
    if (s === 'room' || s === 'most') {
      if (T - this.homesAt > 600) this.homesTold = '';
      return;
    }
    if (s === this.homesTold || (s === 'nearly' && this.homesTold)) return;
    this.homesTold = s;
    this.homesAt = T;
    const at = this.world.units.villagePos(me);
    if (s === 'nearly') this.add('Homes nearly full: build a Hut, or no more children will come', at, 'caller', now, 'homesfull');
    else this.add('Every home is full, so no children come: build a Hut', at, 'attack', now, 'homesfull');
  }

  /** Step 216 (Elliott), step 254: homes no Food reaches: said once for each, those found together in one note. */
  private watchNeeds(me: number, now: number): void {
    const T = this.world.tick;
    // (Time to put one up, and not one note a home.)
    if (T < 900 || T - this.lacksAt < 300) return;
    const homes = homesLost(this.world, me), ids = new Set(homes.map((b) => b.id));
    for (const id of this.lacksTold) if (!ids.has(id)) this.lacksTold.delete(id);
    const fresh = homes.filter((b) => !this.lacksTold.has(b.id));
    if (!fresh.length) return;
    for (const b of fresh) this.lacksTold.add(b.id);
    this.lacksAt = T;
    this.add(`${fresh.length === 1 ? 'A home has' : `${fresh.length} homes have`} no Storehouse: no children are born there`, this.pos(fresh[0]), 'caller', now, 'bowl');
  }

  /** A trade route that is cut; told once each time. */
  private readonly routesTold = new Set<number>();
  private watchRoutes(me: number, now: number): void {
    const F = this.world.units.food;
    for (const r of F.routes.values()) {
      if (r.village !== me) continue;
      if (!r.cut) this.routesTold.delete(r.id);
      else if (!this.routesTold.has(r.id)) {
        this.routesTold.add(r.id);
        const b = this.world.buildings.list.find((o) => o.id === r.from);
        if (this.primed && b) this.add('A trade route is cut: its traders cannot walk it', this.pos(b), 'caller', now, 'bowl');
      }
    }
  }

  /** Step 157: night falls on your village: everyone sees less far. */
  private watchNight(me: number, now: number): void {
    const N = this.world.night;
    if (!N.on) return;
    const at = this.world.units.villagePos(me), dark = N.at(at, this.world.tick);
    // (Told as the light goes; again only after a morning.)
    if (!this.nightTold && dark >= 20) {
      this.nightTold = true;
      if (this.primed) this.add('Night is falling: your people see less far. Stay near your torches', at, 'caller', now, 'dusk');
    } else if (this.nightTold && dark === 0) this.nightTold = false;
  }

  update(now: number): void {
    this.watchSpells(now);
    for (let k = this.notes.length - 1; k >= 0; k--) {
      const age = now - this.notes[k].t;
      if (age > 9) {
        this.notes[k].el.remove();
        this.notes.splice(k, 1);
        continue;
      }
      const n = this.notes[k], text = named(n.live?.() ?? '');
      if (text && n.words && n.words.textContent !== text) n.words.textContent = text;
      n.el.style.opacity = String(Math.min(1, (9 - age) / 1.5));
    }
    if (now - this.lastCheck < 0.5) return;
    this.lastCheck = now;
    const w = this.world, me = this.player(), T = w.tick;
    const units = w.units;
    // Under attack: your people or buildings hit in the last half second.
    const attacked = (p: readonly number[], what: string, home = false): void => {
      for (let k = this.attackAt.length - 1; k >= 0; k--) if (now - this.attackAt[k].t > 10) this.attackAt.splice(k, 1);
      const near = (q: readonly number[]): boolean => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < unitsFromCm(3000);
      if (this.attackAt.some((a) => a.home === home && near(a.at))) return;
      this.attackAt.push({ at: [p[0], p[1], p[2]], t: now, home });
      // (A building the player is looking at is heard by the blows themselves.)
      if (this.primed) this.add(what, p, 'attack', now, !home ? 'warn' : this.looksAt([p[0], p[1], p[2]]) ? null : 'siege');
    };
    for (const u of units.list) {
      if (u.village !== me || u.state !== ALIVE || u.role === ROLE_WANDERER) continue;
      if (u.hurt >= 0 && T - u.hurt <= 5) attacked(u.p, u.type === CALLER ? 'Your Spiritcaller is under attack' : isWarrior(u) ? 'Your warriors are under attack' : u.way ? 'Your traders are under attack' : 'Your Kin are under attack');
    }
    for (const [id, hit] of units.buildingHurt) {
      if (T - hit > 5) continue;
      const b = w.buildings.byId(id);
      if (!b || b.state === DESTROYED || units.villageOfSite(b) !== me) continue;
      attacked(this.pos(b), `Your ${BUILDING_TYPE_NAMES[b.type] ?? 'building'} is under attack`, true);
    }
    // Step 148: a Storehouse of yours that fell.
    for (const b of w.buildings.list) {
      if (!isStore(b.type) || b.state !== DESTROYED || !this.finished.delete(b.id)) continue;
      const left = units.food.heaps.length ? ': half its Wood lies on the ground, fetch it before the enemy does' : '';
      if (this.primed) this.add(`Your ${BUILDING_TYPE_NAMES[b.type]} has fallen${left}`, this.pos(b), 'attack', now);
    }
    this.watchSky(me, now);
    this.watchSprings(me, now);
    this.watchNight(me, now);
    this.watchHomes(me, now);
    this.watchNeeds(me, now);
    this.watchRoutes(me, now);
    this.watchVessels(me, now);
    this.watchScouts(me, now);
    // Finished buildings.
    for (const b of w.buildings.list) {
      if (b.state === DESTROYED || b.progress < PROGRESS_FULL || this.finished.has(b.id) || units.villageOfSite(b) !== me) continue;
      this.finished.add(b.id);
      if (this.primed && this.tellsOf(b)) this.add(`${BUILDING_TYPE_NAMES[b.type] ?? 'Building'} finished`, this.pos(b), 'good', now, 'raised');
    }
    // Warriors ready (new warriors of yours, by kind).
    const fresh = [0, 0, 0, 0, 0];
    let freshAt: readonly number[] | null = null;
    for (const u of units.list) {
      if (u.village !== me || u.state !== ALIVE || !isWarrior(u) || u.inside || this.warriors.has(u.id)) continue;
      this.warriors.add(u.id);
      fresh[u.role]++;
      freshAt = u.p;
    }
    if (this.primed && freshAt)
      for (let r = 1; r <= 4; r++) if (fresh[r]) this.add(`${fresh[r] > 1 ? `${fresh[r]} ${KIND_NAME[r]}s` : KIND_NAME[r]} ready`, freshAt, 'good', now, 'arms');
    // Spiritcallers.
    let enemy: Unit | null = null;
    for (const u of units.list) {
      if (u.type === CALLER && u.village !== me && u.state === ALIVE && this.sees(u)) enemy = u;
    }
    // Step 234: a Shade found out: yours, or a rival's that the player sees.
    let latest = this.unmaskT;
    for (const u of units.list) {
      if (u.revealed <= this.unmaskT) continue;
      latest = Math.max(latest, u.revealed);
      if (!this.primed || u.state !== ALIVE) continue;
      if (u.village === me) this.add(u.bolt ? 'Your Shade is unmasked: it runs for safety' : 'Your Shade is unmasked', u.p, 'attack', now);
      else if (this.sees(u)) this.add(`A ${TRIBE_NAMES[u.tribe % 4]} Shade is unmasked`, u.p, 'good', now);
    }
    this.unmaskT = latest;
    // Step 154: a secret your Shades have just stolen.
    for (const k of units.secrets) {
      if (k.tribe !== me % 4) continue;
      const key = k.of * 4 + k.kind;
      if (this.primed && k.until > (this.secretTold.get(key) ?? 0)) this.add(`Stolen: the ${secretTitle(k)}`, units.villagePos(k.of), 'good', now);
      this.secretTold.set(key, k.until);
    }
    if (enemy) {
      if (this.primed && now - this.enemySeen > 30) this.add('Enemy Spiritcaller sighted', enemy.p, 'caller', now, 'shehere');
      this.enemySeen = now;
    }
    this.primed = true;
  }
}
