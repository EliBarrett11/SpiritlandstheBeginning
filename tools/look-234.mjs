// Step 234: a Shade's disguise in the running game (software GPU): the faces over it, a click on one, the look it takes.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-234.mjs (after npm run build); pictures in OUT (default /tmp/look-234).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-234';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.setDefaultTimeout(400000);
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=low&rivals=1,2&village=small`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  const id = await page.evaluate(async () => {
    const g = window.__game;
    g.setTimeOfDay(11);
    const her = g.caller.list().find((c) => c.tribe === 0), n = Math.hypot(...her.p), dir = her.p.map((x) => x / n), had = new Set(g.kin.units().map((u) => u.id));
    const side = [dir[1], -dir[0], 0], l = Math.hypot(...side), q = dir.map((x, k) => x + (side[k] / l) * 0.05), m = Math.hypot(...q);
    g.kin.issue({ kind: 'spawnArmy', village: 0, role: 4, count: 2, at: q.map((x) => Math.round((x / m) * n)) });
    let fresh = [];
    while (fresh.length < 2) { await new Promise((r) => setTimeout(r, 200)); fresh = g.kin.units().filter((u) => !had.has(u.id) && u.role === 4 && u.tribe === 0); }
    g.setView({ dir: fresh[0].p.map((x) => x / n), altitude: 8 });
    g.kin.select([fresh[0].id]);
    return fresh[0].id;
  });
  const state = () => page.evaluate((id) => ({ on: !!document.querySelector('.dg.on'), faces: [...document.querySelectorAll('.dg-f .dg-t')].map((e) => e.textContent), worn: [...document.querySelectorAll('.dg-f.worn .dg-t')].map((e) => e.textContent), masks: [...document.querySelectorAll('.dg-mask')].filter((e) => e.style.display !== 'none').length, look: window.__game.kin.units().find((u) => u.id === id) }), id);
  await page.waitForFunction(() => document.querySelector('.dg.on'), null, { polling: 500 });
  await sleep(8000);
  await page.screenshot({ path: `${out}/faces.png` });
  say(JSON.stringify(await state()));
  const box = await page.locator('.dg-f').first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => document.querySelector('.dg-f.worn'), null, { polling: 300 });
  await sleep(12000);
  await page.screenshot({ path: `${out}/worn.png` });
  say(JSON.stringify(await state()));
  await page.evaluate(() => window.__game.kin.select([]));
  await page.waitForFunction(() => [...document.querySelectorAll('.dg-mask')].some((e) => e.style.display !== 'none'), null, { polling: 300 });
  await sleep(3000);
  await page.screenshot({ path: `${out}/mask.png` });
  say(JSON.stringify(await state()));
} finally { await browser.close(); preview.kill(); }
