/**
 * Step 280: Spirit Springs (Elliott's ancient sites, 2026-12-19: "loved"; built 2026-12-31). Pure, integer-only.
 *
 *  - A few glowing pools a match, each about as far from the two tribes nearest to it: nobody starts with one.
 *  - Anyone of a tribe's kneels round one (the same order as at a Watcher Head). Once enough prayer is in it, it is theirs:
 *    those people get up and go, and it gives their tribe MANA.springMilli a minute until another tribe takes it.
 *  - To take one from a tribe, its hold has to be prayed away first, so that takes twice as long. While people of two
 *    tribes kneel there nothing moves. A hold that was partly prayed away comes back once nobody is at it.
 *  - Every spring gives every tribe the same, not a share of what it makes: it is worth most to a small tribe.
 *
 * Where they lie is worked out in units.ts, which owns the point graph and the obstacles.
 */
import { HEAD_RULES } from './heads';

/** A spring's number in the 'worship' order is SPRING_ID and its place in the list (Watcher Heads are 0, 1, 2...). */
export const SPRING_ID = 100;

export const SPRING_RULES = {
  /** How many a match has, by the number of tribes (0, 1, 2, 3, 4). */
  count: [0, 0, 3, 3, 4],
  /** Prayer that makes one a tribe's, in person-ticks (5 people: 12 s); more people than capFolk add nothing. */
  need: 600,
  capFolk: 10,
  /** What a hold that was partly prayed away gets back a tick, with nobody there. */
  healTick: 2,
  /** Pool and stones, for walking round it (cm radius), and the kneeling rings round its middle (cm). */
  stoneCm: 330,
  rings: [450, 570, 690],
  /** Placement (cm): the ground made level out to flatCm, easing into the land by easeCm; at most reliefCm uneven before. */
  flatCm: 500,
  easeCm: 1100,
  reliefCm: 260,
  /** ... kept so far from villages, other springs, Food Sources, and the other ancient sites. */
  villageCm: 6000,
  apartCm: 7000,
  foodCm: 2600,
  siteCm: 2500,
  /** Further apart than this is no better; what each spring a tribe already has near it costs the next one (cm of walk). */
  spreadCm: 14000,
  shareCm: 9000,
  /** Of so many good places the one with the fewest trees within openCm: each counts as treeCm of extra way. */
  choices: 80,
  openCm: 1000,
  treeCm: 1500,
} as const;

export interface Spring {
  readonly id: number;
  readonly point: number;
  readonly p: readonly [number, number, number];
  readonly turn: number;
  /** Whose prayer is in it (-1: nobody's), how much, and whether it is theirs. */
  who: number;
  grip: number;
  held: boolean;
  /** Per village, people praying now. */
  readonly praying: number[];
  /** The tick another tribe last prayed at it while it was held. */
  pressed: number;
}

/** A spring that changed hands: taken by `village`, or (`village` -1) lost by `from`, whose hold was prayed away. */
export interface SpringTaken {
  readonly spring: number;
  readonly village: number;
  readonly from: number;
  readonly tick: number;
}

export const springActId = (id: number): number => HEAD_RULES.idBase + SPRING_ID + id;

/** Prayer village v still has to put in before spring s is its own (0: it is). */
export function springLeft(s: Spring, v: number): number {
  if (s.who === v || s.who < 0) return s.held && s.who === v ? 0 : SPRING_RULES.need - s.grip;
  return s.grip + SPRING_RULES.need;
}

export class Springs {
  readonly list: Spring[] = [];
  readonly taken: SpringTaken[] = [];
  /** Bumped on anything the interface shows. */
  version = 0;

  place(spots: readonly { point: number; p: readonly [number, number, number]; turn: number }[], villages: number): void {
    this.list.length = this.taken.length = 0;
    spots.forEach((s, id) => this.list.push({ id, ...s, who: -1, grip: 0, held: false, praying: new Array<number>(villages).fill(0), pressed: -1 }));
    this.version++;
  }

  byActId(actId: number): Spring | undefined {
    return this.list[actId - HEAD_RULES.idBase - SPRING_ID];
  }

  /** A grid point beside a spring, clear of its pool (from where to tell who can walk there). */
  beside(s: Spring, g: { readonly pos: ArrayLike<number>; readonly nStart: ArrayLike<number>; readonly nList: ArrayLike<number> }): number {
    // (Straight out over the grid, three points: about 9 m.)
    let at = s.point;
    const far = (p: number): number => (g.pos[p * 3] - s.p[0]) ** 2 + (g.pos[p * 3 + 1] - s.p[1]) ** 2 + (g.pos[p * 3 + 2] - s.p[2]) ** 2;
    for (let n = 0; n < 3; n++) for (let k = g.nStart[at], from = at; k < g.nStart[from + 1]; k++) if (far(g.nList[k]) > far(at)) at = g.nList[k];
    return at;
  }

  holder(s: Spring): number {
    return s.held ? s.who : -1;
  }

  /** How many a village holds. */
  heldBy(v: number): number {
    let n = 0;
    for (const s of this.list) if (s.held && s.who === v) n++;
    return n;
  }

  /** Whether praying there would do village v any good. */
  wants(s: Spring, v: number): boolean {
    return !(s.held && s.who === v && s.grip >= SPRING_RULES.need);
  }

  /** One count, `every` ticks after the last: `praying[s][v]` people of village v kneel at spring s. Returns those taken. */
  step(tick: number, every: number, praying: readonly (readonly number[])[]): SpringTaken[] {
    const R = SPRING_RULES, out: SpringTaken[] = [];
    for (const s of this.list) {
      let who = -1, tribes = 0;
      for (let v = 0; v < s.praying.length; v++) {
        const n = praying[s.id]?.[v] ?? 0;
        if (n !== s.praying[v]) this.version++;
        s.praying[v] = n;
        if (n > 0) { who = v; tribes++; }
      }
      if (s.held && (tribes > 1 || (who >= 0 && who !== s.who))) s.pressed = tick;
      if (tribes > 1) continue;
      if (who < 0) {
        if (s.held && s.grip < R.need) s.grip = Math.min(R.need, s.grip + R.healTick * every);
        continue;
      }
      let work = Math.min(R.capFolk, s.praying[who]) * every;
      if (s.who !== who) {
        const cut = Math.min(work, s.grip), from = s.held ? s.who : -1;
        s.grip -= cut;
        work -= cut;
        if (s.grip > 0) continue;
        // Nobody's again.
        if (from >= 0) this.note(out, { spring: s.id, village: -1, from, tick });
        s.who = who;
        s.held = false;
      }
      s.grip = Math.min(R.need, s.grip + work);
      if (s.held || s.grip < R.need) continue;
      s.held = true;
      this.note(out, { spring: s.id, village: who, from: -1, tick });
    }
    return out;
  }

  private note(out: SpringTaken[], t: SpringTaken): void {
    out.push(t);
    this.taken.push(t);
    if (this.taken.length > 16) this.taken.shift();
    this.version++;
  }

  checksum(mix: (v: number) => void): void {
    for (const s of this.list) { mix(s.point); mix(s.who); mix(s.grip); mix(s.held ? 1 : 0); mix(s.pressed); }
  }
}
