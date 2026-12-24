// Step 13b: the new Shade and Spiritcaller. Their game actions map to approved clips (or listed stand-ins), a disguised
// Shade looks like a Kin of the imitated tribe to its enemies and like a Shade to its own side, and each tribe's
// Spiritcaller shows only her own mask and headdress. The people data is private (`npm run people` copies it in);
// the checks that read it are skipped without it.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROLE_KIN, ROLE_SHADE, ROLE_SHIELD } from '../src/sim/units';
import {
  OLD_ACTIONS, OUTFITS, PEOPLE_CLIPS, PEOPLE_ROLES, SPIRIT_TRIBES, STAND_INS, mapClip, outfitOf, shadeLook, spiritClip, spiritGate,
  spiritKeepsColour, type ClipsFile, type SpiritState,
} from '../src/render/peopleClips';

const load = <T>(f: string): T | null => (existsSync(`public/people/${f}`) ? (JSON.parse(readFileSync(`public/people/${f}`, 'utf8')) as T) : null);
const clips = { man: load<ClipsFile>('man_clips.json'), woman: load<ClipsFile>('woman_clips.json') };
const spirit = load<{ parts: { name: string; mat: string }[] }>('woman_spirit.json');
if (!spirit) console.warn('public/people/ missing: run `npm run people` (the data checks are skipped)');

describe('Step 13b: the Shade is one of the new people', () => {
  it('has its own crowd outfit and stand', () => {
    expect(PEOPLE_ROLES).toContain(ROLE_SHADE);
    expect(OUTFITS).toContain('shade');
    expect(outfitOf(ROLE_SHADE)).toBe('shade');
    expect(PEOPLE_CLIPS).toContain('shade-stand');
    expect(PEOPLE_CLIPS).toContain('spirit-stand');
  });

  it('maps its actions: guard, ready and prowl stand; fight punches; sabotage kneels then holds the kneel', () => {
    const ctx = { role: ROLE_SHADE, carrying: false, praying: false, speed: 0 };
    for (const a of ['idle-a', 'idle-b', 'idle-c', 'club-ready']) expect(mapClip(a, ctx)).toBe('shade-stand');
    for (const a of ['club-swing-a', 'club-swing-b', 'swipe']) expect(mapClip(a, ctx)).toBe('punch');
    expect(mapClip('kneel', ctx)).toBe('kneel');
    expect(mapClip('rise', ctx)).toBe('kneel-hold');
    // Others are as in 13a: a Kin rises, a praying Shade still prays up.
    expect(mapClip('rise', { ...ctx, role: ROLE_KIN })).toBe('rise');
    expect(mapClip('rise', { ...ctx, praying: true })).toBe('pray-up');
    expect(mapClip('club-ready', { ...ctx, role: ROLE_SHIELD })).toBe('shield-stand');
  });

  it('every game action has a clip for the Shade (or none on purpose), and the clips exist', () => {
    for (const a of OLD_ACTIONS) {
      const c = mapClip(a, { role: ROLE_SHADE, carrying: false, praying: false, speed: 1 });
      if (c === null) continue;
      expect(PEOPLE_CLIPS).toContain(c);
      for (const f of [clips.man, clips.woman]) if (f) expect(Object.keys(f.clips), `${a} -> ${c}`).toContain(c);
    }
  });

  it('lists the stand-ins', () => {
    const names = STAND_INS.map(([what]) => what).join(' | ');
    // Step 119: the Shade has its own attacks now, dagger in hand (test/brawl119.test.ts).
    expect(names).not.toMatch(/Shade fight/);
    expect(names).toMatch(/Shade sabotage/);
    expect(names).toMatch(/Spiritcaller cast/);
  });
});

describe('Step 13b: the Shade disguise', () => {
  const shade = { role: ROLE_SHADE, tribe: 0, disguisedAs: 2 };
  it('an enemy sees an ordinary Kin of the imitated tribe, in its dye', () => {
    expect(shadeLook(shade, false, false)).toEqual({ role: ROLE_KIN, tribe: 2 });
    expect(outfitOf(shadeLook(shade, false, false).role)).toBe('kin');
  });
  it('its own side sees the Shade, in its own tribe', () => {
    expect(shadeLook(shade, true, false)).toEqual({ role: ROLE_SHADE, tribe: 0 });
    expect(outfitOf(shadeLook(shade, true, false).role)).toBe('shade');
  });
  it('selecting it reveals it; undisguised it is a Shade to all', () => {
    expect(shadeLook(shade, false, true)).toEqual({ role: ROLE_SHADE, tribe: 0 });
    expect(shadeLook({ ...shade, disguisedAs: -1 }, false, false)).toEqual({ role: ROLE_SHADE, tribe: 0 });
    expect(shadeLook({ role: ROLE_KIN, tribe: 3, disguisedAs: -1 }, false, false)).toEqual({ role: ROLE_KIN, tribe: 3 });
  });
});

describe('Step 13b: the Spiritcaller', () => {
  it('each tribe shows only its own mask and headdress; horns and brow band are Bison only', () => {
    SPIRIT_TRIBES.forEach((t, i) => {
      expect(spiritGate(`cMask_${t}`)).toBe(i);
      expect(spiritGate(`cHd_${t}_band`)).toBe(i);
      expect(spiritGate(`cHd_${t}_str-1_0`)).toBe(i);
    });
    for (const p of ['chorn_l', 'chorn_r', 'chornWrap_l', 'chornWrap_r', 'cbrowBand']) expect(spiritGate(p)).toBe(0);
    for (const p of ['tunicTop', 'cCloak', 'cShawl', 'ccap', 'cBraid0', 'cSash']) expect(spiritGate(p)).toBe(-1);
  });

  it.skipIf(!spirit)('in her outfit file: one mask per tribe, a headdress per tribe, nothing else gated', () => {
    const parts = spirit!.parts;
    for (let tribe = 0; tribe < 4; tribe++) {
      const shown = parts.filter((p) => { const g = spiritGate(p.name); return g < 0 || g === tribe; });
      const masks = shown.filter((p) => p.name.startsWith('cMask_')).map((p) => p.name);
      expect(masks).toEqual([`cMask_${SPIRIT_TRIBES[tribe]}`]);
      const hd = shown.filter((p) => p.name.startsWith('cHd_'));
      expect(hd.length).toBeGreaterThan(5);
      expect(hd.every((p) => p.name.startsWith(`cHd_${SPIRIT_TRIBES[tribe]}_`))).toBe(true);
      expect(shown.some((p) => /^chorn/.test(p.name))).toBe(tribe === 0);
      expect(shown.some((p) => p.name === 'cbrowBand')).toBe(tribe === 0);
    }
    // Masks and headdresses keep their colours; the shawl, sash and other cloth take the dye.
    for (const p of parts) expect(spiritKeepsColour(p.mat), p.name).toBe(/^c(Mask|Hd)_/.test(p.name));
  });

  it('plays spirit-stand, the normal gaits and falls, pray, and points to cast', () => {
    // Step 42: every tribe wears U10; the v1 clip set stays for a Spiritcaller of no tribe.
    const V1 = -1;
    const s = (o: Partial<SpiritState>): SpiritState => ({ state: 'alive', speed: 0, wading: false, act: null, ...o });
    expect(spiritClip(s({}), V1)).toBe('spirit-stand');
    expect(spiritClip(s({ speed: 0.9 }), V1)).toBe('walk');
    expect(spiritClip(s({ speed: 1.4 }), V1)).toBe('brisk');
    // 14e: she never runs; at the Kin's jog she keeps her brisk walk.
    expect(spiritClip(s({ speed: 3.3 }), V1)).toBe('brisk');
    expect(spiritClip(s({ speed: 0.8, wading: true }), V1)).toBe('wade');
    for (const act of ['cast-small', 'cast-big', 'channel', 'appear', 'strike']) expect(spiritClip(s({ act }), V1)).toBe('point');
    expect(spiritClip(s({ act: 'prayer' }), V1)).toBe('pray');
    expect(spiritClip(s({ state: 'dead' }), V1)).toBe('die');
    expect(spiritClip(s({ state: 'drowned' }), V1)).toBe('drown');
    expect(spiritClip(s({ state: 'down' }), V1)).toBe('knocked-down');
    // Moving cancels a cast (as in caller.ts): she walks.
    expect(spiritClip(s({ act: 'cast-small', speed: 1 }), V1)).toBe('walk');
    for (const st of ['alive', 'down', 'dead', 'drowned'] as const) for (const act of [null, 'cast-big', 'prayer']) for (const speed of [0, 1, 3]) {
      const c = spiritClip(s({ state: st, act, speed }), V1);
      expect(PEOPLE_CLIPS).toContain(c);
      if (clips.woman) expect(Object.keys(clips.woman.clips)).toContain(c);
    }
  });
});
