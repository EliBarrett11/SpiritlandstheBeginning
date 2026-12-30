// npm run check:packed (step 249): loads matches from the built site with the files kept (?keep=1) and compares every file
// the game got with the one in public/, byte for byte. Q="..." for one address of your own. After a change to packed.ts,
// keep.ts or what the build leaves out. Cloud: SOFTWARE_GPU=1 xvfb-run -a npm run check:packed
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { BASE_URL, launchBrowser, startPreview } from './launch.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const QUERIES = process.env.Q ? [process.env.Q] : [
  'gfx=ultra&seed=1&tribe=0&rival=1', 'gfx=ultra&seed=1&tribe=2&rival=3',
  'gfx=ultra&land=2220-2222211111&seed=3', 'gfx=lowest&land=2220-2222211111&seed=3',
];
const plain = readdirSync('dist', { recursive: true }).filter((f) => /\.(bc\d|bin|txt)$/.test(f));
if (plain.length) console.log(`not packed: ${plain.join(', ')}`);
const preview = await startPreview();
const { browser } = await launchBrowser();
let bad = plain.length;
try {
  for (const q of QUERIES) { // (one at a time: a match takes gigabytes)
    const context = await browser.newContext({ viewport: { width: 320, height: 180 } });
    const page = await context.newPage();
    const missing = [], errors = [];
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) missing.push(`${r.status()} ${r.url()}`); });
    page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[loading]')) errors.push(m.text().slice(0, 200)); });
    const start = Date.now();
    const loaded = page.waitForEvent('console', { predicate: (m) => m.text().startsWith('[loading] callers'), timeout: 240000 });
    await page.goto(`${BASE_URL}?start=match&village=small&keep=1&${q}`);
    await loaded;
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    await page.waitForTimeout(3000); // the last files are being kept
    // (Read from an empty page of the site: a match drawn without a graphics card leaves no time for anything else.)
    await page.close();
    const reader = await context.newPage();
    await reader.goto(`${BASE_URL}ui/title.jpg`);
    const kept = await reader.evaluate(async () => {
      const store = await caches.open('spiritlands-files'), out = [];
      for (const r of await store.keys()) {
        const u = new URL(r.url), data = await (await store.match(r)).arrayBuffer();
        const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');
        out.push({ path: decodeURI(u.pathname), part: u.searchParams.get('part'), size: data.byteLength, h });
      }
      return out;
    });
    let wrong = 0, parts = 0;
    for (const k of kept) {
      const file = readFileSync(`public/${k.path.slice(new URL(BASE_URL).pathname.length)}`);
      const from = k.part ? Number(/bytes=(\d+)-/.exec(k.part)[1]) : 0;
      if (from) parts++;
      if (hash(file.subarray(from)) !== k.h) { wrong++; console.log(`DIFFERENT: ${k.path} ${k.part ?? ''}`); }
    }
    bad += wrong + missing.length + (kept.length ? 0 : 1);
    console.log(`${q}\n  ready in ${secs} s; ${kept.length} files the same as in public/ (${parts} of them halves), ${wrong} different, ${missing.length} missing ${missing.slice(0, 5).join(' ')}\n  ${errors.slice(0, 8).join('\n  ')}`);
    await context.close();
  }
} finally {
  preview.kill();
  await Promise.race([browser.close(), new Promise((ok) => setTimeout(ok, 5000))]);
}
process.exit(bad ? 1 : 0);
