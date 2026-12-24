// Step 119: fights: every kind of fighter has its own stance and at least two attacks, never the same one twice running,
// and every blow is drawn landing on the tick the rules do its damage, back on guard before the next swing.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLOWS, BLOW_S, CAST_S, FIGHT_STAND, blowOf, daggerOut, fightGait } from '../src/render/brawl';
import { GAITS, PEOPLE_CLIPS, clipSeconds, contactFrame, type ClipsFile } from '../src/render/peopleClips';
import { looksAbout } from '../src/render/rest';
import { COMBAT } from '../src/sim/economy';
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER } from '../src/sim/units';

const ROLES = [ROLE_KIN, ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER, ROLE_SHADE];

describe('Step 119: who strikes what', () => {
  it('uses every attack of a role, and never the same one twice running', () => {
    for (const r of ROLES) {
      const seen = new Set<string>();
      let last = '';
      for (let t = 0; t < 4000; t += 13) {
        const b = blowOf(r, 7, t, false, last);
        expect(b).not.toBe(last);
        expect(PEOPLE_CLIPS).toContain(b);
        seen.add((last = b));
      }
      expect(seen.size).toBe(BLOWS[r].length);
      expect(seen.size).toBeGreaterThanOrEqual(r === ROLE_SINGER ? 2 : 3);
    }
  });
  it('a crowd that swings on the same tick does not strike the same blow', () => {
    for (const r of ROLES) expect(new Set(Array.from({ length: 40 }, (_, id) => blowOf(r, id, 500, false))).size).toBe(BLOWS[r].length);
  });
  it('a Shieldbearer shoves with the shield, the others with both hands', () => {
    expect(blowOf(ROLE_SHIELD, 1, 5, true)).toBe('shield-bash');
    expect(blowOf(ROLE_KIN, 1, 5, true)).toBe('push');
  });
  it('walks on guard in a fight; runs as ever; the dagger only in the Shade\'s own fight', () => {
    for (const r of ROLES) {
      expect(GAITS.has(fightGait(r, 'brisk'))).toBe(true);
      expect(fightGait(r, 'brisk')).toMatch(/-step$/);
      expect(fightGait(r, 'run')).toBe('run');
      expect(looksAbout(FIGHT_STAND[r])).toBe(true);
    }
    for (const [c] of BLOWS[ROLE_SHADE]) expect(daggerOut(c)).toBe(true);
    for (const c of ['shade-rest', 'shade-stand', 'shade-run', 'kin-hook']) expect(daggerOut(c)).toBe(false);
  });
});

const load = (who: string): ClipsFile | null => (existsSync(`public/people/${who}_clips.json`) ? JSON.parse(readFileSync(`public/people/${who}_clips.json`, 'utf8')) : null);
const files = [load('man'), load('woman')];
describe.skipIf(!files[0]?.clips['kin-guard'] || !files[1]?.clips['kin-guard'])('Step 119: the clips', () => {
  it('blows land when the rules do the damage, fire leaves the hands when the ball does', () => {
    for (const F of files) for (const r of ROLES) for (const [c] of [...BLOWS[r], ['shield-bash', 0] as const]) {
      const C = F!.clips[c];
      expect(clipSeconds(C)).toBeGreaterThanOrEqual((r === ROLE_EMBER && c !== 'shield-bash' ? CAST_S : BLOW_S) - 0.05);
      if (r === ROLE_EMBER && c !== 'shield-bash') expect((C.prop as unknown as { release: number }).release * clipSeconds(C)).toBeCloseTo(COMBAT.fireLeave * 0.1, 1);
      else expect(contactFrame(F!, c) / C.fps).toBeCloseTo(COMBAT.meleeLand * 0.1, 5);
    }
  });
  it('a blow is over before the rules can start the next', () => {
    expect(BLOW_S * 10).toBeLessThanOrEqual(Math.min(...COMBAT.meleeTicks));
    expect(CAST_S * 10).toBeLessThanOrEqual(COMBAT.fireTicks);
  });
});
