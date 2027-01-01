// Steps 296, 297, the hints for new players in the real game (software GPU): plays the first steps and takes a picture of a few.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-296.mjs (after npm run build); pictures in OUT (default /tmp/look-296).
// LATER=1: closes the first five and looks at the next ones, over Food Source, lodge and fire (SERVED=1: a preview runs already, so both can run side by side).
// The GPU's work is thrown away but for the pictures: frames take seconds here.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-296';
mkdirSync(out, { recursive: true });
const preview = process.env.SERVED ? null : await startPreview();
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
  const hint = () => page.evaluate(() => { const e = document.querySelector('.mk.hint'); return !e?.classList.contains('on') || e.classList.contains('followed') ? '' : (e.classList.contains('edge') ? '(edge) ' : '') + e.querySelector('.hint-body').textContent.replace(/\s+/g, ' '); });
  const glow = () => page.evaluate(() => [...document.querySelectorAll('.glow')].map((e) => e.innerText.replace(/\s+/g, ' ').slice(0, 30)));
  const next = async (was, s = 40) => { for (let k = 0; k < s * 2; k++) { const h = await hint(); if (h && h.replace('(edge) ', '') !== was.replace('(edge) ', '')) { await sleep(700); console.log('HINT', h, '| shines:', await glow()); return h; } await sleep(500); } console.log('no hint after', s, 's; was:', was); return ''; };
  const shot = async (name) => {
    await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.evaluate(() => { window.__draw = false; window.__free(); });
  };
  let h = await next('');
  const close = async () => { await page.mouse.move(700, 690); await page.click('.hint-acts button'); await sleep(900); };
  const off = async () => {
    await page.click('.hint-acts button:last-child');
    await sleep(3000);
    console.log('after Turn off hints:', (await hint()) || 'none', '| kept:', await page.evaluate(() => Object.values(localStorage).some((v) => v.includes('"hints":false'))));
  };
  if (!process.env.LATER) {
  await page.keyboard.down('d'); await sleep(900); await page.keyboard.up('d');
  h = await next(h);
  await shot('0-goal');
  // Looked away from: its name at the edge with an arrow; a click flies back.
  await page.evaluate(() => { const g = window.__game, d = g.homes.list()[0].dir; g.setView({ dir: [-d[1], d[0], d[2]], altitude: 90, heading: 0 }); });
  await sleep(2500);
  console.log('away:', await hint());
  await shot('0-goal-away');
  await page.click('.hint-body');
  for (let n = 0; n < 30 && (await hint()).startsWith('(edge)'); n++) await sleep(300);
  console.log('flew there:', await hint());
  await page.mouse.move(700, 690);
  await page.click('.hint-acts button');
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
  await page.mouse.move(700, 690);
  await sleep(600);
  await shot('3-send');
  await off();
  } else for (let k = 0; k < 5; k++) { await close(); if (k < 4) h = await next(h); }
  if (process.env.LATER) {
  // Further on: two homes stand, so the next Food Source, a lodge or a Campfire is told, each over its place.
  await page.evaluate(() => { const H = window.__game.homes; for (let k = 0; k < 2; k++) { H.place(0); H.skip(3); } });
  console.log('homes', await page.evaluate(() => window.__game.homes.list().filter((b) => b.type === 0 && b.done).length));
  for (let k = 0; k < 2; k++) {
    h = await next(h, 60);
    if (!h) break;
    await shot(`4-later${k}`);
    if (h.startsWith('(edge)')) {
      await page.click('.hint-body');
      for (let n = 0; n < 40 && (await hint()).startsWith('(edge)'); n++) await sleep(500);
      await sleep(1500);
      console.log('flew there:', await hint());
      await shot(`4-later${k}-there`);
    }
    if (k < 1) await close();
  }
  await off();
  }
} finally { await browser.close(); preview?.kill(); }
