// Step 242: plots across a join of the planet's faces, and on a slope, in the running game (software GPU).
// SOFTWARE_GPU=1 xvfb-run -a node tools/look-242.mjs (after npm run build); pictures in OUT (default /tmp/look-242).
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, startPreview, BASE_URL } from './launch.mjs';
const out = process.env.OUT || '/tmp/look-242';
mkdirSync(out, { recursive: true });
const preview = await startPreview();
const { browser } = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.setDefaultTimeout(400000);
  const t0 = Date.now(), say = (s) => console.log(Math.round((Date.now() - t0) / 1000), s);
  // Map 2: the first village lies right on a join.
  await page.goto(`${BASE_URL}?start=match&perf=0&fog=0&edge=0&gfx=low&seed=2&rivals=1&village=small`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { polling: 500 });
  say('ready');
  const spots = await page.evaluate(() => window.__game.huts.hardSpots());
  say(JSON.stringify(spots));
  await page.evaluate(() => window.__game.setTimeOfDay(10));
  for (const s of spots) {
    await page.evaluate((s) => { window.__game.setView({ dir: s.dir, altitude: 26 }); }, s);
    await sleep(4000);
    await page.screenshot({ path: `${out}/${s.name}-before.png` });
    await page.evaluate((s) => window.__game.kin.issue({ kind: 'place', face: s.face, i: s.i, j: s.j, facing: s.facing, type: s.type, size: 0, progress: 1000 }), s);
    await sleep(9000);
    await page.screenshot({ path: `${out}/${s.name}.png` });
    say(s.name);
  }
} finally { await browser.close(); preview.kill(); }
