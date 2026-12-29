// Step 117: movement: everyone keeps their own walk and run at the approved speeds, a walk turns into a run on the
// same foot, bodies lean into bends and rock back as they stop, and hips come down so both feet reach a slope.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAITS, PEOPLE_CLIPS, clipSeconds, type ClipsFile } from '../src/render/peopleClips';
import { LEAN_MAX, footShift, gaitOf, hipDrop, newLean, onFeet, stepLean } from '../src/render/stride';
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER } from '../src/sim/units';

const ROLES = [ROLE_KIN, ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER, ROLE_SHADE, ROLE_WANDERER];
const ways = (role: number, clip: string): Set<string> => new Set(Array.from({ length: 200 }, (_, id) => gaitOf(role, id, clip)));

describe('Step 117: whose walk is whose', () => {
  it('three walks and runs among the Kin, steady for life; every warrior its own', () => {
    for (const c of ['walk', 'brisk', 'run']) {
      expect(ways(ROLE_KIN, c).size).toBe(3);
      for (const r of ROLES) for (const w of ways(r, c)) {
        expect(PEOPLE_CLIPS).toContain(w);
        expect(GAITS.has(w)).toBe(true);
      }
      expect(gaitOf(ROLE_KIN, 17, c)).toBe(gaitOf(ROLE_KIN, 17, c));
    }
    expect([...ways(ROLE_SHADE, 'run')]).toEqual(['shade-run']);
    expect(gaitOf(ROLE_SHIELD, 3, 'chop')).toBe('chop');
    expect(gaitOf(ROLE_KIN, 3, 'carry-run')).toBe('carry-run');
  });
});

const load = (who: string): ClipsFile | null => (existsSync(`public/people/${who}_clips.json`) ? JSON.parse(readFileSync(`public/people/${who}_clips.json`, 'utf8')) : null);
const files = [load('man'), load('woman')];
describe.skipIf(!files[0] || !files[1])('Step 117: the clips', () => {
  it('keep the length and speed of the gait they stand in for (so no foot slides)', () => {
    for (const F of files) for (const c of ['walk', 'brisk', 'run']) for (const w of ways(ROLE_KIN, c)) {
      expect(F!.clips[w].speed).toBe(F!.clips[c].speed);
      expect(clipSeconds(F!.clips[w])).toBeCloseTo(clipSeconds(F!.clips[c]));
    }
    for (const F of files) for (const r of ROLES) for (const w of ways(r, 'run')) expect(F!.clips[w].speed).toBe(F!.clips.run.speed);
  });
  it('the left thigh swings forward at the same moment in every walk and run', () => {
    for (const F of files) {
      let axis = -1;
      const at = (clip: string): number => {
        const c = F!.clips[clip], l = c.q[F!.bones.indexOf('thigh_l')], r = c.q[F!.bones.indexOf('thigh_r')];
        // The thighs' turn against each other, first harmonic: the axis whose swing is the largest.
        let best = [0, 0], bs = -1, top = 0;
        for (let e = 0; e < 3; e++) {
          if (axis >= 0 && e !== axis) continue;
          let a = 0, b = 0;
          for (let f = 0; f < c.frames; f++) {
            const t = (2 * Math.PI * (f / c.frames - footShift(clip))), d = l[4 * f + e] * Math.sign(l[4 * f + 3]) - r[4 * f + e] * Math.sign(r[4 * f + 3]);
            a += d * Math.cos(t); b += d * Math.sin(t);
          }
          if (Math.hypot(a, b) / c.frames > bs) { bs = Math.hypot(a, b) / c.frames; best = [a, b]; top = e; }
        }
        axis = top;
        return Math.atan2(best[1], best[0]) / (2 * Math.PI);
      };
      const w = at('walk');
      for (const c of ['brisk', 'run', 'run-b', 'shield-run', 'shield-walk']) {
        const d = Math.abs(((at(c) - w + 1.5) % 1) - 0.5);
        expect(d, c).toBeLessThan(0.2);
      }
    }
  });
});

describe('Step 117: the lean', () => {
  const run = (speed: (t: number) => number, turn: number, s: number) => {
    const l = newLean(), out: { x: number; y: number }[] = [];
    let v = speed(0);
    for (let t = 0; t < s; t += 1 / 60) {
      const n = speed(t);
      stepLean(l, 1 / 60, n, (n - v) * 60, turn);
      v = n;
      out.push({ x: l.x, y: l.y });
    }
    return out;
  };
  it('into the bend, no further than a person can, upright when running straight', () => {
    const o = run(() => 3.3, 3, 2);
    expect(o.at(-1)!.y).toBeGreaterThan(0.1);
    expect(Math.max(...o.map((p) => p.y))).toBeLessThan(LEAN_MAX * 1.35);
    expect(run(() => 3.3, -3, 2).at(-1)!.y).toBeLessThan(-0.1);
    expect(Math.abs(run(() => 3.3, 0, 2).at(-1)!.y)).toBeLessThan(1e-6);
  });
  it('forward to set off, back to pull up, then still', () => {
    const o = run((t) => (t < 0.5 ? 0 : t < 0.9 ? (3.3 * (t - 0.5)) / 0.4 : t < 2 ? 3.3 : Math.max(0, 3.3 - (3.3 * (t - 2)) / 0.4)), 0, 4);
    expect(Math.max(...o.slice(30, 60).map((p) => p.x))).toBeGreaterThan(0.06);
    expect(Math.min(...o.slice(120, 150).map((p) => p.x))).toBeLessThan(-0.06);
    expect(Math.abs(o.at(-1)!.x)).toBeLessThan(0.002);
  });
});

describe('Step 117: feet on a slope', () => {
  it('the hips come down for the lower foot, never up', () => {
    expect(hipDrop(0.1, 0.3, -0.1, -0.3, 0, 0)).toBe(0);
    expect(hipDrop(0.1, 0.3, -0.1, -0.3, 0, 0.5)).toBeCloseTo(-0.15 * 0.92);
    expect(hipDrop(0.1, 0.3, -0.1, -0.3, 0, -0.5)).toBeCloseTo(-0.15 * 0.92);
    expect(hipDrop(0.1, 0.3, 0.1, 0.2, 0, 0.5)).toBe(0);
  });
  it('not for those kneeling, falling or lying', () => {
    for (const c of ['kneel', 'pray', 'knocked-down', 'die', 'drown']) expect(onFeet(c)).toBe(false);
    for (const c of ['idle', 'run-b', 'shield-attack', 'chop', 'rest-hip']) expect(onFeet(c)).toBe(true);
  });
});
