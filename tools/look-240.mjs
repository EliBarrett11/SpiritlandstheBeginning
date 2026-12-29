// Step 240: a Watch Tower's rings in the running game (software GPU): it calls a Shieldbearer, who is then chosen from the tower.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-240.mjs (after npm run build); pictures in OUT (default /tmp/look-240).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-240';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.setDefaultTimeout(400000);
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=low&rivals=1&village=small`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  await page.evaluate(async () => {
    const g = window.__game, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    g.setTimeOfDay(11);
    g.tower.place(0);
    while (!g.tower.info().length) await wait(200);
    const dir = g.tower.info()[0].dir, her = g.caller.list().find((c) => c.tribe === 0), n = Math.hypot(...her.p);
    const side = [dir[1], -dir[0], 0], l = Math.hypot(...side), q = dir.map((x, k) => x + (side[k] / l) * 0.06), m = Math.hypot(...q), at = q.map((x) => Math.round((x / m) * n));
    for (const role of [1, 2]) g.kin.issue({ kind: 'spawnArmy', village: 0, role, count: 3, at });
    g.setView({ dir, altitude: 22 });
    await wait(4000);
  });
  await sleep(6000);
  const rings = () => page.evaluate(() => ({ foot: document.querySelector('.mk.pinned [data-k=foot]')?.textContent, rings: [...document.querySelectorAll('.mk.pinned .wb')].map((b) => `${b.innerText.trim()}${b.disabled ? ' (off)' : ''}${b.classList.contains('on') ? ' (lit)' : ''}`), chosen: window.__game.kin.selectedIds(), tower: window.__game.tower.info() }));
  // The tower stands in the middle of the view: a click a little above its foot.
  for (const dy of [-30, -60, 0, 30]) {
    await page.mouse.click(640, 360 + dy);
    await sleep(3000);
    if (await page.locator('.mk.pinned .wb').count()) break;
  }
  await sleep(3000);
  await page.screenshot({ path: `${out}/rings.png` });
  say(JSON.stringify(await rings()));
  await page.locator('.mk.pinned [data-act=tower1]').click();
  await sleep(4000);
  say(JSON.stringify(await rings()));
  await page.waitForFunction(() => window.__game.tower.info()[0].manned, null, { polling: 500 });
  await sleep(5000);
  await page.screenshot({ path: `${out}/up.png` });
  say(JSON.stringify(await rings()));
  await page.locator('.mk.pinned [data-act=tower1]').click();
  await sleep(4000);
  await page.screenshot({ path: `${out}/chosen.png` });
  say(JSON.stringify(await rings()));
  // A box over the whole view leaves it out.
  await page.mouse.move(420, 60);
  await page.mouse.down();
  await page.mouse.move(1270, 690, { steps: 4 });
  await page.mouse.up();
  await sleep(4000);
  say(JSON.stringify(await rings()));
} finally { await browser.close(); preview.kill(); }
