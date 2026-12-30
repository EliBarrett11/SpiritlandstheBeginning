// Step 251: placing an Outpost and choosing where its goods go, then the Outpost, its traders and their trail (software GPU).
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-251.mjs (after npm run build); pictures in OUT (default /tmp/look-251).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-251';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 300)));
  page.setDefaultTimeout(400000);
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  await page.goto(`${BASE_URL}?start=match&perf=0&edge=0&fog=0&gfx=low&seed=${process.env.SEED ?? 1}&rivals=1&village=small`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  await page.evaluate(() => window.__game.setTimeOfDay(10));
  const list = () => page.evaluate(() => window.__game.homes.list()), view = (dir, altitude) => page.evaluate(([dir, altitude]) => window.__game.setView({ dir, altitude }), [dir, altitude]);
  const screen = (dir) => page.evaluate((d) => window.__game.spells.toScreen(d), dir), tip = () => page.evaluate(() => [...document.querySelectorAll('.plot-tip')].filter((e) => e.style.display !== 'none').map((e) => `${e.classList.contains('ok') ? 'ok' : 'no'}: ${e.textContent}`).join('') || '-');
  const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); say(`${name}: ${await tip()} ${await page.evaluate(() => [...document.querySelectorAll('.world-marks .mk')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '))}`); };
  const kinds = await page.evaluate(() => window.__game.homes.kinds), store = (await list()).find((b) => b.type === kinds.store);
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 200, mix = (a, b, t) => { const v = a.map((x, k) => x * (1 - t) + b[k] * t), l = Math.hypot(...v); return v.map((x) => x / l); };
  const grove = (await page.evaluate(() => window.__game.homes.groves())).sort((a, b) => far(a, store.dir) - far(b, store.dir)).find((g) => far(g, store.dir) > 55);
  say(`grove ${Math.round(far(grove, store.dir))} m off`);
  const at = mix(grove, store.dir, 14 / far(grove, store.dir));
  await view(at, 60);
  await page.evaluate(() => window.__game.placeOutpost());
  let ok = false;
  for (const [dx, dy] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60], [90, 60], [-90, -60], [90, -60], [-90, 60], [140, 0], [-140, 0]]) {
    const [x, y] = await screen(at);
    await page.mouse.move(x + dx, y + dy);
    await sleep(2500);
    if ((ok = (await tip()).startsWith('ok'))) { await sleep(3000); await shot('1-plot'); await page.mouse.click(x + dx, y + dy); break; }
  }
  if (!ok) throw new Error('no plot');
  await view(mix(at, store.dir, 0.55), 110);
  await sleep(5000);
  const mid = await screen(mix(at, store.dir, 0.6));
  for (const d of [0, 40, -40, 80]) { await page.mouse.move(mid[0] + d, mid[1] + d); await sleep(3000); if ((await tip()).startsWith('ok')) break; }
  await shot('2-new-store');
  await view(mix(store.dir, at, 0.12), 70);
  await sleep(5000);
  const [sx, sy] = await screen(store.dir);
  await page.mouse.move(sx, sy - 8);
  await sleep(6000);
  await shot('3-to-store');
  await page.mouse.click(sx, sy - 8);
  await page.evaluate(() => window.__game.homes.skip(5));
  const post = (await list()).find((b) => b.type === 12);
  say(`placed ${JSON.stringify(post)}`);
  await view(post.dir, 26);
  await page.mouse.move(20, 300);
  await page.evaluate((id) => { window.__game.kin.issue({ kind: 'advance', id, amount: 1000 }); window.__game.homes.skip(5); window.__game.homes.stock(id, 40); window.__game.homes.skip(500); }, post.id);
  await sleep(12000);
  await shot('4-outpost');
  await page.evaluate(() => window.__game.homes.skip(900));
  await view(mix(post.dir, store.dir, 0.12), 45);
  await sleep(12000);
  const [px, py] = await screen(post.dir);
  await page.mouse.click(px, py - 10);
  await sleep(9000);
  await shot('5-chosen');
  await view(mix(post.dir, store.dir, 0.5), 60);
  await sleep(9000);
  await shot('6-trail');
} finally { await browser.close(); preview.kill(); }
