// Step 258: films a Spiritcaller's death in the running game, frame by frame on a clock of its own, so that a slow
// machine makes a smooth film too. SOFTWARE_GPU=1 xvfb-run -a node tools/film-258.mjs (after npm run build).
// WHO=theirs|mine|kin, OUT=folder, DUR= (seconds), FPS=, GFX=, W=, H=, HOUR= (time of day), ALT= (camera, m), SHOTS=1 (a picture a second only).
import { mkdirSync } from 'node:fs';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const E = process.env, out = E.OUT || '/tmp/film-258', who = E.WHO || 'theirs', FPS = Number(E.FPS || 30), S = Number(E.DUR || 12), W = Number(E.W || 960), H = Number(E.H || 540), ALT = Number(E.ALT || 26);
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e), e.stack?.slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 300)); });
  page.setDefaultTimeout(400000);
  await page.addInitScript(() => {
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    let held = false, t = 0, todo = [], undrawn = false, warm = 0;
    performance.now = () => (held ? t : now() + (window.__off ?? 0));
    window.requestAnimationFrame = (f) => (held ? todo.push(f) : raf((x) => { if (held) { todo.push(f); return; } if (window.__game) undrawn = ++warm > 6; f(x); }));
    // (Frames on the way to the next picture are worked out but not drawn: on a software GPU a drawn one takes seconds.)
    const submit = GPUQueue.prototype.submit;
    GPUQueue.prototype.submit = function (c) { if (!undrawn) submit.call(this, c); };
    window.__warm = () => warm;
    window.__hold = () => { t = now(); held = true; undrawn = false; };
    window.__step = (ms, n = 1, draw = 2) => new Promise((done) => {
      const one = () => {
        t += ms;
        const run = todo;
        todo = [];
        undrawn = n > draw;
        for (const f of run) f(t);
        
        if (--n > 0) setTimeout(one, 0); else raf(() => raf(() => done()));
      };
      one();
    });
  });
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=${E.FOG || 0}&edge=0&gfx=${E.GFX || 'low'}&rivals=1&village=small&seed=3&sound=0`);
  const beat = setInterval(() => page.evaluate(() => `${!!window.__game} ${window.__game?.ready} ${window.__warm?.()} ${document.body.innerText.slice(0, 60)}`).then((x) => say(x), () => {}), 10000);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  clearInterval(beat);
  say('ready');
  await page.evaluate(({ hour }) => {
    const g = window.__game;
    g.setTimeOfDay(hour);
    const her = g.caller.list().find((c) => c.tribe === 0), n = Math.hypot(...her.p);
    g.setView({ dir: her.p.map((x) => x / n), altitude: 30 });
    window.__hold();
  }, { hour: Number(E.HOUR || 17.2) });
  await page.evaluate(() => window.__step(33, 30, 1));
  const info = await page.evaluate(({ who, alt }) => {
    const g = window.__game, list = g.caller.list(), her = list.find((c) => c.tribe === 0), foe = list.find((c) => c.tribe === 1), n = Math.hypot(...her.p);
    const q = g.screenToGround(innerWidth * 0.72, innerHeight * 0.62), v = Array.isArray(q) ? q : q.point ?? q.dir ?? [q.x, q.y, q.z], m = Math.hypot(...v), dir = v.map((x) => x / m);
    const a = [dir[1], -dir[0], 0], la = Math.hypot(...a), A = a.map((x) => x / la), B = [dir[1] * A[2] - dir[2] * A[1], dir[2] * A[0] - dir[0] * A[2], dir[0] * A[1] - dir[1] * A[0]];
    const at = (x, y) => { const p = dir.map((d, k) => d + (A[k] * x + B[k] * y) / 200), r = Math.hypot(...p); return p.map((d) => Math.round((d / r) * n)); };
    const dies = who === 'mine' ? her : foe, other = who === 'mine' ? foe : her, V = who === 'mine' ? [0, 1] : [1, 0];
    const I = (c) => g.kin.issue(c);
    if (who === 'kin') {
      I({ kind: 'spawnArmy', village: 0, role: 1, count: 10, at: at(-5, 0) });
      I({ kind: 'spawnArmy', village: 0, role: 2, count: 4, at: at(-9, 2) });
      I({ kind: 'spawnArmy', village: 1, role: 1, count: 9, at: at(5, 0) });
      I({ kind: 'spawnArmy', village: 1, role: 2, count: 4, at: at(9, 2) });
    } else {
      I({ kind: 'warp', ids: [dies.id], target: at(0, 0) });
      I({ kind: 'warp', ids: [other.id], target: at(-14, 6) });
      I({ kind: 'spawnArmy', village: V[1], role: 1, count: 7, at: at(-3.5, 0) });
      I({ kind: 'spawnArmy', village: V[1], role: 0, count: 5, at: at(-8, 5) });
      I({ kind: 'spawnArmy', village: V[0], role: 0, count: 8, at: at(10, 5) });
      I({ kind: 'spawnArmy', village: V[0], role: 1, count: 3, at: at(11, -3) });
    }
    g.setView({ dir, altitude: alt });
    window.__dies = dies.id; window.__by = V[1];
    return { dies, other, dir };
  }, { who, alt: ALT });
  say(JSON.stringify(info));
  await page.evaluate(() => window.__step(33, 20, 0));
  const st = () => page.evaluate(() => { const c = window.__game.caller.list().find((x) => x.id === window.__dies); return { state: c?.state ?? -1, notes: [...document.querySelectorAll('.alert-note')].map((x) => x.textContent) }; });
  if (who !== 'kin') {
    // (Her attackers are sent at her until she falls.)
    for (let k = 0; k < 60; k++) {
      await page.evaluate(() => {
        const g = window.__game, ids = g.kin.list().filter((u) => u.tribe === window.__by && u.role === 1).map((u) => u.id);
        g.kin.issue({ kind: 'attack', ids, unit: window.__dies });
      });
      await page.evaluate(() => window.__step(33, 8, 0));
      const s = await st();
      if (k % 10 === 0) say(JSON.stringify(s));
      if (s.state >= 3 || s.state < 0) break;
    }
  }
  const every = E.SHOTS ? FPS : 1;
  for (let f = 0, i = 0; f < S * FPS; f += every) {
    await page.evaluate(({ ms, n }) => window.__step(ms, n), { ms: 1000 / FPS, n: every });
    await page.screenshot({ path: `${out}/f${String(i++).padStart(4, '0')}.png` });
    if (i % 30 === 1) say(`${i} ${JSON.stringify(await st())}`);
  }
} finally { await browser.close(); preview.kill(); }
