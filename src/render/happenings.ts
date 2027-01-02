/**
 * Step 198: what has just happened in the world that makes a sound (ui/effects.ts), read from the rules' state tick by
 * tick. Reads only, and tells of nothing the player cannot see. A match just loaded or replayed makes no sound for
 * what was there already.
 */
import type { World } from '../sim';
import { BALLOON_HUT, DESTROYED, HEALTH_FULL, PROGRESS_FULL, type Building } from '../sim/buildings';
import { pointIndex } from '../sim/cube';
import { ECONOMY } from '../sim/economy';
import { coughFit, coughTick } from './feverRun';
import { LAND, SPELLS, SPELL_BIND, SPELL_BOLT, SPELL_BRIDGE, SPELL_CALL, SPELL_DRAKE, SPELL_EMBERS, SPELL_FEATHER, SPELL_FEVER, SPELL_GATE, SPELL_GATHER, SPELL_HAVEN, SPELL_HOST, SPELL_HOWL, SPELL_HUNGER, SPELL_HUSH, SPELL_LEVEL, SPELL_MEND, SPELL_MIRE, SPELL_MIRROR, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_SICK, SPELL_SPEAR, SPELL_STEP, SPELL_SUN, SPELL_SWARM, SPELL_SWIFT, SPELL_TIDE, SPELL_TRANCE, SPELL_VEIL, SPELL_WALL, SPELL_WARD, SPELL_WILD, SPELL_WIND } from '../sim/spells';
import { HERD_RUN } from '../sim/herds';
import { BALLOON } from '../sim/vessels';
import { SKY_RULES } from '../sim/skystone';
import { ALIVE, CALLER, DEAD, DO_BUILD, DO_CHOP, DO_DANCE, DO_GATHER, DO_HUNT, DO_LEVEL, DO_PRAY, DOWN, DRILL_PRACTICE, DROWNED, EVE_INSIDE, FLYING, ORDER_BUILD, ORDER_CHOP, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER, type Unit } from '../sim/units';
import { T_FALLEN } from '../sim/wood';
import type { EffectName } from '../ui/effects';
import type { Word } from '../ui/voices';
import { CHOP_STROKES } from './peopleClips';

type P = readonly number[];

/** What a spell sounds like as it lands. The rest are heard by what they bring (bolts, storms, falling fire). */
export const LANDS: Readonly<Record<number, EffectName>> = {
  [SPELL_LEVEL]: 'earth', [SPELL_HUNGER]: 'seabite', [SPELL_MOUNTAIN]: 'landbirth', [SPELL_QUAKE]: 'landbreak', [SPELL_MIRE]: 'water', [SPELL_WALL]: 'earth',
  [SPELL_TIDE]: 'water', [SPELL_WILD]: 'timber', [SPELL_FEVER]: 'warroar', [SPELL_WARD]: 'guardian', [SPELL_VEIL]: 'hush', [SPELL_SWIFT]: 'bless', [SPELL_MEND]: 'bless', [SPELL_HAVEN]: 'bless',
  [SPELL_HUSH]: 'curse', [SPELL_SICK]: 'plague', [SPELL_HOWL]: 'roar', [SPELL_CALL]: 'choir', [SPELL_TRANCE]: 'mothwings', [SPELL_MIRROR]: 'leap', [SPELL_BIND]: 'curse', [SPELL_HOST]: 'hostclimb',
  [SPELL_STEP]: 'upwater', [SPELL_GATE]: 'leap', [SPELL_FEATHER]: 'bless', [SPELL_GATHER]: 'tornaway', [SPELL_SUN]: 'great',
};
/** Step 214: the word she calls as she casts (ui/voices.ts). A spell without one is heard by her plain call. */
export const SPELL_WORDS: Readonly<Record<number, Word>> = {
  [SPELL_BOLT]: 'bolt', [SPELL_SPEAR]: 'spear', [SPELL_EMBERS]: 'embers', [SPELL_CALL]: 'call', [SPELL_WIND]: 'wind', [SPELL_WARD]: 'ward', [SPELL_MOUNTAIN]: 'mountain',
  [SPELL_QUAKE]: 'quake', [SPELL_LEVEL]: 'level', [SPELL_BRIDGE]: 'bridge', [SPELL_SICK]: 'sick', [SPELL_HUNGER]: 'hunger', [SPELL_SWARM]: 'swarm', [SPELL_VEIL]: 'veil',
  [SPELL_TRANCE]: 'trance', [SPELL_FEVER]: 'fever', [SPELL_DRAKE]: 'drake', [SPELL_HOST]: 'host', [SPELL_STEP]: 'step', [SPELL_GATHER]: 'gather',
};
/** What a spell sounds like as she begins it (the others have her word alone). */
export const CAST_SOUNDS: Readonly<Record<number, EffectName>> = { [SPELL_GATHER]: 'skypull', [SPELL_MOUNTAIN]: 'firecrack', [SPELL_EMBERS]: 'hearthbreath', [SPELL_QUAKE]: 'deepgroan', [SPELL_VEIL]: 'whisper', [SPELL_STEP]: 'stillpool', [SPELL_SWARM]: 'stir', [SPELL_FEVER]: 'warbeat', [SPELL_SPEAR]: 'skycall', [SPELL_WARD]: 'beadring', [SPELL_SICK]: 'dustblow', [SPELL_HUNGER]: 'deepcall', [SPELL_TRANCE]: 'mothsong', [SPELL_HOST]: 'darkbreath', [SPELL_DRAKE]: 'nighttear' };
/** What goes on for a while is sounded again this often (ticks; its files are a little longer). */
const AGAIN = { drakeroar: 170, drakewings: 36, fireroar: 62, ringfire: 62, twister: 60, embers: 60, swarm: 45, roar: 90, burning: 46 } as const;
/** Step 215: the same for what people, herds and vessels go on doing (ticks). */
const EVERY = { pluck: 24, make: 17, paddle: 11, burner: 75, chant: 46, spar: 23, prayer: 50, dance: 32, camp: 95, hooves: 32 } as const;
/** Step 233: how often one about to fall creaks (ticks). */
const CREAK = 21;
/** One stroke of the hammer or the levelling jump, ticks. */
const HAMMER = 13, JUMP = 8;

interface WasUnit { state: number; cast: number; spell: number; at: P; conv: number; veil: number; lighting: number; log: number; basket: number; vessel: number; hid: boolean; role: number }
interface WasVessel { speed: number; gone: number; grounded: boolean; crew: boolean; fresh: boolean }
interface WasBuilding { done: boolean; gone: boolean; fire: boolean; hot: boolean; worn: number }

/** Step 213: every other blow at a Shieldbearer from the front is met by the shield. */
function onShield(a: Unit | undefined, t: Unit, h: { at: number; shove: boolean }): boolean {
  if (!a || h.shove || t.role !== ROLE_SHIELD || t.type === CALLER || (h.at + t.id) % 2) return false;
  return (a.p[0] - t.p[0]) * t.h[0] + (a.p[1] - t.p[1]) * t.h[1] + (a.p[2] - t.p[2]) * t.h[2] > 0;
}

/** Step 213: what a stroke with the tool sounds like. The figures use one hammer clip for several kinds of work. */
export function strokeOf(u: Pick<Unit, 'act' | 'order' | 'actId' | 'tree' | 'douse'>, fallen: (tree: number) => boolean): 'chop' | 'split' | 'stone' | 'hunt' | 'douse' | 'hammer' {
  if (u.act === DO_HUNT) return 'hunt';
  if (u.act !== DO_CHOP) return u.douse ? 'douse' : 'hammer';
  if (u.actId === SKY_RULES.actId) return 'stone';
  return (u.order === ORDER_CHOP || u.order === ORDER_BUILD) && u.tree >= 0 && fallen(u.tree) ? 'split' : 'chop';
}
/** At work in a Storehouse: berries picked, hides and meat cut, someone about in the shallows. */
const FOOD_SOUND = ['pluck', 'carve', 'wade'] as const;
/** Step 213: a blow that went home, by who struck it and with what. */
export function blowOf(by: Pick<Unit, 'type' | 'role'> | undefined, shove = false): 'staff' | 'bash' | 'cut' | 'burnhand' | 'thump' | 'punch' {
  if (!by) return 'thump';
  if (by.type === CALLER) return 'staff';
  if (by.role === ROLE_SHIELD) return shove ? 'bash' : 'cut';
  return by.role === ROLE_SHADE ? 'cut' : by.role === ROLE_EMBER ? 'burnhand' : by.role === ROLE_SINGER ? 'thump' : 'punch';
}

export class Happenings {
  private tick = -1;
  private quiet = true;
  private readonly units = new Map<number, WasUnit>();
  private readonly buildings = new Map<number, WasBuilding>();
  private readonly felled = new Set<number>();
  private readonly told = new Set<string>();
  private readonly hewn = new Map<number, number>();
  private readonly stormed = new Set<number>();
  private readonly vessels = new Map<number, WasVessel>();
  /** Buildings a Shade has just set alight. */
  private readonly lit = new Set<number>();
  private readonly wyrms = new Map<number, number>();
  private readonly fallen = (t: number): boolean => this.world.units.woods.state[t] === T_FALLEN;

  constructor(
    private readonly world: World,
    private readonly tell: (what: EffectName, at: P) => void,
    private readonly seesUnit: (u: Unit) => boolean,
    private readonly seesAt: (p: P) => boolean,
    /** Whether the figures near the camera sound this one's hammer themselves (in time with the arm). */
    private readonly drawn: (p: P) => boolean = () => false,
    /** Step 213: a finished building that the news tells of already (it has its sound there). */
    private readonly news: (b: Building) => boolean = () => false,
    /** Step 214: she calls a spell's word (told only of one the player sees); false: it could not be said. */
    private readonly says: (word: Word, her: Unit) => boolean = () => false,
  ) {}

  /** Step 225: whether someone is drawn kneeling to their Shaman (then no practice is heard from them). */
  kneeling: (id: number) => boolean = () => false;

  /** The Food web: the kind of Food Source (web.ts) someone is drawn working at in a Storehouse's court, or -1. */
  foodAt: (u: Unit) => number = () => -1;

  update(): void {
    const w = this.world, T = w.tick, since = this.tick;
    if (T === since) return;
    // (What the rules stamp during a step bears the tick before it: new is `>= since`. Step 213: it was `>`, and
    // blows, axes on buildings and changes of side went unheard whenever every tick was seen.)
    // (Longer than this and it was a replay or a hidden page: only taken note of.)
    const quiet = since < 0 || T < since || T - since > 40;
    this.tick = T;
    const tell = (what: EffectName, at: P, sees = this.seesAt(at)): void => { if (!quiet && sees) this.tell(what, at); };
    this.quiet = quiet;
    this.people(T, since, tell);
    this.places(T, since, tell);
    this.roaming(T, since, tell);
    this.magic(T, since, tell);
  }

  private people(T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const U = this.world.units;
    for (const u of U.list) {
      let p = this.units.get(u.id);
      if (!p) { this.units.set(u.id, { state: u.state, cast: u.castTick, spell: u.spell, at: u.type === CALLER ? [...u.castAt] : u.p, conv: u.converted, veil: u.veilT, lighting: u.fireB, log: u.log, basket: u.basket, vessel: u.vessel, hid: u.shelter && u.inside, role: u.role }); continue; }
      this.life(u, p, T, since, tell);
      if (u.fireB !== p.lighting) { if (p.lighting && !u.fireB && u.state === ALIVE) this.lit.add(p.lighting); p.lighting = u.fireB; }
      if (u.state !== p.state) {
        if (u.state === DROWNED) tell('splash', u.p, this.seesUnit(u));
        else if (u.state === DEAD || (p.state === FLYING && u.state === DOWN)) tell('body', u.p, this.seesUnit(u));
        p.state = u.state;
      }
      if (u.converted !== p.conv) { p.conv = u.converted; if (u.converted >= since) tell('swayed', u.p, this.seesUnit(u)); }
      // Mist Veil: it tears as they strike out of it.
      if (u.veilT !== p.veil) { if (p.veil > T + 1 && u.veilT <= T && u.state === ALIVE) tell('growl', u.p, this.seesUnit(u)); p.veil = u.veilT; }
      if (u.type === CALLER) this.caster(u, p, T, tell);
      else if (u.acting && u.state === ALIVE && !u.inside) this.work(u, T, since, tell);
    }
    // Step 213: every blow that landed (units.struck: u.hitT is only kept under the arena's own rules).
    for (const h of U.struck) {
      const t = h.at >= since ? U.byId(h.to) : undefined;
      if (t) tell(onShield(U.byId(h.from), t, h) ? 'shield' : blowOf(U.byId(h.from), h.shove), t.p, this.seesUnit(t));
    }
    if (this.units.size > U.list.length + 200) for (const id of [...this.units.keys()]) if (!U.byId(id)) this.units.delete(id);
  }

  /** Her call as a cast begins, and what lands as it ends (a cast broken off lands nothing). */
  private caster(u: Unit, p: WasUnit, T: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    if (u.castTick === p.cast) return;
    if (p.cast >= 0 && p.spell >= 0 && T - p.cast >= SPELLS[p.spell].castTicks) {
      const what = LANDS[p.spell];
      // (The great spells are everyone's: the whole world hears them.)
      if (what) tell(what, p.at, what === 'great' || what === 'tornaway' || this.seesAt(p.at));
    }
    if (u.castTick >= 0) {
      // Her spoken word, and with it (they leave room for it) what the spell itself sounds like as she begins.
      const word = SPELL_WORDS[u.spell], own = CAST_SOUNDS[u.spell], sees = this.seesUnit(u), said = !!word && sees && !this.quiet && this.says(word, u);
      if (own) tell(own, u.p, sees); else if (!said) tell('call', u.p, sees);
      p.at = [...u.castAt]; p.spell = u.spell;
    }
    p.cast = u.castTick;
  }

  /** A stroke of work: the axe by the rules' own count (as it is drawn), the hammer each at their own time. */
  private work(u: Unit, T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const stroke = strokeOf(u, this.fallen);
    if (stroke === 'chop') {
      const per = ECONOMY.cutTicks / CHOP_STROKES;
      if (u.work % per < Math.min(per, T - since)) tell('chop', u.p, this.seesUnit(u));
      return;
    }
    // (Building goes round: hammering, then the lashings pulled tight.)
    const at = (T + u.id * 37) % 260, tied = u.act === DO_BUILD && !u.douse && at >= 140;
    if (tied && at >= 170 && at - 170 < Math.min(90, T - since)) tell('beam', u.p, this.seesUnit(u));
    const hammer = u.act === DO_HUNT || u.act === DO_CHOP || (u.act === DO_BUILD && !tied);
    if (!hammer && u.act !== DO_LEVEL) return;
    const per = hammer ? HAMMER : JUMP;
    if ((T + u.id * 5) % per < Math.min(per, T - since) && !this.drawn(u.p)) tell(hammer ? stroke : 'dig', u.p, this.seesUnit(u));
  }

  private spot(b: Building): P {
    const g = this.world.units.graph, k = g.idOf[b.face][pointIndex(b.i, b.j)] * 3;
    return [g.pos[k], g.pos[k + 1], g.pos[k + 2]];
  }

  /** Step 215: the quiet things: what is carried, made, sung and danced, who climbs in or hides. */
  private life(u: Unit, p: WasUnit, T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const up = u.state === ALIVE, hid = u.shelter && u.inside;
    const now = (per: number, own = u.id * 7): boolean => (T + own) % per < Math.min(per, T - since);
    const say = (what: EffectName): void => tell(what, u.p, this.seesUnit(u));
    if (up && p.log && !u.log) say('logdown');
    if (up && p.basket && !u.basket) say('basket');
    if (up && p.vessel !== u.vessel) say('aboard');
    if (up && p.hid !== hid) tell(hid ? 'hidein' : 'hideout', u.p, this.seesAt(u.p));
    if (up && p.role === ROLE_WANDERER && u.role === ROLE_KIN) { say('greet'); p.conv = u.converted; } // (a welcome, not the song that wins an enemy)
    p.log = u.log; p.basket = u.basket; p.vessel = u.vessel; p.hid = hid; p.role = u.role;
    if (!up || u.inside) return;
    if (u.craft && u.craftT > 0) { if (now(EVERY.make)) say(this.world.buildings.byId(u.craft)?.type === BALLOON_HUT ? 'hide' : 'hollow'); }
    else if (u.drill === DRILL_PRACTICE) { if (u.role !== ROLE_SINGER && now(EVERY.spar) && !this.kneeling(u.id)) say('spar'); }
    // (Those who sing, pray or dance together do it in one time.)
    else if (u.chant && u.role === ROLE_SINGER) { if (now(EVERY.chant, 0)) say('chant'); }
    else if (u.wildSit) { if (now(EVERY.camp, 0)) say('camp'); }
    else if (u.acting && u.act === DO_GATHER) { if (now(EVERY.pluck)) say('pluck'); }
    else if (u.eve === EVE_INSIDE && this.foodAt(u) >= 0) { if (now(EVERY.pluck)) tell(FOOD_SOUND[this.foodAt(u)], u.p, this.seesAt(u.p)); }
    else if (u.acting && u.act === DO_PRAY) { if (now(EVERY.prayer, 0)) say('prayer'); }
    else if (u.acting && u.act === DO_DANCE && now(EVERY.dance, 0)) say('dance');
  }

  /** Step 215: canoes and balloons, herds running, and the newly born. */
  private roaming(T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const U = this.world.units, now = (per: number, own: number): boolean => (T + own * 7) % per < Math.min(per, T - since);
    for (const v of U.vessels.list) {
      const crew = v.seats.some((s) => s > 0), p = this.vessels.get(v.id);
      if (!p) { this.vessels.set(v.id, { speed: v.speed, gone: v.gone, grounded: v.grounded, crew, fresh: false }); continue; }
      if (v.gone >= 0) { if (p.gone < 0) tell(v.kind === BALLOON ? 'wreckballoon' : 'wreckcanoe', v.p); p.gone = v.gone; continue; }
      if (crew && !p.crew) p.fresh = true;
      if (v.kind === BALLOON) {
        if (p.grounded !== v.grounded) tell(v.grounded ? 'settle' : 'burner', v.p);
        else if (!v.grounded && crew && now(EVERY.burner, v.id)) tell('burner', v.p);
      } else if (v.speed > 0) {
        if (p.speed === 0 && p.fresh) { tell('beach', v.p); p.fresh = false; }
        else if (now(EVERY.paddle, v.id)) tell('paddle', v.p);
      }
      p.speed = v.speed; p.grounded = v.grounded; p.crew = crew;
    }
    if (this.vessels.size > U.vessels.list.length + 40) for (const id of [...this.vessels.keys()]) if (!U.vessels.list.some((v) => v.id === id)) this.vessels.delete(id);
    for (const h of U.food.herds.list) if (h.mode === HERD_RUN && now(EVERY.hooves, h.id)) tell('hooves', h.p);
    for (const b of U.births) {
      const home = b.tick >= since ? this.world.buildings.byId(b.hut) : undefined;
      if (home) tell('born', this.spot(home));
    }
  }

  private places(T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const w = this.world, W = w.units.woods;
    for (const b of w.buildings.list) {
      const now = { done: b.progress >= PROGRESS_FULL, gone: b.state === DESTROYED, fire: b.fire > 150, hot: b.fire > 0, worn: Math.floor((HEALTH_FULL - (b.health ?? HEALTH_FULL)) / 250) }, p = this.buildings.get(b.id);
      if (p) {
        if (now.gone && !p.gone) tell('collapse', this.spot(b));
        else if (now.done && !p.done && !now.gone && !this.news(b)) tell(b.size > 0 ? 'grown' : 'raised', this.spot(b));
        // Step 233: each stage of damage is heard to give way; one about to fall creaks while it is struck.
        else if (!now.gone && now.worn > p.worn) tell('giveway', this.spot(b));
        if (!now.gone && now.worn >= 3 && T - (w.units.buildingHurt.get(b.id) ?? -1e9) < 40 && (T + b.id * 13) % CREAK < Math.min(CREAK, T - since)) tell('creak', this.spot(b));
        if (now.fire && !p.fire && !now.gone) tell('alight', this.spot(b));
        if (p.hot && !now.hot && !now.gone) tell('doused', this.spot(b));
        // (It burns on, each at its own time.)
        if (now.fire && p.fire && !now.gone && (T + b.id * 17) % AGAIN.burning < Math.min(AGAIN.burning, T - since)) tell('burning', this.spot(b));
      }
      if (!p || p.done !== now.done || p.gone !== now.gone || p.fire !== now.fire || p.hot !== now.hot || p.worn !== now.worn) this.buildings.set(b.id, now);
    }
    for (const [id, hit] of w.units.buildingHurt) {
      if (hit < since || this.hewn.get(id) === hit) continue;
      this.hewn.set(id, hit);
      const b = w.buildings.byId(id);
      // Step 213: a home stormed gives up someone at each such blow; a Shade's fire is a flint, not an axe.
      const S = w.units.storms.get(id);
      if (b && b.state !== DESTROYED) tell(this.lit.has(id) ? 'flint' : S && S.by && b.fire === 0 ? 'thrown' : 'hew', this.spot(b));
    }
    this.lit.clear();
    for (const [id, S] of w.units.storms) {
      if (!S.by || this.stormed.has(id)) continue;
      this.stormed.add(id);
      const b = w.buildings.byId(id);
      if (b) tell('storm', this.spot(b));
    }
    for (const id of this.stormed) if (!w.units.storms.get(id)?.by) this.stormed.delete(id);
    for (const y of w.units.wyrms) {
      if (y.struck >= since && this.wyrms.has(y.id)) tell('swoop', y.last);
      this.wyrms.set(y.id, y.struck);
    }
    for (const t of W.active) {
      if (W.state[t] !== T_FALLEN) { this.felled.delete(t); continue; }
      if (this.felled.has(t)) continue;
      this.felled.add(t);
      if (T - W.since[t] < 10) tell('timber', W.trees.pos.subarray(t * 3, t * 3 + 3) as unknown as P);
    }
  }

  private magic(T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const U = this.world.units, S = this.world.units.spells, live = new Set<string>();
    /** Once for each: `t` is the tick it happens (told as that tick passes). */
    const once = (what: EffectName, id: number | string, t: number, at: P): void => {
      const k = `${what}:${id}`;
      live.add(k);
      if (T < t || this.told.has(k)) return;
      this.told.add(k);
      if (T - t < 10) tell(what, at);
    };
    const goesOn = (what: keyof typeof AGAIN, id: number, t0: number, until: number, at: P): void => {
      const n = Math.floor((T - t0) / AGAIN[what]);
      if (T >= t0 && until - T > 15) once(what, `${id}.${n}`, t0 + n * AGAIN[what], at);
    };
    for (const b of U.balls) once('hurl', b.id, since + 1, b.from);
    for (const i of U.impacts) if (!i.breath) once('whump', `${i.at}.${i.p[0]}.${i.p[1]}`, i.at, i.p);
    // Call of Kin: the spirit bird's wings, and those it called as they join.
    for (const o of S.orbs) once('wings', o.id, o.t0, o.from);
    for (const u of U.list) if (u.callT) once('join', `${u.callV}.${u.callT}`, u.callT - 1, u.p);
    for (const b of U.bolts) { once('bolt', b.id, b.t0, b.from); once('strike', `b${b.id}`, b.arrive - 1, b.to); }
    // Stinging Swarm: the giant hornet comes down (its blow is in the sound), then the swarm hunts.
    for (const s of U.swarms) once('sting', s.id, s.t0, s.at);
    for (const s of U.swarms) goesOn('swarm', s.id, s.t0, s.until, s.at);
    // Spirit Ward: each blow it meets, those it holds fast, and its end.
    for (const h of U.wardHits) once(h.spell ? 'heldfast' : 'hideknock', `w${h.id}.${h.tick}`, h.tick, h.from);
    for (const u of U.list) if (u.wardT && u.state === ALIVE && !u.inside) once('unweave', `${u.village}.${u.wardT}`, u.wardT, u.p);
    for (const u of U.list) if (u.tranceT && u.state === ALIVE && !u.inside) once('mothwake', `${u.village}.${u.tranceT}`, u.tranceT, u.p);
    // Shadow Host: one struck, or gone.
    for (const x of U.pops) once('emptycloak', `${x.at}.${x.p[0]}.${x.p[1]}`, x.at, x.p);
    // Wasting Fever: the sick cough (as feverFx.ts shows it), and breathe out when it leaves them.
    for (const u of U.list) {
      if (u.state !== ALIVE || u.inside) continue;
      if (u.sickT > T) { const n = coughFit(T, u.id); once('cough', `${u.id}.${n}`, coughTick(n, u.id), u.p); }
      else if (u.sickImm > T) once('lastdust', `${u.id}.${u.sickImm}`, u.sickImm - LAND.sick.immuneTicks, u.p);
    }
    // War Fever: the drum beats under each band while it lasts, counted from its end (warRun.ts), and slows at the last.
    const bands = new Map<number, number[]>();
    for (const u of U.list) if (u.feverT > T && u.state === ALIVE && !u.inside && u.type !== CALLER) { const b = bands.get(u.feverT) ?? [0, 0, 0]; bands.set(u.feverT, b.map((x, i) => x + u.p[i])); }
    for (const [end, at] of bands) { const m = Math.ceil((end - T) / 60) - 1; once(m > 0 ? 'wardrum' : 'warlast', `${end}.${m}`, end - 60 * (m + 1), at); }
    // Whirlwind: it rises, roars on its way (a home it tears at groans), and lets everything fall.
    for (const s of U.winds) {
      once('windrise', s.id, s.t0, s.p);
      goesOn('twister', s.id, s.t0 + 14, s.until, s.p);
      if (s.until - T <= 1) once('windfall', s.id, T, s.p);
    }
    if (U.winds.length) for (const h of U.struckB) if (h.how === 'spell') { const b = this.world.buildings.byId(h.b); if (b) once('windtear', `${h.b}.${Math.floor(h.at / 12)}`, h.at, U.info(b).c); }
    // Night Drake: its wings and now and then its voice, each breath and bite; how it ends.
    for (const d of U.drakes) {
      goesOn('drakewings', d.id, d.t0 + 8, d.until, d.p);
      goesOn('drakeroar', d.id, d.t0 + 90, d.until, d.p);
      if (d.fireT >= 0) once('drakefire', `${d.id}.${d.fireT}`, d.fireT, d.p);
      if (d.struck >= 0) once('drakebite', `${d.id}.${d.struck}`, d.struck, d.p);
      if (d.until - T <= 1) once('nightshut', d.id, T, d.p);
    }
    // The Starwyrm (step 300), with a dragon's voice as the drake has: as it comes out of the stone and now and then,
    // its wings, its breath as it falls on someone, and the bite.
    for (const y of U.wyrms) {
      goesOn('drakeroar', y.id, y.t0 - 16, y.until, y.p);
      goesOn('drakewings', y.id, y.t0, y.until, y.p);
      const foe = y.foe && T >= y.t0 ? U.byId(y.foe) : undefined;
      if (foe && Math.hypot(foe.p[0] - y.p[0], foe.p[1] - y.p[1], foe.p[2] - y.p[2]) < Math.hypot(y.p[0], y.p[1], y.p[2]) * 0.13) once('drakefire', `w${y.id}.${y.struck}`, T, y.p);
      if (y.struck >= 0) once('drakebite', `w${y.id}.${y.struck}`, y.struck, y.last);
    }
    for (const x of U.drakesDown) once('drakefall', x.id, x.at, x.p);
    for (const s of S.stars) { once('star', s.id, s.t0, s.at); once('blast', `s${s.id}`, s.lands - 1, s.at); }
    for (const s of S.spears) once('spear', s.id, s.tick, s.at);
    for (const s of S.stones) once('coalburst', `r${s.id}`, s.lands - 1, s.at);
    for (const s of S.bombs) once('coalburst', `m${s.id}`, s.lands - 1, s.at);
    for (const s of S.rains) { goesOn('embers', s.id, s.t0, s.until, s.at); once('ashfall', s.id, s.until - 2, s.at); }
    for (const m of S.morphs) if (m.spell === SPELL_LEVEL) once('bedded', m.id, m.t0 + LAND.level.ticks - 1, m.at); // (all its earth drops at once)
    for (const m of S.morphs) if (m.spell === SPELL_HUNGER) once('seaswirl', m.id, m.t0 + LAND.hunger.ticks - 2, m.at);
    for (const m of S.morphs) if (m.spell === SPELL_BRIDGE) {
      // Its slabs grind up all along it, the sea pours off them, and the last slam home at the far end.
      const mid = m.from.map((x, i) => (x + m.at[i]) / 2);
      once('grind', m.id, m.t0, mid);
      if (m.h0.some((h) => h < 0)) once('water', m.id, m.t0 + 8, mid);
      once('slam', m.id, m.t0 + LAND.bridge.riseTicks - 1, m.at);
    }
    for (const s of S.quakes) if (T >= s.t0 + LAND.quake.riftTick) once('riftopen', s.id, s.t0 + LAND.quake.riftTick, s.at);
    for (const s of S.eruptions) if (s.t0 > 0) { once('skyblast', s.id, s.t0, s.at); goesOn('fireroar', s.id, s.t0 + 8, s.until, s.at); once('rockcool', s.id, s.until + 4, s.at); }
    const G = U.gathering;
    if (G) { once('stonerise', G.t0, G.t0 + 4, G.at); if (G.winner === -1) goesOn('ringfire', G.t0, G.t0 + 18, G.t0 + 9000, G.at); else once('lightburst', G.t0, G.ended, G.at); }
    if (this.told.size > 400) for (const k of [...this.told]) if (!live.has(k)) this.told.delete(k);
  }
}
/** For the tests: spells heard by what they bring instead of by their landing. */
export const BY_THEMSELVES: readonly number[] = SPELLS.map((_, i) => i).filter((i) => LANDS[i] === undefined);
