// Tools: one running match kept open, to try new looks in the real game (software GPU). Runs each /tmp/cmd/NAME.ts put there:
// a module whose default export gets { S (window.__studio), G (window.__game) } in the page. Its `view` / `shots` are photographed.
// SOFTWARE_GPU=1 xvfb-run -a node tools/looks/session.mjs   (QUERY, OUT)
import { mkdirSync, readdirSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'esbuild';
import { launchBrowser, startPreview, BASE_URL } from '../launch.mjs';
const out = process.env.OUT || '/tmp/looks', cmd = process.env.CMD || '/tmp/cmd';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.setDefaultTimeout(900000);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
page.on('pageerror', (e) => log('pageerror', String(e.stack ?? e).slice(0, 600)));
page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[look]')) log('page:', m.text().slice(0, 600)); });
await page.addInitScript(() => {
  const submit = GPUQueue.prototype.submit, raf = window.requestAnimationFrame.bind(window), wait = [];
  Object.assign(window, { __draw: false, __hold: false, __frames: 0 });
  // (Only whole frames are left out: the textures' smaller copies are made on the graphics card too, and far cloth would vanish without them.)
  const finish = GPUCommandEncoder.prototype.finish, frame = new WeakSet();
  GPUCommandEncoder.prototype.finish = function (d) { const b = finish.call(this, d); if (/^(renderContext|computeGroup)/.test(this.label)) frame.add(b); return b; };
  GPUQueue.prototype.submit = function (l) { const k = window.__draw ? [...l] : [...l].filter((b) => !frame.has(b)); return k.length ? submit.call(this, k) : undefined; };
  window.requestAnimationFrame = (f) => raf((t) => { if (window.__hold) wait.push(f); else { f(t); window.__frames++; } });
  window.__free = () => { window.__hold = false; for (const f of wait.splice(0)) window.requestAnimationFrame(f); };
});
await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&fog=0&studio=1&${process.env.QUERY ?? 'seed=1&rivals=1'}`);
await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
log('ready');
const three = { name: 'three', setup(b) {
  b.onResolve({ filter: /^virtual:/ }, (a) => ({ path: a.path, namespace: 'virtual' }));
  b.onLoad({ filter: /.*/, namespace: 'virtual' }, () => ({ contents: 'module.exports = new Proxy({}, { get: () => ({}) })', loader: 'js' }));
  b.onResolve({ filter: /^three/ }, (a) => ({ path: a.path, namespace: 'three' }));
  b.onLoad({ filter: /.*/, namespace: 'three' }, (a) => ({ contents: a.path === 'three/webgpu' || a.path === 'three' ? 'module.exports = window.__studio.THREE' : a.path === 'three/tsl' ? 'module.exports = window.__studio.tsl' : 'module.exports = window.__studio.addons', loader: 'js' }));
} };
const shot = async (name, full) => {
  await page.evaluate((full) => { for (const e of document.body.children) if (e.tagName !== 'SCRIPT' && !e.querySelector?.('canvas[data-engine]') && !(e.tagName === 'CANVAS' && e.dataset.engine)) e.style.visibility = full ? '' : 'hidden'; }, full);
  await page.evaluate(async () => { window.__draw = true; const n = window.__frames; while (window.__frames <= n + (window.__more ?? 0)) await new Promise((r) => setTimeout(r, 5)); window.__hold = true; });
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.evaluate(() => { window.__draw = false; window.__free(); });
};
for (;;) {
  const f = readdirSync(cmd).filter((x) => x.endsWith('.ts')).sort()[0];
  if (!f) { await sleep(300); continue; }
  const name = f.slice(0, -3);
  renameSync(`${cmd}/${f}`, `${cmd}/${name}.run`);
  let msg = 'ok';
  try {
    const src = (await import('node:fs')).readFileSync(`${cmd}/${name}.run`, 'utf8');
    const r = await build({ stdin: { contents: src, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: '__m', plugins: [three], define: { 'import.meta.env.BASE_URL': '"/SpiritlandstheBeginning/"', 'import.meta.env.PROD': 'true', 'import.meta.env.DEV': 'false' }, logLevel: 'silent' });
    const shots = await page.evaluate(async (code) => { const m = new Function(`${code}; return __m;`)(); return (await m.default({ S: window.__studio, G: window.__game })) ?? []; }, r.outputFiles[0].text);
    for (const s of shots) {
      if (existsSync(`${cmd}/skip`)) break;
      const t = Date.now();
      if (s.run) await page.evaluate((k) => window.__runs[k](), s.run);
      if (s.size) await page.setViewportSize({ width: s.size, height: Math.round(s.size * 9 / 16) });
      if (s.view) await page.evaluate((v) => { window.__game.setView(v); window.__studio.hourAt(v.dir, v.hour ?? 10.5); }, s.view);
      await sleep(s.wait ?? 1500);
      await shot(s.name, !!s.ui);
      log('shot', s.name, Date.now() - t, 'ms');
    }
    if (process.env.NOTE) log(JSON.stringify(shots));
  } catch (e) { msg = String(e.stack ?? e).slice(0, 1500); }
  log(name, msg);
  writeFileSync(`${cmd}/${name}.done`, msg);
}
