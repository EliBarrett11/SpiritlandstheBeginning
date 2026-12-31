// Step 276: the last Storehouse of a rival falls, then yours, in the running game (software GPU).
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-276.mjs (after npm run build); pictures in OUT (default /tmp/look-276).
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-276';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: Number(process.env.W ?? 1280), height: Number(process.env.H ?? 720) } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.setDefaultTimeout(400000);
  await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&gfx=low&seed=3&rivals=1&sound=0`);
  await page.waitForFunction(() => window.__game?.ready === true && window.__game.match.info().stores.length > 1, null, { polling: 500 });
  const info = () => page.evaluate(() => ({ ...window.__game.match.info(), tally: 0 }));
  const raze = (v) => page.evaluate((v) => { for (const s of window.__game.match.info().stores) if (s.village === v) window.__game.give({ kind: 'hurt', id: s.id, amount: 1e6 }); }, v);
  const { sides } = await info();
  console.log(JSON.stringify(await info()));
  await page.evaluate(() => window.__game.match.speed(4));
  for (const v of [sides[1], sides[0]]) {
    await raze(v);
    await page.waitForFunction((v) => { const i = window.__game.match.info(); return i.left[i.sides.indexOf(v)] >= 0; }, v, { polling: 500 });
    await page.waitForFunction(() => /\d:\d\d/.test(document.querySelector('.great-banner').textContent), null, { polling: 500 });
    console.log(await page.evaluate(() => document.querySelector('.great-banner').textContent), '|', await page.evaluate(() => [...document.querySelectorAll('.alert-note')].map((e) => e.textContent).join(' / ')));
    await page.screenshot({ path: `${out}/bare-${v}.png`, timeout: 200000 });
    if (process.env.ONE) break;
  }
  await page.waitForFunction(() => window.__game.match.info().shown.length > 0, null, { polling: 500, timeout: 300000 }).then(async () => { await page.waitForTimeout(20000); await page.screenshot({ path: `${out}/shown.png`, timeout: 200000 }); await page.keyboard.press('Enter'); await page.waitForTimeout(45000); await page.screenshot({ path: `${out}/shown-big.png`, timeout: 200000 }); console.log('shown', JSON.stringify(await info())); }, () => console.log('no replacement seen in time'));
} finally { await browser.close(); preview.kill(); }
