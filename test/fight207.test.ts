// Step 207: Kin against Kin: every blow meets the body and is answered; what is drawn of it changes no rule.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLOWS, CLOSE_BLOWS, GROUND_BLOWS, STRIKES, blowOf, hurtBy, lowBlow } from '../src/render/brawl';
import { PEOPLE_CLIPS, clipSeconds, type ClipsFile } from '../src/render/peopleClips';
import { COMBAT } from '../src/sim/economy';
import { World } from '../src/sim/world';
import { FLYING, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER } from '../src/sim/units';

describe('Step 207: the blows of the Kin', () => {
  it('each one knows where it meets the other, and what it does to them', () => {
    for (const [c] of [ROLE_KIN, ROLE_SHIELD, ROLE_SHADE, ROLE_SINGER].flatMap((r) => [...BLOWS[r], ...(GROUND_BLOWS[r] ?? [])])) {
      expect(STRIKES[c], c).toBeDefined();
      for (const r of [ROLE_KIN, ROLE_SHIELD, ROLE_SHADE, ROLE_SINGER]) expect(PEOPLE_CLIPS).toContain(hurtBy(c, r));
    }
    expect(new Set(BLOWS[ROLE_SHIELD].map(([c]) => hurtBy(c))).size).toBe(3);
    expect(new Set(BLOWS[ROLE_SHADE].map(([c]) => hurtBy(c))).size).toBe(3);
    expect(new Set(BLOWS[ROLE_SINGER].map(([c]) => hurtBy(c, ROLE_SINGER))).size).toBe(3);
    expect(new Set(BLOWS[ROLE_KIN].map(([c]) => hurtBy(c))).size).toBe(4);
  });
  it('strikes down at one on the ground, and only then; the others as ever', () => {
    for (let t = 0; t < 400; t += 13) {
      expect(STRIKES[blowOf(ROLE_KIN, 5, t, false, '', 'lying')]?.ground).toBe(true);
      expect(STRIKES[blowOf(ROLE_KIN, 5, t, false)]?.ground).toBeUndefined();
      expect(STRIKES[blowOf(ROLE_SHIELD, 5, t, false, '', 'lying')]?.ground).toBe(true);
      expect(STRIKES[blowOf(ROLE_SHIELD, 5, t, false)]?.ground).toBeUndefined();
      expect(STRIKES[blowOf(ROLE_SHADE, 5, t, false, '', 'lying')]?.ground).toBe(true);
      expect(blowOf(ROLE_SINGER, 5, t, false, '', 'lying')).toBe(blowOf(ROLE_SINGER, 5, t, false));
    }
  });
  it('an Emberthrower with an enemy beside it strikes with burning hands, and throws at any other', () => {
    const near = CLOSE_BLOWS[ROLE_EMBER].map(([c]) => c), far = BLOWS[ROLE_EMBER].map(([c]) => c);
    for (let t = 0; t < 400; t += 13) {
      expect(near).toContain(blowOf(ROLE_EMBER, 5, t, false, '', 'lying', true));
      expect(far).toContain(blowOf(ROLE_EMBER, 5, t, false));
    }
    for (const c of near) for (const r of [ROLE_KIN, ROLE_SHIELD, ROLE_SHADE, ROLE_SINGER, ROLE_EMBER]) {
      expect(STRIKES[lowBlow(c, r)], c).toBeDefined();
      expect(PEOPLE_CLIPS).toContain(hurtBy(lowBlow(c, r), r));
    }
    for (const r of [ROLE_KIN, ROLE_SHIELD, ROLE_SHADE, ROLE_SINGER]) expect(new Set(BLOWS[r].map(([c]) => hurtBy(c, ROLE_EMBER))).size, String(r)).toBeGreaterThan(1);
  });
  it('blows go lower at a crouching Shade, to the same effect, and not the same way twice running', () => {
    for (const [role, c] of [ROLE_KIN, ROLE_SHIELD, ROLE_SHADE, ROLE_SINGER].flatMap((r) => [...BLOWS[r].map(([b]) => [r, b] as const), [r, blowOf(r, 5, 1, true)] as const])) {
      const low = lowBlow(c, ROLE_SHADE);
      expect(lowBlow(c, ROLE_KIN)).toBe(c);
      expect(lowBlow(c, undefined)).toBe(c);
      expect(PEOPLE_CLIPS).toContain(low);
      expect(STRIKES[low], low).toBeDefined();
      expect(hurtBy(low, ROLE_SHADE)).toBe(hurtBy(c, ROLE_SHADE));
      for (let t = 0; t < 300; t += 7) expect(blowOf(role, 5, t, false, low)).not.toBe(c);
    }
    expect(lowBlow('kin-hook', ROLE_SHADE)).toBe('kin-hook-low');
  });
  it('the rules say which blows landed: each one costs health or comes with a shove', () => {
    const w = new World(3);
    const c = w.units.villagePos(0);
    w.issue({ kind: 'spawnArmy', village: 0, role: 0, count: 1, at: c });
    w.issue({ kind: 'spawnArmy', village: 1, role: 0, count: 1, at: c });
    w.step();
    const [a, b] = w.units.list.slice(-2);
    w.issue({ kind: 'attack', ids: [a.id], unit: b.id, building: 0 });
    w.issue({ kind: 'attack', ids: [b.id], unit: a.id, building: 0 });
    let blows = 0, lost = 0;
    const hp = [a.hp, b.hp];
    for (let t = 0; t < 200; t++) {
      w.step();
      const now = w.units.struck.filter((h) => h.at === w.units.struck.at(-1)?.at && h.at >= w.tick - 1);
      for (const [k, u] of [a, b].entries()) {
        if (u.hp < hp[k] && u.state !== FLYING) {
          lost++;
          expect(now.some((h) => h.to === u.id)).toBe(true);
        }
        hp[k] = u.hp;
      }
      blows += now.length;
      expect(w.units.struck.length).toBeLessThan(60);
    }
    expect(lost).toBeGreaterThan(3);
    expect(blows).toBeGreaterThanOrEqual(lost);
  }, 60000);
});

const load = (who: string): ClipsFile | null => (existsSync(`public/people/${who}_clips.json`) ? JSON.parse(readFileSync(`public/people/${who}_clips.json`, 'utf8')) : null);
const files = [load('man'), load('woman')];
describe.skipIf(!files[0]?.clips['kin-combo'] || !files[1]?.clips['kin-combo'])('Step 207: the clips', () => {
  it('new blows land with the damage; every reaction is quick and ends back on guard', () => {
    for (const F of files) {
      for (const c of ['ember-slap', 'ember-palm', 'ember-scoop', 'ember-slap-low', 'ember-palm-low', 'ember-scoop-low', 'truth-over', 'truth-rap-low', 'truth-drum-low', 'kin-combo', 'kin-upper', 'kin-hook-low', 'kin-combo-low', 'kin-upper-low', 'shield-sweep-low', 'shield-stab-low', 'shield-bash-low', 'shade-slash-low', 'shade-gut-low', 'kin-stomp', 'kin-pound', 'shield-chop', 'shield-spike', 'shade-pin', 'shade-rake']) expect(F!.clips[c].prop!.hit! / F!.clips[c].fps, c).toBeCloseTo(COMBAT.meleeLand * 0.1, 5);
      for (const c of ['shield-fire', 'ember-hurt-high', 'ember-hurt-low', 'ember-hurt-down', 'truth-hurt-high', 'truth-hurt-low', 'truth-hurt-down', 'kin-hurt-side', 'kin-hurt-face', 'kin-hurt-down', 'kin-hurt-gut', 'kin-hurt-cut', 'kin-hurt-sweep', 'kin-hurt-stab', 'kin-hurt-lift', 'shade-hurt-high', 'shade-hurt-low', 'shade-hurt-down', 'shield-hurt-high', 'shield-hurt-side', 'shield-hurt-low', 'shield-hurt-down']) {
        const G = F!.clips[`${c.split('-')[0]}-guard`], C = F!.clips[c], last = C.frames - 1;
        expect(clipSeconds(C), c).toBeLessThan(1);
        for (const b of ['spine_03', 'thigh_l', 'upperarm_r']) {
          const k = F!.bones.indexOf(b);
          let d = 0;
          for (let x = 0; x < 4; x++) d += C.q[k][4 * last + x] * G.q[k][x];
          expect(2 * Math.acos(Math.min(1, Math.abs(d))), `${c} ${b}`).toBeLessThan(0.12);
        }
      }
    }
  });
});
