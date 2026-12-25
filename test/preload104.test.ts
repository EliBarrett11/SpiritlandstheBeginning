/** Step 104: the match's files are fetched together, ahead of the code that uses them. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { leftOut } from '../tools/leftOut.mjs';
import list from '../src/render/matchFiles.json';
import { matchFiles, Preloader, tribeFiles, tribesIn } from '../src/render/preload';

const tick = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));

describe('step 104: the preloader', () => {
  it('fetches in order, 16 at once, a needed file first, and hands each out once', async () => {
    const asked: string[] = [];
    const waiting = new Map<string, (ok: boolean) => void>();
    const p = new Preloader('/g/', (url) => new Promise((ok, no) => {
      asked.push(url);
      waiting.set(url, (good) => (good ? ok(new Blob([url])) : no(new Error('x'))));
    }));
    p.add(Object.fromEntries(Array.from({ length: 20 }, (_, k) => [`f${k}`, 10])));
    p.add({ f3: 10, late: 5 }); // f3 is asked for already
    await tick();
    expect(asked).toEqual(Array.from({ length: 16 }, (_, k) => `/g/f${k}`));
    expect(p.asked).toBe(205);
    const late = p.take('/g/late')!; // needed now: does not wait its turn
    await tick();
    expect(asked[16]).toBe('/g/late');
    waiting.get('/g/late')!(true);
    expect(await (await late)!.text()).toBe('/g/late');
    expect(p.arrived).toBe(5);
    expect(p.take('/g/late')).toBeNull(); // given out already: the caller fetches it itself
    expect(p.take('/g/unknown')).toBeNull();
    const bad = p.take('/g/f0')!;
    waiting.get('/g/f0')!(false);
    expect(await bad).toBeNull(); // failed: the caller tries again
    for (let k = 1; k < 20; k++) { waiting.get(`/g/f${k}`)?.(true); await tick(); }
    expect(new Set(asked).size).toBe(21);
    expect(p.arrived).toBe(p.asked);
  });

  it('lists the files of a planet: only its own terrains, and only files that exist', () => {
    const classic = Object.keys(matchFiles([3], false));
    expect(classic.length).toBeGreaterThan(200);
    expect(classic.some((f) => /desert|jungle/.test(f))).toBe(false);
    const jungle = Object.keys(matchFiles([3, 0, 2], false));
    expect(jungle).toContain('textures/jungle-colour.bc1');
    expect(jungle).toContain('textures/desert-bark-colour.bc1'); // the tree sets stack up to the last terrain
    expect(jungle).not.toContain('textures/desert-colour.bc1');
    const all = Object.keys(matchFiles(Array(10).fill(1), false));
    for (const f of all) if (!f.startsWith('people/')) expect(existsSync(`public/${f}`), f).toBe(true);
    const half = Object.keys(matchFiles([3], true));
    expect(half).not.toContain('textures/terrain-colour.bc1');
    expect(half).toContain('textures/bark-colour.bc1');
  });

  it('step 147: a match fetches the warriors of its own tribes only, and every tribe\'s Kin', () => {
    const has = (tribes: number[]): string[] => Object.keys({ ...matchFiles([3], false), ...tribeFiles(tribes) });
    for (let t = 0; t < 4; t++) for (const w of ['man', 'woman']) {
      expect(has([])).toContain(`people/${w}_kin${4 + t}.json`);
      for (const o of ['shield', 'ember', 'truth', 'shade']) for (const lo of ['', '_lo']) {
        const f = `people/${w}_${o}${4 + t}${lo}.json`;
        expect(has([t]), f).toContain(f);
        expect(has([0, 1, 2, 3].filter((x) => x !== t)), f).not.toContain(f);
      }
    }
  });

  it('step 147: reads who plays from the address', () => {
    const of = (q: string): number[] => tribesIn(new URLSearchParams(q));
    expect(of('start=match')).toEqual([0, 1]);
    expect(of('start=match&tribe=2')).toEqual([2, 0]);
    expect(of('start=match&tribe=2&rival=3')).toEqual([2, 3]);
    expect(of('start=match&tribe=2&ais=2')).toEqual([2]); // the sites decide the two rivals
    expect(of('start=match&ais=3')).toEqual([0, 1, 2, 3]);
    expect(of('tribe=1&rivals=0,3')).toEqual([1, 0, 3]);
    expect(of('arena=1')).toEqual([0, 1, 2, 3]);
  });

  it('step 147: nothing a match loads is left out of the published site', () => {
    const all = [list.base, ...list.tribes, ...Object.values(list.ground), ...Object.values(list.trees)].flatMap((x) => Object.keys(x));
    expect(all.length).toBeGreaterThan(700);
    expect(all.filter(leftOut)).toEqual([]);
    expect(leftOut('people/u7_cloak.webp')).toBe(true);
  });
});
