// npm run match-files: writes src/render/matchFiles.json, the files a match loads (step 104: they are fetched ahead,
// src/render/preload.ts). Loads a planet with all ten terrains and four matches of two tribes on Ultra and notes every
// file the game's code asks for: what only the matches with a tribe in them load is that tribe's (its warriors). Run it after adding or removing textures, people files or units. Works without a GPU
// (SOFTWARE_GPU=1 xvfb-run -a npm run match-files); a file missing from the list still loads, only later.
import { statSync, writeFileSync } from 'node:fs';
import { BASE_URL, launchBrowser, startPreview } from './launch.mjs';

const SETS = ['desert', 'jungle', 'savanna', 'tundra', 'mire', 'ash', 'ember', 'stone', 'salt'];
const preview = await startPreview();
const out = { base: {}, tribes: [{}, {}, {}, {}], ground: {}, trees: {} };
/** The sides of each match: every tribe is in two of them. */
const PAIRS = [[0, 1], [2, 3], [0, 2], [1, 3]];
const seen = [];
let browser;
try {
  ({ browser } = await launchBrowser());
  for (const q of [...PAIRS.map(([a, b]) => `seed=1&tribe=${a}&rival=${b}`), 'land=2220-2222211111&seed=3']) {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
    const files = [];
    // (Step 249: the site has the big ones packed, some in two pieces; the list has their plain names and sizes.)
    page.on('request', (r) => {
      if (r.resourceType() !== 'fetch') return;
      const f = decodeURI(new URL(r.url()).pathname).slice(new URL(BASE_URL).pathname.length).replace(/(\.[01])?\.packed$/, '');
      if (!files.includes(f)) files.push(f);
    });
    // (?preload=0: the game asks for each file itself, in the order it needs them.)
    const loaded = page.waitForEvent('console', { predicate: (m) => m.text().startsWith('[loading] callers'), timeout: 180000 });
    await page.goto(`${BASE_URL}?gfx=ultra&start=match&village=small&preload=0&${q}`);
    await loaded;
    if (seen.length < PAIRS.length) seen.push(new Set(files));
    for (const f of files) {
      if (f in out.base) continue;
      const size = statSync(`public/${f}`).size;
      const m = /^textures\/(?:trees-)?(\w+?)(?:-|\.)/.exec(f);
      const set = SETS.includes(m?.[1]) ? m[1] : /^textures\/trees-(\w+)\.json/.exec(f)?.[1];
      const into = !set ? out.base : /trees-|-bark-|-foliage-/.test(f) ? (out.trees[set] ??= {}) : (out.ground[set] ??= {});
      into[f] = size;
    }
    await page.context().close();
  }
  for (const f of Object.keys(out.base)) {
    if (!f.startsWith('people/') || seen.every((s) => s.has(f))) continue;
    out.tribes.forEach((t, k) => { if (PAIRS.every((p, m) => !p.includes(k) || seen[m].has(f))) t[f] = out.base[f]; });
    delete out.base[f];
  }
} finally {
  await browser?.close();
  preview.kill();
}
writeFileSync('src/render/matchFiles.json', `${JSON.stringify(out, null, 1)}\n`);
const mb = (o) => (Object.values(o).reduce((a, b) => a + b, 0) / 1e6).toFixed(1);
console.log(`base ${Object.keys(out.base).length} files, ${mb(out.base)} MB`);
out.tribes.forEach((t, k) => console.log(`tribe ${k}: ${Object.keys(t).length} files, ${mb(t)} MB`));
for (const s of SETS) console.log(`${s}: ground ${mb(out.ground[s] ?? {})} MB, trees ${mb(out.trees[s] ?? {})} MB`);
