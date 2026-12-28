/** step 196: what is heard where the camera looks, the music that never repeats, and that every sound is there. */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nearest } from '../src/render/hearing';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { EFFECT_NAMES, EFFECTS } from '../src/ui/effects';
import { BEDS, beds, CALL_KINDS, CALLS, calls, DRUMS, FLUTES, hear, passage, type Place, sliderGain, TITLE, TONES, toneFor } from '../src/ui/soundscape';

const at = (p: Partial<Place> = {}): Place => ({ ...TITLE, ...p });
const HERE = { near: 1, pan: 0 };
const seeded = (n: number) => () => { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; };

describe('step 196: the world', () => {
  it('has a file for every sound, and all of them are small', () => {
    const want = [...BEDS, ...CALL_KINDS.flatMap((k) => Array.from({ length: CALLS[k].files }, (_, i) => `${k}${i + 1}`)), ...TONES.map((t) => `tone${t}`),
      ...Array.from({ length: FLUTES }, (_, i) => `flute${i + 1}`), ...Array.from({ length: DRUMS }, (_, i) => `drum${i + 1}`), ...EFFECT_NAMES.flatMap((k) => Array.from({ length: EFFECTS[k].files }, (_, i) => `${k}${i + 1}`))].map((n) => `${n}.mp3`);
    for (const f of want) expect(existsSync(`public/sound/${f}`), f).toBe(true);
    expect(readdirSync('public/sound').sort()).toEqual(want.sort());
    expect(want.reduce((n, f) => n + statSync(`public/sound/${f}`).size, 0)).toBeLessThan(7_000_000);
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

describe('step 196: the music', () => {
  it('comes and goes, and never the same way twice in two hours', () => {
    const rand = seeded(7), heard: number[] = [], seen = new Set<string>();
    let t = 0, quiet = 0, n = 0;
    while (t < 7200) {
      const p = passage(rand, heard);
      seen.add(JSON.stringify(p.notes));
      n++;
      quiet += p.restS;
      t += p.lengthS + p.restS;
      expect(p.restS).toBeGreaterThanOrEqual(10);
      expect(p.restS).toBeLessThanOrEqual(25);
      expect(p.notes.some((n) => n.file === 'tone60' || n.file === 'tone67')).toBe(true); // (heard over the wind)
      expect(p.lengthS).toBeGreaterThan(60);
      for (const x of p.notes) {
        expect(existsSync(`public/sound/${x.file}.mp3`), x.file).toBe(true);
        expect(Math.abs(x.pan)).toBeLessThanOrEqual(1);
        expect(x.at).toBeLessThan(p.lengthS);
      }
    }
    expect(seen.size).toBe(n);
    expect(quiet / t).toBeGreaterThan(0.1);
    expect(quiet / t).toBeLessThan(0.6);
  });

  it('does not play a flute phrase again soon', () => {
    const rand = seeded(3), heard: number[] = [], order: string[] = [];
    for (let i = 0; i < 60; i++) order.push(...passage(rand, heard).notes.filter((x) => x.file.startsWith('flute')).sort((a, b) => a.at - b.at).map((x) => x.file));
    expect(order.length).toBeGreaterThan(60);
    for (let i = 1; i < order.length; i++) expect(order.slice(Math.max(0, i - 4), i)).not.toContain(order[i]);
  });

  it('tunes every tone it needs from the ones there are', () => {
    for (let n = 36; n <= 69; n++) {
      const { file, rate } = toneFor(n);
      expect(TONES.map((x) => `tone${x}`)).toContain(file);
      expect(rate).toBeGreaterThan(0.84);
      expect(rate).toBeLessThan(1.27);
    }
  });

  it('is off at 0 and as in the demo at 70', () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(70)).toBe(1);
    expect(sliderGain(100)).toBeGreaterThan(2);
  });
});
