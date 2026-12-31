// Step 278: the spell stones in the first five minutes (software GPU): the big spells dimmed, counting down to when they can charge.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-278.mjs (after npm run people and npm run build); pictures in OUT (default /tmp/look-278).
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-278';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e.stack ?? e).slice(0, 400)));
  page.setDefaultTimeout(500000);
  // The GPU's work is thrown away but for the pictures (as look-web.mjs): frames take seconds here.
  await page.addInitScript(() => {
    const submit = GPUQueue.prototype.submit, raf = window.requestAnimationFrame.bind(window), wait = [];
    Object.assign(window, { __draw: false, __hold: false, __frames: 0 });
    GPUQueue.prototype.submit = function (l) { return window.__draw ? submit.call(this, l) : undefined; };
    window.requestAnimationFrame = (f) => raf((t) => { if (window.__hold) wait.push(f); else { f(t); window.__frames++; } });
    window.__free = () => { window.__hold = false; for (const f of wait.splice(0)) window.requestAnimationFrame(f); };
  });
  const t0 = Date.now(), say = (...s) => console.log(Math.round((Date.now() - t0) / 1000), ...s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=low&rivals=1&seed=${process.env.SEED ?? 1}&village=small&names=plain`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  const G = (f, a) => page.evaluate(([f, a]) => new Function('g', 'a', `return (${f})(g, a)`)(window.__game, a), [f.toString(), a]);
  const frames = (n = 14) => page.evaluate(async (n) => { const f = window.__frames + n; while (window.__frames < f) await new Promise((r) => setTimeout(r, 5)); }, n), skip = (n) => G((g, n) => g.homes.skip(n), n);
  await G((g) => g.setTimeOfDay(11));
  const shot = async (n) => {
    await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
    await page.screenshot({ path: `${out}/${n}.png` });
    await page.evaluate(() => { window.__draw = false; window.__free(); });
    say(n, await page.evaluate(() => [document.querySelector('.mana-use')?.textContent, ...[...document.querySelectorAll('.spell-stones .slab')].map((e) => `${e.querySelector('.n').textContent}:${e.querySelector('.left').textContent}${e.classList.contains('held') ? ' held' : ''}`)].join(' | ')));
  };
  await skip(60);
  await frames();
  const mountain = page.locator('.spell-stones .slab', { hasText: 'Fire Mountain' }).or(page.locator('.spell-stones .slab[aria-label*="Fire Mountain"]')).first();
  await mountain.click({ button: 'right' });
  await frames();
  await mountain.hover();
  await frames();
  await shot('1-waiting');
  for (let k = 0; k < 12 && (await page.locator('.spell-stones .slab.held').count()); k++) { await skip(400); await frames(3); }
  await skip(20);
  await frames();
  await shot('2-charging');
} finally { await browser.close(); preview.kill(); }
