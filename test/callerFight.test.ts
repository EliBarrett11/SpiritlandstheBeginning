// Step 198: the Shaman's staff in a fight (looks only; the rules are the same as ever).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fightClip, newCallerFight, stepClocks, stepRoom, struckStaff, swingStaff, type Fighter } from '../src/render/callerFight';
import { hurtBy, STRIKES } from '../src/render/brawl';
import { WOMAN_ONLY_CLIPS, clipSeconds, type ClipsFile } from '../src/render/peopleClips';
import { COMBAT } from '../src/sim/economy';
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER } from '../src/sim/units';

const foe = (pose: Fighter['pose']): Fighter => ({ id: 2, dir: new THREE.Vector3(), feet: new THREE.Vector3(), head: new THREE.Vector3(), blow: '', pose, tall: false } as unknown as Fighter);
describe('Step 198: the Shaman fights with her staff', () => {
  it('draws every swing, never the same blow twice running, and strikes down at one on the ground', () => {
    const f = newCallerFight();
    let last = '';
    const seen = new Set<string>();
    for (let s = 0; s < 60; s++) {
      swingStaff(f, 7, s * 13, 0, false, foe('up'));
      expect(f.as).not.toBe(last);
      expect(STRIKES[f.as!]).toBeDefined();
      seen.add(last = f.as!);
    }
    expect(seen.size).toBe(4);
    swingStaff(f, 7, 999, 0, false, foe('lying'));
    expect(f.as).toBe('spirit-fell');
    for (const role of [ROLE_KIN, ROLE_SHIELD, ROLE_SHADE, ROLE_EMBER, ROLE_SINGER]) for (const b of seen) expect(hurtBy(b, role)).toMatch(/-hurt-/);
  });
  it('gives to a blow, but carries her own through; on guard a while after', () => {
    const f = newCallerFight();
    f.foe = 2;
    stepClocks(f, 0.1, true);
    expect(fightClip(f, 0, 2)).toBe('spirit-guard');
    expect(struckStaff(f, 'kin-hook')).toBe(true);
    expect(fightClip(f, 0, 2)).toBe('spirit-hurt-side');
    swingStaff(f, 7, 40, 0.5, false, foe('up'));
    expect(struckStaff(f, 'kin-hook')).toBe(false);
    for (let i = 0; i < 20; i++) stepClocks(f, 0.1, true);
    f.foe = 0;
    stepClocks(f, 0.1, true);
    expect(fightClip(f, 0, 99)).toBe('spirit-guard');
    for (let i = 0; i < 20; i++) stepClocks(f, 0.1, true);
    expect(fightClip(f, 0, 99)).toBeNull();
  });
  it('keeps off between blows and returns to her place when it is over', () => {
    const f = newCallerFight();
    let by = 0;
    for (let i = 0; i < 90; i++) by = stepRoom(f, 1 / 30, 1.0, null, 1.35);
    expect(by).toBeLessThan(-0.6);
    for (let i = 0; i < 90; i++) by = stepRoom(f, 1 / 30, 0, null, 1.35);
    expect(Math.abs(by)).toBeLessThan(0.01);
  });
});
const F: ClipsFile | null = existsSync('public/people/woman_clips.json') ? JSON.parse(readFileSync('public/people/woman_clips.json', 'utf8')) : null;
it('comes down to a crouching Shade', () => {
  const f = newCallerFight();
  swingStaff(f, 7, 1, 0, false, { ...foe('up'), low: true });
  expect(f.as).toMatch(/-low$/);
  expect(struckStaff(f, 'shade-gut')).toBe(false);
});
describe.skipIf(!F?.clips['spirit-smash'])('Step 198: her clips', () => {
  it('land with the damage and are over before her next swing', () => {
    for (const c of ['spirit-smash', 'spirit-sweep', 'spirit-thrust', 'spirit-kick', 'spirit-fell', 'spirit-smash-low', 'spirit-sweep-low', 'spirit-thrust-low'] as const) {
      expect(WOMAN_ONLY_CLIPS.has(c)).toBe(true);
      expect(F!.clips[c].prop!.hit! / F!.clips[c].fps).toBeCloseTo(COMBAT.meleeLand * 0.1, 5);
      expect(clipSeconds(F!.clips[c])).toBeLessThan(COMBAT.callerTicks * 0.1);
    }
  });
});
