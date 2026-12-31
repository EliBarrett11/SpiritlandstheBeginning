/**
 * Step 62: Watcher Heads, the first ancient site to explore (Elliott's design, 2026-12-19). Pure, integer-only.
 *
 *  - Huge weathered stone faces, half sunk in the ground, one half-way between every pair of village sites (so every
 *    tribe has the same number near it and the same number to fight over). Each shows a spell above it.
 *  - Kin kneel round a head and pray (the pray clip); since step 217 anyone of the tribe's can, and counts as one Kin.
 *    The more (up to capKin), the faster it fills. The time a spell
 *    takes depends on the mana it is worth: with 5 Kin about 22 s for Spirit Bolt, 55 s for Sky Spear.
 *  - While Kin of two tribes pray at the same head, it fills for no one (each tribe keeps what it had).
 *  - When a tribe's prayer fills, it gets ONE charge of that spell (step 208: of a great spell only a quarter of its mana), and the head shows the next. After 3 spells
 *    the head sleeps for 8 minutes (its Kin stand up), then wakes with 3 new random spells.
 *
 * The geometry (where heads stand, where Kin kneel) is in units.ts, which owns the point graph and the obstacles.
 */
import { hash32 } from './dayClock';
import { Rng } from './rng';
import { giftMana, LIVE_SPELLS, SPELL_GATHER } from './spells';

export const HEAD_RULES = {
  /** A praying Kin's actId at a head: base + the head's id (never a building id). */
  idBase: 1_000_000,
  /** More Kin than this at one head add nothing. */
  capKin: 10,
  /** Prayer needed for a spell, in Kin-ticks: refKin x 10 x (baseS + cost x perCost100k / 100000) (5 Kin: 15 s + 0.08 s a mana; step 282: twice, as spells cost half). */
  refKin: 5,
  baseS: 15,
  perCost100k: 8000,
  /** Spells a head gives each time it is awake. */
  perWake: 3,
  /** Ticks it sleeps after its last spell (8 minutes). */
  sleepTicks: 4800,
  /** How often the prayer is counted (ticks). */
  every: 5,
  /** Stone size for walking round it (cm radius) and the kneeling rings round its middle (cm). */
  stoneCm: 170,
  rings: [380, 500, 620, 740],
  /** Placement: search this far from the half-way point (cm), no more than fairCm nearer one of the two villages;
   * keep this far from villages and other heads (cm). */
  searchCm: 12000,
  fairCm: 800,
  awayFromVillageCm: 6000,
  apartCm: 3000,
} as const;

export interface WatcherHead {
  readonly id: number;
  /** Its grid point and sphere position. */
  readonly point: number;
  readonly p: readonly [number, number, number];
  /** Which way the face looks (0..359 degrees round its up axis; the renderer's business, kept here so it is fixed). */
  readonly turn: number;
  /** The spells it offers this time awake, the one showing is spells[done]. */
  spells: number[];
  /** Spells given since it woke (perWake: asleep). */
  done: number;
  /** Per village, prayer so far towards spells[done] (Kin-ticks). */
  readonly progress: number[];
  /** Per village, Kin praying now (counted every `every` ticks). */
  readonly praying: number[];
  /** Asleep until this tick (0: awake). */
  sleepUntil: number;
  /** Times it has woken (for the next spells' draw). */
  wakes: number;
}

/** A spell given (the interface's alert and the renderer's burst). */
export interface HeadGift {
  readonly head: number;
  readonly village: number;
  readonly spell: number;
  readonly tick: number;
}

/** Step 217: seconds `n` people still need to fill what is left of a prayer. */
export function prayerSeconds(need: number, got: number, n: number): number {
  return Math.ceil(Math.max(0, need - got) / (Math.max(1, Math.min(HEAD_RULES.capKin, n)) * 10));
}

/** Prayer a spell needs (Kin-ticks). */
export function prayerNeed(spell: number): number {
  const R = HEAD_RULES;
  return R.refKin * (R.baseS * 10 + Math.trunc((giftMana(spell) * R.perCost100k) / 10_000));
}

export class Heads {
  readonly list: WatcherHead[] = [];
  /** Gifts (newest last, a few kept). */
  readonly gifts: HeadGift[] = [];
  /** Bumped on anything the interface shows (a spell given, sleep, wake). */
  version = 0;

  constructor(spots: readonly { point: number; p: readonly [number, number, number] }[], private readonly seed: number, villages: number) {
    spots.forEach((s, k) => {
      const h: WatcherHead = {
        id: k, point: s.point, p: s.p, turn: hash32(k + 7, seed ^ 0x48ead) % 360,
        spells: [], done: 0, progress: new Array(villages).fill(0), praying: new Array(villages).fill(0), sleepUntil: 0, wakes: 0,
      };
      this.draw(h);
      this.list.push(h);
    });
  }

  /** The head a praying Kin's actId names, or undefined. */
  byActId(actId: number): WatcherHead | undefined {
    const k = actId - HEAD_RULES.idBase;
    return k >= 0 && k < this.list.length ? this.list[k] : undefined;
  }

  awake(h: WatcherHead): boolean {
    return h.done < HEAD_RULES.perWake;
  }

  /** The spell it shows now (-1 asleep). */
  showing(h: WatcherHead): number {
    return this.awake(h) ? h.spells[h.done] : -1;
  }

  /** Three different live spells, drawn from the seed, the head and how often it has woken. */
  private draw(h: WatcherHead): void {
    const rng = new Rng(hash32(h.id * 7919 + h.wakes, this.seed ^ 0x5eed4));
    const pool = LIVE_SPELLS.filter((s) => s !== SPELL_GATHER); // (step 167: the end of the match is not for picking up)
    h.spells = [];
    for (let k = 0; k < HEAD_RULES.perWake && pool.length; k++) h.spells.push(pool.splice(rng.nextInt(pool.length), 1)[0]);
    h.done = 0;
    h.progress.fill(0);
  }

  /**
   * One count (every `every` ticks): `praying[h][v]` Kin of village v kneel at head h. Returns the gifts made and the
   * heads that fell asleep (their Kin should stand up).
   */
  step(tick: number, praying: readonly (readonly number[])[]): { gifts: HeadGift[]; slept: number[] } {
    const R = HEAD_RULES;
    const gifts: HeadGift[] = [], slept: number[] = [];
    for (const h of this.list) {
      const counts = praying[h.id];
      for (let v = 0; v < h.praying.length; v++) {
        const n = counts?.[v] ?? 0;
        if (n !== h.praying[v]) this.version++;
        h.praying[v] = n;
      }
      if (!this.awake(h)) {
        if (tick >= h.sleepUntil) {
          h.wakes++;
          this.draw(h);
          this.version++;
        }
        continue;
      }
      let who = -1, tribes = 0;
      for (let v = 0; v < h.praying.length; v++)
        if (h.praying[v] > 0) {
          who = v;
          tribes++;
        }
      if (tribes !== 1) continue; // nobody, or contested: no one gains
      h.progress[who] += Math.min(R.capKin, h.praying[who]) * R.every;
      const spell = h.spells[h.done];
      if (h.progress[who] < prayerNeed(spell)) continue;
      const gift = { head: h.id, village: who, spell, tick };
      gifts.push(gift);
      this.gifts.push(gift);
      if (this.gifts.length > 16) this.gifts.shift();
      h.done++;
      h.progress.fill(0);
      if (!this.awake(h)) {
        h.sleepUntil = tick + R.sleepTicks;
        slept.push(h.id);
      }
      this.version++;
    }
    return { gifts, slept };
  }

  checksum(mix: (v: number) => void): void {
    mix(this.list.length);
    for (const h of this.list) {
      mix(h.point); mix(h.done); mix(h.sleepUntil); mix(h.wakes);
      for (const s of h.spells) mix(s);
      for (const x of h.progress) mix(x);
    }
    mix(this.gifts.length);
  }
}
