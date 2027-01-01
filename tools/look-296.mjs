// Step 296, the hints for new players in the real game (software GPU): plays the first steps and takes a picture of a few.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-296.mjs (after npm run build); pictures in OUT (default /tmp/look-296).
// The GPU's work is thrown away but for the pictures: frames take seconds here.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-296';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.setDefaultTimeout(600000);
  page.on('pageerror', (e) => console.log('pageerror', String(e.stack ?? e).slice(0, 500)));
  await page.addInitScript(() => {
    const submit = GPUQueue.prototype.submit, raf = window.requestAnimationFrame.bind(window), wait = [];
    Object.assign(window, { __draw: false, __hold: false, __frames: 0 });
    GPUQueue.prototype.submit = function (l) { return window.__draw ? submit.call(this, l) : undefined; };
    window.requestAnimationFrame = (f) => raf((t) => { if (window.__hold) wait.push(f); else { f(t); window.__frames++; } });
    window.__free = () => { window.__hold = false; for (const f of wait.splice(0)) window.requestAnimationFrame(f); };
  });
  page.on('console', (m) => { if (process.env.LOG) console.log('page:', m.text().slice(0, 300)); });
  await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&gfx=low&seed=1&rivals=1&hints=1&names=${process.env.NAMES ?? 'ours'}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  const hint = () => page.evaluate(() => { const e = document.querySelector('.hint'); return !e || e.hidden || e.style.display === 'none' ? '' : e.innerText.replace(/\s+/g, ' '); });
  const glow = () => page.evaluate(() => [...document.querySelectorAll('.glow')].map((e) => e.innerText.replace(/\s+/g, ' ').slice(0, 30)));
  const next = async (was, s = 40) => { for (let k = 0; k < s * 2; k++) { const h = await hint(); if (h && h !== was) { await sleep(700); console.log('HINT', h, '| shines:', await glow()); return h; } await sleep(500); } console.log('no hint after', s, 's; was:', was); return ''; };
  const shot = async (name) => {
    await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.evaluate(() => { window.__draw = false; window.__free(); });
  };
  let h = await next('');
  await page.keyboard.down('d'); await sleep(900); await page.keyboard.up('d');
  h = await next(h);
  await page.click('.hint-x');
  h = await next(h);
  await shot('1-hut');
  await page.evaluate(() => { const g = window.__game; g.homes.list().length; });
  // A Hut by hand: its stone, then the ground near the Storehouse.
  await page.click('.build-stones .slab');
  await sleep(600);
  for (const [x, y] of [[760, 300], [860, 420], [700, 470], [900, 300], [620, 330]]) {
    await page.mouse.move(x, y); await sleep(900); await page.mouse.click(x, y); await sleep(900);
    if ((await page.evaluate(() => window.__game.homes.list().filter((b) => b.type === 0).length)) > 0) break;
  }
  h = await next(h);
  await page.click('.left-tabs .tab');
  await sleep(600);
  console.log('spells open, shines:', await glow());
  await shot('2-charge');
  await page.click('.spell-stones .slab.glow');
  h = await next(h);
  await shot('3-send');
} finally { await browser.close(); preview.kill(); }
