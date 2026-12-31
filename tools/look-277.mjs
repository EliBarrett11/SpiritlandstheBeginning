// Step 277: the tower of a Storehouse in the running game (software GPU): clicked apart from the Storehouse, it calls an Emberthrower
// up; a Shieldbearer sent by a right-click takes over. SOFTWARE_GPU=1 xvfb-run -a node tools/look-277.mjs (after npm run build and
// npm run people); pictures in OUT (default /tmp/look-277). FISH=1: a fishing Storehouse put up for it.
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-277', fish = process.env.FISH === '1';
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
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=low&rivals=1&seed=${process.env.SEED ?? 1}&village=small`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  const G = (f, a) => page.evaluate(([f, a]) => new Function('g', 'a', `return (${f})(g, a)`)(window.__game, a), [f.toString(), a]);
  const frames = (n = 14) => page.evaluate(async (n) => { const f = window.__frames + n; while (window.__frames < f) await new Promise((r) => setTimeout(r, 5)); }, n), skip = (n) => G((g, n) => g.homes.skip(n), n);
  await G((g) => g.setTimeOfDay(11));
  if (fish) {
    say('fishing Storehouse', await G((g) => g.tower.store(2)));
    await G((g) => g.homes.skip(5));
  }
  const store = async () => (await G((g) => g.tower.stores())).at(-1);
  const S = await store();
  const heading = Number(process.env.HEADING ?? 0);
  await G((g, a) => { const n = Math.hypot(...g.caller.list().find((c) => c.tribe === 0).p), at = a.dir.map((x) => Math.round(x * n)); for (const role of [1, 2]) g.kin.issue({ kind: 'spawnArmy', village: 0, role, count: 2, at }); g.setView({ dir: a.mid, altitude: 34, heading: a.heading }); }, { ...S, heading });
  await frames();
  const marks = () => page.evaluate(() => [...document.querySelectorAll('.world-marks .mk')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '));
  const spot = (d, m) => G((g, a) => g.toScreen(a.d, a.m), { d, m });
  const shot = async (n) => {
    await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
    await page.screenshot({ path: `${out}/${n}.png` });
    await page.evaluate(() => { window.__draw = false; window.__free(); }); say(n, await marks(), JSON.stringify((await store()).up));
  };
  const top = await spot(S.dir, S.m + 0.5), mid = await spot(S.mid, S.m - 4.4);
  await page.mouse.click(...mid);
  await frames();
  await shot('1-storehouse');
  await page.mouse.click(...top);
  await frames();
  await shot('2-tower');
  await page.locator('.mk.pinned [data-act=tower2]').click();
  for (let k = 0; k < 60 && !(await store()).up.length; k++) { await skip(20); await frames(3); }
  await frames();
  await shot('3-up');
  const first = (await store()).up[0];
  await page.keyboard.press('Escape');
  await G((g, a) => { const u = g.village.war.units().find((x) => x.role === 1 && !a.includes(x.id)); g.village.war.select([u.id]); }, [first]);
  await page.mouse.move(...top);
  await frames();
  await shot('4-hover');
  await page.mouse.click(...top, { button: 'right' });
  await frames();
  await skip(200);
  say('still kept by', JSON.stringify((await store()).up), 'of', first);
  await G((g, a) => g.setView({ dir: a.dir, altitude: 14, heading: a.heading }), { ...S, heading });
  await frames();
  await shot('5-close');
} finally { await browser.close(); preview.kill(); }
