/** step 197: what is heard where the camera looks, the music that never repeats, and that every sound is there. */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nearest } from '../src/render/hearing';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { EFFECT_NAMES, EFFECTS } from '../src/ui/effects';
import { BEDS, beds, CALL_KINDS, CALLS, calls, FLUTES, hear, HITS, NOTES, passage, type Place, sliderGain, TITLE, toneFor, type Voice } from '../src/ui/soundscape';

const at = (p: Partial<Place> = {}): Place => ({ ...TITLE, ...p });
const HERE = { near: 1, pan: 0 };
const seeded = (n: number) => () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

describe('step 197: the world', () => {
  it('has a file for every sound, and all of them are small', () => {
    const want = [...BEDS, ...CALL_KINDS.flatMap((k) => Array.from({ length: CALLS[k].files }, (_, i) => `${k}${i + 1}`)), ...(Object.keys(NOTES) as Voice[]).flatMap((v) => NOTES[v].map((m) => `${v}${m}`)), ...Object.entries(HITS).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => `${k}${i + 1}`)),
      ...Array.from({ length: FLUTES }, (_, i) => `flute${i + 1}`), ...EFFECT_NAMES.flatMap((k) => Array.from({ length: EFFECTS[k].files }, (_, i) => `${k}${i + 1}`))].map((n) => `${n}.mp3`);
    for (const f of want) expect(existsSync(`public/sound/${f}`), f).toBe(true);
    expect(readdirSync('public/sound').filter((f) => f !== 'voice').sort()).toEqual(want.sort()); // (the voices: voices214.test.ts)
    expect(want.reduce((n, f) => n + statSync(`public/sound/${f}`).size, 0)).toBeLessThan(8_000_000); // (7 MB until the spells got their own sounds: about 90 KB each)
  });

  it('changes birds for insects and owls at night', () => {
    const day = at(), night = at({ day: 0 });
    expect(calls(day).songbird).toBe(1);
    expect(calls(night).songbird).toBe(0);
    expect(beds(day).crickets).toBe(0);
    expect(beds(night).crickets).toBe(1);
    expect(calls(night).owl).toBeGreaterThan(0.9);
  });

  it('brings the sea at the shore, and only there', () => {
    expect(beds(at()).sea).toBe(0);
    expect(calls(at()).wave + calls(at()).gull).toBe(0);
    const shore = at({ sea: HERE });
    expect(beds(shore).sea).toBe(1);
    expect(calls(shore).wave).toBe(1);
    expect(calls(shore).songbird).toBeLessThan(0.5);
  });

  it('quiets the animals in rain, and storms blow', () => {
    const wet = at({ rain: 1, storm: 0.9 });
    expect(beds(wet).rain).toBe(1);
    expect(calls(wet).songbird).toBe(0);
    expect(beds(wet).gust).toBeGreaterThan(beds(at()).gust + 0.5);
    expect(calls(wet).thunder).toBe(0); // each flash brings its own
    expect(calls({ ...wet, flashes: false }).thunder).toBeGreaterThan(0.5);
  });

  it('leaves only the wind from high above', () => {
    expect(hear(10)).toBe(1);
    expect(hear(400)).toBe(0);
    const high = at({ altitude: 500, sea: HERE, river: HERE, fire: HERE }), b = beds(high);
    expect(b.breeze).toBeGreaterThan(0.4);
    expect(b.sea + b.river + b.fire + b.leaves).toBe(0);
    expect(Object.values(calls(high)).every((x) => x === 0)).toBe(true);
  });

  it('gives each land its own voice, and nothing goes past full', () => {
    const lands = ['plain', 'jungle', 'savanna', 'desert', 'tundra', 'mire', 'ember', 'stone', 'ash'] as const;
    const voices = new Set<string>();
    for (const l of lands) for (const day of [0, 1]) {
      const p = at({ plain: 0, day, [l]: 1 });
      for (const v of [...Object.values(beds(p)), ...Object.values(calls(p))]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1.25); }
      if (day) voices.add(JSON.stringify([beds(p), calls(p)]));
    }
    expect(voices.size).toBeGreaterThanOrEqual(8);
  });

  it('finds the nearest water and its side', () => {
    const f = [0, 0, 1] as const, right = [1, 0, 0], a = 20 / R;
    const n = nearest([[Math.sin(a), 0, Math.cos(a)], [0, 1, 0]], f, right, 5, 40);
    expect(n.near).toBeGreaterThan(0.3);
    expect(n.pan).toBeGreaterThan(0.9);
    expect(nearest([f], f, right, 5, 40)).toEqual({ near: 1, pan: 0 });
    expect(nearest([], f, right, 5, 40).near).toBe(0);
    expect(nearest([[0, 1, 0]], f, right, 5, 40)).toEqual({ near: 0, pan: 0 });
  });
});

describe('step 197: the music', () => {
  it('plays nearly all the time, and never the same way twice in two hours', () => {
    const rand = seeded(7), heard: number[] = [], seen = new Set<string>(), players = new Set<string>();
    let t = 0, quiet = 0, n = 0;
    while (t < 7200) {
      const p = passage(rand, heard);
      seen.add(JSON.stringify(p.notes));
      n++;
      quiet += p.restS;
      t += p.lengthS + p.restS;
      expect(p.restS).toBeLessThanOrEqual(6);
      expect(p.lengthS).toBeGreaterThan(35);
      let at = 0;
      for (const x of p.notes) {
        players.add(x.file.replace(/\d+$/, ''));
        expect(existsSync(`public/sound/${x.file}.mp3`), x.file).toBe(true);
        expect(Math.abs(x.pan)).toBeLessThanOrEqual(1);
        expect(x.at - at).toBeLessThan(4); // (no hole in the middle of a piece)
        at = x.at;
      }
      expect(p.lengthS - at).toBeLessThan(8);
    }
    expect(seen.size).toBe(n);
    expect(quiet / t).toBeLessThan(0.12);
    expect([...players].sort()).toEqual(['balafon', 'doum', 'flute', 'hum', 'kalimba', 'shaker', 'tap', 'tone']);
  });

  it('is bright: tune, chords and flute keep to a major scale (no minor third or seventh over the home note)', () => {
    const rand = seeded(3);
    for (let k = 0; k < 40; k++) {
      const p = passage(rand), pitch = (x: { file: string; rate: number }): number => Math.round(Number(/\d+$/.exec(x.file)![0]) + 12 * Math.log2(x.rate));
      // (Every piece ends on its home note, on the pad and the thumb piano.)
      const home = pitch(p.notes.filter((x) => x.file.startsWith('tone')).slice(-2).sort((a, b) => pitch(a) - pitch(b))[0]);
      const used = new Set(p.notes.filter((x) => /^(kalimba|balafon|hum|tone)/.test(x.file)).map((x) => (((pitch(x) - home) % 12) + 12) % 12));
      expect([...used].filter((d) => ![0, 2, 4, 5, 7, 9, 11].includes(d)), [...used].join()).toEqual([]);
    }
  });

  it('never plays a sample far from its own pitch', () => {
    for (const [v, lo, hi] of [['kalimba', 59, 83], ['balafon', 40, 71], ['hum', 59, 75], ['tone', 47, 66]] as const) for (let n = lo; n <= hi; n++) {
      const { rate } = toneFor(v, n);
      expect(rate, `${v} ${n}`).toBeGreaterThan(0.74);
      expect(rate, `${v} ${n}`).toBeLessThan(1.6);
    }
  });

  it('is off at 0 and as in the demo at 70', () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(70)).toBe(1);
    expect(sliderGain(100)).toBeGreaterThan(2);
  });
});
