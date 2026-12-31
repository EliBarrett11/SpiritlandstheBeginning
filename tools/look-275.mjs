// Step 275: the match given up from the match menu, in the running game (software GPU).
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-275.mjs (after npm run build); pictures in OUT (default /tmp/look-275).
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-275';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  for (const rivals of ['1', '1,2']) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('pageerror', (e) => console.log('pageerror', String(e)));
    page.setDefaultTimeout(400000);
    await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&gfx=low&seed=2&rivals=${rivals}`);
    await page.waitForFunction(() => window.__game?.ready === true && window.__game.match.info().sides.length > 1, null, { polling: 500 });
    console.log(rivals, 'ready');
    await page.keyboard.press('F10');
    const button = page.locator('.match-pause .match-btn', { hasText: /concede/i });
    await button.waitFor({ state: 'attached' });
    await page.screenshot({ path: `${out}/menu-${rivals}.png` });
    await button.evaluate((b) => b.click());
    console.log(rivals, 'asked:', await button.textContent());
    await button.evaluate((b) => b.click());
    await page.waitForFunction(() => document.querySelector('.match-end .match-head'), null, { polling: 500 });
    const end = await page.evaluate(() => ({ head: document.querySelector('.match-end .match-head').textContent, sub: document.querySelector('.match-end .match-sub').textContent, info: { ...window.__game.match.info(), tally: 0 } }));
    console.log(rivals, JSON.stringify(end));
    await page.screenshot({ path: `${out}/end-${rivals}.png` });
    await page.close();
  }
} finally { await browser.close(); preview.kill(); }
