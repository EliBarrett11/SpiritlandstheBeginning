// Step 225: idle people near their own Shaman kneel to her. Only drawn; never in the way of anything they have to do.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PEOPLE_CLIPS, clipSeconds, type ClipsFile } from '../src/render/peopleClips';
import {
  BOW_S, KNEEL_S, PRAY_S, WORTH_S, breakWorship, facesHer, followsTribe, kneels, leavesIn, mayWorship, newWorship, stepWorship, worshipPose,
  type Worship, type WorshipIn,
} from '../src/render/worship';
import {
  ACT_EVENING, ACT_IDLE, ACT_STROLL, ACT_TALK, ALIVE, DRILL_PRACTICE, ORDER_ACT, ORDER_ATTACK, ORDER_BUILD, ORDER_CHOP, ORDER_GATHER, ORDER_GUARD, ORDER_MOVE, ORDER_NONE,
  ORDER_WANDER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_WANDERER, type Unit,
} from '../src/sim/units';

const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const person = (o: Partial<Unit> = {}): Unit => ({
  state: ALIVE, role: ROLE_KIN, tribe: 0, disguisedAs: -1, order: ORDER_NONE, activity: ACT_IDLE, walking: false, inside: false, vessel: 0, onTower: false, carrying: false,
  foeU: 0, foeB: 0, fireB: 0, listen: 0, callT: 0, sneak: false, lookout: false, wading: false, floatT: 0, sickT: 0, hitT: -1, chant: false, drill: 0, wait: 0, ...o,
}) as unknown as Unit;
const near: WorshipIn = { want: true, still: true, alarm: false, down: false, off: 0, leaves: Infinity };
/** Plays s seconds; every phase passed through, in order. */
const play = (s: Worship, w: WorshipIn, sec: number, rnd: () => number): string[] => {
  const seen = [s.phase as string];
  for (let k = 0; k < sec * 60; k++) {
    stepWorship(s, w, 1 / 60, rnd);
    if (seen[seen.length - 1] !== s.phase) seen.push(s.phase);
  }
  return seen;
};
const until = (s: Worship, w: WorshipIn, phase: string, rnd: () => number): number => {
  for (let k = 0; k < 60 * 120; k++) {
    if (s.phase === phase) return k / 60;
    stepWorship(s, w, 1 / 60, rnd);
  }
  throw new Error(`never ${phase}`);
};

describe('Step 225: who worships', () => {
  it('those with nothing to do, village life standing or talking included', () => {
    expect(mayWorship(person(), 100)).toBe(true);
    expect(mayWorship(person({ role: ROLE_SHIELD, drill: DRILL_PRACTICE }), 100)).toBe(true);
    expect(mayWorship(person({ order: ORDER_WANDER }), 100)).toBe(true);
    expect(mayWorship(person({ order: ORDER_WANDER, activity: ACT_TALK }), 100)).toBe(true);
  });
  it('nobody at work, under orders, walking, fighting, sick or just struck', () => {
    for (const order of [ORDER_MOVE, ORDER_ACT, ORDER_CHOP, ORDER_BUILD, ORDER_GATHER, ORDER_GUARD, ORDER_ATTACK]) expect(mayWorship(person({ order }), 100)).toBe(false);
    for (const activity of [ACT_STROLL, ACT_EVENING]) expect(mayWorship(person({ order: ORDER_WANDER, activity }), 100)).toBe(false);
    const not: Partial<Unit>[] = [{ walking: true }, { foeU: 7 }, { foeB: 7 }, { carrying: true }, { sickT: 200 }, { hitT: 80 }, { wading: true }, { sneak: true }, { inside: true }, { role: ROLE_WANDERER }];
    for (const o of not) expect(mayWorship(person(o), 100), JSON.stringify(o)).toBe(false);
    expect(mayWorship(person({ hitT: 10 }), 100)).toBe(true);
  });
  it('a disguised Shade worships as the Kin it poses as', () => {
    expect(followsTribe({ tribe: 1, disguisedAs: -1 })).toBe(1);
    expect(followsTribe({ tribe: 1, disguisedAs: 0 })).toBe(0);
    expect(mayWorship(person({ role: ROLE_SHADE, tribe: 1, disguisedAs: 0 }), 100)).toBe(true);
  });
});

describe('Step 225: how they worship', () => {
  it('they turn to her, go down and pray, arms up and down, again and again (step 260: Kin and warriors alike)', () => {
    const s = newWorship();
    expect(play(s, near, 90, rng(5))).toEqual(['off', 'wait', 'face', 'sink', 'bow']);
    expect(worshipPose(s).clip).toBe('pray');
    const seen = new Set<string>(), w = newWorship();
    for (let k = 0; k < 60 * 60; k++) {
      stepWorship(w, { ...near, want: k < 60 * 40 }, 1 / 60, Math.random);
      if (kneels(w)) seen.add(worshipPose(w).clip);
    }
    expect([...seen]).toEqual(['pray-down', 'pray', 'pray-up']); // never the one-knee kneel
  });
  it('a warrior who sat there on a knee goes down from it, and back to it', () => {
    const s = newWorship(), down = { ...near, down: true };
    until(s, down, 'sink', rng(5));
    expect(s.t).toBeCloseTo(KNEEL_S, 5);
    until(s, down, 'bow', rng(5));
    until(s, { ...down, want: false }, 'up', rng(5));
    expect(until(s, { ...down, want: false }, 'off', rng(5))).toBeCloseTo(PRAY_S - KNEEL_S, 1);
  });
  it('nobody starts for a Shaman walking by, or with no time for it; a crowd does not kneel as one', () => {
    expect(play(newWorship(), { ...near, still: false }, 20, rng(5))).toEqual(['off']);
    expect(play(newWorship(), { ...near, leaves: WORTH_S }, 20, rng(5))).toEqual(['off']);
    const rnd = rng(11), at = Array.from({ length: 30 }, () => until(newWorship(), near, 'sink', rnd));
    expect(Math.max(...at) - Math.min(...at)).toBeGreaterThan(1.5);
    expect(Math.max(...at)).toBeLessThan(3.5);
  });
  it('an order breaks it off at once', () => {
    for (const phase of ['sink', 'bow']) {
      const s = newWorship();
      until(s, near, phase, rng(3));
      expect(kneels(s) && facesHer(s)).toBe(true);
      breakWorship(s);
      expect(kneels(s) || facesHer(s)).toBe(false);
    }
  });
  it('she leaves: a bow is finished, then they rise; an enemy comes: they are up within 2.2 s from anywhere', () => {
    for (const phase of ['sink', 'bow']) {
      const calm = newWorship(), alarm = newWorship();
      until(calm, near, phase, rng(3));
      expect(until(calm, { ...near, want: false }, 'off', rng(4)), phase).toBeLessThan(BOW_S + 2 * PRAY_S);
      until(alarm, near, phase, rng(3));
      expect(until(alarm, { ...near, want: false, alarm: true }, 'off', rng(4)), phase).toBeLessThan(2.2);
    }
  });
  it('village life moves them on: they are up again before it does', () => {
    for (let seed = 1; seed < 60; seed++) {
      const rnd = rng(seed * 7), s = newWorship();
      for (let left = 5 + rnd() * 25; left > 0; left -= 1 / 60) stepWorship(s, { ...near, leaves: left }, 1 / 60, rnd);
      expect(kneels(s), `seed ${seed}`).toBe(false);
    }
    expect(leavesIn(person({ order: ORDER_WANDER, wait: 70 }))).toBe(7);
    expect(leavesIn(person())).toBe(Infinity);
  });
  it('the clips follow on: the pose never leaps more than a frame, whatever happens when', () => {
    const files = ['man', 'woman'].map((w) => `public/people/${w}_clips.json`);
    for (const c of ['pray-down', 'pray', 'pray-up']) expect(PEOPLE_CLIPS).toContain(c);
    if (!files.every((f) => existsSync(f))) return; // (the people are private: a checkout without them skips the rest)
    for (const f of files) {
      const C = (JSON.parse(readFileSync(f, 'utf8')) as ClipsFile).clips as unknown as Record<string, { fps: number; frames: number; pelvis: number[] } & ClipsFile['clips'][string]>;
      expect(clipSeconds(C.kneel)).toBeCloseTo(KNEEL_S, 5);
      expect(clipSeconds(C['pray-down'])).toBeCloseTo(PRAY_S, 5);
      expect(clipSeconds(C['pray-up'])).toBeCloseTo(PRAY_S, 5);
      expect(clipSeconds(C.pray)).toBeCloseTo(BOW_S, 5);
      // The hips' height and place (cm) as drawn.
      const hips = (s: Worship): number[] => {
        const p = worshipPose(s), c = C[p.clip], x = p.hold ? Math.min(c.frames - 1, Math.floor(p.t * c.fps)) : Math.floor(p.t * c.fps) % c.frames;
        return [c.pelvis[3 * x + 1], c.pelvis[3 * x + 2]];
      };
      for (let seed = 1; seed < 40; seed++) {
        const rnd = rng(seed * 13), s = newWorship(), w = near, gone = 3 + rnd() * 40;
        let last: number[] | null = null;
        for (let k = 0; k < 60 * 60; k++) {
          stepWorship(s, { ...w, want: k / 60 < gone }, 1 / 60, rnd);
          const at = kneels(s) ? hips(s) : null;
          if (at && last) expect(Math.hypot(at[0] - last[0], at[1] - last[1]), `seed ${seed} ${s.phase} ${s.t}`).toBeLessThan(4);
          last = at;
        }
        expect(s.phase).toBe('off');
      }
    }
  });
});
