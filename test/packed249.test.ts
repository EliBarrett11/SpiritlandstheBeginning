/** Step 249: the big data files are published packed, and the game gets the same bytes as before. */
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import list from '../src/render/matchFiles.json';
import { fetchPacked, inHalves, isPacked, piecesOf, plainName } from '../src/render/packed';

const data = new Uint8Array(5000).map((_, k) => (k * k) % 251), CUT = 3000;
const FILES: Record<string, Uint8Array> = {
  '/g/textures/terrain-colour.bc1.0.packed?v=a': gzipSync(data.subarray(0, CUT)),
  '/g/textures/terrain-colour.bc1.1.packed?v=a': gzipSync(data.subarray(CUT)),
  '/g/units/kin.bin.packed?v=a': gzipSync(data),
  '/g/units/short.bin.packed?v=a': gzipSync(data).subarray(0, 60),
};
function site(): { get: typeof fetch; asked: string[] } {
  const asked: string[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    asked.push(url);
    expect(new Headers(init?.headers).has('Range')).toBe(false);
    return FILES[url] ? new Response(FILES[url] as BodyInit) : new Response('no', { status: 404 });
  }) as typeof fetch;
  return { get, asked };
}
const bytes = async (r: Response): Promise<Uint8Array> => new Uint8Array(await r.arrayBuffer());

describe('step 249: packed files', () => {
  it('gives a file back as it was, whole or in two pieces', async () => {
    const { get } = site();
    for (const f of ['units/kin.bin', 'textures/terrain-colour.bc1']) {
      const r = await fetchPacked('/g/', f, '?v=a', undefined, get);
      expect(r.status).toBe(200);
      expect(await bytes(r)).toEqual(data);
    }
  });

  it('downloads only the second piece for the Lowest preset', async () => {
    const { get, asked } = site();
    const r = await fetchPacked('/g/', 'textures/terrain-colour.bc1', '?v=a', { headers: { Range: `bytes=${CUT}-` } }, get);
    expect(r.status).toBe(206);
    expect(await bytes(r)).toEqual(data.subarray(CUT));
    expect(asked).toEqual(['/g/textures/terrain-colour.bc1.1.packed?v=a']);
  });

  it('says so when a file is missing, and fails on one that came incomplete', async () => {
    const { get } = site();
    expect((await fetchPacked('/g/', 'units/gone.bin', '?v=a', undefined, get)).status).toBe(404);
    await expect(fetchPacked('/g/', 'units/short.bin', '?v=a', undefined, get)).rejects.toThrow();
  });

  it('knows a piece by its plain name; pictures, sounds and the rest are not packed', () => {
    for (const f of ['textures/terrain-colour.bc1', 'people/man_clips.json', 'people/Hair.b64.txt', 'units/kin.bin']) {
      expect(isPacked(f)).toBe(true);
      for (const p of piecesOf(f)) expect(plainName(p)).toBe(f);
    }
    for (const f of ['people/u10_belt.webp', 'textures/kit-decals-tribes.png', 'sound/bell1.mp3', 'index.html', 'ui/x.json']) expect(isPacked(f)).toBe(false);
  });

  it('cuts in halves exactly the files Lowest reads the end of, where it starts reading', () => {
    const inMatch = [list.base, ...Object.values(list.ground)].flatMap((x) => Object.keys(x)).filter(inHalves);
    expect(inMatch.length).toBe(36); // the ground, the kit, the units and nine terrains: colour, normal, surface
    const all = readdirSync('public/textures').map((f) => `textures/${f}`).filter(inHalves);
    expect(all.sort()).toEqual(inMatch.sort());
    for (const f of all) {
      const [, set, key] = /(\w+)-(\w+)\./.exec(f)!;
      expect(JSON.parse(readFileSync(`public/textures/${set}.json`, 'utf8')).files[key].levels[1].offset, f).toBeGreaterThan(0);
    }
  });
});
