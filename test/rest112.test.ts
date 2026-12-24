// Step 112: standing about: everyone moves between their own ways of standing, warriors off duty take up their guard
// when an enemy is near, heads turn to what is worth looking at (never past a comfortable turn), and blows land when
// the rules' damage does.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PEOPLE_CLIPS, STAND_OF, clipSeconds, type ClipsFile } from '../src/render/peopleClips';
import { LOOK_UP, LOOK_YAW, RESTS, liking, lookTurn, newRest, nextRest, restBlend, stepRest } from '../src/render/rest';
import { COMBAT } from '../src/sim/economy';
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER } from '../src/sim/units';

const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const ROLES = [ROLE_KIN, ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER, ROLE_SHADE];
const len = (): number => 9;

describe('Step 112: ways of standing', () => {
  it('every role has some, all real clips', () => {
    for (const r of ROLES) {
      expect(RESTS[r].length).toBeGreaterThan(1);
      for (const [c] of RESTS[r]) expect(PEOPLE_CLIPS).toContain(c);
    }
  });
  it('never the same one twice running, and everyone has their own favourites', () => {
    const rnd = rng(7);
    const count = (id: number): Record<string, number> => {
      const n: Record<string, number> = {};
      let c = 'rest-hip';
      for (let k = 0; k < 600; k++) {
        const x = nextRest(ROLE_KIN, id, c, rnd());
        expect(x).not.toBe(c);
        n[c = x] = (n[x] ?? 0) + 1;
      }
      return n;
    };
    const a = count(11), b = count(12);
    expect(Object.keys(a).length).toBe(RESTS[ROLE_KIN].length);
    expect(Math.max(...Object.keys(a).map((k) => Math.abs(a[k] - b[k])))).toBeGreaterThan(30);
    expect(liking(11, 0)).toBe(liking(11, 0));
  });
  it('fades are smooth: the weight never leaps and clips never jump in time', () => {
    const rnd = rng(3), s = newRest();
    stepRest(s, 5, ROLE_KIN, false, true, 1 / 60, len, rnd);
    let seen = new Set<string>(), w = 1, clip = s.clip, t = s.t;
    for (let k = 0; k < 60 * 240; k++) {
      stepRest(s, 5, ROLE_KIN, false, false, 1 / 60, len, rnd);
      seen.add(s.clip);
      const b = restBlend(s);
      if (s.clip === clip) {
        expect(b - w).toBeLessThan(0.05);
        expect(Math.abs(s.t - t - 1 / 60)).toBeLessThan(1e-6);
      } else expect(b).toBe(0);
      w = b; clip = s.clip; t = s.t;
    }
    expect(seen.size).toBeGreaterThan(4);
  });
  it('a warrior takes up its guard at once and rests again after', () => {
    const rnd = rng(9);
    for (const r of ROLES.slice(1)) {
      const s = newRest();
      stepRest(s, 5, r, false, true, 0.05, len, rnd);
      for (let k = 0; k < 20; k++) stepRest(s, 5, r, false, false, 0.05, len, rnd);
      while (s.fade < 1) stepRest(s, 5, r, false, false, 0.05, len, rnd);
      for (let k = 0; k < 11; k++) stepRest(s, 5, r, true, false, 0.05, len, rnd);
      expect(s.clip).toBe(STAND_OF[r]);
      expect(s.fade).toBe(1);
      for (let k = 0; k < 400; k++) stepRest(s, 5, r, true, false, 0.05, len, rnd);
      expect(s.clip).toBe(STAND_OF[r]);
      stepRest(s, 5, r, false, false, 0.05, len, rnd);
      expect(s.clip).toBe(RESTS[r][0][0]);
    }
  });
});

describe('Step 114: out of breath', () => {
  it('after a long run they catch their breath first, once', () => {
    const rnd = rng(5), s = newRest();
    stepRest(s, 5, ROLE_KIN, false, true, 0.05, len, rnd, 'rest-breath');
    expect(s.clip).toBe('rest-breath');
    expect(s.t).toBe(0);
    for (let k = 0; k < 20 * 9.2; k++) stepRest(s, 5, ROLE_KIN, false, false, 0.05, len, rnd);
    expect(s.clip).not.toBe('rest-breath');
  });
});

describe('Step 112: looking about', () => {
  it('to the left is +, up is -, and the clip’s own turn is taken off', () => {
    expect(lookTurn(1, 0, 2, 0, 0)![0]).toBeCloseTo(Math.atan2(1, 2));
    expect(lookTurn(1, 0, 2, 0.2, 0)![0]).toBeCloseTo(Math.atan2(1, 2) - 0.2);
    expect(lookTurn(0, 5, 2, 0, 0)![1]).toBe(-LOOK_UP);
  });
  it('never past a comfortable turn, and not at what is behind', () => {
    expect(lookTurn(5, 0, 0.1, 0, 0)![0]).toBe(LOOK_YAW);
    expect(lookTurn(1, 0, -3, 0, 0)).toBeNull();
  });
});

const load = (who: string): ClipsFile | null => (existsSync(`public/people/${who}_clips.json`) ? JSON.parse(readFileSync(`public/people/${who}_clips.json`, 'utf8')) : null);
const files = [load('man'), load('woman')];
describe.skipIf(!files[0] || !files[1])('Step 112: the clips themselves', () => {
  it('every way of standing loops without a jump and lasts 8 to 12 s', () => {
    for (const F of files)
      for (const r of ROLES)
        for (const [name] of RESTS[r]) {
          if (name === 'idle') continue;
          const c = F!.clips[name];
          expect(clipSeconds(c)).toBeGreaterThan(8);
          expect(clipSeconds(c)).toBeLessThan(12);
          for (const q of c.q) {
            let d = 0;
            for (let k = 0; k < 4; k++) d += q[k] * q[4 * (c.frames - 1) + k];
            expect(2 * Math.acos(Math.min(1, Math.abs(d))), name).toBeLessThan(0.08);
          }
        }
  });
  it('the rules land a fight’s blow after 0.4 s', () => expect(COMBAT.meleeLand).toBe(4));
});
