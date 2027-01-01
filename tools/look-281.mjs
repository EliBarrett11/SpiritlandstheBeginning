// Step 281: rare weather events in the running game (software GPU works, slowly): the weather test page, pictures in OUT.
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-281.mjs. Q: the planet; PLACE: a place's name; FRONT: the test page's number;
// VIEWS: "name:altitude:turn (degrees from looking against the wind):hour:where the front's centre is (m along the wind)[:metres back]".
import { mkdirSync } from 'node:fs';
import { BASE_URL, launchBrowser, startPreview } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-281', place = process.env.PLACE || 'Sunscar', q = process.env.Q || 'land=2230-222200&seed=3';
mkdirSync(out, { recursive: true });
const views = (process.env.VIEWS || 'coming:40:0:15:-95,over:60:0:13:-10,planet:300:40:13:-20').split(',').map((v) => v.split(':'));
const preview = process.env.SERVED ? null : await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: Number(process.env.W ?? 1280), height: Number(process.env.H ?? 720) }, deviceScaleFactor: 1 })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 600)); });
  page.setDefaultTimeout(900000);
  // (The graphics work of whole frames is thrown away but for the pictures, as in looks/session.mjs: frames take seconds here.)
  await page.addInitScript(() => {
    const submit = GPUQueue.prototype.submit, raf = window.requestAnimationFrame.bind(window), wait = [];
    Object.assign(window, { __draw: false, __hold: false, __frames: 0 });
    const finish = GPUCommandEncoder.prototype.finish, frame = new WeakSet();
    GPUCommandEncoder.prototype.finish = function (d) { const b = finish.call(this, d); if (/^(renderContext|computeGroup)/.test(this.label)) frame.add(b); return b; };
    GPUQueue.prototype.submit = function (l) { const k = window.__draw ? [...l] : [...l].filter((b) => !frame.has(b)); return k.length ? submit.call(this, k) : undefined; };
    window.requestAnimationFrame = (f) => raf((t) => { if (window.__hold) wait.push(f); else { f(t); window.__frames++; } });
    window.__free = () => { window.__hold = false; for (const f of wait.splice(0)) window.requestAnimationFrame(f); };
  });
  const t0 = Date.now(), say = (...s) => console.log(Math.round((Date.now() - t0) / 1000), ...s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&weathertest=1&standins=0&gfx=${process.env.GFX || 'medium'}&${q}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  const frames = (n) => page.evaluate(async (n) => { const f = window.__frames + n; while (window.__frames < f) await new Promise((r) => setTimeout(r, 5)); }, n);
  const places = await page.evaluate(() => window.__game.weather.test.places);
  say('ready', places.join());
  await page.evaluate(([at, front, hud]) => {
    if (!hud) { const s = document.createElement('style'); s.textContent = 'body > :not(#app):not(canvas) { visibility: hidden !important } body > * .hud { visibility: hidden !important }'; document.head.append(s); } else document.querySelector('.spell-shop').style.display = 'none';
    window.__game.weather.test.set({ place: at, front, where: 1, hour: 1, view: 1 });
  }, [places.indexOf(place), Number(process.env.FRONT ?? 4), process.env.HUD === '1']);
  for (const [name, alt, turn, hour, m, back] of views) {
    await page.evaluate(({ name, alt, turn, hour, m, back }) => {
      const g = window.__game, t = g.weather.test, w = g.weather.info().wind;
      let at = t.spots[t.spot].dir;
      // (A view named trees_9...: at the thickest wood near the place, by a tree of that kind.)
      if (name.startsWith('trees')) {
        let most = 0;
        for (const [k] of g.wood.treesNear(at, 48).filter(([k]) => g.wood.treeKind(k) === +(name.split('_')[1] ?? 5))) {
          const p = g.wood.treePos(k), l = Math.hypot(...p), d = p.map((x) => x / l), n = g.wood.treesNear(d, 16).length;
          if (n > most) { most = n; at = d; }
        }
      }
      const k = at[0] * w[0] + at[1] * w[1] + at[2] * w[2], l = Math.hypot(...w.map((x, i) => x - at[i] * k)), to = w.map((x, i) => (x - at[i] * k) / l);
      const side = [at[1] * to[2] - at[2] * to[1], at[2] * to[0] - at[0] * to[2], at[0] * to[1] - at[1] * to[0]];
      const a = (turn * Math.PI) / 180, look = to.map((x, i) => -x * Math.cos(a) + side[i] * Math.sin(a));
      t.shift = m; // (tools: metres along the wind, in place of the page's three places)
      t.h.setHour(at, hour, false);
      const dir = at.map((x, i) => x - (look[i] * back) / 200);
      g.setView({ dir, toward: dir.map((x, i) => x + look[i] * 0.3), altitude: alt });
    }, { name, alt: +alt, turn: +turn, hour: +hour, m: +m, back: +(back ?? 0) });
    await frames(Number(process.env.FRAMES ?? 20));
    // (FLASH=1: lightning held at its brightest.)
    if (process.env.FLASH === '1') { await page.evaluate(() => window.__game.weather.flash(true)); await frames(2); }
    // (Two whole frames: the shadows and the small pictures are a frame behind.)
    await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n + 1) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
    await page.screenshot({ path: `${out}/${name}.jpg`, quality: 88, type: 'jpeg' });
    await page.evaluate(() => { window.__draw = false; window.__free(); });
    say(name, JSON.stringify(await page.evaluate(() => { const i = window.__game.weather.info(); return { sky: i.sky, pours: i.pours, rare: i.fronts[0]?.rare, sand: i.fronts[0]?.sand, north: i.fronts[0]?.north }; })));
  }
} finally { await browser.close(); preview?.kill(); }
