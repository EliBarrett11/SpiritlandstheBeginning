/** Step 106: the match's files are kept on the player's computer by their content. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { keepOn, markOf, outdated } from '../src/render/keep';

describe('step 106: kept files', () => {
  it('drops the files that changed or are gone, and keeps the rest', () => {
    const at = (p: string): string => `https://x.test/g/${p}`;
    const marks = { 'textures/a.bc1': 'aa', 'people/b c.webp': 'bb' };
    const kept = [at('textures/a.bc1?v=aa'), at('people/b%20c.webp?v=bb'), at('textures/a.bc1?v=aa&part=bytes%3D5-')];
    const old = [at('textures/a.bc1?v=a0'), at('textures/gone.bc1?v=cc'), 'https://x.test/other/a.bc1?v=aa'];
    expect(outdated([...kept, ...old], marks, '/g/')).toEqual(old);
  });

  it('marks a file as the build does (vite.config.ts)', async () => {
    const data = new TextEncoder().encode('spiritlands');
    expect(await markOf(data.buffer as ArrayBuffer)).toBe(createHash('sha256').update(data).digest('hex').slice(0, 12));
  });

  it('is on for players, off for tools and with ?keep=0', () => {
    expect(keepOn('', false)).toBe(true);
    expect(keepOn('?keep=0', false)).toBe(false);
    expect(keepOn('', true)).toBe(false);
    expect(keepOn('?keep=1', true)).toBe(true);
  });
});
