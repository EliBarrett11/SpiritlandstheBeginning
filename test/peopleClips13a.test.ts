// Step 13a: the new people's clips against the rules. Every game action maps to an approved clip (or to none on
// purpose), and the clip timing matches the rules: the chop's axe bites on the cut tick, the punch lands on the
// melee tick, the log meets the ground one tick after the rules drop it. Also: no MetaHuman asset is tracked by git.
// The clips are private (EliBarrett11/SpiritlandsPeople): `npm run people` copies them to public/people/ (CI too).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ECONOMY, WAR } from '../src/sim/economy';
import { ROLE_EMBER, ROLE_KIN, ROLE_SHIELD, ROLE_SINGER } from '../src/sim/units';
import {
  CHOP_STROKES, LOG_LEAD_S, NO_CLIP, OLD_ACTIONS, PEOPLE_CLIPS, WOMAN_ONLY_CLIPS, STAND_INS, chopTime, frameAt, livelier, logClipStart, logRestFrame, mapClip,
  punchStart, punchStrikeFrame, type ClipsFile,
} from '../src/render/peopleClips';

const load = (who: string): ClipsFile | null => {
  const f = `public/people/${who}_clips.json`;
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as ClipsFile) : null;
};
const files = { man: load('man'), woman: load('woman') };
const have = files.man !== null && files.woman !== null;
if (!have) console.warn('public/people/ missing: run `npm run people` (the clip timing tests are skipped)');

describe('Step 13a: no MetaHuman asset in git', () => {
  it('npm run check:people passes', () => {
    expect(() => execFileSync(process.execPath, ['tools/checkPeople.mjs'], { stdio: 'pipe' })).not.toThrow();
  });
});

describe('Step 13a: every game action has a clip', () => {
  const ROLES = [ROLE_KIN, ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER];
  it('each old action, in every role and state, maps to an approved clip (or is dropped on purpose)', () => {
    for (const role of ROLES)
      for (const carrying of [false, true])
        for (const praying of [false, true])
          for (const speed of [0, 1, 1.39, 3.3])
            for (const old of OLD_ACTIONS) {
              const c = mapClip(old, { role, carrying, praying, speed });
              if (NO_CLIP.has(old)) expect(c, old).toBeNull();
              else expect(PEOPLE_CLIPS, `${old} (role ${role})`).toContain(c);
            }
  });
  it("Elliott's rules: dig is a jump, celebrate is the dance, Kin fight with fists, no flinch, the warriors stand", () => {
    const k = { role: ROLE_KIN, carrying: false, praying: false, speed: 0 };
    expect(mapClip('dig', k)).toBe('jump');
    expect(mapClip('celebrate', k)).toBe('dance');
    expect(mapClip('club-swing-a', k)).toBe('punch');
    expect(mapClip('flinch-front', k)).toBeNull();
    expect(mapClip('get-up-back', k)).toBe('knocked-down');
    expect(mapClip('walk', { ...k, speed: 1.39 })).toBe('brisk');
    expect(mapClip('idle-a', { ...k, role: ROLE_SHIELD })).toBe('shield-stand');
    expect(mapClip('idle-a', { ...k, role: ROLE_EMBER })).toBe('ember-stand');
    expect(mapClip('idle-a', { ...k, role: ROLE_SINGER })).toBe('truth-stand');
    expect(STAND_INS.length).toBeGreaterThan(0);
  });
  it.skipIf(!have)('every approved clip is in both clip files', () => {
    for (const who of ['man', 'woman'] as const) for (const c of PEOPLE_CLIPS) if (who === 'woman' || !WOMAN_ONLY_CLIPS.has(c)) expect(files[who]!.clips[c], `${who} ${c}`).toBeDefined();
  });
});

describe('Step 114: livelier work and talk', () => {
  it('the same strokes, heavier; three ways to talk and to listen; the rest as it was', () => {
    expect(livelier('chop', 'chop')).toBe('chop-b');
    expect(livelier('talk', 'talk-a')).toBe('talk');
    expect(livelier('talk', 'talk-c')).toBe('talk-c');
    expect(livelier('listen', 'listen-b')).toBe('listen-b');
    expect(livelier('truth-chant', 'talk-b')).toBe('truth-chant');
    expect(livelier('dance', 'dance-b')).toBe('dance');
  });
  it.skipIf(!have)('the heavier strokes keep the length, the blow and the tool of the approved ones', () => {
    for (const who of ['man', 'woman'] as const)
      for (const c of ['chop', 'hammer', 'lift', 'tie']) {
        const a = files[who]!.clips[c], b = files[who]!.clips[c + '-b'];
        expect(b.frames).toBe(a.frames);
        expect(b.prop?.hit).toBe(a.prop?.hit);
        expect(b.prop?.kind).toBe(a.prop?.kind);
      }
  });
});

describe.skipIf(!have)('Step 13a: clip timing matches the rules', () => {
  for (const who of ['man', 'woman'] as const) {
    const F = files[who]!;
    it(`${who}: the axe bites on every stroke's tick, the last on the cut tick`, () => {
      const c = F.clips.chop;
      const hit = c.prop?.hit ?? 0;
      const per = ECONOMY.cutTicks / CHOP_STROKES;
      for (let s = 0; s <= CHOP_STROKES; s++) {
        const [f0, , fr] = frameAt(c, chopTime(c, s * per, ECONOMY.cutTicks), false);
        expect(Math.abs(f0 + fr - hit) % c.frames, `stroke ${s}`).toBeLessThan(0.01);
      }
      // Half a stroke before the cut the axe is still on its way.
      const [mid] = frameAt(c, chopTime(c, ECONOMY.cutTicks - per / 2, ECONOMY.cutTicks), false);
      expect(mid).not.toBe(hit);
    });
    it(`${who}: the punch's strike lands ${WAR.meleeLand} ticks after the swing starts`, () => {
      const c = F.clips.punch;
      const strike = punchStrikeFrame(F);
      expect(strike).toBeGreaterThan(0);
      const t0 = punchStart(F, WAR.meleeLand);
      const [f0, , fr] = frameAt(c, t0 + WAR.meleeLand * 0.1, true);
      expect(Math.abs(f0 + fr - strike)).toBeLessThan(0.01);
    });
    it(`${who}: the log meets the ground one tick after the rules drop it (and leaves it one tick after they take it)`, () => {
      for (const name of ['put-down', 'pick-up'] as const) {
        const c = F.clips[name];
        const down = name === 'put-down';
        const rest = logRestFrame(c, down);
        expect(rest, name).toBeGreaterThan(0);
        const [f0, , fr] = frameAt(c, logClipStart(c, down) + LOG_LEAD_S, true);
        expect(Math.abs(f0 + fr - rest), name).toBeLessThan(0.01);
      }
    });
  }
});
