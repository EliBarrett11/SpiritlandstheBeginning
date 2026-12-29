// Step 212: a balloon and a canoe hovered and clicked in the running game (small, software GPU).
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-212.mjs; pictures in OUT (default /tmp/look-212).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-212';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 300)); });
  page.setDefaultTimeout(300000);
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&quality=low`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 1000 });
  say('ready');
  const at = await page.evaluate(() => { const g = window.__game, p = g.vessels.preview(0); return { ...p, live: g.vessels.live(0) }; });
  say(JSON.stringify(at.live).slice(0, 300));
  const shot = async (n) => { await page.screenshot({ path: `${out}/${n}.png` }); say(n); };
  for (const n of ['balloon', 'canoe']) {
    const dir = at.live[n];
    if (!dir) { say(`no ${n}`); continue; }
    await page.evaluate((d) => window.__game.setView({ dir: d, altitude: 40 }), dir);
    await sleep(15000);
    const p = await page.evaluate(({ d, m }) => {
      const c = window.__game.camera; if (!c?.matrixWorldInverse) return null;
      const v = [d[0] * m, d[1] * m, d[2] * m, 1];
      const mul = (e, a) => [0, 1, 2, 3].map((r) => e[r] * a[0] + e[r + 4] * a[1] + e[r + 8] * a[2] + e[r + 12] * a[3]);
      const q = mul(c.projectionMatrix.elements, mul(c.matrixWorldInverse.elements, v));
      return [((q[0] / q[3] + 1) / 2) * innerWidth, ((1 - q[1] / q[3]) / 2) * innerHeight];
    }, { d: dir, m: 200 + (n === 'balloon' ? at.live.balloonAltM + 1 : 0.6) });
    say(`${n} at ${p}`);
    if (!p) continue;
    await page.mouse.move(p[0], p[1]); await sleep(12000); await shot(`${n}-hover`);
    await page.mouse.click(p[0], p[1]); await page.mouse.move(p[0] + 250, p[1] + 60); await sleep(12000); await shot(`${n}-chosen`);
  }
} finally { await browser.close(); preview.kill(); }
