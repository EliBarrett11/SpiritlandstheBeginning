/**
 * Step 198: what has just happened in the world that makes a sound (ui/effects.ts), read from the rules' state tick by
 * tick. Reads only, and tells of nothing the player cannot see. A match just loaded or replayed makes no sound for
 * what was there already.
 */
import type { World } from '../sim';
import { DESTROYED, PROGRESS_FULL, type Building } from '../sim/buildings';
import { pointIndex } from '../sim/cube';
import { ECONOMY } from '../sim/economy';
import { coughFit, coughTick } from './feverRun';
import { LAND, SPELL_BIND, SPELL_BRIDGE, SPELL_CALL, SPELL_FEATHER, SPELL_FEVER, SPELL_GATE, SPELL_GATHER, SPELL_HAVEN, SPELL_HOST, SPELL_HOWL, SPELL_HUNGER, SPELL_HUSH, SPELL_LEVEL, SPELL_MEND, SPELL_MIRE, SPELL_MIRROR, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_SICK, SPELL_SPEAR, SPELL_STEP, SPELL_SUN, SPELL_SWIFT, SPELL_TIDE, SPELL_TRANCE, SPELL_SWARM, SPELL_VEIL, SPELL_WALL, SPELL_WARD, SPELL_WILD, SPELLS } from '../sim/spells';
import { ALIVE, CALLER, DEAD, DO_BUILD, DO_CHOP, DO_HUNT, DO_LEVEL, DOWN, DROWNED, FLYING, ROLE_SHADE, ROLE_SHIELD, type Unit } from '../sim/units';
import { T_FALLEN } from '../sim/wood';
import type { EffectName } from '../ui/effects';
import { CHOP_STROKES } from './peopleClips';

type P = readonly number[];

/** What a spell sounds like as it lands. The rest are heard by what they bring (bolts, storms, falling fire). */
export const LANDS: Readonly<Record<number, EffectName>> = {
  [SPELL_LEVEL]: 'earth', [SPELL_HUNGER]: 'water', [SPELL_MOUNTAIN]: 'earth', [SPELL_QUAKE]: 'earth', [SPELL_MIRE]: 'water', [SPELL_WALL]: 'earth',
  [SPELL_TIDE]: 'water', [SPELL_WILD]: 'timber', [SPELL_FEVER]: 'warroar', [SPELL_WARD]: 'guardian', [SPELL_VEIL]: 'hush', [SPELL_SWIFT]: 'bless', [SPELL_MEND]: 'bless', [SPELL_HAVEN]: 'bless',
  [SPELL_HUSH]: 'curse', [SPELL_SICK]: 'plague', [SPELL_HOWL]: 'roar', [SPELL_CALL]: 'choir', [SPELL_TRANCE]: 'bless', [SPELL_MIRROR]: 'leap', [SPELL_BIND]: 'curse', [SPELL_HOST]: 'curse',
  [SPELL_STEP]: 'leap', [SPELL_GATE]: 'leap', [SPELL_FEATHER]: 'bless', [SPELL_GATHER]: 'great', [SPELL_SUN]: 'great',
};
/** What goes on for a while is sounded again this often (ticks; its files are a little longer). */
const AGAIN = { earth: 60, twister: 60, embers: 60, swarm: 45, roar: 90 } as const;
/** One stroke of the hammer or the levelling jump, ticks. */
const HAMMER = 13, JUMP = 8;

interface WasUnit { state: number; hitT: number; cast: number; spell: number; at: P; conv: number; veil: number }
interface WasBuilding { done: boolean; gone: boolean; fire: boolean }

export class Happenings {
  private tick = -1;
  private readonly units = new Map<number, WasUnit>();
  private readonly buildings = new Map<number, WasBuilding>();
  private readonly felled = new Set<number>();
  private readonly told = new Set<string>();
  private readonly hewn = new Map<number, number>();

  constructor(
    private readonly world: World,
    private readonly tell: (what: EffectName, at: P) => void,
    private readonly seesUnit: (u: Unit) => boolean,
    private readonly seesAt: (p: P) => boolean,
    /** Whether the figures near the camera sound this one's hammer themselves (in time with the arm). */
    private readonly drawn: (p: P) => boolean = () => false,
  ) {}

  update(): void {
    const w = this.world, T = w.tick, since = this.tick;
    if (T === since) return;
    // (Longer than this and it was a replay or a hidden page: only taken note of.)
    const quiet = since < 0 || T < since || T - since > 40;
    this.tick = T;
    const tell = (what: EffectName, at: P, sees = this.seesAt(at)): void => { if (!quiet && sees) this.tell(what, at); };
    this.people(T, since, tell);
    this.places(T, since, tell);
    this.magic(T, since, tell);
  }

  private people(T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const U = this.world.units;
    for (const u of U.list) {
      let p = this.units.get(u.id);
      if (!p) { this.units.set(u.id, { state: u.state, hitT: u.hitT, cast: u.castTick, spell: u.spell, at: u.type === CALLER ? [...u.castAt] : u.p, conv: u.converted, veil: u.veilT }); continue; }
      if (u.state !== p.state) {
        if (u.state === DROWNED) tell('splash', u.p, this.seesUnit(u));
        else if (u.state === DEAD || (p.state === FLYING && u.state === DOWN)) tell('body', u.p, this.seesUnit(u));
        p.state = u.state;
      }
      if (u.hitT !== p.hitT) {
        p.hitT = u.hitT;
        const by = U.byId(u.hitBy);
        if (u.hitT > since) tell(u.hitKind === 2 ? 'shield' : by && (by.role === ROLE_SHIELD || by.role === ROLE_SHADE) ? 'cut' : 'thump', u.p, this.seesUnit(u));
      }
      if (u.converted !== p.conv) { p.conv = u.converted; if (u.converted > since) tell('swayed', u.p, this.seesUnit(u)); }
      // Mist Veil: it tears as they strike out of it.
      if (u.veilT !== p.veil) { if (p.veil > T + 1 && u.veilT <= T && u.state === ALIVE) tell('growl', u.p, this.seesUnit(u)); p.veil = u.veilT; }
      if (u.type === CALLER) this.caster(u, p, T, tell);
      else if (u.acting && u.state === ALIVE && !u.inside) this.work(u, T, since, tell);
    }
    if (this.units.size > U.list.length + 200) for (const id of [...this.units.keys()]) if (!U.byId(id)) this.units.delete(id);
  }

  /** Her call as a cast begins, and what lands as it ends (a cast broken off lands nothing). */
  private caster(u: Unit, p: WasUnit, T: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    if (u.castTick === p.cast) return;
    if (p.cast >= 0 && p.spell >= 0 && T - p.cast >= SPELLS[p.spell].castTicks) {
      const what = LANDS[p.spell];
      // (The great spells are everyone's: the whole world hears them.)
      if (what) tell(what, p.at, what === 'great' || this.seesAt(p.at));
    }
    if (u.castTick >= 0) { tell(u.spell === SPELL_VEIL ? 'whisper' : u.spell === SPELL_SWARM ? 'stir' : u.spell === SPELL_FEVER ? 'warbeat' : u.spell === SPELL_SPEAR ? 'skycall' : u.spell === SPELL_WARD ? 'beadring' : u.spell === SPELL_SICK ? 'dustblow' : 'call', u.p, this.seesUnit(u)); p.at = [...u.castAt]; p.spell = u.spell; }
    p.cast = u.castTick;
  }

  /** A stroke of work: the axe by the rules' own count (as it is drawn), the hammer each at their own time. */
  private work(u: Unit, T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    if (u.act === DO_CHOP) {
      const per = ECONOMY.cutTicks / CHOP_STROKES;
      if (u.work % per < Math.min(per, T - since)) tell('chop', u.p, this.seesUnit(u));
      return;
    }
    const hammer = u.act === DO_HUNT || (u.act === DO_BUILD && (T + u.id * 37) % 260 < 140);
    if (!hammer && u.act !== DO_LEVEL) return;
    const per = hammer ? HAMMER : JUMP;
    if ((T + u.id * 5) % per < Math.min(per, T - since) && !this.drawn(u.p)) tell(hammer ? 'hammer' : 'dig', u.p, this.seesUnit(u));
  }

  private spot(b: Building): P {
    const g = this.world.units.graph, k = g.idOf[b.face][pointIndex(b.i, b.j)] * 3;
    return [g.pos[k], g.pos[k + 1], g.pos[k + 2]];
  }

  private places(T: number, since: number, tell: (what: EffectName, at: P, sees?: boolean) => void): void {
    const w = this.world, W = w.units.woods;
    for (const b of w.buildings.list) {
      const now = { done: b.progress >= PROGRESS_FULL, gone: b.state === DESTROYED, fire: b.fire > 150 }, p = this.buildings.get(b.id);
      if (p) {
        if (now.gone && !p.gone) tell('collapse', this.spot(b));
        else if (now.done && !p.done && !now.gone) tell('raised', this.spot(b));
        if (now.fire && !p.fire && !now.gone) tell('alight', this.spot(b));
      }
      if (!p || p.done !== now.done || p.gone !== now.gone || p.fire !== now.fire) this.buildings.set(b.id, now);
    }
    for (const [id, hit] of w.units.buildingHurt) {
      if (hit <= since || this.hewn.get(id) === hit) continue;
      this.hewn.set(id, hit);
      const b = w.buildings.byId(id);
      if (b && b.state !== DESTROYED) tell('hew', this.spot(b));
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
    for (const i of U.impacts) if (!i.breath) once('blast', `${i.at}.${i.p[0]}.${i.p[1]}`, i.at, i.p);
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
    for (const s of U.winds) goesOn('twister', s.id, s.t0, s.until, s.p);
    for (const d of U.drakes) goesOn('roar', d.id, 0, T + 100, d.p);
    for (const s of S.stars) { once('star', s.id, s.t0, s.at); once('blast', `s${s.id}`, s.lands - 1, s.at); }
    for (const s of S.spears) once('spear', s.id, s.tick, s.at);
    for (const s of S.stones) once('blast', `r${s.id}`, s.lands - 1, s.at);
    for (const s of S.bombs) once('blast', `m${s.id}`, s.lands - 1, s.at);
    for (const s of S.rains) goesOn('embers', s.id, s.t0, s.until, s.at);
    for (const m of S.morphs) if (m.spell === SPELL_LEVEL) once('settle', m.id, m.t0 + LAND.level.ticks - 1, m.at); // (all its earth drops at once)
    for (const m of S.morphs) if (m.spell === SPELL_BRIDGE) {
      // Its slabs grind up all along it, the sea pours off them, and the last slam home at the far end.
      const mid = m.from.map((x, i) => (x + m.at[i]) / 2);
      once('grind', m.id, m.t0, mid);
      if (m.h0.some((h) => h < 0)) once('water', m.id, m.t0 + 8, mid);
      once('slam', m.id, m.t0 + LAND.bridge.riseTicks - 1, m.at);
    }
    for (const s of S.quakes) goesOn('earth', s.id, s.t0 + AGAIN.earth, s.until, s.at); // (its first is the cast's landing)
    for (const s of S.eruptions) if (s.t0 > 0) goesOn('earth', s.id, s.t0, s.until, s.at);
    if (this.told.size > 400) for (const k of [...this.told]) if (!live.has(k)) this.told.delete(k);
  }
}
/** For the tests: spells heard by what they bring instead of by their landing. */
export const BY_THEMSELVES: readonly number[] = SPELLS.map((_, i) => i).filter((i) => LANDS[i] === undefined);
