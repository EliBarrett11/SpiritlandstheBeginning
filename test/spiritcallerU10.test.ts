// U10 (Elliott 2026-12-16): the Bison and Lion Spiritcallers wear the new look, boss stance and run-pace strut;
// step 41 adds the Serpent and step 42 the Owl: every tribe. Which parts each tribe shows, and her clips.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAITS, WOMAN_ONLY_CLIPS, spiritClip, spiritKeepsColour, spiritShowMask, spiritV2, type SpiritState } from '../src/render/peopleClips';

const s = (o: Partial<SpiritState>): SpiritState => ({ state: 'alive', speed: 0, wading: false, act: null, ...o });
const shows = (mask: number, tribe: number): boolean => ((mask >> tribe) & 1) === 1;

describe('U10 Spiritcaller', () => {
  it('every tribe wears the new look', () => {
    expect([0, 1, 2, 3].map(spiritV2)).toEqual([true, true, true, true]);
  });
  it('no tribe shows v1 parts; each U10 part only for its own tribe', () => {
    for (const p of ['cCloak', 'cShawl', 'cSash']) expect(spiritShowMask(p)).toBe(0);
    expect(spiritShowMask('cMask_bison')).toBe(0);
    expect(spiritShowMask('cMask_heron')).toBe(0);
    expect(spiritShowMask('cMask_serpent')).toBe(0);
    expect(spiritShowMask('qMask_serpent', 2)).toBe(0b0100);
    expect(spiritShowMask('cHd_owl_band')).toBe(0);
    expect(spiritShowMask('qMask_owl', 3)).toBe(0b1000);
    expect(spiritShowMask('chorn_l')).toBe(0);
    expect(shows(spiritShowMask('qBreast', 0), 0)).toBe(true);
    expect(shows(spiritShowMask('qBreast', 0), 1)).toBe(false);
    expect(spiritShowMask('qMask_lion', 1)).toBe(0b0010);
  });
  it('the U10 pieces keep their own painted colours (no tribe dye on top)', () => {
    for (const m of ['p_qbreast', 'p_qmask_bison', 'p_qfRed', 'p_lbreast', 'p_lf3', 'p_qmask_lion', 'tuftDark', 'tuftLion', 'p_sbreast', 'p_sf4', 'p_sscale', 'p_ssnake', 'p_qmask_serpent', 'p_obreast', 'p_of9', 'p_qmask_owl']) expect(spiritKeepsColour(m), m).toBe(true);
    for (const m of ['p_legwrap', 'p_ccloak', 'hide', 'p_lflapx']) expect(spiritKeepsColour(m), m).toBe(false);
  });
  it('her clips: boss stance at rest, the strut for every gait (every tribe); v1 kept for a tribeless caller', () => {
    for (const t of [0, 1, 2, 3]) {
      expect(spiritClip(s({}), t)).toBe('spirit-boss');
      for (const speed of [0.9, 1.4, 3.3]) expect(spiritClip(s({ speed }), t)).toBe('spirit-strut');
      expect(spiritClip(s({ speed: 0.8, wading: true }), t)).toBe('wade');
      expect(spiritClip(s({ act: 'prayer' }), t)).toBe('pray');
      expect(spiritClip(s({ act: 'cast-big' }), t)).toBe('point');
      expect(spiritClip(s({ state: 'dead' }), t)).toBe('die');
    }
    for (const t of [-1]) { expect(spiritClip(s({}), t)).toBe('spirit-stand'); expect(spiritClip(s({ speed: 3.3 }), t)).toBe('brisk'); }
    expect(GAITS.has('spirit-strut')).toBe(true);
    expect(WOMAN_ONLY_CLIPS.has('spirit-boss')).toBe(true);
  });
  const f = 'public/people/woman_clips.json';
  it.skipIf(!existsSync(f))('the strut moves at the Kin run pace (3.3 m/s at her 1.08 scale) and carries its own staff grip', () => {
    const c = JSON.parse(readFileSync(f, 'utf8')).clips['spirit-strut'];
    expect(c.speed * 1.08).toBeGreaterThan(3.2);
    expect(c.speed * 1.08).toBeLessThan(3.45);
    expect(c.prop.kind).toBe('staff');
    expect(c.prop.bone).toBe('hand_r');
    expect(c.prop.m).toHaveLength(16);
  });
  // Step 27c: every spell gets its own cast. Ember Rain's: the staff whirled overhead, then slammed down.
  it('Ember Rain plays her own whirl-and-slam clip, with its own staff grip and the slam at 0.93 s', () => {
    for (const t of [0, 1, 2, 3]) expect(spiritClip(s({ act: 'cast-ember' }), t)).toBe('spirit-ember');
    // Steps 28, 29: Call of Kin's and Whirlwind's own casts.
    for (const t of [0, 1, 2, 3]) { expect(spiritClip(s({ act: 'cast-call' }), t)).toBe('spirit-call'); expect(spiritClip(s({ act: 'cast-wind' }), t)).toBe('spirit-wind'); expect(spiritClip(s({ act: 'cast-ward' }), t)).toBe('spirit-ward'); expect(spiritClip(s({ act: 'cast-mountain' }), t)).toBe('spirit-mountain'); expect(spiritClip(s({ act: 'cast-quake' }), t)).toBe('spirit-quake'); expect(spiritClip(s({ act: 'cast-level' }), t)).toBe('spirit-level'); expect(spiritClip(s({ act: 'cast-rise' }), t)).toBe('spirit-rise'); }
    expect(WOMAN_ONLY_CLIPS.has('spirit-ember')).toBe(true);
    if (!existsSync(f)) return;
    const c = JSON.parse(readFileSync(f, 'utf8')).clips['spirit-ember'];
    expect(c.frames / c.fps).toBeCloseTo(1.5, 1);
    expect(c.loop).toBe(false);
    expect(c.cue).toBeCloseTo(0.93, 2);
    expect(c.prop.kind).toBe('staff');
    expect(c.prop.m).toHaveLength(16);
  });
});
