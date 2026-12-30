// Step 247: homes, a Storehouse, a Campfire with people sitting and dancing, and what floats over them (software GPU).
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-247.mjs (after npm run build); pictures in OUT (default /tmp/look-247).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-247';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: Number(process.env.W ?? 1280), height: Number(process.env.H ?? 720) } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 300)));
  page.setDefaultTimeout(400000);
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&gfx=low&seed=1&rivals=1`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  await page.evaluate(() => window.__game.setTimeOfDay(10));
  const list = () => page.evaluate(() => window.__game.homes.list());
  const circle = (await list()).find((b) => b.type !== 0);
  const shot = async (name, dir, altitude, over = null, wait = 8000) => {
    await page.evaluate(([dir, altitude]) => window.__game.setView({ dir, altitude }), [dir, altitude]);
    await sleep(wait);
    if (over) {
      const [x, y] = await page.evaluate((d) => window.__game.spells.toScreen(d), over);
      await page.mouse.move(x - 4, y - 14); await sleep(1500); await page.mouse.move(x, y - 12); await sleep(30000);
    }
    await page.screenshot({ path: `${out}/${name}.png` });
    say(`${name}: ${await page.evaluate(() => [...document.querySelectorAll('.world-marks .mk')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '))}`);
  };
  await page.addStyleTag({ content: '.lk .mk { transition: none !important }' }); // (Without a graphics card a fade takes minutes.)
  if (!process.env.ONLY) await shot('start', circle.dir, 70);
  // Three homes, a Storehouse and the village's fire, put down whole; then two minutes pass.
  for (const t of (process.env.TYPES || '0,0,0,STORE,FIRE').split(',')) {
    await page.evaluate((t) => window.__game.homes.place(t === 'STORE' ? window.__game.homes.kinds.store : t === 'FIRE' ? window.__game.homes.kinds.fire : Number(t)), t);
    await page.evaluate(() => window.__game.homes.skip(3));
  }
  await page.evaluate(() => window.__game.homes.skip(600));
  await page.evaluate(() => { const H = window.__game.homes; for (const b of H.list()) if (b.type === H.kinds.store) H.stock(b.id, 40); H.skip(300); });
  const kinds = await page.evaluate(() => window.__game.homes.kinds);
  let bs = await list();
  say(JSON.stringify(bs.map((b) => ({ ...b, dir: 0 }))));
  const fire = bs.filter((b) => b.type === kinds.fire).pop(), home = bs.find((b) => b.type === 0 && b.folk), store = bs.find((b) => b.type === kinds.store);
  if (fire) await page.evaluate((id) => { window.__game.homes.fireside(id, 5); window.__game.homes.skip(300); }, fire.id);
  if (home) await shot('home', home.dir, 32, home.dir);
  if (store) await shot('store', store.dir, 32, store.dir);
  if (fire) await shot('fire', fire.dir, 24, fire.dir);
  if (process.env.ONLY) process.exit(0);
  await page.mouse.move(20, 300);
  await shot('village', (home ?? circle).dir, 70);
} finally { await browser.close(); preview.kill(); }
