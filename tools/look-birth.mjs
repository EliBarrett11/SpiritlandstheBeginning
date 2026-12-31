// A child being born in the real game (software GPU): the embers and the light at the Hut's door, by day and by night, and
// whether anything of it is built late. SOFTWARE_GPU=1 xvfb-run -a node tools/look-birth.mjs (after npm run build); pictures in OUT, ONLY=match,day,night.
// The GPU's work is thrown away but for the pictures: frames take seconds here.
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-birth';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.setDefaultTimeout(500000);
  page.on('pageerror', (e) => console.log('pageerror', String(e.stack ?? e).slice(0, 500)));
  await page.addInitScript(() => {
    const submit = GPUQueue.prototype.submit, raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance);
    let held = false, t = 0, todo = [];
    window.__made = []; window.__draw = false;
    GPUQueue.prototype.submit = function (l) { return window.__draw ? submit.call(this, l) : undefined; };
    performance.now = () => (held ? t : now());
    window.requestAnimationFrame = (f) => (held ? todo.push(f) : raf((x) => (held ? todo.push(f) : f(x))));
    window.__hold = () => { t = now(); held = true; };
    window.__step = (ms, draw) => { t += ms; window.__draw = !!draw; const run = todo; todo = []; for (const f of run) f(t); };
    for (const key of ['createRenderPipeline', 'createRenderPipelineAsync']) {
      const make = GPUDevice.prototype[key];
      GPUDevice.prototype[key] = function (d) { window.__made.push(d.label); return make.call(this, d); };
    }
  });
  const t0 = Date.now(), say = (...s) => console.log(Math.round((Date.now() - t0) / 1000), ...s);
  await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&fog=0&gfx=low&seed=1&rivals=1&village=small&sound=0`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  await page.evaluate(() => window.__hold());
  await new Promise((r) => setTimeout(r, 300));
  const steps = async (n, ms = 50) => { for (let k = 0; k < n; k++) { await page.evaluate((ms) => window.__step(ms), ms); } };
  await steps(4);
  say('ready; built for it so far:', await page.evaluate(() => window.__made.filter((x) => /birth/.test(x ?? '')).length));
  for (const [name, hour, alt] of [['match', 11, 70], ['day', 11, 24], ['night', 23, 24]].filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').includes(n))) {
    // On to just before a home of the player's has a child, look at it, and let it come.
    const at = await page.evaluate(({ hour, alt }) => {
      const g = window.__game;
      g.setTimeOfDay(hour);
      for (let k = 0; k < 4000; k++) {
        const h = g.village.state().huts.find((x) => x.village === 0 && x.progress >= 1000 && x.birthT > 985000);
        if (h) { g.setView({ dir: h.dir, altitude: alt }); return { id: h.id, birthT: h.birthT, dir: h.dir }; }
        g.homes.skip(3);
      }
      return null;
    }, { hour, alt });
    say(name, JSON.stringify(at));
    if (!at) continue;
    const before = await page.evaluate(() => { window.__made.length = 0; return window.__game.village.state().birthsShown; });
    let n = 0;
    while (n++ < 400 && (await page.evaluate((b) => { window.__step(50); return window.__game.village.state().birthsShown <= b; }, before)));
    say('born after', n, 'frames; built late:', JSON.stringify(await page.evaluate(() => window.__made.filter((x) => /birth/.test(x ?? '')))));
    for (const s of [1.2, 2.2]) {
      await steps(s === 1.2 ? 23 : 19);
      await page.evaluate(() => window.__step(50, true));
      await page.screenshot({ path: `${out}/${name}-${s}.png` });
    }
  }
} finally { await browser.close(); preview.kill(); }
