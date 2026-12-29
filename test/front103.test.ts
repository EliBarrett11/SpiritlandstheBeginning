/**
 * Step 103: the title and match setup run before the planet's size is set, the choices travel in the address, and the
 * loading bar only goes forward.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLANET_PRESETS } from '../src/sim/planetSettings';
import { progressAt, STAGES } from '../src/ui/loading';
import { type MatchSetup, readSetup, setupUrl } from '../src/ui/matchSetup';
import { onDisc, PREVIEW_RES, previewFrame, previewPixels } from '../src/ui/setupPreview';

/** Every module a file loads when it is loaded (types and dynamic imports left out). */
function graph(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const src = readFileSync(entry, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^;'"]*?\bfrom\s+)?['"]([^'"]+)['"]/gm)) {
    if (!m[1].startsWith('.')) { seen.add(m[1]); continue; }
    const p = resolve(dirname(entry), m[1]);
    const f = [p, `${p}.ts`, `${p}/index.ts`].find((x) => existsSync(x) && /\.\w+$/.test(x));
    if (f?.endsWith('.ts')) graph(f, seen);
  }
  return seen;
}

describe('step 103: the title before the game', () => {
  it('loads no three.js and nothing that derives from the planet size', () => {
    for (const entry of ['src/boot.ts', 'src/ui/front.ts']) {
      const files = [...graph(resolve(entry))];
      expect(files.length).toBeGreaterThan(3);
      expect(files.filter((f) => f.startsWith('three'))).toEqual([]);
      const sim = files.filter((f) => f.includes('/src/sim/')).map((f) => f.split('/').pop()).sort();
      const allowed = ['economy.ts', 'matchOptions.ts', 'planetConstants.ts', 'planetSettings.ts'];
      expect(sim.filter((f) => !allowed.includes(f!))).toEqual([]);
    }
    for (const f of ['economy', 'matchOptions', 'planetSettings']) expect(readFileSync(`src/sim/${f}.ts`, 'utf8')).not.toMatch(/planetConstants'/);
  });

  it('keeps every choice in the address', () => {
    const base = 'https://x.test/game/?perf=1&title=1';
    const plain = readSetup(new URLSearchParams(''));
    expect(plain).toMatchObject({ seed: 1, level: 1, rival: -1, tribe: 0, ais: 1, pop: 150, wild: 2, weather: 1, fog: true, start: 0, speed: 1 });
    const all: MatchSetup[] = [
      { ...plain, rival: 2 },
      { ...plain, seed: 77, level: 0, tribe: 3, rival: 0, pop: 50, wild: 0, weather: 0, fog: false, start: 2, speed: 4, planet: PLANET_PRESETS[PLANET_PRESETS.length - 1].settings },
      { ...plain, level: 2, tribe: 1, ais: 3, rival: -1, start: 1 },
    ];
    for (const c of all) {
      const url = new URL(setupUrl(base, c, true));
      expect(readSetup(url.searchParams)).toEqual(c);
      expect(url.searchParams.get('start')).toBe('match');
      expect(url.searchParams.get('perf')).toBe('1');
      expect(url.searchParams.has('title')).toBe(false);
      expect(new URL(setupUrl(url.href, plain, false)).searchParams.has('start')).toBe(false);
    }
    // Tools' fixed sides stay as they are.
    expect(setupUrl('https://x.test/?rivals=1,2&tribe=3', plain, true)).toContain('tribe=3');
  });

  it('the bar only goes forward and ends full', () => {
    for (const all of [0, 380, 720]) {
      let last = -1;
      for (let k = 0; k <= STAGES.length; k++) {
        const p = progressAt(k, (all * k) / STAGES.length, all);
        expect(p).toBeGreaterThan(last);
        last = p;
      }
      expect(last).toBeCloseTo(1);
      expect(progressAt(0, 0, all)).toBe(0);
    }
  });

  it('draws the planet with your village in the middle and the rival straight up', () => {
    const f = previewFrame([0, 0, 5], [0, 1, 1]);
    expect(onDisc(f, [0, 0, 1])).toEqual({ x: 0, y: 0 });
    const r = onDisc(f, [0, 1, 1]);
    expect(r.x).toBeCloseTo(0);
    expect(r.y).toBeCloseTo(0.25);
    const px = previewPixels(f, (x) => (x > 0 ? 10 : -10), () => 0);
    const at = (x: number, y: number): number[] => [...px.slice((y * PREVIEW_RES + x) * 4, (y * PREVIEW_RES + x) * 4 + 4)];
    expect(at(0, 0)[3]).toBe(0); // outside the disc
    const mid = PREVIEW_RES / 2;
    expect(at(mid - 60, mid)).not.toEqual(at(mid + 60, mid)); // land on one side, sea on the other
  });
});
