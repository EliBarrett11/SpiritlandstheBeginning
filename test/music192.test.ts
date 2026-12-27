/** step 192: which music plays when, and that every track is there. */
import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { battleNow, calmTracks, loudness, MUSIC, type MusicScene, pickTrack, TRACKS, type Track } from '../src/ui/music';

const scene = (s: Partial<MusicScene> = {}): MusicScene => ({ tribe: 0, match: true, part: 'day', fight: 0, circle: false, seconds: 60, end: null, ...s });

describe('step 192: music', () => {
  it('has a file for every track, small enough to come in as it plays', () => {
    let all = 0;
    for (const t of TRACKS) {
      expect(existsSync(`public/music/${t}.mp3`), t).toBe(true);
      const n = statSync(`public/music/${t}.mp3`).size;
      expect(n, t).toBeGreaterThan(500_000);
      expect(n, t).toBeLessThan(4_000_000);
      all += n;
    }
    expect(all).toBeLessThan(30_000_000);
  });

  it('plays each tribe its theme on the title and as the match begins', () => {
    (['bison', 'lion', 'serpent', 'owl'] as Track[]).forEach((t, tribe) => {
      expect(pickTrack(scene({ tribe, match: false }), false, null)).toBe(t);
      expect(pickTrack(scene({ tribe, match: false }), false, t)).toBe(t);
      expect(pickTrack(scene({ tribe }), false, null)).toBe(t);
    });
  });

  it('follows the time of day, in turn', () => {
    expect(pickTrack(scene(), false, 'bison')).toBe('day');
    expect(pickTrack(scene(), false, 'day')).toBe('bison');
    expect(pickTrack(scene({ part: 'dawn' }), false, 'night')).toBe('dawn');
    expect(pickTrack(scene({ part: 'night' }), false, 'day')).toBe('night');
    expect(pickTrack(scene({ part: 'dusk' }), false, 'night')).toBe('chant');
    expect(calmTracks(scene())).not.toContain('triumph');
    expect(calmTracks(scene({ seconds: MUSIC.lateS }))).toContain('triumph');
  });

  it('chants at the Spirit Circle, but not twice running', () => {
    expect(pickTrack(scene({ circle: true }), false, 'day')).toBe('chant');
    expect(pickTrack(scene({ circle: true }), false, 'chant')).not.toBe('chant');
  });

  it('drums for a big fight, and the end comes before all else', () => {
    expect(pickTrack(scene({ circle: true }), true, 'day')).toBe('battle');
    expect(pickTrack(scene({ end: 'win' }), true, 'day')).toBe('triumph');
    expect(pickTrack(scene({ end: 'lose' }), true, 'day')).toBe('chant');
  });

  it('starts the battle for a real fight only and does not flicker', () => {
    expect(battleNow(false, MUSIC.fight - 1, 100, 100)).toBe(false);
    expect(battleNow(false, MUSIC.fight, 100, 100)).toBe(true);
    expect(battleNow(true, MUSIC.calm, 100, 0)).toBe(true);
    expect(battleNow(true, 0, 100, 100 - MUSIC.calmS + 1)).toBe(true);
    expect(battleNow(true, 0, 100, 100 - MUSIC.calmS - 1)).toBe(false);
  });

  it('is silent at 0 and full at 100', () => {
    expect(loudness(0)).toBe(0);
    expect(loudness(100)).toBe(1);
    expect(loudness(-5)).toBe(0);
    expect(loudness(50)).toBeLessThan(0.5);
  });

  it('uses every track somewhere', () => {
    const used = new Set<Track>();
    for (const tribe of [0, 1, 2, 3]) for (const part of ['dawn', 'day', 'dusk', 'night'] as const) for (const t of calmTracks(scene({ tribe, part, seconds: 9999 }))) used.add(t);
    used.add(pickTrack(scene(), true, null));
    expect([...used].sort()).toEqual([...TRACKS].sort());
  });
});
