// Step 280: a Spirit Spring in the running game (software GPU): free, held by a tribe, by night and among people at prayer.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-280.mjs (after npm run build and npm run people); pictures in OUT (default /tmp/look-280).
// SHOTS=free,held,night,map,far picks some; SEED, N (which spring), HEADING, GFX.
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-280', want = (process.env.SHOTS ?? 'free,held,night,map').split(','), N = Number(process.env.N ?? 0);
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e.stack ?? e).slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 500)); });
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
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=${process.env.GFX ?? 'low'}&rivals=1&seed=${process.env.SEED ?? 1}&village=small`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  const G = (f, a) => page.evaluate(([f, a]) => new Function('g', 'a', `return (${f})(g, a)`)(window.__game, a), [f.toString(), a]);
  const frames = (n = 14) => page.evaluate(async (n) => { const f = window.__frames + n; while (window.__frames < f) await new Promise((r) => setTimeout(r, 5)); }, n), skip = (n) => G((g, n) => g.homes.skip(n), n);
  const marks = () => page.evaluate(() => [...document.querySelectorAll('.world-marks .mk')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '));
  const shot = async (n) => {
    await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n + 1) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
    await page.screenshot({ path: `${out}/${n}.png` });
    await page.evaluate(() => { window.__draw = false; window.__free(); });
    say(n, await marks(), JSON.stringify((await G((g) => g.springs()))[N]));
  };
  await G((g) => g.setTimeOfDay(11));
  const S = (await G((g) => g.springs()))[N], heading = Number(process.env.HEADING ?? 0);
  const look = async (altitude) => { await G((g, a) => g.setView(a), { dir: S.dir, altitude, heading }); await frames(20); };
  if (want.includes('free')) { await look(12); await shot('1-free'); }
  if (want.includes('held') || want.includes('night')) {
    // Five Shieldbearers put down beside it and sent to pray.
    await G((g, s) => { const l = Math.hypot(...s.p), at = s.p.map((x, i) => x + (i === 1 ? 9000 : 0)), k = l / Math.hypot(...at); g.kin.issue({ kind: 'spawnArmy', village: 0, role: 1, count: 6, at: at.map((x) => Math.round(x * k)) }); }, S);
    await skip(3);
    await G((g) => { const ids = g.village.war.units().filter((x) => x.role === 1).map((x) => x.id); g.village.war.select(ids); });
    await look(16);
    const at = await G((g, s) => g.spells.toScreen(s.dir), S);
    await page.mouse.click(...at, { button: 'right' });
    await frames();
    await skip(Number(process.env.PRAY ?? 60));
    await frames();
    await shot('2-praying');
    for (let k = 0; k < 30 && (await G((g) => g.springs()))[N].holder !== 0; k++) { await skip(20); await frames(2); }
    await skip(60);
    await page.keyboard.press('Escape');
    await page.mouse.move(640, 700);
    await look(13);
    if (want.includes('held')) await shot('3-held');
  }
  if (want.includes('night')) { await G((g) => g.setTimeOfDay(0)); await look(15); await shot('4-night'); }
  if (want.includes('map')) { await G((g) => g.setTimeOfDay(11)); await look(150); await shot('5-far'); }
} finally { preview.kill(); await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]); }
process.exit(0);
