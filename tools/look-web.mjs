// Step 266, the Food web in the real game (software GPU): the start, a Food Source and its Storehouse, the lit land while a Hut is
// placed, a trade route and a fishing Storehouse. SOFTWARE_GPU=1 xvfb-run -a node tools/look-web.mjs (after npm run build);
// pictures in OUT (default /tmp/look-web), SEED=1. The GPU's work is thrown away but for the pictures: frames take seconds here.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-web';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => console.log('pageerror', String(e.stack ?? e).slice(0, 500)));
  await page.addInitScript(() => {
    const submit = GPUQueue.prototype.submit, raf = window.requestAnimationFrame.bind(window), wait = [];
    Object.assign(window, { __draw: false, __hold: false, __frames: 0 });
    GPUQueue.prototype.submit = function (l) { return window.__draw ? submit.call(this, l) : undefined; };
    window.requestAnimationFrame = (f) => raf((t) => { if (window.__hold) wait.push(f); else { f(t); window.__frames++; } });
    window.__free = () => { window.__hold = false; for (const f of wait.splice(0)) window.requestAnimationFrame(f); };
  });
  await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&fog=0&gfx=low&seed=${process.env.SEED ?? 1}&rivals=1`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  const G = (f, a) => page.evaluate(([f, a]) => new Function('g', 'a', `return (${f})(g, a)`)(window.__game, a), [f.toString(), a]);
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 200;
  const mid = (a, b, t) => unit(a.map((x, k) => x * (1 - t) + b[k] * t)), list = () => G((g) => g.homes.list()), skip = (n) => G((g, n) => g.homes.skip(n), n);
  const view = async (dir, altitude, heading = 0) => { await G((g, v) => g.setView(v), { dir, altitude, heading }); await sleep(1200); };
  const marks = () => page.evaluate(() => [...document.querySelectorAll('.world-marks .mk')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '));
  const shot = async (name) => {
    await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.evaluate(() => { window.__draw = false; window.__free(); });
    console.log(name, await marks());
  };
  await G((g) => g.setTimeOfDay(11));
  const src = (await G((g) => g.food.sources())).map((s) => ({ ...s, dir: unit(s.dir) })), own = src.find((s) => s.held);
  const near = src.filter((s) => !s.held).sort((a, b) => far(a.dir, own.dir) - far(b.dir, own.dir)).slice(0, 3);
  await view(own.dir, 45);
  await shot('1-start');
  await G((g, id) => g.food.logs(id, 90), own.held);
  let fish = null;
  for (const s of near) {
    await view(s.dir, 45);
    await page.mouse.click(...await G((g, d) => g.spells.toScreen(d), s.dir));
    await sleep(1200);
    const m = await marks();
    console.log(Math.round(far(s.dir, own.dir)), 'm off:', m);
    if (m.includes('Fishing')) fish = s;
    if (s === near[0]) await shot('2-source');
    if (!(await page.evaluate(() => { const b = document.querySelector('.mk.pinned [data-act="settle"]'); b?.click(); return !!b; }))) continue;
    await skip(5);
    const b = (await list()).filter((x) => x.type === 11).at(-1);
    await G((g, id) => g.kin.issue({ kind: 'advance', id, amount: 1000 }), b.id);
    await skip(10);
  }
  await page.mouse.click(700, 690);
  await view(mid(own.dir, near[0].dir, 0.45), 130);
  for (let n = 0; n < 2; n++) { await page.keyboard.press('b'); await sleep(1200); }
  await page.mouse.move(720, 400);
  await sleep(1500);
  await shot('3-hut-land');
  await page.keyboard.press('Escape');
  await skip(700);
  await view(mid(own.dir, near[0].dir, 0.25), 38);
  await shot('4-route');
  if (fish) { await view(fish.dir, 38, 200); await shot('5-fishing'); }
  console.log(JSON.stringify(await list()));
} finally { await browser.close(); preview.kill(); }
