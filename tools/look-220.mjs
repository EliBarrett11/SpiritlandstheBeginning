// Step 220: the rainbow from several sides in the running game (software GPU works, slowly).
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-220.mjs; pictures in OUT (default /tmp/look-220). Q: more query, HOUR and
// PLACE: the weather test page's numbers, VIEWS: "name:heading from facing it (degrees):altitude:metres nearer the sun,...".
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-220', scale = Number(process.env.SCALE ?? 1);
mkdirSync(out, { recursive: true });
const views = (process.env.VIEWS || 'front:0:60:0,left:-45:60:0,near:0:25:30,high:0:150:0').split(',').map((v) => v.split(':'));
// (SERVED=1: a preview of this build is already running on PORT.)
const preview = process.env.SERVED ? null : await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: Number(process.env.W ?? 1280), height: Number(process.env.H ?? 720) }, deviceScaleFactor: scale })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 300)); });
  page.setDefaultTimeout(300000);
  const t0 = Date.now(), say = (...s) => console.log(Math.round((Date.now() - t0) / 1000), ...s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&weathertest=1&standins=0&gfx=${process.env.GFX || 'medium'}&${process.env.Q || 'seed=3'}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 1000 });
  say('ready');
  const frames = (n) => page.evaluate((k) => new Promise((ok) => { const go = () => (k-- ? requestAnimationFrame(go) : ok()); go(); }), n);
  await page.evaluate(([place, hour, HUD]) => { if (!HUD) { const s = document.createElement('style'); s.textContent = 'body > :not(#app):not(canvas) { visibility: hidden !important } body > * .hud { visibility: hidden !important }'; document.head.append(s); } else document.querySelector('.spell-shop').style.display = 'none'; window.__game.weather.test.set({ place, front: 3, where: 2, hour, view: 1 }); }, [Number(process.env.PLACE ?? 0), Number(process.env.HOUR ?? 0), process.env.HUD === '1']);
  // (CLOCK: another hour there than the page's four.)
  if (process.env.CLOCK) await page.evaluate((hour) => { const t = window.__game.weather.test; t.h.setHour(t.spots[t.spot].dir, hour, false); }, Number(process.env.CLOCK));
  await frames(6);
  await page.evaluate(() => window.__game.weather.rainbow?.());
  await frames(3);
  const bow = (await page.evaluate(() => window.__game.weather.storm())).rainbow;
  say(JSON.stringify(bow));
  if (bow.at) for (const [name, turn, alt, near] of views) {
    await page.evaluate(({ at, face, turn, alt, near }) => {
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], k = dot(face, at), l = Math.hypot(...face.map((x, i) => x - at[i] * k));
      const to = face.map((x, i) => (x - at[i] * k) / l), side = [at[1] * to[2] - at[2] * to[1], at[2] * to[0] - at[0] * to[2], at[0] * to[1] - at[1] * to[0]];
      const a = (turn * Math.PI) / 180, way = to.map((x, i) => x * Math.cos(a) + side[i] * Math.sin(a));
      const dir = at.map((x, i) => x + way[i] * near / 200), toward = at.map((x, i) => x - way[i] * 0.3);
      window.__game.setView({ dir, toward, altitude: alt });
    }, { ...bow, turn: +turn, alt: +alt, near: +near });
    await frames(Number(process.env.FRAMES ?? 8));
    await page.screenshot({ path: `${out}/${name}.png` });
    say(name, JSON.stringify((await page.evaluate(() => window.__game.weather.storm())).rainbow.on));
  }
} finally { await browser.close(); preview?.kill(); }
