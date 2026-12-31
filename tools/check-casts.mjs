// Does a spell's first cast (or a first building or trade route) still build anything? Raises one of each building, joins up
// Food Sources and casts every live spell once in a match on Ultra, and lists the drawing programs built after the loading screen has gone, spell by spell: each one is a pause in the game on a real computer.
// Run it after a change to a spell's look: npm run check:casts (cloud: SOFTWARE_GPU=1 xvfb-run -a npm run check:casts).
// SPELLS=6,20 only those, GFX=low|medium|high|ultra, SECS= how long each is watched, WARM=0 without the warm-up, BUILD=0 only the spells.
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const E = process.env, SECS = Number(E.SECS || 10), MS = 50;
const preview = await startPreview();
const { browser } = await launchBrowser();
let late = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e), e.stack?.slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error' || /warm-up/.test(m.text())) console.log('console', m.text().slice(0, 400)); });
  page.setDefaultTimeout(1500000);
  await page.addInitScript(() => {
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    let held = false, t = 0, todo = [], undrawn = false, drawn = 0;
    performance.now = () => (held ? t : now());
    window.__now = now;
    window.requestAnimationFrame = (f) => (held ? todo.push(f) : raf((x) => { if (held) { todo.push(f); return; } if (window.__game?.ready) drawn++; f(x); }));
    // (Worked out but not drawn: a drawn frame takes a software GPU seconds.)
    const submit = GPUQueue.prototype.submit;
    GPUQueue.prototype.submit = function (c) { if (!undrawn && !window.__game) submit.call(this, c); };
    window.__drawn = () => drawn;
    window.__hold = () => { t = now(); held = undrawn = true; };
    window.__made = [];
    window.__frames = [];
    window.__count = { sync: 0, async: 0 };
    let frame = 0;
    for (const [key, k] of [['createRenderPipeline', 'sync'], ['createRenderPipelineAsync', 'async'], ['createComputePipeline', 'sync']]) {
      const make = GPUDevice.prototype[key];
      GPUDevice.prototype[key] = function (d) {
        const t0 = now(), out = make.call(this, d);
        window.__count[k]++;
        const f = d.fragment;
        window.__made.push({ frame, held, what: d.label, ms: Math.round(now() - t0), to: f ? `${f.targets.map((x) => x?.format).join('+')} x${d.multisample?.count ?? 1}` : 'depth only', k });
        return out;
      };
    }
    window.__step = (ms, n = 1) => new Promise((done) => {
      const one = () => {
        t += ms; frame++;
        const run = todo, t0 = now();
        todo = [];
        for (const f of run) f(t);
        window.__frames.push({ frame, ms: now() - t0 });
        if (--n > 0) setTimeout(one, 0); else setTimeout(done, 0);
      };
      one();
    });
  });
  const t0 = Date.now(), say = (...s) => console.log(Math.round((Date.now() - t0) / 1000), ...s);
  await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&gfx=${E.GFX || 'ultra'}&rivals=1&village=small&seed=3&sound=0${E.WARM === '0' ? '' : '&warmup=1'}${E.Q ? `&${E.Q}` : ''}`);
  const beat = setInterval(() => page.evaluate(() => `${window.__game?.ready} ${JSON.stringify(window.__count)} ${document.body.innerText.slice(0, 60).replace(/\n/g, ' ')}`).then((x) => say(x), () => {}), 30000);
  await page.waitForFunction(() => window.__game?.ready === true && window.__drawn() > 1, null, { polling: 500 });
  clearInterval(beat);
  say('ready', await page.evaluate(() => `${JSON.stringify(window.__count)} warm-up ${window.__warmupMs} ms`));
  await page.evaluate(() => {
    const g = window.__game, her = g.caller.list().find((c) => c.tribe === 0), n = Math.hypot(...her.p);
    g.setView({ dir: her.p.map((x) => x / n), altitude: 40 });
    window.__hold();
  });
  const report = async (name, secs) => {
    const r = await page.evaluate(async ({ ms, n }) => { window.__made.length = window.__frames.length = 0; await window.__step(ms, n); return { made: window.__made.splice(0), frames: window.__frames.splice(0) }; }, { ms: MS, n: Math.round((secs * 1000) / MS) });
    const s = r.frames.map((f) => f.ms).sort((a, b) => a - b), top = [...r.frames].sort((a, b) => b.ms - a.ms).slice(0, 4);
    say(`${name}: ${r.made.length} built late; frame ${s[s.length >> 1].toFixed(0)} ms, longest ${top.map((f) => `${f.ms.toFixed(0)} (at ${(((f.frame - r.frames[0].frame) * MS) / 1000).toFixed(1)} s)`).join(', ')}`);
    for (const m of r.made) console.log(`    ${m.what} -> ${m.to}, ${m.ms} ms, at ${(((m.frame - r.frames[0].frame) * MS) / 1000).toFixed(1)} s`);
    return r.made.length;
  };
  await report('calm', 6);
  // Some of everyone to be struck, and a rival's too.
  const names = await page.evaluate(() => window.__game.spells.state().names);
  const spells = E.SPELLS ? E.SPELLS.split(',').map(Number) : [6, 20, 21, 24, 8, 14, 7, 15, 25, 13, 22, 28, 32, 1, 0, 2, 4, 3, 29, 33];
  const setUp = () => page.evaluate(() => {
    const g = window.__game, her = g.caller.list().find((c) => c.tribe === 0), n = Math.hypot(...her.p), dir = her.p.map((x) => x / n);
    const a = [dir[1], -dir[0], 0], la = Math.hypot(...a), A = a.map((x) => x / la), B = [dir[1] * A[2] - dir[2] * A[1], dir[2] * A[0] - dir[0] * A[2], dir[0] * A[1] - dir[1] * A[0]];
    window.__at = (x, y) => { const p = dir.map((d, k) => d + (A[k] * x + B[k] * y) / 200), r = Math.hypot(...p); return p.map((d) => d / r); };
    const at = (x, y) => window.__at(x, y).map((d) => Math.round(d * n));
    g.kin.issue({ kind: 'spawnArmy', village: 1, role: 0, count: 5, at: at(15, 0) });
    g.kin.issue({ kind: 'spawnArmy', village: 0, role: 1, count: 4, at: at(6, 0) });
    g.setView({ dir: window.__at(8, 0), altitude: 40 });
    g.spells.fill(0);
  });
  await setUp();
  await report('people come', 3);
  if (E.BUILD !== '0') {
    for (const [type, name] of [[0, 'Hut'], [1, 'Campfire'], [4, 'War Lodge'], [5, 'Ember Lodge'], [6, 'Song Lodge'], [7, 'Shade Lodge'], [8, 'Watch Tower'], [9, 'Dock'], [10, 'Balloon Hut']]) {
      const at = await page.evaluate((t) => { try { window.__game.homes.place(t); return ''; } catch (e) { return String(e).slice(0, 80); } }, type);
      late += await report(`${name} ${at}`, 1.5);
    }
    // Storehouses on the nearest Food Sources (by their own mark, as a player would), then days pass: routes, porters, boats.
    const near = await page.evaluate(() => {
      const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, all = window.__game.food.sources().map((s) => ({ ...s, dir: unit(s.dir) })), own = all.find((s) => s.held), far = (s) => Math.hypot(...s.dir.map((x, k) => x - own.dir[k]));
      window.__game.food.logs(own.held, 90);
      return all.filter((s) => !s.held).sort((a, b) => far(a) - far(b)).slice(0, 3).map((s) => s.dir);
    });
    if (!near.length) console.log('    (No free Food Source is known yet, so no trade: Q=fog=0 SPELLS=6 tries that part.)');
    for (const dir of near) {
      const [x, y] = await page.evaluate(async (dir) => { window.__game.setView({ dir, altitude: 45 }); await window.__step(50, 20); return window.__game.spells.toScreen(dir); }, dir);
      await page.mouse.click(x, y);
      const ok = await page.evaluate(async () => {
        await window.__step(50, 10);
        const b = document.querySelector('.mk.pinned [data-act="settle"]');
        b?.click();
        await window.__step(50, 6);
        const g = window.__game, h = g.homes.list().filter((x) => x.type === 11 && !x.done);
        for (const x of h) g.kin.issue({ kind: 'advance', id: x.id, amount: 1000 });
        return !!b && h.length > 0;
      });
      late += await report(`Storehouse on a Food Source${ok ? '' : ' (NOT placed)'}`, 2);
    }
    await page.evaluate(() => window.__game.homes.skip(700));
    late += await report('trade', 6);
  }
  for (const s of spells) {
    await setUp();
    await page.evaluate(() => window.__step(50, 4));
    await page.evaluate((s) => window.__game.spells.cast(s, window.__at(s === 13 || s === 14 || s === 15 ? 5 : 14, 0)), s);
    late += await report(`${s} ${names[s]}`, SECS);
  }
  say(late ? `${late} built late.` : 'Nothing built late.');
} finally { await browser.close(); preview.kill(); }
process.exit(late ? 1 : 0);
